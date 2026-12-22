/**
 * The schedule of a project: generate it, calculate it, edit it, and merge a new generation with
 * your edits.
 *
 * A stored schedule is plain JSON: { version, source, name, calendar, settings, storeys, activities,
 * links, removed, notes }. Dates, floats and the critical path are never stored; computePlan
 * derives them. Every function returns a new schedule and leaves its argument unchanged.
 *
 * Provenance: activity.src[field] and link.source say where a value comes from. 'user' values
 * stay as they are when the rest is generated again.
 *
 * What it cannot do: it does not optimise the plan and does not check that it can be built.
 * No DOM or Three.js here; the same model and settings always give the same schedule.
 */

const SCHEDULE_VERSION = 1;

function emptySchedule(model, start) {
  return { version: SCHEDULE_VERSION, source: 'generated', name: 'Construction schedule', calendar: defaultCalendar(nextMonday(start || localToday())), settings: defaultPlanSettings(), storeys: storeyOrder(model).map(({ id, name, elevation }) => ({ id, name, elevation })), activities: [], links: [], removed: [], notes: [] };
}

/** Generate activities and links with the settings and calendar of `base` (or the defaults). */
function generateSchedule(model, { base = null, start = null } = {}) {
  const from = base || emptySchedule(model, start);
  const built = buildActivities(model, from.settings);
  const seq = sequenceActivities(model, built, from.settings);
  const crane = craneActivities(built, seq.links, from.settings);
  return { ...from, source: 'generated', storeys: built.storeys, activities: [...built.activities, ...crane.activities], links: [...seq.links, ...crane.links], removed: [], notes: [...built.notes, ...seq.notes] };
}

/** A schedule from imported tasks (see core/scheduleimport.jsx, after matchSchedule). */
function scheduleFromImport(imported, model, { base = null, start = null } = {}) {
  const from = base || emptySchedule(model, start);
  const src = imported.source;
  const begin = imported.start || start;
  const calendar = {
    ...from.calendar,
    ...(imported.calendar ? { workingDays: imported.calendar.workingDays, holidays: imported.calendar.holidays, ...(imported.calendar.hoursPerDay ? { hoursPerDay: imported.calendar.hoursPerDay } : {}), ...(imported.calendar.dayStart != null ? { dayStart: imported.calendar.dayStart } : {}), source: src } : {}),
    ...(begin ? { start: begin.slice(0, 10), startSource: src } : {}),
  };
  const cal = workCalendar(calendar);
  // A start in the middle of a day keeps its place in the day.
  const partOf = (time) => { const m = /T(\d\d):(\d\d)/.exec(time); const p = m ? (Number(m[1]) + Number(m[2]) / 60 - calendar.dayStart) / cal.hours : 0; return p > 1e-3 && p < 1 && cal.isWorking(time.slice(0, 10)) ? { part: Number(p.toFixed(4)) } : {}; };
  const byKey = new Map(imported.tasks.map(t => [t.key, t]));
  const elements = new Map(model.elements.filter(e => e.globalId).map(e => [e.globalId, e]));
  const notes = imported.warnings.map(text => ({ level: 'warn', id: 'import', text }));
  const majority = (list) => { const n = new Map(); list.forEach(x => n.set(x, (n.get(x) || 0) + 1)); return [...n].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).map(x => x[0])[0] ?? null; };
  const taken = new Map();
  const shared = [];
  const leaves = imported.tasks.filter(t => !t.summary);
  const activities = leaves.map((t, i) => {
    const mine = t.elements.filter(g => { if (taken.has(g)) { shared.push(g); return false; } taken.set(g, t.key); return true; });
    const els = mine.map(g => elements.get(g)).filter(Boolean);
    const wbs = [];
    for (let p = byKey.get(t.parent); p; p = byKey.get(p.parent)) wbs.unshift(p.name || p.code);
    let days = t.days;
    if (days == null && t.start && t.finish) days = Math.max(0, cal.endOffsetOf(t.finish) - cal.offsetOf(t.start));
    const trade = t.trade && [...from.settings.trades, SITE_TRADE, UNASSIGNED].find(x => x.label.toLowerCase() === t.trade.toLowerCase() || x.id === t.trade.toLowerCase());
    const has = (v) => (v != null ? { value: v, source: src } : null);
    return {
      id: t.key, code: t.code || String(i + 1), name: t.name || t.code || `Task ${i + 1}`,
      storeyId: majority(els.filter(e => e.storey).map(e => e.storey.globalId || `#${e.storey.expressId}`)), zoneId: null,
      trade: trade ? trade.id : els.length ? majority(els.map(e => classifyTrade(e, from.settings).trade)) : UNASSIGNED.id,
      ifcClass: majority(els.map(e => baseClass(e.ifcClass))), elements: [...mine].sort(), wbs, crews: 1, milestone: !!t.milestone,
      duration: t.milestone ? null : has(days), notBefore: t.start ? { value: t.start.slice(0, 10), ...partOf(t.start), source: src } : null,
      actualStart: t.actualStart ? { value: t.actualStart.slice(0, 10), source: src } : null, actualFinish: t.actualFinish ? { value: t.actualFinish.slice(0, 10), source: src } : null,
      progress: has(t.progress), src: { name: src, elements: src, trade: trade ? src : 'rule', milestone: src }, tradeBy: trade ? 'the imported file' : 'most of its elements',
    };
  });
  const ids = new Set(activities.map(a => a.id));
  const links = [];
  const seen = new Set();
  let onSummary = 0;
  imported.links.forEach(l => {
    if (!ids.has(l.from) || !ids.has(l.to)) { onSummary++; return; }
    const id = `${l.from}>${l.to}:${l.type}`;
    if (l.from === l.to || seen.has(id)) return;
    seen.add(id);
    links.push({ id, from: l.from, to: l.to, type: l.type, lag: l.lag || 0, rule: 'file', status: 'confirmed', source: src, count: 0, pairs: [], also: [], why: null });
  });
  if (shared.length) notes.push({ level: 'warn', id: 'shared', text: `${plural2(shared.length, 'element')} assigned to more than one task: kept in the first task only.` });
  if (onSummary) notes.push({ level: 'warn', id: 'summary', text: `${plural2(onSummary, 'link')} to or from a summary task left out: only activities can be linked.` });
  if (imported.unmatched && imported.unmatched.length) notes.push({ level: 'warn', id: 'unmatched', text: `${plural2(imported.unmatched.length, 'GlobalId')} in the schedule not found in this model.` });
  if (imported.unscheduled && imported.unscheduled.length) notes.push({ level: 'warn', id: 'unscheduled', text: `${plural2(imported.unscheduled.length, 'element')} of the model in no activity. The simulation shows them at the very end.` });
  if (imported.withoutElements && imported.withoutElements.length) notes.push({ level: 'info', id: 'noelements', text: `${plural2(imported.withoutElements.length, 'activity', 'activities')} without elements.` });
  return { ...from, source: src, name: imported.name || from.name, calendar, settings: { ...from.settings, level: false }, activities, links, removed: [], notes };
}

/** Quantities, durations, critical path, levelling and dates of a schedule. */
function computePlan(schedule, takeoff) {
  const { activities, settings } = schedule;
  const cal = workCalendar(schedule.calendar);
  const rows = new Map();
  const durations = {};
  const notBefore = new Map();
  activities.forEach((a, i) => {
    const d = activityDuration(a, takeoff, settings);
    durations[a.id] = d.days;
    if (a.notBefore) notBefore.set(a.id, cal.offsetOf(a.notBefore.value) + (a.notBefore.part || 0));
    rows.set(a.id, { id: a.id, index: i, days: d.days, duration: d, quantity: d.quantity || (takeoff ? activityQuantity(a, takeoff) : null), es: null, ef: null, slack: null, critical: false, start: null, finish: null });
  });
  const ids = activities.map(a => a.id);
  const tradeRank = (t) => { const i = settings.trades.findIndex(x => x.id === t); return i < 0 ? 99 : i; };
  let plan, level = null;
  if (settings.level) {
    const capacity = Object.fromEntries(settings.trades.map(t => [t.id, t.crews]));
    capacity[UNASSIGNED.id] = 1;
    capacity[SITE_TRADE.id] = 1;
    const rank = new Map([...activities].map((a, i) => [a, i]).sort((x, y) => tradeRank(x[0].trade) - tradeRank(y[0].trade) || (CLASS_RANK[x[0].ifcClass] ?? 999) - (CLASS_RANK[y[0].ifcClass] ?? 999) || x[1] - y[1]).map(([a], r) => [a.id, r]));
    level = levelPlan(activities.map(a => ({ id: a.id, trade: a.trade, crews: a.crews, days: durations[a.id], rank: rank.get(a.id) })), schedule.links, capacity, notBefore);
    plan = level.plan;
  } else plan = analysePlan(ids, schedule.links, durations, { notBefore });
  const cpm = plan.cpm;
  if (cpm) {
    activities.forEach(a => {
      const r = rows.get(a.id);
      const by = cpm.drivenBy.get(a.id);
      Object.assign(r, { es: cpm.es.get(a.id), ef: cpm.ef.get(a.id), slack: cpm.slack.get(a.id), critical: cpm.critical.has(a.id), drivenBy: by || null });
      r.start = cal.startDate(r.es);
      r.finish = r.days > 0 ? cal.finishDate(r.ef) : r.start;
      r.heldBack = notBefore.has(a.id) && r.es > notBefore.get(a.id) + 1e-6;
    });
  }
  const review = schedule.links.filter(l => l.status === 'auto').length;
  const total = cpm ? cpm.total : null;
  return {
    rows, cal, plan, total, cycles: plan.cycles, review,
    start: activities.length ? cal.startDate(0) : null, finish: cpm && activities.length ? cal.finishDate(Math.max(total, 1e-3)) : null,
    critical: cpm ? [...cpm.critical] : [], stages: plan.stages,
    level: level && level.total != null ? { base: level.base.cpm.total, total: level.total, causes: level.causes, links: level.links } : null,
    checks: planChecks(schedule, rows, takeoff),
  };
}

/** Assumptions and warnings of the current schedule, for the summary, the panels and the report. */
function planChecks(schedule, rows, takeoff) {
  const out = [];
  const acts = schedule.activities.filter(a => !a.milestone);
  const by = (f) => acts.filter(f);
  const example = by(a => { const d = rows.get(a.id).duration; return d.source === 'rule' && d.rateSource === 'auto-default'; });
  const fallback = by(a => rows.get(a.id).duration.source === 'auto-default');
  const partial = by(a => rows.get(a.id).duration.warn);
  const crews = schedule.settings.trades.filter(t => t.source !== 'user');
  const held = by(a => rows.get(a.id).heldBack && a.notBefore.source !== 'user');
  if (example.length) out.push({ level: 'warn', id: 'example-rates', text: `${plural2(example.length, 'duration')} calculated with example production rates. ${RATE_NOTE}.`, ids: example.map(a => a.id) });
  if (fallback.length) out.push({ level: 'warn', id: 'default-duration', text: `${plural2(fallback.length, 'activity', 'activities')} with the default duration of ${schedule.settings.defaultDuration} days, because there is no rate or quantity.`, ids: fallback.map(a => a.id) });
  if (partial.length) out.push({ level: 'warn', id: 'partial', text: `${plural2(partial.length, 'duration')} covering only part of the elements, because some have no measured quantity.`, ids: partial.map(a => a.id) });
  if (schedule.settings.level && crews.length) out.push({ level: 'info', id: 'crews', text: `Crews per trade are defaults: ${crews.map(t => `${t.label} ${t.crews}`).join(', ')}.`, ids: [] });
  if (schedule.calendar.startSource === 'auto-default') out.push({ level: 'info', id: 'start', text: `The start on ${schedule.calendar.start} is a default (the next Monday).`, ids: [] });
  if (schedule.calendar.source === 'auto-default') out.push({ level: 'info', id: 'calendar', text: 'Monday to Friday, 8 hours a day, without public holidays, is a default.', ids: [] });
  if (held.length) out.push({ level: 'warn', id: 'held', text: `${plural2(held.length, 'activity', 'activities')} later than in the imported file, because the links or crews do not allow the date.`, ids: held.map(a => a.id) });
  if (takeoff && takeoff.flagged.length) out.push({ level: 'warn', id: 'takeoff', text: `${plural2(takeoff.flagged.length, 'element')} whose IFC quantity and geometry differ by more than the tolerance.`, ids: [] });
  return out;
}

// ---------------------------------------------------------------------------
// Editing. Each function takes a schedule and returns a changed copy.
// ---------------------------------------------------------------------------
const mapActivity = (s, id, f) => ({ ...s, activities: s.activities.map(a => (a.id === id ? f(a) : a)) });

/** Set one field. Values with their own source (duration, dates, progress) are stored as { value, source }. */
function setActivityField(s, id, field, value) {
  return mapActivity(s, id, a => {
    const src = { ...a.src, [field]: 'user' };
    if (['duration', 'notBefore', 'actualStart', 'actualFinish', 'progress'].includes(field)) return { ...a, [field]: value == null || value === '' ? null : { value, source: 'user' }, src };
    return { ...a, [field]: value, src };
  });
}

const nextCode = (s) => String(s.activities.reduce((m, a) => (/^\d+$/.test(a.code) ? Math.max(m, Number(a.code)) : m), 0) + 1);
function freshId(s, stem) {
  const used = new Set([...s.activities.map(a => a.id), ...s.removed]);
  let n = 1;
  while (used.has(`${stem}-${n}`)) n++;
  return `${stem}-${n}`;
}
const blankActivity = (s, over) => ({
  id: freshId(s, 'user'), code: nextCode(s), name: 'New activity', storeyId: null, zoneId: null, trade: UNASSIGNED.id, ifcClass: null, elements: [], crews: 1, milestone: false,
  duration: null, notBefore: null, actualStart: null, actualFinish: null, progress: null, src: { name: 'user', elements: 'user', trade: 'user' }, tradeBy: 'you', ...over,
});

function addActivity(s, over = {}) {
  const a = blankActivity(s, over);
  return { schedule: { ...s, activities: [...s.activities, a] }, id: a.id };
}

function removeActivities(s, ids) {
  const set = new Set(ids);
  return { ...s, activities: s.activities.filter(a => !set.has(a.id)), links: s.links.filter(l => !set.has(l.from) && !set.has(l.to)), removed: [...new Set([...s.removed, ...ids])] };
}

/** Put elements into one activity and take them out of every other. */
function assignElements(s, id, gids) {
  const set = new Set(gids);
  return {
    ...s, activities: s.activities.map(a => {
      if (a.id === id) return { ...a, elements: [...new Set([...a.elements, ...gids])].sort(), src: { ...a.src, elements: 'user' } };
      if (!a.elements.some(g => set.has(g))) return a;
      return { ...a, elements: a.elements.filter(g => !set.has(g)), src: { ...a.src, elements: 'user' } };
    }),
  };
}
const unassignElements = (s, id, gids) => { const set = new Set(gids); return mapActivity(s, id, a => ({ ...a, elements: a.elements.filter(g => !set.has(g)), src: { ...a.src, elements: 'user' } })); };

/** Merge activities into the first one; links to the others move to it. */
function mergeActivities(s, ids) {
  const [keep, ...rest] = ids;
  const gone = new Set(rest);
  const all = s.activities.filter(a => ids.includes(a.id));
  const to = (id) => (gone.has(id) ? keep : id);
  const seen = new Set();
  const links = [];
  s.links.forEach(l => {
    const from = to(l.from), dest = to(l.to);
    if (from === dest) return;
    const moved = from !== l.from || dest !== l.to;
    const id = moved ? `${from}>${dest}:${l.type}` : l.id;
    const k = `${from}>${dest}:${l.type}`;
    if (seen.has(k)) return;
    seen.add(k);
    links.push(moved ? { ...l, id, from, to: dest } : l);
  });
  const merged = mapActivity({ ...s, links, removed: [...new Set([...s.removed, ...rest])] }, keep, a => ({ ...a, elements: [...new Set(all.flatMap(x => x.elements))].sort(), src: { ...a.src, elements: 'user' } }));
  return { ...merged, activities: merged.activities.filter(a => !gone.has(a.id)) };
}

/** Move some elements into a new activity that keeps the trade, the dates and copies of the links. */
function splitActivity(s, id, gids, name) {
  const a = s.activities.find(x => x.id === id);
  const set = new Set(gids);
  const part = a.elements.filter(g => set.has(g));
  if (!part.length || part.length === a.elements.length) return null;
  const b = blankActivity(s, { name: name || `${a.name} (part 2)`, storeyId: a.storeyId, zoneId: a.zoneId, trade: a.trade, ifcClass: a.ifcClass, elements: part, crews: a.crews, wbs: a.wbs, notBefore: a.notBefore, src: { name: 'user', elements: 'user', trade: a.src.trade }, tradeBy: a.tradeBy });
  const copies = s.links.filter(l => l.from === id || l.to === id).map(l => { const from = l.from === id ? b.id : l.from, to = l.to === id ? b.id : l.to; return { ...l, id: `${from}>${to}:${l.type}`, from, to }; });
  const i = s.activities.indexOf(a);
  const activities = [...s.activities];
  activities[i] = { ...a, elements: a.elements.filter(g => !set.has(g)), src: { ...a.src, elements: 'user' } };
  activities.splice(i + 1, 0, b);
  return { schedule: { ...s, activities, links: [...s.links, ...copies] }, id: b.id };
}

/** The loop a link from → to would close, as activity ids, or null. */
const loopOf = (s, from, to) => (from === to ? [from] : findPath(s.links, to, from));

function addLink(s, from, to, type = 'FS', lag = 0) {
  const loop = loopOf(s, from, to);
  if (loop) return { error: 'loop', loop };
  const same = s.links.find(l => l.from === from && l.to === to && l.type === type);
  const fresh = { id: `${from}>${to}:${type}`, from, to, type, lag, rule: 'manual', status: 'confirmed', source: 'user', count: 0, pairs: [], also: [], why: null };
  if (same) return { schedule: { ...s, links: s.links.map(l => (l === same ? { ...l, lag, status: 'confirmed', source: 'user', reason: null } : l)) }, id: same.id };
  return { schedule: { ...s, links: [...s.links, fresh] }, id: fresh.id };
}
/** Change type, lag or status of a link. Confirming one that would close a loop is refused. */
function updateLink(s, id, patch) {
  const link = s.links.find(l => l.id === id);
  if (link.status === 'rejected' && patch.status && patch.status !== 'rejected') { const loop = loopOf(s, link.from, link.to); if (loop) return { error: 'loop', loop }; }
  const edited = 'type' in patch || 'lag' in patch;
  return { schedule: { ...s, links: s.links.map(l => (l.id === id ? { ...l, ...(edited ? { status: 'confirmed', source: 'user' } : {}), ...patch, reason: null } : l)) } };
}
/** Delete: a link you added disappears, an automatic one is kept as rejected so it does not come back. */
function removeLink(s, id) {
  const link = s.links.find(l => l.id === id);
  if (!link) return s;
  return { ...s, links: link.rule === 'manual' ? s.links.filter(l => l.id !== id) : s.links.map(l => (l.id === id ? { ...l, status: 'rejected', source: 'user', reason: 'Removed by you' } : l)) };
}
/** Confirm or reject many links. Returns { schedule, refused } with the links that would close a loop. */
function setLinksStatus(s, ids, status) {
  const set = new Set(ids);
  let links = s.links;
  const refused = [];
  if (status !== 'rejected') s.links.filter(l => set.has(l.id) && l.status === 'rejected').forEach(l => { if (findPath(links, l.to, l.from)) { refused.push(l.id); set.delete(l.id); } else links = links.map(x => (x.id === l.id ? { ...x, status } : x)); });
  return { schedule: { ...s, links: links.map(l => (set.has(l.id) ? { ...l, status, reviewed: true, reason: status === 'rejected' ? 'Rejected by you' : null } : l)) }, refused };
}

/** Replace the predecessors of an activity by a text such as "12FS+2d, 14SS". Returns { schedule } or { error }. */
function setPredecessors(s, id, text) {
  const byCode = new Map(s.activities.map(a => [a.code, a]));
  const want = [];
  for (const part of String(text).split(/[;,]+/).map(x => x.trim()).filter(Boolean)) {
    const p = byCode.has(part) ? { code: part, type: 'FS', lag: 0 } : parsePredecessor(part);
    if (!p || !byCode.has(p.code)) return { error: 'unknown', text: part };
    want.push({ from: byCode.get(p.code).id, type: p.type, lag: p.lag });
  }
  let next = s;
  s.links.filter(l => l.to === id && l.status !== 'rejected' && !want.some(w => w.from === l.from && w.type === l.type)).forEach(l => { next = removeLink(next, l.id); });
  for (const w of want) {
    const have = next.links.find(l => l.to === id && l.from === w.from && l.type === w.type && l.status !== 'rejected');
    if (have) { if (Math.abs((have.lag || 0) - w.lag) > 1e-9) next = updateLink(next, have.id, { lag: w.lag }).schedule; continue; }
    const r = addLink(next, w.from, id, w.type, w.lag);
    if (r.error) return r;
    next = r.schedule;
  }
  return { schedule: next };
}
function predecessorText(s, id) {
  const byId = new Map(s.activities.map(a => [a.id, a]));
  return s.links.filter(l => l.to === id && l.status !== 'rejected' && byId.has(l.from)).map(l => formatPredecessor(byId.get(l.from).code, l.type, l.lag || 0)).join(', ');
}

// ---------------------------------------------------------------------------
// Generate again, keeping what was edited
// ---------------------------------------------------------------------------
const USER_FIELDS = ['name', 'trade', 'crews', 'milestone', 'duration', 'notBefore', 'actualStart', 'actualFinish', 'progress'];
const isUserValue = (a, f) => a.src[f] === 'user' || (a[f] && a[f].source === 'user');

function regenerateSchedule(model, previous) {
  const fresh = generateSchedule(model, { base: previous });
  const was = new Map(previous.activities.map(a => [a.id, a]));
  // Activities whose elements you changed, and those you added, keep exactly their elements.
  const kept = previous.activities.filter(a => a.src.elements === 'user');
  const owned = new Set(kept.flatMap(a => a.elements));
  const removed = new Set(previous.removed);
  let code = Number(nextCode(previous));
  const activities = fresh.activities.filter(a => !removed.has(a.id) || was.has(a.id)).map(a => {
    const old = was.get(a.id);
    if (!old) return { ...a, code: String(code++), elements: a.elements.filter(g => !owned.has(g)) };
    const out = { ...a, code: old.code, src: { ...a.src }, elements: old.src.elements === 'user' ? old.elements : a.elements.filter(g => !owned.has(g)) };
    if (old.src.elements === 'user') out.src.elements = 'user';
    USER_FIELDS.forEach(f => { if (isUserValue(old, f)) { out[f] = old[f]; if (old.src[f]) out.src[f] = old.src[f]; } });
    return out;
  }).filter(a => a.elements.length || was.has(a.id) || a.trade === SITE_TRADE.id);
  const have = new Set(activities.map(a => a.id));
  kept.filter(a => !have.has(a.id)).forEach(a => { activities.push(a); have.add(a.id); });
  // Links: yours and reviewed ones stay; new automatic ones are added for pairs without a link.
  const mine = previous.links.filter(l => (l.source === 'user' || l.rule === 'manual' || l.reviewed || l.status === 'confirmed') && have.has(l.from) && have.has(l.to));
  const pairs = new Set(mine.map(l => `${l.from}>${l.to}`));
  let links = [...mine];
  fresh.links.filter(l => have.has(l.from) && have.has(l.to) && !pairs.has(`${l.from}>${l.to}`)).forEach(l => links.push(l));
  const notes = [...fresh.notes];
  const name = new Map(activities.map(a => [a.id, a.name]));
  const ids = [...have];
  for (;;) {
    const { cycles } = analysePlan(ids, links);
    if (!cycles.length) break;
    const drop = cycles.map(c => { const set = new Set(c); return links.filter(l => l.status === 'auto' && set.has(l.from) && set.has(l.to)).sort((a, b) => RULE_BY_ID[a.rule].weight - RULE_BY_ID[b.rule].weight || a.count - b.count || a.id.localeCompare(b.id))[0]; }).filter(Boolean);
    if (!drop.length) break;
    links = links.map(l => (drop.includes(l) ? { ...l, status: 'rejected', reason: 'Dropped automatically: it closed a loop with your links.' } : l));
    drop.forEach(l => notes.push({ level: 'warn', id: 'cycle', text: `Loop broken by dropping “${name.get(l.from)} → ${name.get(l.to)}”.` }));
  }
  return { ...fresh, activities, links, removed: previous.removed.filter(id => !have.has(id)), notes };
}

/** What changes between two calculated schedules, for the dialog before regenerating. */
function diffSchedules(a, planA, b, planB) {
  const A = new Map(a.activities.map(x => [x.id, x])), B = new Map(b.activities.map(x => [x.id, x]));
  const active = (s) => new Set(s.links.filter(l => l.status !== 'rejected').map(l => `${l.from}>${l.to}:${l.type}:${l.lag || 0}`));
  const la = active(a), lb = active(b);
  const changed = [];
  B.forEach((y, id) => {
    const x = A.get(id);
    if (!x) return;
    const r = planA.rows.get(id), q = planB.rows.get(id);
    const what = [];
    if (x.name !== y.name) what.push(`name “${x.name}” → “${y.name}”`);
    if (r.days !== q.days) what.push(`${r.days} → ${q.days} days`);
    if (r.start !== q.start) what.push(`start ${r.start} → ${q.start}`);
    if (x.elements.length !== y.elements.length) what.push(`${x.elements.length} → ${y.elements.length} elements`);
    if (x.trade !== y.trade) what.push('trade');
    if (what.length) changed.push({ id, name: y.name, what });
  });
  return {
    added: b.activities.filter(x => !A.has(x.id)).map(x => x.name), removed: a.activities.filter(x => !B.has(x.id)).map(x => x.name), changed,
    linksAdded: [...lb].filter(k => !la.has(k)).length, linksRemoved: [...la].filter(k => !lb.has(k)).length,
    finish: [planA.finish, planB.finish],
  };
}

Object.assign(window, {
  SCHEDULE_VERSION, emptySchedule, generateSchedule, scheduleFromImport, computePlan, planChecks,
  setActivityField, addActivity, removeActivities, assignElements, unassignElements, mergeActivities, splitActivity,
  loopOf, addLink, updateLink, removeLink, setLinksStatus, setPredecessors, predecessorText, regenerateSchedule, diffSchedules,
});
