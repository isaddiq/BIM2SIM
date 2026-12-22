/**
 * The schedule as files: JSON (complete, can be opened again), CSV (the columns the importer
 * reads), Microsoft Project XML (MSPDI) and Graphviz DOT.
 *
 * What they cannot carry: CSV has no working calendar. CSV and MSPDI hold dates, links and element GlobalIds, but not the rules
 * and sources behind each value; use JSON for that. Crew links that levelling adds are not
 * written as dependencies, because they are a result and not an input. No DOM here.
 */

const SCHEDULE_FORMAT = 'bim2sim-schedule';
const xmlEsc = (s) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));

/** The complete schedule with its calculated dates (for reading; they are derived again on import). */
function scheduleJson(schedule, plan, { costs = null, source = null } = {}) {
  const calculated = schedule.activities.map(a => {
    const r = plan.rows.get(a.id), c = costs && costs.byId.get(a.id);
    return { id: a.id, code: a.code, start: r.start, finish: r.finish, days: r.days, durationSource: r.duration.source, float: r.slack, critical: r.critical, quantity: r.quantity || null, cost: c && c.value != null ? { value: c.value, currency: costs.currency } : null };
  });
  return JSON.stringify({ format: SCHEDULE_FORMAT, version: SCHEDULE_VERSION, app: { ...APP_INFO }, source, schedule, calculated: { start: plan.start, finish: plan.finish, workingDays: plan.total, criticalPath: plan.critical, activities: calculated } }, null, 2);
}

/**
 * What is needed to repeat or check a schedule: versions, the hash of the model, the calendar, crews, rates and
 * cost inputs with their sources, and counts. files: [{ name, sha256, bytes }].
 */
function scheduleManifest({ project, schedule, plan, costSettings = null, costData = null, costs = null, files = [], created = new Date().toISOString() }) {
  const count = (list, key) => list.reduce((n, x) => { const k = key(x); n[k] = (n[k] || 0) + 1; return n; }, {});
  const s = schedule.settings, modules = project.modules || {};
  return {
    format: 'bim2sim-manifest', version: 1, app: { ...APP_INFO }, created,
    libraries: { 'web-ifc': '0.0.35', three: '0.160.0' },
    models: (project.models || []).map(m => ({ fileName: m.fileName, sha256: m.sha256 })),
    schedule: {
      name: schedule.name, source: schedule.source, start: plan.start, finish: plan.finish, workingDays: plan.total,
      activities: schedule.activities.length, linksByStatus: count(schedule.links, l => l.status), linksByRule: count(schedule.links, l => l.rule),
      durationsBySource: count(schedule.activities.filter(a => !a.milestone), a => plan.rows.get(a.id).duration.source), critical: plan.critical.length,
    },
    inputs: { calendar: schedule.calendar, settings: s, site: modules.site || null, simulation: modules.simulation || null },
    cost: costSettings && costs ? { settings: costSettings, total: costs.total, currency: costs.currency, priced: costs.priced, of: costs.of, caveat: COST_CAVEAT, datasets: costData ? { exchangeRates: costData.fx && costData.fx.date, sources: costData.sources || null } : null } : null,
    assumptions: [...plan.checks, ...schedule.notes].map(n => n.text),
    files,
    repeat: 'Open the model with this hash, use the same settings, and generate again: the same version gives the same activities, links and dates.',
  };
}

/** Read a schedule written by scheduleJson. Elements missing from the open model are reported and left out. */
function readScheduleJson(text, model) {
  let d;
  try { d = JSON.parse(text); } catch { throw new Error('The file is not valid JSON.'); }
  if (!d || d.format !== SCHEDULE_FORMAT || !d.schedule) throw new Error('This JSON file is not a BIM2SIM schedule.');
  if (d.version > SCHEDULE_VERSION) throw new Error(`The schedule has format version ${d.version}; this version of BIM2SIM reads up to ${SCHEDULE_VERSION}.`);
  const s = d.schedule;
  if (!Array.isArray(s.activities) || !Array.isArray(s.links) || !s.calendar || !s.settings) throw new Error('The schedule is incomplete: activities, links, calendar or settings are missing.');
  const known = new Set(model.elements.filter(e => !e.isType).map(componentIdOf).filter(Boolean));
  let gone = 0;
  const activities = s.activities.map(a => ({ ...a, elements: (a.elements || []).filter(g => known.has(g) || (gone++, false)) }));
  const ids = new Set(activities.map(a => a.id));
  const links = s.links.filter(l => ids.has(l.from) && ids.has(l.to));
  const warnings = [];
  if (gone) warnings.push(`${plural2(gone, 'element reference')} of the schedule not found in this model.`);
  if (links.length < s.links.length) warnings.push(`${plural2(s.links.length - links.length, 'link')} without both activities left out.`);
  return { schedule: { ...s, activities, links, removed: s.removed || [], notes: s.notes || [], storeys: s.storeys || [] }, warnings };
}

/** One row per activity; the first columns are the ones readCsvSchedule reads. */
function scheduleCsv(schedule, plan, { costs = null } = {}) {
  const storey = new Map(schedule.storeys.map(s => [s.id, s.name]));
  const head = ['activity_id', 'name', 'planned_start', 'planned_finish', 'actual_start', 'actual_finish', 'predecessors', 'element_globalids', 'duration_days', 'progress', 'trade', 'milestone', 'storey', 'crews', 'duration_source', 'float_days', 'critical', 'quantity', 'quantity_unit', ...(costs ? ['cost', 'currency'] : [])];
  const val = (x) => (x ? x.value : '');
  const lines = schedule.activities.map(a => {
    const r = plan.rows.get(a.id), c = costs && costs.byId.get(a.id);
    return [a.code, a.name, r.start, r.finish, val(a.actualStart), val(a.actualFinish), predecessorText(schedule, a.id).replace(/, /g, ';'), a.elements.join(';'), r.days, val(a.progress), tradeById(schedule.settings, a.trade).label, a.milestone ? 'yes' : '', storey.get(a.storeyId) || '', a.crews, r.duration.source, r.slack == null ? '' : +r.slack.toFixed(2), r.critical ? 'yes' : '', r.quantity ? +r.quantity.value.toFixed(3) : '', r.quantity ? r.quantity.unit : '', ...(costs ? [c && c.value != null ? c.value.toFixed(2) : '', costs.currency] : [])].map(csvCellPlain).join(',');
  });
  return [head.join(','), ...lines].join('\r\n');
}

const MSPDI_TYPE = { FF: 0, FS: 1, SF: 2, SS: 3 };

/** Groups of the work breakdown: imported WBS names, or storey then trade. */
function wbsPath(schedule, a) {
  if (a.wbs && a.wbs.length) return a.wbs;
  const trade = tradeById(schedule.settings, a.trade).label;
  if (a.trade === SITE_TRADE.id) return [trade];
  const s = schedule.storeys.find(x => x.id === a.storeyId);
  return [s ? s.name : 'Not in a storey', trade];
}

/** Rows of the work breakdown in display order: groups with their level, and the activities under them. */
function wbsRows(schedule, plan) {
  const order = new Map();
  schedule.storeys.forEach((s, i) => { if (!order.has(s.name)) order.set(s.name, i); });
  const tradeAt = new Map(schedule.settings.trades.map((t, i) => [t.label, i]));
  const root = { children: new Map(), acts: [], key: '' };
  schedule.activities.forEach(a => {
    let n = root;
    wbsPath(schedule, a).forEach((label, d) => {
      if (!n.children.has(label)) n.children.set(label, { label, key: `${n.key}/${label}`, level: d, children: new Map(), acts: [], own: !!(a.wbs && a.wbs.length) });
      n = n.children.get(label);
    });
    n.acts.push(a);
  });
  const rows = [];
  const rank = (g) => (g.own ? 0 : g.level === 0 ? (g.label === SITE_TRADE.label ? -1 : order.get(g.label) ?? 998) : tradeAt.get(g.label) ?? 99);
  const visit = (n) => {
    const acts = [...n.acts].map((a, i) => [a, i]).sort((x, y) => (plan.rows.get(x[0].id).es ?? 0) - (plan.rows.get(y[0].id).es ?? 0) || x[1] - y[1]).map(x => x[0]);
    const mine = acts.map(a => ({ kind: 'activity', key: a.id, level: n === root ? 0 : n.level + 1, act: a, row: plan.rows.get(a.id) }));
    const groups = [...n.children.values()].map((g, i) => [g, i]).sort((x, y) => rank(x[0]) - rank(y[0]) || x[1] - y[1]).map(x => x[0]);
    const inside = [...mine];
    rows.push(...mine);
    groups.forEach(g => {
      const head = { kind: 'group', key: g.key, level: g.level, label: g.label };
      rows.push(head);
      const below = visit(g);
      const r = below.map(x => x.row).filter(x => x.es != null);
      Object.assign(head, { count: below.length, es: r.length ? Math.min(...r.map(x => x.es)) : null, ef: r.length ? Math.max(...r.map(x => x.ef)) : null, critical: r.some(x => x.critical), ids: below.map(x => x.act.id) });
      inside.push(...below);
    });
    return inside;
  };
  visit(root);
  return rows;
}

function scheduleMspdi(schedule, plan, { title = 'Schedule' } = {}) {
  const cal = plan.cal, hours = cal.hours;
  const dur = (days) => `PT${Math.floor(days * hours + 1e-9)}H${Math.round(((days * hours) % 1) * 60)}M0S`;
  const time = (h) => { const m = Math.round(h * 60); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`; };
  const c = schedule.calendar, open = time(c.dayStart), close = time(Math.min(23.98, c.dayStart + hours));
  const rows = wbsRows(schedule, plan);
  const uid = new Map(rows.filter(r => r.kind === 'activity').map((r) => [r.act.id, rows.indexOf(r) + 1]));
  const weekdays = [7, 1, 2, 3, 4, 5, 6].map((iso, i) => (c.workingDays.includes(iso)
    ? `<WeekDay><DayType>${i + 1}</DayType><DayWorking>1</DayWorking><WorkingTimes><WorkingTime><FromTime>${open}</FromTime><ToTime>${close}</ToTime></WorkingTime></WorkingTimes></WeekDay>`
    : `<WeekDay><DayType>${i + 1}</DayType><DayWorking>0</DayWorking></WeekDay>`)).join('') + c.holidays.map(h => `<WeekDay><DayType>0</DayType><DayWorking>0</DayWorking><TimePeriod><FromDate>${h}T00:00:00</FromDate><ToDate>${h}T23:59:00</ToDate></TimePeriod></WeekDay>`).join('');
  const nums = [];
  const tasks = rows.map((r, i) => {
    nums.length = r.level + 1;
    nums[r.level] = (nums[r.level] || 0) + 1;
    const wbs = Array.from({ length: r.level + 1 }, (_, k) => nums[k] || 1).join('.');
    const head = `<UID>${i + 1}</UID><ID>${i + 1}</ID>`;
    if (r.kind === 'group') return `<Task>${head}<Name>${xmlEsc(r.label)}</Name><OutlineNumber>${wbs}</OutlineNumber><OutlineLevel>${r.level + 1}</OutlineLevel>${r.es != null ? `<Start>${cal.startTime(r.es)}</Start><Finish>${cal.finishTime(r.ef)}</Finish><Duration>${dur(r.ef - r.es)}</Duration>` : ''}<Summary>1</Summary></Task>`;
    const a = r.act, x = r.row;
    const at = a.milestone || !(x.days > 0);
    const links = schedule.links.filter(l => l.to === a.id && l.status !== 'rejected').map(l => `<PredecessorLink><PredecessorUID>${uid.get(l.from)}</PredecessorUID><Type>${MSPDI_TYPE[l.type]}</Type><CrossProject>0</CrossProject><LinkLag>${Math.round((l.lag || 0) * hours * 600)}</LinkLag><LagFormat>7</LagFormat></PredecessorLink>`).join('');
    const actual = (a.actualStart ? `<ActualStart>${a.actualStart.value}T${open}</ActualStart>` : '') + (a.actualFinish ? `<ActualFinish>${a.actualFinish.value}T${close}</ActualFinish>` : '');
    // The plan already respects links and crews, so its start is written as "start no earlier than".
    return `<Task>${head}<Name>${xmlEsc(a.name)}</Name><OutlineNumber>${wbs}</OutlineNumber><OutlineLevel>${r.level + 1}</OutlineLevel><Start>${cal.startTime(x.es)}</Start><Finish>${at ? cal.startTime(x.es) : cal.finishTime(x.ef)}</Finish><Duration>${dur(x.days)}</Duration><DurationFormat>7</DurationFormat><Milestone>${a.milestone ? 1 : 0}</Milestone><Summary>0</Summary><Critical>${x.critical ? 1 : 0}</Critical><PercentComplete>${a.progress ? Math.round(a.progress.value) : a.actualFinish ? 100 : 0}</PercentComplete>${actual}<ConstraintType>4</ConstraintType><ConstraintDate>${cal.startTime(x.es)}</ConstraintDate>${a.elements.length ? `<Notes>${xmlEsc(`IFC elements (GlobalId): ${a.elements.join(' ')}`)}</Notes>` : ''}${links}</Task>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Project xmlns="http://schemas.microsoft.com/project"><SaveVersion>14</SaveVersion><Name>${xmlEsc(title)}</Name><Title>${xmlEsc(title)}</Title><ScheduleFromStart>1</ScheduleFromStart><StartDate>${cal.startTime(0)}</StartDate><FinishDate>${cal.finishTime(plan.total)}</FinishDate><DefaultStartTime>${open}</DefaultStartTime><DefaultFinishTime>${close}</DefaultFinishTime><MinutesPerDay>${Math.round(hours * 60)}</MinutesPerDay><MinutesPerWeek>${Math.round(hours * 60 * c.workingDays.length)}</MinutesPerWeek><CalendarUID>1</CalendarUID><Calendars><Calendar><UID>1</UID><Name>Project calendar</Name><IsBaseCalendar>1</IsBaseCalendar><WeekDays>${weekdays}</WeekDays></Calendar></Calendars><Tasks>
${tasks}
</Tasks></Project>`;
}

/** Graphviz graph of the activities and their links; critical activities have a double outline. */
function scheduleDot(schedule, plan) {
  const q = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  const nodes = schedule.activities.map(a => { const r = plan.rows.get(a.id); return `  ${q(a.id)} [label=${q(`${a.code} ${a.name}\n${r.start} · ${r.days} d`)}, color=${q(tradeById(schedule.settings, a.trade).color)}${r.critical ? ', peripheries=2' : ''}${a.milestone ? ', shape=diamond' : ''}];`; });
  const edges = schedule.links.filter(l => l.status !== 'rejected').map(l => `  ${q(l.from)} -> ${q(l.to)} [label=${q(`${l.type}${l.lag ? ` ${l.lag > 0 ? '+' : ''}${l.lag}d` : ''}`)}, style=${l.status === 'auto' ? 'dashed' : 'solid'}, tooltip=${q(`${RULE_BY_ID[l.rule].label} (${l.status})`)}];`);
  return `digraph schedule {\n  rankdir=LR;\n  node [shape=box, fontname="sans-serif"];\n${nodes.join('\n')}\n${edges.join('\n')}\n}\n`;
}

Object.assign(window, { scheduleManifest, SCHEDULE_FORMAT, xmlEsc, scheduleJson, readScheduleJson, scheduleCsv, scheduleMspdi, scheduleDot, wbsPath, wbsRows });
