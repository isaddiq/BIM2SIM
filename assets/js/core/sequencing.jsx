/**
 * Sequencing: links "A before B" between building elements, and the network analysis of a plan.
 *
 * Element rules (one node per element, keyed by GlobalId):
 *   hosts     the wall, slab or roof before the door or window that fills its opening
 *             (IfcRelVoidsElement, IfcRelFillsElement)
 *   supports  the lower element before the one that rests on it (the bounding boxes meet in
 *             height and overlap in plan)
 * The storey and trade rules work on activities; see core/activities.jsx.
 *
 * analysePlan handles finish-to-start, start-to-start, finish-to-finish and start-to-finish
 * links with positive or negative lags in working days, and "not before" constraints. Links
 * that are automatic or confirmed count; rejected ones do not.
 *
 * What it cannot do: bounding boxes are not a structural analysis. They miss hangers, bracing
 * and temporary supports, and can pair elements that only touch. A person has to review the
 * links. No DOM or Three.js here.
 */

const LINK_TYPES = { FS: 'Finish to start', SS: 'Start to start', FF: 'Finish to finish', SF: 'Start to finish' };
const LINK_STATUS = { auto: 'To review', confirmed: 'Confirmed', rejected: 'Rejected' };

// Weight: when two rules contradict each other or a loop has to be broken, the lower one gives way.
const SEQUENCE_RULES = [
  { id: 'hosts', label: 'Host before door or window', from: 'IfcRelVoidsElement and IfcRelFillsElement', weight: 4, params: [] },
  { id: 'supports', label: 'Support before what rests on it', from: '3D geometry: boxes that meet in height and overlap in plan', weight: 3, params: [
    { id: 'tol', label: 'Height tolerance, m', value: 0.05, min: 0.005, max: 0.5, step: 0.005 },
    { id: 'minOverlap', label: 'Smallest overlap, m²', value: 0.01, min: 0, max: 10, step: 0.01 },
  ] },
  { id: 'storeys', label: 'Structure storey by storey', from: 'Storey elevation in the IFC file', weight: 2, params: [{ id: 'lag', label: 'Lag, working days', value: 0, min: 0, max: 60, step: 0.5 }] },
  { id: 'trades', label: 'Trade order in each storey', from: 'The editable order of trades', weight: 1, params: [{ id: 'lag', label: 'Lag, working days', value: 0, min: 0, max: 60, step: 0.5 }] },
  { id: 'file', label: 'From the imported schedule', from: 'IfcRelSequence, or the predecessors of a CSV or XML file', weight: 8, params: [] },
  { id: 'manual', label: 'Added by hand', from: 'You', weight: 9, params: [] },
];
const RULE_BY_ID = Object.fromEntries(SEQUENCE_RULES.map(r => [r.id, r]));
const STRUCTURAL_RE = /^Ifc(Beam|Column|Slab|Member|Plate|Footing|Pile|Wall|Roof|Stair|Ramp)/;

function sequencedElements(model) {
  return model.elements.filter(el => isPhysicalElement(el) && componentIdOf(el) && el.geometry);
}

/** The host of an opening before each element that fills it. */
function hostLinks(model) {
  const out = [];
  const rel = model.elementRelations;
  if (!rel || !rel.voids || !rel.fills) return out;
  rel.voids.forEach((openings, hostId) => {
    const host = model.byId.get(hostId);
    if (!host || !componentIdOf(host)) return;
    openings.forEach(op => (rel.fills.get(op) || []).forEach(fid => {
      const f = model.byId.get(fid);
      if (!f || !componentIdOf(f) || componentIdOf(f) === componentIdOf(host)) return;
      out.push({ from: componentIdOf(host), to: componentIdOf(f), rule: 'hosts' });
    }));
  });
  return out;
}

/**
 * The supporting element first: B's top is within `tol` metres of A's bottom and their plan
 * footprints (x, z; y is up) overlap by at least `minOverlap` m², so B comes before A.
 * Bucketed by height, so it stays near-linear on large models.
 */
function supportLinks(model, { tol = 0.05, minOverlap = 0.01 } = {}) {
  const els = sequencedElements(model).filter(e => e.bbox);
  const buckets = new Map();
  const key = (y) => Math.round(y / tol);
  els.forEach(b => {
    const k = key(b.bbox.max[1]);
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(b);
  });
  const out = [];
  els.forEach(a => {
    const k = key(a.bbox.min[1]);
    for (const kk of [k - 1, k, k + 1]) {
      (buckets.get(kk) || []).forEach(b => {
        if (a === b) return;
        if (Math.abs(a.bbox.min[1] - b.bbox.max[1]) > tol) return;
        // A must sit on top of B, not be a tall element sharing B's top level.
        if (a.bbox.max[1] <= b.bbox.max[1] + tol) return;
        const ox = Math.min(a.bbox.max[0], b.bbox.max[0]) - Math.max(a.bbox.min[0], b.bbox.min[0]);
        const oz = Math.min(a.bbox.max[2], b.bbox.max[2]) - Math.max(a.bbox.min[2], b.bbox.min[2]);
        if (ox <= 0 || oz <= 0 || ox * oz < minOverlap) return;
        out.push({ from: componentIdOf(b), to: componentIdOf(a), rule: 'supports' });
      });
    }
  });
  return out;
}

/** Earliest start of the successor that a link allows. */
function linkEarliestStart(link, predStart, predFinish, duration) {
  const lag = link.lag || 0;
  switch (link.type) {
    case 'SS': return predStart + lag;
    case 'FF': return predFinish + lag - duration;
    case 'SF': return predStart + lag - duration;
    default: return predFinish + lag;
  }
}
/** Latest finish of the predecessor that a link allows. */
function linkLatestFinish(link, succStart, succFinish, duration) {
  const lag = link.lag || 0;
  switch (link.type) {
    case 'SS': return succStart - lag + duration;
    case 'FF': return succFinish - lag;
    case 'SF': return succFinish - lag + duration;
    default: return succStart - lag;
  }
}

/**
 * Analyse the network over the given task ids. Returns the stage per task (1 = first), the
 * topological order, cycles, and the critical path when every task has a duration.
 *   deps: [{ from, to, type, lag, status }]; durations: { id: days }; notBefore: Map id → offset
 * Every link orders its two tasks for stages and cycles, whatever its type.
 */
function analysePlan(taskIds, deps, durations = {}, { notBefore = null } = {}) {
  const ids = new Set(taskIds);
  const edges = deps.filter(d => d.status !== 'rejected' && ids.has(d.from) && ids.has(d.to) && d.from !== d.to);
  const succ = new Map(taskIds.map(id => [id, []]));
  const pred = new Map(taskIds.map(id => [id, []]));
  const inLinks = new Map(taskIds.map(id => [id, []]));
  const outLinks = new Map(taskIds.map(id => [id, []]));
  edges.forEach(d => { succ.get(d.from).push(d.to); pred.get(d.to).push(d.from); inLinks.get(d.to).push(d); outLinks.get(d.from).push(d); });

  // Kahn: order and longest-path stage.
  const indeg = new Map(taskIds.map(id => [id, pred.get(id).length]));
  const stage = new Map();
  const queue = taskIds.filter(id => indeg.get(id) === 0);
  queue.forEach(id => stage.set(id, 1));
  const order = [];
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    order.push(id);
    succ.get(id).forEach(n => {
      stage.set(n, Math.max(stage.get(n) || 1, stage.get(id) + 1));
      indeg.set(n, indeg.get(n) - 1);
      if (indeg.get(n) === 0) queue.push(n);
    });
  }
  const blocked = taskIds.filter(id => indeg.get(id) > 0);
  blocked.forEach(id => stage.delete(id));

  // Tarjan on the blocked part: the actual cycles (strongly connected components).
  const cycles = [];
  if (blocked.length) {
    const inB = new Set(blocked);
    let index = 0;
    const idx = new Map(), low = new Map(), on = new Set(), stack = [];
    const strong = (v0) => {
      // Iterative Tarjan to stay safe on long chains.
      const work = [[v0, 0]];
      idx.set(v0, index); low.set(v0, index); index++; stack.push(v0); on.add(v0);
      while (work.length) {
        const top = work[work.length - 1];
        const [v, i] = top;
        const ns = succ.get(v).filter(n => inB.has(n));
        if (i < ns.length) {
          top[1]++;
          const w = ns[i];
          if (!idx.has(w)) { idx.set(w, index); low.set(w, index); index++; stack.push(w); on.add(w); work.push([w, 0]); }
          else if (on.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
        } else {
          work.pop();
          if (work.length) { const u = work[work.length - 1][0]; low.set(u, Math.min(low.get(u), low.get(v))); }
          if (low.get(v) === idx.get(v)) {
            const comp = [];
            let w;
            do { w = stack.pop(); on.delete(w); comp.push(w); } while (w !== v);
            if (comp.length > 1) cycles.push(comp);
          }
        }
      }
    };
    blocked.forEach(v => { if (!idx.has(v)) strong(v); });
  }
  const inCycle = new Set(cycles.flat());
  const stages = order.length ? order.reduce((m, id) => Math.max(m, stage.get(id)), 0) : 0;

  // Critical path (earliest and latest start, slack), only with every duration known.
  const missingDurations = taskIds.filter(id => !(durations[id] >= 0));
  let cpm = null;
  if (!missingDurations.length && !blocked.length && taskIds.length) {
    const es = new Map(), ef = new Map(), ls = new Map(), lf = new Map(), drivenBy = new Map();
    let total = 0;
    order.forEach(id => {
      const d = durations[id];
      let s = Math.max(0, (notBefore && notBefore.get(id)) || 0);
      inLinks.get(id).forEach(l => {
        const e = linkEarliestStart(l, es.get(l.from), ef.get(l.from), d);
        if (e > s + 1e-9 || (e >= s - 1e-9 && e > 0 && !drivenBy.has(id))) { s = Math.max(s, e); drivenBy.set(id, l); }
      });
      es.set(id, s); ef.set(id, s + d);
      total = Math.max(total, s + d);
    });
    [...order].reverse().forEach(id => {
      const d = durations[id];
      let f = total;
      outLinks.get(id).forEach(l => { f = Math.min(f, linkLatestFinish(l, ls.get(l.to), lf.get(l.to), d)); });
      lf.set(id, f); ls.set(id, f - d);
    });
    const slack = new Map(order.map(id => [id, Math.max(0, ls.get(id) - es.get(id))]));
    const critical = order.filter(id => slack.get(id) < 1e-6);
    cpm = { total, es, ef, ls, lf, slack, critical: new Set(critical), drivenBy };
  }
  return { stage, stages, order, blocked, cycles, inCycle, pred, succ, edges: edges.length, cpm, missingDurations };
}

/** The tasks on one path from → … → to through active links, or null. Used to name a loop. */
function findPath(links, from, to) {
  const next = new Map();
  links.forEach(l => { if (l.status !== 'rejected') { if (!next.has(l.from)) next.set(l.from, []); next.get(l.from).push(l.to); } });
  const back = new Map([[from, null]]);
  const queue = [from];
  for (let i = 0; i < queue.length; i++) {
    if (queue[i] === to) { const path = []; for (let n = to; n != null; n = back.get(n)) path.unshift(n); return path; }
    (next.get(queue[i]) || []).forEach(n => { if (!back.has(n)) { back.set(n, queue[i]); queue.push(n); } });
  }
  return null;
}

/** All tasks that must come before (or after) one task, through active links. */
function transitive(analysis, id, dir = 'pred') {
  const map = dir === 'pred' ? analysis.pred : analysis.succ;
  const seen = new Set();
  const stack = [...(map.get(id) || [])];
  while (stack.length) {
    const n = stack.pop();
    if (seen.has(n) || n === id) continue;
    seen.add(n);
    (map.get(n) || []).forEach(x => stack.push(x));
  }
  return seen;
}

Object.assign(window, {
  LINK_TYPES, LINK_STATUS, SEQUENCE_RULES, RULE_BY_ID, STRUCTURAL_RE,
  sequencedElements, hostLinks, supportLinks, linkEarliestStart, analysePlan, findPath, transitive,
});
