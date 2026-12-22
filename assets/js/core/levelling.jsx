/**
 * Resource levelling with a serial schedule generation scheme.
 *
 * Each trade has a number of crews. Activities are placed one after another at the earliest
 * time their links and the free crews allow, in the order of the smallest latest start of the
 * unlimited critical path. The crews then follow each other from activity to activity; these
 * crew moves are returned as links, so floats and the critical path of the levelled plan come
 * from the same analysis as before.
 *
 * What it cannot do: it is a heuristic and does not prove the shortest possible duration.
 * Activities are never split or slowed down, and crews of one trade are interchangeable.
 * No DOM here.
 */

/**
 * tasks: [{ id, trade, crews, days, rank }]; capacity: { trade: crews }; rank breaks ties.
 * Returns { links, plan (analysePlan result with the crew links), total, base, causes[] }.
 */
function levelPlan(tasks, links, capacity, notBefore) {
  const durations = Object.fromEntries(tasks.map(t => [t.id, t.days]));
  const ids = tasks.map(t => t.id);
  const base = analysePlan(ids, links, durations, { notBefore });
  if (!base.cpm) return { links: [], plan: base, base, total: null, causes: [] };
  const byId = new Map(tasks.map(t => [t.id, t]));
  const cap = (t) => Math.max(1, capacity[t.trade] || 1);
  const need = (t) => Math.min(cap(t), Math.max(1, t.crews || 1));
  const inLinks = new Map(ids.map(id => [id, []]));
  const outCount = new Map(ids.map(id => [id, 0]));
  const active = links.filter(l => l.status !== 'rejected' && byId.has(l.from) && byId.has(l.to) && l.from !== l.to);
  active.forEach(l => { inLinks.get(l.to).push(l); outCount.set(l.to, outCount.get(l.to) + 1); });
  const outLinks = new Map(ids.map(id => [id, []]));
  active.forEach(l => outLinks.get(l.from).push(l));
  const before = (a, b) => base.cpm.ls.get(a) - base.cpm.ls.get(b) || base.cpm.es.get(a) - base.cpm.es.get(b) || byId.get(a).rank - byId.get(b).rank;

  const start = new Map(), finish = new Map();
  const busy = new Map(); // trade → [{ s, f, n }]
  const ready = ids.filter(id => outCount.get(id) === 0);
  while (ready.length) {
    let bi = 0;
    for (let i = 1; i < ready.length; i++) if (before(ready[i], ready[bi]) < 0) bi = i;
    const id = ready.splice(bi, 1)[0];
    const t = byId.get(id);
    let s = Math.max(0, (notBefore && notBefore.get(id)) || 0);
    inLinks.get(id).forEach(l => { s = Math.max(s, linkEarliestStart(l, start.get(l.from), finish.get(l.from), t.days)); });
    if (t.days > 0) {
      const list = busy.get(t.trade) || busy.set(t.trade, []).get(t.trade);
      const n = need(t), c = cap(t);
      const fits = (x) => {
        // Peak use of the crews during [x, x + days): it can only rise where another activity starts.
        const over = list.filter(b => b.s < x + t.days - 1e-9 && b.f > x + 1e-9);
        return [x, ...over.map(b => Math.max(x, b.s))].every(p => over.reduce((u, b) => u + (b.s <= p + 1e-9 && b.f > p + 1e-9 ? b.n : 0), 0) + n <= c);
      };
      if (!fits(s)) s = list.map(b => b.f).filter(f => f > s + 1e-9).sort((a, b) => a - b).find(fits);
      list.push({ s, f: s + t.days, n });
    }
    start.set(id, s); finish.set(id, s + t.days);
    outLinks.get(id).forEach(l => { const k = outCount.get(l.to) - 1; outCount.set(l.to, k); if (k === 0) ready.push(l.to); });
  }

  // Hand the crews from activity to activity in start order.
  let crewLinks = [];
  const units = {};
  tasks.filter(t => t.days > 0).sort((a, b) => start.get(a.id) - start.get(b.id) || a.rank - b.rank).forEach(t => {
    const pool = units[t.trade] || (units[t.trade] = Array.from({ length: cap(t) }, () => ({ free: -Infinity, last: null })));
    const s = start.get(t.id);
    const chosen = pool.filter(u => u.free <= s + 1e-9).sort((a, b) => b.free - a.free).slice(0, need(t));
    new Set(chosen.map(u => u.last).filter(Boolean)).forEach(p => crewLinks.push({ from: p, to: t.id, type: 'FS', lag: 0, status: 'auto', rule: 'crew', trade: t.trade }));
    chosen.forEach(u => { u.free = finish.get(t.id); u.last = t.id; });
  });
  let plan = analysePlan(ids, [...links, ...crewLinks], durations, { notBefore });
  // A start-to-finish link or a long negative lag can run against a crew move; the link wins.
  while (plan.cycles.length) {
    const loop = plan.cycles.map(c => new Set(c));
    const keep = crewLinks.filter(l => !loop.some(c => c.has(l.from) && c.has(l.to)));
    if (keep.length === crewLinks.length) break;
    crewLinks = keep;
    plan = analysePlan(ids, [...links, ...crewLinks], durations, { notBefore });
  }
  // Which trade makes the plan longer: working days of critical activities that wait for a crew.
  const causes = {};
  plan.cpm.critical.forEach(id => {
    const l = plan.cpm.drivenBy.get(id);
    if (l && l.rule === 'crew' && plan.cpm.es.get(id) > base.cpm.es.get(id) + 1e-6) causes[l.trade] = (causes[l.trade] || 0) + durations[l.from];
  });
  return {
    links: crewLinks, plan, base, total: plan.cpm.total,
    causes: Object.entries(causes).map(([trade, days]) => ({ trade, days })).sort((a, b) => b.days - a.days || a.trade.localeCompare(b.trade)),
  };
}

Object.assign(window, { levelPlan });
