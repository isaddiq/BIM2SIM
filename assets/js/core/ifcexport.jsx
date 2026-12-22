/**
 * Writes the schedule into a copy of the source IFC file.
 *
 * The original text stays byte for byte as it is; new entities are added before the end of its
 * data section, with step ids after the last one used. The source file on disk is never touched.
 *   IFC4, IFC4.3: IfcWorkPlan, IfcWorkSchedule, IfcWorkCalendar, IfcTask with IfcTaskTime,
 *                 IfcRelSequence with IfcLagTime, IfcRelAssignsToProcess for the elements.
 *   IFC2x3:       the same with IfcScheduleTimeControl and date entities; it has no calendar.
 * The origin of each value is kept in the property set BIM2SIM_Activity and in the link's description.
 *
 * What it cannot do: it does not change or remove a schedule the file already has (both are then in
 * the copy), writes no crews as resources, and no costs as IfcCostItem.
 */

/** 22-character GlobalId that is always the same for the same text. */
function stableGuid(text) {
  let [a, b, c, d] = [1779033703, 3144134277, 1013904242, 2773480762];
  for (let i = 0; i < text.length; i++) {
    const k = text.charCodeAt(i);
    a = b ^ Math.imul(a ^ k, 597399067); b = c ^ Math.imul(b ^ k, 2869860233); c = d ^ Math.imul(c ^ k, 951274213); d = a ^ Math.imul(d ^ k, 2716044179);
  }
  [a, b, c, d] = [Math.imul(c ^ (a >>> 18), 597399067), Math.imul(d ^ (b >>> 22), 2869860233), Math.imul(a ^ (c >>> 17), 951274213), Math.imul(b ^ (d >>> 19), 2716044179)];
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';
  const bits = [a, b, c, d].map(x => (x >>> 0).toString(2).padStart(32, '0')).join('');
  let out = chars[parseInt(bits.slice(0, 2), 2)];
  for (let i = 2; i < 128; i += 6) out += chars[parseInt(bits.slice(i, i + 6), 2)];
  return out;
}

const IFC_LINK = { FS: 'FINISH_START', SS: 'START_START', FF: 'FINISH_FINISH', SF: 'START_FINISH' };

/** Source bytes and the schedule → { bytes, added, tasks, links, warnings }. */
function writeIfcSchedule(source, model, schedule, plan, { created = new Date().toISOString() } = {}) {
  const text = stepText(source);
  const s = stepReader(text);
  const legacy = /2X3/.test(s.schema);
  const warnings = [];
  if (plan.total == null) throw new Error('The schedule has a loop, so there are no dates to write.');
  if (s.ids('IFCWORKSCHEDULE').length) warnings.push('The file already has a schedule. It is kept, and this one is added next to it.');
  const lines = [];
  let id = s.maxId;
  const add = (body) => { lines.push(`#${++id}=${body};`); return `#${id}`; };
  const str = (v) => (v == null || v === '' ? '$' : encodeStepString(v));
  const num = (v) => { const t = String(Number(Number(v).toFixed(6))); return /[.e]/i.test(t) ? t.replace('e', 'E') : `${t}.`; };
  const used = new Set();
  const guid = (key) => { let k = `bim2sim|${schedule.name}|${key}`, g = stableGuid(k); while (used.has(g) || text.includes(`'${g}'`)) { k += '+'; g = stableGuid(k); } used.add(g); return `'${g}'`; };

  let owner = s.ids('IFCOWNERHISTORY')[0] != null ? `#${s.ids('IFCOWNERHISTORY')[0]}` : '$';
  if (owner === '$' && legacy) {
    const org = add(`IFCORGANIZATION($,'BIM2SIM',$,$,$)`), person = add(`IFCPERSON($,'BIM2SIM user',$,$,$,$,$,$)`);
    owner = add(`IFCOWNERHISTORY(${add(`IFCPERSONANDORGANIZATION(${person},${org},$)`)},${add(`IFCAPPLICATION(${org},${str(APP_INFO.version)},'BIM2SIM','BIM2SIM')`)},$,.ADDED.,$,$,$,${Math.floor(Date.parse(created) / 1000)})`);
  }
  const root = (key, name, description) => `${guid(key)},${owner},${str(name)},${str(description)}`;

  // Dates: ISO text in IFC4, shared entities in IFC2x3.
  const dates = new Map();
  const at = (iso) => {
    if (!iso) return '$';
    if (!legacy) return `'${iso.slice(0, 19)}'`;
    if (!dates.has(iso)) { const [y, m, d] = iso.slice(0, 10).split('-').map(Number), [h, mi] = (iso.slice(11) || '00:00').split(':').map(Number); dates.set(iso, add(`IFCDATEANDTIME(${add(`IFCCALENDARDATE(${d},${m},${y})`)},${add(`IFCLOCALTIME(${h},${mi},0.,$,$)`)})`)); }
    return dates.get(iso);
  };
  const cal = plan.cal, hours = cal.hours;
  const duration = (days) => {
    if (legacy) return num(days * hours * 3600);
    const sign = days < 0 ? '-' : '', v = Math.abs(days), whole = Math.floor(v + 1e-9), min = Math.round((v - whole) * hours * 60);
    return `'${sign}P${whole || !min ? `${whole}D` : ''}${min ? `T${min >= 60 ? `${Math.floor(min / 60)}H` : ''}${min % 60 ? `${min % 60}M` : ''}` : ''}'`;
  };
  const work = plan.cal, begin = work.startTime(0), end = work.finishTime(Math.max(plan.total, 1e-3));

  const control = (kind, key, name) => add(legacy
    ? `${kind}(${root(key, name, 'Planning aid made with BIM2SIM')},$,${str(key)},${at(created.slice(0, 19))},$,$,$,$,${at(begin)},${at(end)},.PLANNED.,$)`
    : `${kind}(${root(key, name, 'Planning aid made with BIM2SIM')},$,${str(key)},${at(created.slice(0, 19))},$,$,$,$,${at(begin)},${at(end)},.PLANNED.)`);
  const sched = control('IFCWORKSCHEDULE', 'schedule', schedule.name || 'BIM2SIM schedule');
  const wplan = control('IFCWORKPLAN', 'plan', 'BIM2SIM work plan');
  add(`IFCRELAGGREGATES(${root('plan-schedule')},${wplan},(${sched}))`);
  const project = s.ids('IFCPROJECT')[0];
  if (!legacy) {
    if (project != null) add(`IFCRELDECLARES(${root('declares')},#${project},(${wplan}))`);
    const c = schedule.calendar, time = (h) => { const m = Math.min(1439, Math.round(h * 60)); return `'${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00'`; };
    const period = add(`IFCTIMEPERIOD(${time(c.dayStart)},${time(c.dayStart + hours)})`);
    const week = add(`IFCWORKTIME('Working week',.PREDICTED.,$,${add(`IFCRECURRENCEPATTERN(.WEEKLY.,$,(${c.workingDays.join(',')}),$,$,$,$,(${period}))`)},$,$)`);
    const off = c.holidays.map(d => add(`IFCWORKTIME('Day off',.PREDICTED.,$,$,'${d}','${d}')`));
    const calendar = add(`IFCWORKCALENDAR(${root('calendar', 'Working calendar', `Source: ${c.source || 'auto-default'}`)},$,$,(${week}),${off.length ? `(${off.join(',')})` : '$'},.FIRSTSHIFT.)`);
    add(`IFCRELASSIGNSTOCONTROL(${root('calendar-schedule')},(${sched}),$,${calendar})`);
  } else {
    const c = schedule.calendar;
    const one = (name, value) => add(`IFCPROPERTYSINGLEVALUE(${str(name)},$,${value},$)`);
    const props = [one('WorkingDays', `IFCLABEL('${c.workingDays.join(',')}')`), one('HoursPerDay', `IFCREAL(${num(hours)})`), one('DayStart', `IFCREAL(${num(c.dayStart)})`)];
    if (c.holidays.length) props.push(add(`IFCPROPERTYLISTVALUE('DaysOff',$,(${c.holidays.map(d => `IFCLABEL('${d}')`).join(',')}),$)`));
    add(`IFCRELDEFINESBYPROPERTIES(${root('calendar-props')},(${sched}),${add(`IFCPROPERTYSET(${root('calendar', 'BIM2SIM_Calendar')},(${props.join(',')}))`)})`);
    warnings.push('IFC2x3 has no working calendar. It is written as the property set BIM2SIM_Calendar, which other software may not read.');
  }

  const task = (key, name, objectType, code, status, milestone, taskTime) => add(legacy
    ? `IFCTASK(${root(key, name)},${str(objectType)},${str(code || key)},${status ? str(status) : '$'},$,${milestone ? '.T.' : '.F.'},$)`
    : `IFCTASK(${root(key, name)},${str(objectType)},${str(code || key)},$,${status ? str(status) : '$'},$,${milestone ? '.T.' : '.F.'},$,${taskTime || '$'},.CONSTRUCTION.)`);
  const times = (ref, key, r, a) => {
    const days = r.ef - r.es, start = work.startTime(r.es), finish = days > 0 ? work.finishTime(r.ef) : start;
    const real = (d, last) => (d ? at(`${d.value.slice(0, 10)}T${(last ? work.finishTime(1) : work.startTime(0)).slice(11)}`) : '$');
    const done = a && a.progress && a.progress.value > 0 ? a.progress.value / 100 : null;
    if (legacy) {
      const t = add(`IFCSCHEDULETIMECONTROL(${root(`${key}-time`)},$,${real(a && a.actualStart)},$,$,${at(start)},${real(a && a.actualFinish, true)},$,$,${at(finish)},${duration(days)},$,$,$,${r.slack != null ? duration(r.slack) : '$'},${r.critical ? '.T.' : '.F.'},$,$,$,${done == null ? '$' : num(done)})`);
      add(`IFCRELASSIGNSTASKS(${root(`${key}-assign`)},(${ref}),$,${sched},${t})`);
      return null;
    }
    return add(`IFCTASKTIME($,.PREDICTED.,$,.WORKTIME.,${duration(days)},${at(start)},${at(finish)},$,$,$,$,$,${r.slack != null ? duration(r.slack) : '$'},${r.critical ? '.T.' : '.F.'},$,$,${real(a && a.actualStart)},${real(a && a.actualFinish, true)},$,${done == null ? '$' : num(done)})`);
  };

  // The work breakdown: groups are summary tasks that nest their parts.
  const rows = wbsRows(schedule, plan);
  const refs = new Map(), open = [], nests = [], tops = [];
  rows.forEach(r => {
    const act = r.act, key = act ? `task-${act.id}` : `group-${r.key}`;
    const span = act ? r.row : r;
    const time = !legacy && span.es != null ? times(null, key, span, act) : null;
    const st = act ? (act.actualFinish ? 'COMPLETED' : act.actualStart ? 'STARTED' : 'NOTSTARTED') : null;
    const ref = act ? task(key, act.name, tradeById(schedule.settings, act.trade).label, act.code, st, act.milestone, time) : task(key, r.label, 'Summary', `S${nests.length + 1}`, null, false, time);
    if (legacy && span.es != null) times(ref, key, span, act);
    open.length = Math.min(open.length, r.level);
    const parent = open[r.level - 1];
    if (parent) parent.kids.push(ref); else tops.push(ref);
    if (act) refs.set(act.id, ref); else { const g = { ref, key, kids: [] }; open[r.level] = g; nests.push(g); }
  });
  nests.forEach(g => { if (g.kids.length) add(`IFCRELNESTS(${root(`${g.key}-nest`)},${g.ref},(${g.kids.join(',')}))`); });
  if (tops.length) add(`IFCRELASSIGNSTOCONTROL(${root('schedule-tasks')},(${tops.join(',')}),$,${sched})`);

  const steps = new Map();
  model.elements.forEach(e => { if (!e.isType && !e.sourceModel) { const g = componentIdOf(e); if (g && !steps.has(g)) steps.set(g, e.expressId); } });
  const lost = [];
  schedule.activities.forEach(a => {
    const ref = refs.get(a.id), r = plan.rows.get(a.id);
    const els = a.elements.map(g => { const e = steps.get(g); if (e == null || s.typeOf(e) == null) lost.push(g); return e; }).filter(e => e != null && s.typeOf(e) != null);
    if (els.length) add(`IFCRELASSIGNSTOPROCESS(${root(`elements-${a.id}`)},(${els.map(e => `#${e}`).join(',')}),$,${ref},$)`);
    const prop = (name, value) => add(`IFCPROPERTYSINGLEVALUE(${str(name)},$,IFCLABEL(${encodeStepString(String(value).slice(0, 250))}),$)`);
    const props = [prop('Trade', tradeById(schedule.settings, a.trade).label), prop('DurationSource', r.duration && r.duration.source || 'user')];
    if (r.duration && r.duration.detail) props.push(prop('DurationNote', r.duration.detail));
    if (a.tradeBy) props.push(prop('TradeRule', a.tradeBy));
    add(`IFCRELDEFINESBYPROPERTIES(${root(`props-${a.id}`)},(${ref}),${add(`IFCPROPERTYSET(${root(`pset-${a.id}`, 'BIM2SIM_Activity')},(${props.join(',')}))`)})`);
  });
  if (lost.length) warnings.push(`${plural2(lost.length, 'element')} of the schedule not found in the file.`);
  let links = 0;
  schedule.links.forEach(l => {
    const a = refs.get(l.from), b = refs.get(l.to);
    if (l.status === 'rejected' || !a || !b) return;
    links++;
    const note = `Rule: ${l.rule}; status: ${l.status}`;
    const lag = legacy ? duration(l.lag || 0) : !l.lag ? '$' : add(`IFCLAGTIME($,.PREDICTED.,$,IFCDURATION(${duration(l.lag)}),.WORKTIME.)`);
    add(`IFCRELSEQUENCE(${root(`link-${l.id}`, null, note)},${a},${b},${lag},.${IFC_LINK[l.type]}.${legacy ? '' : ',$'})`);
  });

  // Insert before the ENDSEC of the data section, in bytes, so nothing else changes.
  const tail = findBytes(source, 'ENDSEC');
  if (tail < 0) throw new Error('The IFC file has no end of the data section.');
  const block = new TextEncoder().encode(`${lines.join('\n')}\n`);
  const bytes = new Uint8Array(source.length + block.length);
  bytes.set(source.subarray(0, tail));
  bytes.set(block, tail);
  bytes.set(source.subarray(tail), tail + block.length);
  return { bytes, added: lines.length, tasks: refs.size, links, warnings };
}

/** Position of the last occurrence of an ASCII word. */
function findBytes(bytes, word) {
  for (let i = bytes.length - word.length; i >= 0; i--) { let k = 0; while (k < word.length && bytes[i + k] === word.charCodeAt(k)) k++; if (k === word.length) return i; }
  return -1;
}

/** Read the written copy again and compare tasks, dates, links and elements. Returns a list of differences. */
function checkIfcSchedule(bytes, schedule, plan) {
  const back = readIfcSchedule(stepText(bytes));
  const out = [];
  if (!back) return ['No task could be read back.'];
  const name = `bim2sim|${schedule.name}|`;
  const byKey = new Map(back.tasks.map(t => [t.key, t]));
  schedule.activities.forEach(a => {
    const t = byKey.get(stableGuid(`${name}task-${a.id}`)), r = plan.rows.get(a.id);
    if (!t) { out.push(`${a.name}: not found`); return; }
    if ((t.start || '').slice(0, 10) !== r.start) out.push(`${a.name}: start ${t.start} instead of ${r.start}`);
    if (r.days > 0 && (t.finish || '').slice(0, 10) !== r.finish) out.push(`${a.name}: finish ${t.finish} instead of ${r.finish}`);
    if (t.elements.length !== a.elements.length) out.push(`${a.name}: ${t.elements.length} of ${a.elements.length} elements`);
  });
  const want = schedule.links.filter(l => l.status !== 'rejected').length, mine = new Set(schedule.activities.map(a => stableGuid(`${name}task-${a.id}`)));
  const got = back.links.filter(l => mine.has(l.from)).length;
  if (got !== want) out.push(`${got} of ${want} links`);
  return out;
}

Object.assign(window, { stableGuid, writeIfcSchedule, checkIfcSchedule });
