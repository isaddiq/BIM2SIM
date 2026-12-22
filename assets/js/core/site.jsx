/**
 * Site context around the building: crane, road, fence, laydown area, truck and scaffolding, as
 * plain numbers. The 3D shapes are built from them in viewer/sitescene.jsx.
 *
 * Everything is derived from the building's footprint and the schedule, and can be edited. It is
 * an illustration: no load chart, capacity check, swept path or traffic planning. With an address
 * (core/place.jsx) the real roads give the gate and the truck's way, and limit the fence.
 * Coordinates are model metres, y up. No DOM or Three.js here.
 */

const CRANE_CAVEAT = 'Illustrative crane, not a lift plan. No load chart or capacity check.';
const SITE_SIDES = { minZ: 'Back (−Z)', maxZ: 'Front (+Z)', minX: 'Left (−X)', maxX: 'Right (+X)' };
const SITE_LEVELS = { none: 'Off', basic: 'Basic', construction: 'Construction', full: 'Full' };

/** Bounds of all physical elements; null without geometry. */
function buildingBounds(model) {
  const b = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  model.elements.forEach(e => { if (e.bbox && e.geometry && isPhysicalElement(e)) for (let k = 0; k < 3; k++) { b.min[k] = Math.min(b.min[k], e.bbox.min[k]); b.max[k] = Math.max(b.max[k], e.bbox.max[k]); } });
  return Number.isFinite(b.min[0]) ? b : null;
}

/** Tower crane outside the middle of the longest side; the jib covers every corner of the footprint. */
function craneLayout(bounds, over = {}, margins = null) {
  const [x0, , z0] = bounds.min, [x1, y1, z1] = bounds.max;
  const w = x1 - x0, d = z1 - z0, off = 4;
  // On the first side with room for it.
  const sides = w >= d ? ['minZ', 'maxZ', 'maxX', 'minX'] : ['maxX', 'minX', 'minZ', 'maxZ'];
  const side = (margins && sides.find(s => margins[s] >= off + 2.5)) || sides[0];
  const x = over.x ?? { minX: x0 - off, maxX: x1 + off }[side] ?? (x0 + x1) / 2;
  const z = over.z ?? { minZ: z0 - off, maxZ: z1 + off }[side] ?? (z0 + z1) / 2;
  const reach = Math.max(...[[x0, z0], [x1, z0], [x0, z1], [x1, z1]].map(([a, b]) => Math.hypot(a - x, b - z)));
  const height = over.height ?? Math.max(12, y1 - bounds.min[1] + 8);
  const radius = over.radius ?? Math.ceil(reach + 2);
  return { x, z, height, radius, reach, covers: radius >= reach - 1e-6, inside: x > x0 && x < x1 && z > z0 && z < z1 };
}

function siteLayout(bounds, { margin = 12, side = null } = {}, crane = null, map = null, margins = null) {
  const c = crane || craneLayout(bounds);
  const m = margins || { minX: margin, maxX: margin, minZ: margin, maxZ: margin };
  const road = map ? accessRoad(map.roads, [(bounds.min[0] + bounds.max[0]) / 2, (bounds.min[2] + bounds.max[2]) / 2]) : null;
  const near = { minZ: Math.abs(c.z - bounds.min[2]), maxZ: Math.abs(c.z - bounds.max[2]), minX: Math.abs(c.x - bounds.min[0]), maxX: Math.abs(c.x - bounds.max[0]) };
  const facing = road && { minZ: bounds.min[2] - road.at[1], maxZ: road.at[1] - bounds.max[2], minX: bounds.min[0] - road.at[0], maxX: road.at[0] - bounds.max[0] };
  const s = side || (facing ? Object.keys(facing).sort((a, b) => facing[b] - facing[a])[0] : Object.keys(near).sort((a, b) => near[a] - near[b])[0]);
  const rect = { x0: bounds.min[0] - m.minX, x1: bounds.max[0] + m.maxX, z0: bounds.min[2] - m.minZ, z1: bounds.max[2] + m.maxZ };
  const cx = (rect.x0 + rect.x1) / 2, cz = (rect.z0 + rect.z1) / 2;
  const gate = { minZ: [cx, rect.z0], maxZ: [cx, rect.z1], minX: [rect.x0, cz], maxX: [rect.x1, cz] }[s];
  const out = { minZ: [0, -1], maxZ: [0, 1], minX: [-1, 0], maxX: [1, 0] }[s];
  const along = [out[1] ? 1 : 0, out[0] ? 1 : 0];
  // The gate moves aside when the crane stands in the way of the road.
  const clash = Math.hypot(c.x - gate[0], c.z - gate[1]) < margin;
  const half = (along[0] ? rect.x1 - rect.x0 : rect.z1 - rect.z0) / 2;
  const toward = road ? Math.max(4 - half, Math.min(half - 4, (road.at[0] - gate[0]) * along[0] + (road.at[1] - gate[1]) * along[1])) : 0;
  const shift = road ? toward : clash ? Math.min(half - 4, 9) : 0;
  const g = [gate[0] + along[0] * shift, gate[1] + along[1] * shift];
  const lay = Math.max(1.6, Math.min(m[s] - (m[s] > 8 ? 5 : 2), 6));
  const step = road ? (shift > 0 ? -9 : 9) : -(2 * shift + 6);
  const width = 6, length = 45;
  const stopAt = road && nearestOnRoads(map.roads, g, r => r === road.road);
  const route = stopAt ? truckRoute(map.roads, stopAt) : { pts: [[g[0] + out[0] * (length - 6), g[1] + out[1] * (length - 6)], [g[0] - out[0] * 3.5, g[1] - out[1] * 3.5]], stop: length - 2.5, through: false, name: null };
  const layAt = [g[0] - out[0] * (lay / 2 + 1.5) + along[0] * step, g[1] - out[1] * (lay / 2 + 1.5) + along[1] * step];
  return { ground: bounds.min[1], rect, side: s, gate: g, out, along, gateWidth: 7, road: { width, length }, real: !!map, route, laydown: { center: layAt, size: along[0] ? [8, lay] : [lay, 8] } };
}

/**
 * Lifts for the crane: the elements that come down into place, in time order, with their target.
 * A lift that starts while the hook is still busy is left out: one hook cannot be in two places.
 */
function craneLifts(timeline) {
  let last = -Infinity;
  return timeline.filter(e => e.effect === 'lower' && e.activity >= 0).map(e => ({ start: e.start, end: e.end, x: (e.bbox.min[0] + e.bbox.max[0]) / 2, z: (e.bbox.min[2] + e.bbox.max[2]) / 2, y: e.bbox.max[1], gid: e.gid })).sort((a, b) => a.start - b.start || (a.gid < b.gid ? -1 : 1)).filter(l => { if (l.start < last + 0.03) return false; last = l.end; return true; });
}

/** Pose of the crane at time t: jib angle, trolley distance and hook height. Pure and continuous. */
function cranePose(crane, lifts, t, ground = 0) {
  const top = ground + crane.height - 2.5;
  const pose = (l) => ({ angle: Math.atan2(l.z - crane.z, l.x - crane.x), reach: Math.min(crane.radius, Math.max(3, Math.hypot(l.x - crane.x, l.z - crane.z))), y: Math.min(top, l.y + 0.6) });
  const rest = { angle: 0, reach: crane.radius * 0.45, y: top - 1 };
  let lo = 0, hi = lifts.length; // first lift that starts after t
  while (lo < hi) { const m = (lo + hi) >> 1; if (lifts[m].start <= t) lo = m + 1; else hi = m; }
  const cur = lo ? lifts[lo - 1] : null, next = lifts[lo] || null;
  const a = cur ? pose(cur) : next ? { ...rest, angle: pose(next).angle } : rest;
  const drop = 7; // metres above the target where a lowered element starts
  if (cur && t < cur.end) { const f = easeInOut(clamp01((t - cur.start) / Math.max(1e-6, cur.end - cur.start))); return { ...a, y: Math.min(top, a.y + (1 - f) * drop), load: cur.gid }; }
  if (!next) { const f = cur ? easeInOut(clamp01((t - cur.end) / 2)) : 1; return { angle: a.angle, reach: a.reach + (rest.reach - a.reach) * f, y: a.y + (rest.y - a.y) * f, load: null }; }
  const from = Math.max(cur ? cur.end : -Infinity, next.start - 2);
  const f = easeInOut(clamp01((t - from) / Math.max(1e-6, next.start - from)));
  const b = pose(next);
  let turn = b.angle - a.angle;
  if (turn > Math.PI) turn -= 2 * Math.PI; if (turn < -Math.PI) turn += 2 * Math.PI;
  const high = Math.min(top, Math.max(a.y, b.y) + drop);
  return { angle: a.angle + turn * f, reach: a.reach + (b.reach - a.reach) * f, y: f < 0.5 ? a.y + (high - a.y) * f * 2 : high + (Math.min(top, b.y + drop) - high) * (f - 0.5) * 2, load: null };
}

/** When the crane stands: from the erection activity to its removal, or the whole plan without them. */
function craneWindow(schedule, plan) {
  const up = plan.rows.get('crane-erect'), down = plan.rows.get('crane-remove');
  return { from: up ? up.es : 0, ready: up ? up.ef : 0, until: down ? down.es : plan.total, to: down ? down.ef : plan.total + 1 };
}

/** Days with a delivery truck: when substructure, frame or envelope activities with elements start. */
function truckVisits(schedule, plan) {
  const days = new Map();
  schedule.activities.forEach(a => { if (a.elements.length >= 4 && ['substructure', 'frame', 'envelope'].includes(a.trade)) { const r = plan.rows.get(a.id); if (r.es != null) days.set(Math.floor(r.es + 1e-6), a.id); } });
  return [...days.keys()].sort((a, b) => a - b);
}

/** Storeys whose facade is being worked on, with the time the scaffold stands. */
function scaffoldBays(model, schedule, plan, bounds) {
  const storeys = schedule.storeys.map((s, i) => {
    const acts = schedule.activities.filter(a => a.storeyId === s.id && a.trade === 'envelope' && a.elements.length);
    const els = model.elements.filter(e => e.bbox && e.geometry && isPhysicalElement(e) && e.storey && (e.storey.globalId || `#${e.storey.expressId}`) === s.id);
    if (!acts.length || !els.length) return null;
    const rows = acts.map(a => plan.rows.get(a.id)).filter(r => r.es != null);
    const mm = (k, f, m) => f(...els.map(e => e.bbox[m][k]));
    return { index: i, y0: mm(1, Math.min, 'min'), y1: mm(1, Math.max, 'max'), from: Math.min(...rows.map(r => r.es)), to: Math.max(...rows.map(r => r.ef)) };
  }).filter(Boolean);
  return storeys.map(s => ({ ...s, x0: bounds.min[0] - 0.5, x1: bounds.max[0] + 0.5, z0: bounds.min[2] - 0.5, z1: bounds.max[2] + 0.5 }));
}

/** What a level of detail switches on; each part can be changed afterwards. */
function sitePreset(level) {
  const busy = level === 'construction' || level === 'full';
  return { level, crane: busy, road: true, fence: busy, truck: busy, scaffold: level === 'full', shadows: level === 'full' };
}

function defaultSiteSettings(mobile = false, elements = 0) {
  const light = mobile || elements > 5000;
  return { ...sitePreset(light ? 'basic' : 'construction'), margin: 12, side: null, neighbours: true, place: null, craneAt: {}, corner: 'crane', curing: 0, drift: false };
}

Object.assign(window, { CRANE_CAVEAT, SITE_SIDES, SITE_LEVELS, buildingBounds, craneLayout, siteLayout, craneLifts, cranePose, craneWindow, truckVisits, scaffoldBays, sitePreset, defaultSiteSettings });
