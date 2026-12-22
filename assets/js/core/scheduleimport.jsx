/**
 * Schedule import: IFC tasks, CSV and Microsoft Project XML (MSPDI) → one common structure.
 *
 *   { source, name, start, finish, calendar, tasks[], links[], warnings[] }
 *   task  { key, code, name, status, milestone, type, start, finish, days, actualStart,
 *           actualFinish, progress, parent, summary, elements[] }      dates 'YYYY-MM-DD[THH:mm:ss]'
 *   link  { from, to, type: FS|SS|FF|SF, lag }                         lag in working days
 *
 * IFC4 and IFC4.3: IfcTask with IfcTaskTime. IFC2x3: IfcTask with IfcScheduleTimeControl, linked by
 * IfcRelAssignsTasks. Elements come from IfcRelAssignsToProcess and IfcRelAssignsToProduct.
 * A day in an ISO 8601 duration counts as one working day unless the task says ELAPSEDTIME.
 *
 * What it cannot do: it does not read resources, costs or constraints, applies calendars per
 * schedule and not per task, and does not repair dates that contradict the links; it reports them.
 * No DOM here except DOMParser for XML, which can be passed in.
 */

const SEQUENCE_TYPE = { START_START: 'SS', START_FINISH: 'SF', FINISH_START: 'FS', FINISH_FINISH: 'FF' };

/** ISO 8601 duration → { days, hours, elapsed parts }, or null. "P1W" is `daysPerWeek` working days. */
function parseIsoDuration(text) {
  const m = /^(-)?P(?:(\d+(?:[.,]\d+)?)Y)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)W)?(?:(\d+(?:[.,]\d+)?)D)?(?:T(?:(\d+(?:[.,]\d+)?)H)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)S)?)?$/i.exec(String(text || '').trim());
  if (!m || !m.slice(2).some(x => x != null)) return null;
  const [years, months, weeks, days, hours, minutes, seconds] = m.slice(2).map(x => (x == null ? 0 : Number(x.replace(',', '.'))));
  return { sign: m[1] ? -1 : 1, years, months, weeks, days, hours: hours + minutes / 60 + seconds / 3600 };
}

/** Working days of an ISO duration. `elapsed`: calendar time, 24 h and 7 days a week. */
function isoToWorkingDays(text, { hoursPerDay = 8, daysPerWeek = 5, elapsed = false } = {}) {
  const d = parseIsoDuration(text);
  if (!d) return null;
  const calendarDays = d.years * 365 + d.months * 30;
  const work = elapsed
    ? (calendarDays + d.weeks * 7 + d.days + d.hours / 24) * (daysPerWeek / 7)
    : calendarDays * (daysPerWeek / 7) + d.weeks * daysPerWeek + d.days + d.hours / hoursPerDay;
  return d.sign * work;
}

const isoDay = (y, m, d) => `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
/** A date or date-time in ISO form, or null for anything that is not a real date. */
function cleanDate(v) {
  const m = /^\s*(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(String(v || ''));
  if (!m) return null;
  const t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (t.getUTCMonth() !== +m[2] - 1) return null;
  return isoDay(+m[1], +m[2], +m[3]) + (m[4] ? `T${m[4]}:${m[5]}:${m[6] || '00'}` : '');
}

// ---------------------------------------------------------------------------
// IFC
// ---------------------------------------------------------------------------
/** Quick test, without parsing: does the file hold any task? */
const hasIfcTasks = (text) => /=\s*IFCTASK\s*\(/i.test(text);

function readIfcSchedule(text, { hoursPerDay = 8 } = {}) {
  if (!hasIfcTasks(text)) return null;
  const s = stepReader(text);
  const legacy = /2X3/.test(s.schema);
  const warnings = [];
  const str = (v) => { const x = stepValue(v); return x == null ? '' : String(x); };
  const args = (id) => (id == null ? null : s.args(id));
  const gid = (id) => { const a = args(id); return a ? a[0] : null; };

  // IFC2x3 dates are entities; IFC4 dates are ISO strings.
  const dateOf = (v) => {
    const id = stepRef(v);
    if (id == null) return cleanDate(stepValue(v));
    const a = args(id);
    const t = s.typeOf(id);
    if (t === 'IFCCALENDARDATE') return isoDay(a[2], a[1], a[0]);
    if (t === 'IFCDATEANDTIME') {
      const day = dateOf(a[0]);
      const c = args(stepRef(a[1]));
      const p2 = (x) => String(Math.floor(x || 0)).padStart(2, '0');
      return day && c ? `${day}T${p2(c[0])}:${p2(c[1])}:${p2(c[2])}` : day;
    }
    return null;
  };

  const controls = [...s.ids('IFCWORKSCHEDULE'), ...s.ids('IFCWORKPLAN')].map(id => {
    const a = s.args(id);
    return { id, kind: s.typeOf(id), name: a[2] || '', code: str(a[5]), start: dateOf(a[11]), finish: dateOf(a[12]) };
  });

  const calendar = readIfcCalendar(s, args);
  if (calendar && calendar.hoursPerDay) hoursPerDay = calendar.hoursPerDay;
  const daysPerWeek = calendar && calendar.workingDays.length ? calendar.workingDays.length : 5;
  const toDays = (v, elapsed) => {
    const x = stepValue(v);
    if (x == null || x === '') return null;
    if (typeof x === 'number') return x / 3600 / hoursPerDay; // IFC2x3 IfcTimeMeasure, seconds
    return isoToWorkingDays(x, { hoursPerDay, daysPerWeek, elapsed });
  };

  const tasks = [];
  const byId = new Map();
  s.ids('IFCTASK').forEach(id => {
    const a = s.args(id);
    const o = legacy ? 0 : 1; // IFC4 inserted LongDescription after the identification
    const trade = str(a[4]) || null;
    const t = {
      key: a[0], stepId: id, code: str(a[5]), name: a[2] || '', status: str(a[6 + o]), milestone: str(a[8 + o]) === 'T',
      type: legacy ? '' : str(a[12]), start: null, finish: null, days: null, actualStart: null, actualFinish: null, progress: null, trade,
      parent: null, summary: false, elements: [],
    };
    const tt = legacy ? null : args(stepRef(a[11]));
    if (tt) {
      const elapsed = str(tt[3]) === 'ELAPSEDTIME';
      Object.assign(t, { days: toDays(tt[4], elapsed), start: dateOf(tt[5]), finish: dateOf(tt[6]), actualStart: dateOf(tt[16]), actualFinish: dateOf(tt[17]) });
      const c = stepValue(tt[19]);
      if (typeof c === 'number') t.progress = Math.max(0, Math.min(100, c <= 1 ? c * 100 : c));
    }
    tasks.push(t);
    byId.set(id, t);
  });

  s.ids('IFCRELASSIGNSTASKS').forEach(id => {
    const a = s.args(id);
    const c = args(stepRef(a[7]));
    if (!c) return;
    stepRefs(a[4]).forEach(tid => {
      const t = byId.get(tid);
      if (t) Object.assign(t, { actualStart: dateOf(c[5]), start: dateOf(c[8]) || dateOf(c[6]), actualFinish: dateOf(c[9]), finish: dateOf(c[12]) || dateOf(c[10]), days: toDays(c[13], false), progress: typeof stepValue(c[22]) === 'number' ? Math.max(0, Math.min(100, stepValue(c[22]) * 100)) : null });
    });
  });

  s.ids('IFCRELNESTS').forEach(id => {
    const a = s.args(id);
    const p = byId.get(stepRef(a[4]));
    if (!p) return;
    stepRefs(a[5]).forEach(k => { const t = byId.get(k); if (t) { t.parent = p.key; p.summary = true; } });
  });

  const assign = (task, ids) => ids.forEach(e => { const g = gid(e); if (task && g && !byId.has(e) && !task.elements.includes(g)) task.elements.push(g); });
  s.ids('IFCRELASSIGNSTOPROCESS').forEach(id => { const a = s.args(id); assign(byId.get(stepRef(a[6])), stepRefs(a[4])); });
  s.ids('IFCRELASSIGNSTOPRODUCT').forEach(id => { const a = s.args(id); stepRefs(a[4]).forEach(t => assign(byId.get(t), [stepRef(a[6])])); });

  const links = [];
  s.ids('IFCRELSEQUENCE').forEach(id => {
    const a = s.args(id);
    const from = byId.get(stepRef(a[4])), to = byId.get(stepRef(a[5]));
    if (!from || !to) return;
    const type = SEQUENCE_TYPE[str(a[7])];
    if (!type && a[7] != null) warnings.push(`Link “${from.name}” → “${to.name}” has the type ${str(a[7])}; it was read as finish-to-start.`);
    let lag = 0;
    const lagLine = args(stepRef(a[6]));
    if (lagLine) {
      const v = stepValue(lagLine[3]);
      if (typeof v === 'number') warnings.push(`Link “${from.name}” → “${to.name}” has a lag given as a ratio; it was ignored.`);
      else lag = isoToWorkingDays(v, { hoursPerDay, daysPerWeek, elapsed: str(lagLine[4]) === 'ELAPSEDTIME' }) || 0;
    } else if (a[6] != null) lag = toDays(a[6], false) || 0;
    links.push({ from: from.key, to: to.key, type: type || 'FS', lag });
  });

  const main = controls.find(c => c.kind === 'IFCWORKSCHEDULE') || controls[0] || {};
  const dated = tasks.filter(t => t.start).map(t => t.start).sort();
  return { source: 'ifc-file', name: main.name || '', start: main.start || dated[0] || null, finish: main.finish || null, controls, calendar, tasks, links, warnings };
}

/** Working weekdays and holidays from the first IfcWorkCalendar (weekly pattern only). */
function readIfcCalendar(s, args) {
  const id = s.ids('IFCWORKCALENDAR')[0];
  if (id == null) {
    // IFC2x3 has no calendar entity; BIM2SIM keeps it in a property set.
    const set = s.ids('IFCPROPERTYSET').map(args).find(p => p[2] === 'BIM2SIM_Calendar');
    if (!set) return null;
    const v = Object.fromEntries(stepRefs(set[4]).map(args).map(p => [p[0], p[2]]));
    const days = String(stepValue(v.WorkingDays) || '').split(',').map(Number).filter(d => d >= 1 && d <= 7);
    return days.length ? { name: '', workingDays: days, holidays: (v.DaysOff || []).map(d => cleanDate(stepValue(d))).filter(Boolean), hoursPerDay: stepValue(v.HoursPerDay) || null, dayStart: stepValue(v.DayStart) } : null;
  }
  const a = s.args(id);
  const days = new Set();
  const holidays = [];
  let hoursPerDay = null, dayStart = null;
  stepRefs(a[6]).forEach(w => {
    const wt = args(w);
    const p = args(stepRef(wt[3]));
    if (p && Array.isArray(p[2])) p[2].forEach(d => days.add(Number(stepValue(d))));
    const clock = (v) => { const m = /^(\d+):(\d+)/.exec(stepValue(v) || ''); return m ? Number(m[1]) + Number(m[2]) / 60 : 0; };
    if (p && p[7]) dayStart = Math.min(...stepRefs(p[7]).map(t => clock(args(t)[0])));
    const sum = p ? stepRefs(p[7]).reduce((n, t) => { const q = args(t); return n + clock(q[1]) - clock(q[0]); }, 0) : 0;
    if (sum > 0 && sum <= 24) hoursPerDay = Math.round(sum * 60) / 60;
  });
  stepRefs(a[7]).forEach(w => {
    const wt = args(w);
    const from = cleanDate(stepValue(wt[4])), to = cleanDate(stepValue(wt[5])) || from;
    if (!from) return;
    for (let t = Date.parse(from.slice(0, 10)); t <= Date.parse(to.slice(0, 10)) && holidays.length < 1000; t += 864e5) holidays.push(new Date(t).toISOString().slice(0, 10));
  });
  return days.size ? { name: a[2] || '', workingDays: [...days].sort((x, y) => x - y), holidays, hoursPerDay, dayStart } : null;
}

// ---------------------------------------------------------------------------
// CSV: activity_id, name, planned_start, planned_finish, actual_start, actual_finish, predecessors,
// element_globalids (and optionally duration_days, progress, trade)
// ---------------------------------------------------------------------------
/** "12FS+2d", "A10", "7SS-1.5" → { code, type, lag }, or null. */
function parsePredecessor(text) {
  const m = /^\s*(.+?)\s*(?:(FS|SS|FF|SF)\s*(?:([+-])\s*(\d+(?:[.,]\d+)?)\s*(d|days?|w|weeks?)?)?)?\s*$/i.exec(String(text || ''));
  if (!m || !m[1]) return null;
  const n = m[4] ? Number(m[4].replace(',', '.')) * (/^w/i.test(m[5] || '') ? 5 : 1) : 0;
  return { code: m[1], type: (m[2] || 'FS').toUpperCase(), lag: m[3] === '-' ? -n : n };
}

const formatPredecessor = (code, type, lag) => `${code}${type === 'FS' && !lag ? '' : type}${lag ? `${lag > 0 ? '+' : ''}${Number(lag.toFixed(2))}d` : ''}`;

function readCsvSchedule(text) {
  const { headers, records } = csvObjects(text);
  const warnings = [], errors = [];
  const need = ['activity_id', 'name'];
  const lacking = need.filter(h => !headers.includes(h));
  if (lacking.length) return { source: 'csv', name: '', tasks: [], links: [], warnings, errors: [`The file has no column ${lacking.join(' and ')}. Expected: activity_id, name, planned_start, planned_finish, actual_start, actual_finish, predecessors, element_globalids.`] };
  const tasks = [];
  const byCode = new Map();
  const preds = [];
  records.forEach(({ line, data }) => {
    const code = data.activity_id;
    if (!code) { errors.push(`Line ${line}: no activity_id.`); return; }
    if (byCode.has(code)) { errors.push(`Line ${line}: activity_id ${code} is used twice; the second row was skipped.`); return; }
    const date = (k) => { const v = data[k]; if (!v) return null; const d = cleanDate(v); if (!d) warnings.push(`Line ${line}: ${k} “${v}” is not a date in the form YYYY-MM-DD.`); return d; };
    const start = date('planned_start'), finish = date('planned_finish');
    if (start && finish && finish < start) warnings.push(`Line ${line}: ${code} finishes before it starts.`);
    const days = data.duration_days ? Number(data.duration_days.replace(',', '.')) : null;
    const progress = data.progress ? Number(data.progress.replace('%', '')) : null;
    const t = {
      key: code, code, name: data.name || code, status: '', milestone: /^(1|true|yes)$/i.test(data.milestone || '') || days === 0, type: '', start, finish,
      days: Number.isFinite(days) ? days : null, actualStart: date('actual_start'), actualFinish: date('actual_finish'),
      progress: Number.isFinite(progress) ? progress : null, trade: data.trade || null, parent: null, summary: false,
      elements: (data.element_globalids || '').split(/[\s;|,]+/).filter(Boolean),
    };
    tasks.push(t);
    byCode.set(code, t);
    if (data.predecessors) preds.push({ line, t, list: data.predecessors.split(/[;,|]+/) });
  });
  const links = [];
  preds.forEach(({ line, t, list }) => list.forEach(p => {
    if (!p.trim()) return;
    // An ID may itself end in FS or SS, so the whole text is tried as an ID first.
    const q = byCode.has(p.trim()) ? { code: p.trim(), type: 'FS', lag: 0 } : parsePredecessor(p);
    if (!q || !byCode.has(q.code)) { warnings.push(`Line ${line}: predecessor “${p.trim()}” of ${t.code} is not in the file.`); return; }
    links.push({ from: q.code, to: t.key, type: q.type, lag: q.lag });
  }));
  const dated = tasks.filter(t => t.start).map(t => t.start).sort();
  return { source: 'csv', name: '', start: dated[0] || null, finish: null, calendar: null, tasks, links, warnings, errors };
}

// ---------------------------------------------------------------------------
// Microsoft Project XML (MSPDI)
// ---------------------------------------------------------------------------
const MSPDI_LINK = ['FF', 'FS', 'SF', 'SS'];

function readMspdi(text, { parser, hoursPerDay } = {}) {
  const doc = (parser || new DOMParser()).parseFromString(text, 'application/xml');
  const all = (node, tag) => [...node.getElementsByTagName(tag)];
  const kid = (node, tag) => { const k = [...node.childNodes].find(c => c.nodeType === 1 && (c.localName || c.nodeName) === tag); return k ? k.textContent.trim() : null; };
  const root = doc.documentElement;
  if (!root || (root.localName || root.nodeName) !== 'Project') throw new Error('This XML file is not a Microsoft Project (MSPDI) schedule.');
  const perDay = hoursPerDay || Number(kid(root, 'MinutesPerDay')) / 60 || 8;
  const warnings = [];
  const tasks = [], links = [], stack = [];
  const byUid = new Map();
  all(root, 'Task').forEach(n => {
    const uid = kid(n, 'UID');
    if (uid == null || uid === '0' || kid(n, 'IsNull') === '1') return;
    const level = Number(kid(n, 'OutlineLevel')) || 1;
    const start = cleanDate(kid(n, 'Start')), finish = cleanDate(kid(n, 'Finish'));
    const ext = all(n, 'ExtendedAttribute').map(e => kid(e, 'Value') || '').join(' ');
    const t = {
      key: `uid-${uid}`, code: kid(n, 'ID') || uid, name: kid(n, 'Name') || '', status: '', milestone: kid(n, 'Milestone') === '1', type: '', start, finish,
      days: isoToWorkingDays(kid(n, 'Duration'), { hoursPerDay: perDay }), actualStart: cleanDate(kid(n, 'ActualStart')), actualFinish: cleanDate(kid(n, 'ActualFinish')),
      progress: kid(n, 'PercentComplete') != null ? Number(kid(n, 'PercentComplete')) : null, parent: null, summary: kid(n, 'Summary') === '1',
      elements: (`${kid(n, 'Notes') || ''} ${ext}`.match(/(?<![\w$])[0-3][0-9A-Za-z_$]{21}(?![\w$])/g) || []),
    };
    stack.length = Math.max(0, level - 1);
    t.parent = stack.filter(Boolean).length ? stack.filter(Boolean).pop() : null;
    stack[level - 1] = t.key;
    tasks.push(t);
    byUid.set(uid, t);
    all(n, 'PredecessorLink').forEach(l => links.push({ uid: kid(l, 'PredecessorUID'), to: t.key, type: MSPDI_LINK[Number(kid(l, 'Type') || 1)] || 'FS', lag: Number(kid(l, 'LinkLag') || 0) / 10 / 60 / perDay }));
  });
  const ok = links.filter(l => { if (byUid.has(l.uid)) return true; warnings.push(`A predecessor with UID ${l.uid} is not in the file.`); return false; });
  return {
    source: 'mspdi', name: kid(root, 'Title') || kid(root, 'Name') || '', start: cleanDate(kid(root, 'StartDate')), finish: cleanDate(kid(root, 'FinishDate')), calendar: null,
    tasks, links: ok.map(({ uid, ...l }) => ({ from: byUid.get(uid).key, ...l })), warnings, errors: [],
  };
}

/** Compare the imported element references with the open model. */
function matchSchedule(imported, model) {
  const known = new Set(model.elements.filter(e => !e.isType && e.globalId).map(e => e.globalId));
  const unmatched = [];
  const leaves = imported.tasks.filter(t => !t.summary);
  const tasks = imported.tasks.map(t => ({ ...t, elements: t.elements.filter(g => { if (known.has(g)) return true; unmatched.push({ task: t.code || t.name, globalId: g }); return false; }) }));
  const linked = new Set(tasks.flatMap(t => t.elements));
  const physical = model.elements.filter(e => isPhysicalElement(e) && e.geometry);
  return {
    ...imported, tasks, unmatched,
    withoutElements: leaves.filter(t => !t.milestone && !tasks.find(x => x.key === t.key).elements.length).map(t => t.code || t.name),
    withoutDates: leaves.filter(t => !t.start && t.days == null).map(t => t.code || t.name),
    unscheduled: physical.filter(e => !linked.has(e.globalId)).map(e => e.globalId),
  };
}

Object.assign(window, {
  parseIsoDuration, isoToWorkingDays, cleanDate, hasIfcTasks, readIfcSchedule, readCsvSchedule, readMspdi, matchSchedule, parsePredecessor, formatPredecessor,
});
