(() => {
  const EFFECTS = { rise: 0, spread: 1, lower: 2, fade: 3 };
  const EFFECT_OF = { IfcFooting: "rise", IfcPile: "rise", IfcColumn: "rise", IfcWall: "rise", IfcCurtainWall: "rise", IfcStair: "rise", IfcStairFlight: "rise", IfcRamp: "rise", IfcRampFlight: "rise", IfcChimney: "rise", IfcSlab: "spread", IfcRoof: "spread", IfcCovering: "spread", IfcBeam: "lower", IfcMember: "lower", IfcPlate: "lower", IfcElementAssembly: "lower", IfcTransportElement: "lower", IfcUnitaryEquipment: "lower" };
  const CAST = /^Ifc(Slab|Wall|Column|Footing|Beam|Stair|StairFlight|Ramp|RampFlight)$/;
  const START_CORNERS = { crane: "Nearest to the crane", minmin: "Low X, low Y", maxmin: "High X, low Y", minmax: "Low X, high Y", maxmax: "High X, high Y" };
  const EFFECT_DAYS = 2.5;
  const clamp01 = (x) => x < 0 ? 0 : x > 1 ? 1 : x;
  const easeOut = (x) => 1 - (1 - x) ** 3;
  const easeInOut = (x) => x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
  function startPoint(corner, bounds, crane) {
    if (corner === "crane" && crane) return [crane.x, crane.z];
    const c = corner === "crane" ? "minmin" : corner;
    return [c.startsWith("max") ? bounds.max[0] : bounds.min[0], c.endsWith("max") ? bounds.min[2] : bounds.max[2]];
  }
  function elementTimeline(model, schedule, plan, { from = [0, 0], concrete = null } = {}) {
    const owner = /* @__PURE__ */ new Map();
    schedule.activities.forEach((a, i) => a.elements.forEach((g) => owner.set(g, i)));
    const groups = schedule.activities.map(() => []);
    const out = [];
    model.elements.forEach((el) => {
      if (!el.geometry || !el.bbox || el.isType || !isPhysicalElement(el)) return;
      const gid = componentIdOf(el);
      const i = owner.has(gid) ? owner.get(gid) : -1;
      const cls = baseClass(el.ifcClass);
      const rec = { id: el.expressId, gid, activity: i, start: Math.max(0, plan.total - EFFECT_DAYS), end: plan.total, done: plan.total, effect: i < 0 ? "fade" : EFFECT_OF[cls] || "fade", trade: i < 0 ? null : schedule.activities[i].trade, cast: !!(concrete && concrete.has(el.expressId) && CAST.test(cls)), bbox: el.bbox };
      out.push(rec);
      if (i >= 0) groups[i].push(rec);
    });
    groups.forEach((list, i) => {
      const r = plan.rows.get(schedule.activities[i].id);
      if (!list.length || r.es == null) return;
      const dist = (e) => Math.hypot((e.bbox.min[0] + e.bbox.max[0]) / 2 - from[0], (e.bbox.min[2] + e.bbox.max[2]) / 2 - from[1]);
      list.forEach((e) => {
        e.level = Math.round(e.bbox.min[1] * 4);
        e.dist = dist(e);
      });
      list.sort((a, b) => a.level - b.level || a.dist - b.dist || (a.gid < b.gid ? -1 : 1));
      const d = r.ef - r.es, n = list.length;
      const span = Math.min(d, Math.max(EFFECT_DAYS, d / n * 1.5));
      list.forEach((e, k) => {
        e.start = r.es + (n > 1 ? (d - span) * k / (n - 1) : 0);
        e.end = e.start + span * (e.effect === "lower" ? 0.6 : 1);
        e.done = r.ef;
        e.order = k;
      });
    });
    return out;
  }
  const elementProgress = (e, t) => e.end <= t ? 1 : e.start >= t ? 0 : easeInOut((t - e.start) / Math.max(1e-6, e.end - e.start));
  const plannedFraction = (row, t) => row.es == null ? 0 : row.days > 0 ? clamp01((t - row.es) / row.days) : t >= row.es ? 1 : 0;
  function actualProgress(schedule, plan) {
    const out = /* @__PURE__ */ new Map();
    let status = null;
    schedule.activities.forEach((a) => {
      if (!a.actualStart && !a.actualFinish) return;
      const s = a.actualStart ? plan.cal.offsetOf(a.actualStart.value) : null;
      const f = a.actualFinish ? plan.cal.endOffsetOf(a.actualFinish.value) : null;
      out.set(a.id, { start: s != null ? s : Math.max(0, f - plan.rows.get(a.id).days), finish: f, progress: a.progress ? a.progress.value / 100 : null });
      status = Math.max(status != null ? status : -Infinity, f != null ? f : s + 1);
    });
    return { byId: out, status, any: out.size > 0 };
  }
  function actualFraction(rec, row, t, status) {
    if (t > status + 1e-9) return null;
    if (!rec || t <= rec.start) return 0;
    if (rec.finish != null) return clamp01((t - rec.start) / Math.max(1e-6, rec.finish - rec.start));
    if (rec.progress != null) return clamp01(rec.progress * (t - rec.start) / Math.max(1e-6, status - rec.start));
    return Math.min(0.99, (t - rec.start) / Math.max(0.5, row.days));
  }
  const VARIANCE = { ahead: "Ahead", ontime: "On time", late: "Late", overdue: "Overdue", none: "No actual dates" };
  function varianceState(rec, row, t, status, tolerance = 1) {
    const now = Math.min(t, status);
    if (rec && rec.finish != null && now >= rec.finish) {
      const d2 = rec.finish - row.ef;
      return d2 < -tolerance ? "ahead" : d2 <= tolerance ? "ontime" : "late";
    }
    if (now > row.ef + tolerance) return "overdue";
    if (!rec) return now > row.es + tolerance ? "overdue" : "none";
    if (now < rec.start) return now > row.es + tolerance ? "late" : "none";
    const d = rec.start - row.es;
    return d < -tolerance ? "ahead" : d <= tolerance ? "ontime" : "late";
  }
  function stateAt(schedule, plan, t, { costs = null, takeoff = null } = {}) {
    let count = 0, elements = 0, work = 0, workAll = 0, cost = 0;
    const active = [];
    const installed = /* @__PURE__ */ new Map();
    let next = null;
    schedule.activities.forEach((a) => {
      const r = plan.rows.get(a.id);
      const f = plannedFraction(r, t);
      if (a.milestone) {
        if (r.es >= t - 1e-9 && (!next || r.es < next.at)) next = { name: a.name, at: r.es, date: r.start };
        return;
      }
      elements += a.elements.length;
      count += f >= 1 ? a.elements.length : Math.floor(f * a.elements.length + 1e-9);
      work += f * r.days;
      workAll += r.days;
      if (f > 0 && f < 1) active.push({ id: a.id, name: a.name, f });
      const c = costs && costs.byId.get(a.id);
      if (c && c.value != null) cost += c.value * f;
      if (takeoff && f > 0 && r.quantity) {
        const k = `${a.trade}|${r.quantity.unit}`;
        installed.set(k, (installed.get(k) || 0) + r.quantity.value * f);
      }
    });
    return {
      date: plan.cal.startDate(Math.min(t, Math.max(0, plan.total - 1e-3))),
      day: Math.min(Math.floor(t + 1e-6) + 1, Math.ceil(plan.total)),
      countPct: elements ? count / elements : 0,
      workPct: workAll ? work / workAll : 0,
      count,
      elements,
      active,
      next,
      cost,
      installed: [...installed].map(([k, v]) => {
        const [trade, unit] = k.split("|");
        return { trade, unit, value: v };
      })
    };
  }
  function progressCurve(schedule, plan, { weight = "work", costs = null, actual = null } = {}) {
    const acts = schedule.activities.filter((a) => !a.milestone).map((a) => {
      const r = plan.rows.get(a.id);
      const w = weight === "count" ? a.elements.length : weight === "cost" ? costs && costs.byId.get(a.id).value || 0 : r.days;
      return { r, w, rec: actual ? actual.byId.get(a.id) : null };
    });
    const total = acts.reduce((n, a) => n + a.w, 0);
    const N = Math.ceil(plan.total);
    const last = actual && actual.any ? Math.max(N, Math.ceil(actual.status)) : N;
    const planned = [], done = [];
    for (let k = 0; k <= last; k++) {
      planned.push(acts.reduce((n, a) => n + a.w * plannedFraction(a.r, k), 0));
      if (actual && actual.any && k <= actual.status + 1e-9) done.push(acts.reduce((n, a) => n + a.w * (actualFraction(a.rec, a.r, k, actual.status) || 0), 0));
    }
    return { total, planned, actual: done, days: last };
  }
  function costPerMonth(schedule, plan, costs) {
    const out = /* @__PURE__ */ new Map();
    schedule.activities.forEach((a) => {
      const c = costs.byId.get(a.id), r = plan.rows.get(a.id);
      if (!c || c.value == null || r.es == null) return;
      if (!(r.days > 0)) {
        const m = r.start.slice(0, 7);
        out.set(m, (out.get(m) || 0) + c.value);
        return;
      }
      for (let k = Math.floor(r.es + 1e-6); k < r.ef - 1e-6; k++) {
        const part = Math.min(k + 1, r.ef) - Math.max(k, r.es);
        const m = plan.cal.startDate(k).slice(0, 7);
        out.set(m, (out.get(m) || 0) + c.value * part / r.days);
      }
    });
    return [...out].sort((a, b) => a[0] < b[0] ? -1 : 1).map(([month, value]) => ({ month, value }));
  }
  function frameOffsets({ from, to, fps, seconds }) {
    const n = Math.max(1, Math.round(fps * seconds));
    return Array.from({ length: n }, (_, i) => n === 1 ? to : from + (to - from) * i / (n - 1));
  }
  Object.assign(window, {
    EFFECTS,
    EFFECT_OF,
    START_CORNERS,
    VARIANCE,
    clamp01,
    easeOut,
    easeInOut,
    startPoint,
    elementTimeline,
    elementProgress,
    plannedFraction,
    actualProgress,
    actualFraction,
    varianceState,
    stateAt,
    progressCurve,
    costPerMonth,
    frameOffsets
  });
})();
