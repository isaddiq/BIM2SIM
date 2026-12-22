/**
 * The building at a real address: roads, neighbouring buildings and green areas from
 * OpenStreetMap, turned into metres around the address and into model coordinates.
 *
 * Data © OpenStreetMap contributors, ODbL. This file only reads and calculates; the requests are
 * made in ui/placeui.jsx, on the visitor's command.
 *
 * What it cannot do: the ground is flat (no terrain heights). Widths and heights that the map does
 * not state are defaults by class. Nothing was measured on site: positions are as good as the map.
 */

const PLACE_RADIUS = 220; // metres around the address
const PLACE_CREDIT = '© OpenStreetMap contributors';
const ROAD_WIDTHS = { motorway: 11, trunk: 10, primary: 9, secondary: 8, tertiary: 7, residential: 6, unclassified: 6, road: 6, busway: 6.5, living_street: 5, service: 4, pedestrian: 4, track: 3, cycleway: 2.2, footway: 1.8, steps: 1.8, path: 1.4 };
const DEFAULT_HEIGHT = 7, STOREY_HEIGHT = 3, MAX_BUILDINGS = 600;
/** Credit that must stand next to the map, also in pictures and videos. */
const placeCredit = (place) => (place && place.credit) || PLACE_CREDIT;
const roadClass = (h) => String(h).replace(/_link$/, '');
const DRIVABLE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'road', 'living_street', 'service']);

/** "52.36, 4.88" → coordinates; null for anything else. */
function readCoordinates(text) {
  const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(text || '');
  if (!m) return null;
  const lat = Number(m[1]), lon = Number(m[2]);
  return Math.abs(lat) <= 85 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

/** The question to the map server (Overpass QL): everything drawn, once, around one point. */
function placeQuery(lat, lon, radius = PLACE_RADIUS) {
  const a = `(around:${radius},${lat.toFixed(6)},${lon.toFixed(6)})`;
  return `[out:json][timeout:25];(way${a}[highway];way${a}[building];relation${a}[building];way${a}[natural=water];way${a}[leisure~"^(park|garden|pitch)$"];way${a}[landuse~"^(grass|forest|meadow)$"];);out geom;`;
}

const ringArea = (p) => { let s = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += p[j][0] * p[i][1] - p[i][0] * p[j][1]; return s / 2; };
const inRing = (p, x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };

/** Part of a ring inside a convex counter-clockwise ring. */
function clipRing(ring, clip) {
  let out = ring;
  for (let i = 0; i < clip.length && out.length; i++) {
    const a = clip[i], b = clip[(i + 1) % clip.length];
    const side = (p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const inp = out;
    out = [];
    inp.forEach((p, k) => {
      const q = inp[(k + 1) % inp.length], sp = side(p), sq = side(q);
      if (sp >= 0) out.push(p);
      if ((sp >= 0) !== (sq >= 0)) { const f = sp / (sp - sq); out.push([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]); }
    });
  }
  return out;
}
const disc = (r) => Array.from({ length: 32 }, (_, i) => [Math.cos((i / 32) * 2 * Math.PI) * r, Math.sin((i / 32) * 2 * Math.PI) * r]);

/** Pieces of a line inside a circle around the origin. */
function clipLine(pts, r) {
  const out = [];
  let cur = null;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], dx = pts[i][0] - ax, dy = pts[i][1] - ay;
    const a = dx * dx + dy * dy, b = 2 * (ax * dx + ay * dy), c = ax * ax + ay * ay - r * r, D = b * b - 4 * a * c;
    if (!a) continue;
    const s = Math.sqrt(Math.max(0, D));
    const f0 = Math.max(0, (-b - s) / (2 * a)), f1 = Math.min(1, (-b + s) / (2 * a));
    if (D <= 0 || f0 >= f1) { cur = null; continue; }
    if (!cur || f0 > 0) { cur = [[ax + dx * f0, ay + dy * f0]]; out.push(cur); }
    cur.push([ax + dx * f1, ay + dy * f1]);
    if (f1 < 1) cur = null;
  }
  return out;
}

/** The server's answer as roads, buildings and areas in metres east and north of the address. */
function readPlace(json, { lat, lon, radius = PLACE_RADIUS }) {
  if (!json || !Array.isArray(json.elements)) throw new Error('The map server sent no map data.');
  const p = (lat * Math.PI) / 180;
  const my = 111132.92 - 559.82 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p), mx = 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p);
  const local = (g) => g.filter(Boolean).map(q => [(q.lon - lon) * mx, (q.lat - lat) * my]);
  const tidy = (pts) => pts.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
  const num = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : null; };
  const edge = disc(radius);
  const roads = [], buildings = [], areas = [];
  const ringOf = (g) => { const r = local(g); if (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1]) { r.pop(); return r; } return null; };
  const building = (g, tags) => {
    const ring = ringOf(g);
    if (!ring || ring.length < 3 || tags.location === 'underground' || Number(tags.layer) < 0) return;
    const c = ring.reduce((s, q) => [s[0] + q[0] / ring.length, s[1] + q[1] / ring.length], [0, 0]);
    if (Math.hypot(...c) > radius) return;
    const h = num(tags.height), n = num(tags['building:levels']);
    buildings.push({ pts: tidy(ring), height: Math.min(400, h || (n ? n * STOREY_HEIGHT + 1 : DEFAULT_HEIGHT)), source: h ? 'height' : n ? 'levels' : 'default', far: Math.hypot(...c) });
  };
  json.elements.forEach(e => {
    const tags = e.tags || {};
    if (e.type === 'relation') { if (tags.building) (e.members || []).filter(m => m.role === 'outer' && m.geometry).forEach(m => building(m.geometry, tags)); return; }
    if (!e.geometry) return;
    if (tags.building) { building(e.geometry, tags); return; }
    if (tags.highway) {
      if ((tags.tunnel && tags.tunnel !== 'no') || Number(tags.layer) < 0 || /^(platform|proposed|construction|corridor|elevator|bus_stop)$/.test(tags.highway)) return;
      if (tags.area === 'yes') { const r = ringOf(e.geometry); const q = r && clipRing(r, edge); if (q && q.length > 2) areas.push({ kind: 'paved', pts: tidy(q) }); return; }
      const cls = roadClass(tags.highway), w = num(tags.width), lanes = num(tags.lanes);
      clipLine(local(e.geometry), radius).forEach(pts => roads.push({ name: tags.name || null, kind: ROAD_WIDTHS[cls] ? cls : 'path', width: Math.min(30, w || (lanes && DRIVABLE.has(cls) ? lanes * 3 : ROAD_WIDTHS[cls] || 2)), source: w ? 'width' : lanes ? 'lanes' : 'default', pts: tidy(pts) }));
      return;
    }
    const ring = ringOf(e.geometry), q = ring && clipRing(ring, edge);
    if (q && q.length > 2 && Math.abs(ringArea(q)) > 4) areas.push({ kind: tags.natural === 'water' ? 'water' : tags.landuse === 'forest' ? 'forest' : 'green', pts: tidy(q) });
  });
  buildings.sort((a, b) => a.far - b.far);
  areas.sort((a, b) => Math.abs(ringArea(b.pts)) - Math.abs(ringArea(a.pts)));
  return { radius, roads, buildings: buildings.slice(0, MAX_BUILDINGS).map(({ far, ...b }) => b), areas, dropped: Math.max(0, buildings.length - MAX_BUILDINGS) };
}

/** True north of the file as the turn of the model's Y axis, clockwise from north in degrees; null without it. */
function fileRotation(text) {
  const s = stepReader(text);
  for (const id of s.ids('IFCGEOMETRICREPRESENTATIONCONTEXT')) {
    const d = stepRef(s.args(id)[5]), v = d != null && s.args(d)[0];
    if (Array.isArray(v) && Math.hypot(v[0], v[1]) > 1e-6) return Math.round((-Math.atan2(v[0], v[1]) * 1800) / Math.PI) / 10 || 0;
  }
  return null;
}

/**
 * Model ↔ map. The middle of the building stands `east`, `north` metres from the address, turned
 * clockwise by `rotation` degrees. Model plan coordinates are [x, z]; z points south when not turned.
 */
function placeFrame(place, bounds) {
  const cx = (bounds.min[0] + bounds.max[0]) / 2, cz = (bounds.min[2] + bounds.max[2]) / 2;
  const a = (place.rotation * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return {
    toMap: ([x, z]) => { const u = x - cx, v = cz - z; return [place.east + u * c + v * s, place.north - u * s + v * c]; },
    toModel: ([e, n]) => { const u = e - place.east, v = n - place.north; return [cx + u * c - v * s, cz - (u * s + v * c)]; },
  };
}

/** Closest point of a set of lines to a point: { d, at, road, seg }. */
function nearestOnRoads(roads, [px, py], test = () => true) {
  let best = null;
  roads.forEach(road => {
    if (!test(road)) return;
    for (let i = 1; i < road.pts.length; i++) {
      const [ax, ay] = road.pts[i - 1], dx = road.pts[i][0] - ax, dy = road.pts[i][1] - ay;
      const f = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
      const at = [ax + dx * f, ay + dy * f], d = Math.hypot(at[0] - px, at[1] - py);
      if (!best || d < best.d) best = { d, at, road, seg: i };
    }
  });
  return best;
}
const isDrivable = (r) => DRIVABLE.has(r.kind);
/** The road a building is reached from: the closest one for vehicles, a real street before a service lane. */
const accessRoad = (roads, at) => { const st = nearestOnRoads(roads, at, r => isDrivable(r) && r.kind !== 'service'), any = nearestOnRoads(roads, at, isDrivable); return st && any && st.d > any.d + 40 ? any : st || any; };

/** Rotation that puts the building parallel to its nearest street, the smallest turn from `now`. */
function alignToRoad(place, now = 0) {
  const n = accessRoad(place.roads, [place.east, place.north]);
  if (!n) return null;
  const [a, b] = [n.road.pts[n.seg - 1], n.road.pts[n.seg]];
  const bearing = (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI;
  let r = bearing + Math.round((now - bearing) / 90) * 90;
  r = ((((r + 180) % 360) + 360) % 360) - 180;
  return { rotation: Math.round(r * 10) / 10, road: n.road.name || n.road.kind, distance: n.d };
}

/** The map in model coordinates. Buildings that overlap the new one are left out: it replaces them. */
function surroundings(place, bounds) {
  const f = placeFrame(place, bounds);
  const turn = (list) => list.map(o => ({ ...o, pts: o.pts.map(f.toModel) }));
  const [x0, , z0] = bounds.min, [x1, , z1] = bounds.max;
  const box = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  const all = turn(place.buildings);
  const free = all.filter(b => Math.abs(ringArea(clipRing(b.pts, box))) < 1);
  return { radius: place.radius, center: f.toModel([0, 0]), roads: turn(place.roads), areas: turn(place.areas), buildings: free, replaced: all.length - free.length };
}

/** Points every metre along the lines and outlines that the fence must not cross, with their clearance. */
function* obstacles(map) {
  const walk = function* (pts, clear, closed) {
    for (let i = closed ? 0 : 1; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length], b = pts[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])));
      for (let k = 0; k <= n; k++) yield [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, clear];
    }
  };
  for (const r of map.roads) if (isDrivable(r)) yield* walk(r.pts, r.width / 2 + 0.8, false);
  for (const b of map.buildings) yield* walk(b.pts, 0.6, true);
}

/** Margin of the site on each side: what was asked for, less where a road or a neighbour is in the way. */
function siteMargins(bounds, margin, map) {
  const m = { minX: margin, maxX: margin, minZ: margin, maxZ: margin };
  let crossed = false;
  const corners = [];
  for (const [x, z, clear] of obstacles(map)) {
    const d = { minX: bounds.min[0] - x, maxX: x - bounds.max[0], minZ: bounds.min[2] - z, maxZ: z - bounds.max[2] };
    const out = Object.keys(d).filter(s => d[s] > 0);
    if (!out.length) crossed = true;
    else if (out.length === 1) m[out[0]] = Math.max(1, Math.min(m[out[0]], d[out[0]] - clear));
    else if (out.every(s => d[s] - clear < margin)) corners.push(out.map(s => [s, d[s] - clear]));
  }
  // Off a corner one side is enough; the one that loses least gives way.
  corners.forEach(c => {
    if (!c.every(([s, room]) => room < m[s] - 1e-9)) return;
    const [s, room] = c.reduce((a, b) => (m[b[0]] - b[1] < m[a[0]] - a[1] ? b : a));
    m[s] = Math.max(1, room);
  });
  return { ...m, crossed };
}

/** The way a truck takes on the real roads: along the street to the point nearest the gate, and on. */
function truckRoute(roads, near, reach = 90) {
  const drive = roads.filter(isDrivable);
  const len = (p) => p.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);
  // From the stop outwards along the road, then on into the road that turns the least.
  const grow = (pts) => {
    const used = new Set([near.road]);
    while (len(pts) < reach) {
      const end = pts[pts.length - 1], prev = pts[pts.length - 2];
      if (!prev) break;
      const dir = Math.atan2(end[1] - prev[1], end[0] - prev[0]);
      let best = null;
      drive.forEach(r => {
        if (used.has(r)) return;
        r.pts.forEach((q, i) => {
          if (Math.hypot(q[0] - end[0], q[1] - end[1]) > 0.4) return;
          [r.pts.slice(i + 1), r.pts.slice(0, i).reverse()].forEach(rest => {
            if (!rest.length) return;
            let t = Math.abs(Math.atan2(rest[0][1] - end[1], rest[0][0] - end[0]) - dir);
            if (t > Math.PI) t = 2 * Math.PI - t;
            if (t < 2 && (!best || t < best.t)) best = { t, rest, r };
          });
        });
      });
      if (!best) break;
      used.add(best.r);
      pts = [...pts, ...best.rest];
    }
    return pts;
  };
  const clean = (p) => p.filter((q, i) => !i || Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) > 0.05);
  const back = grow(clean([near.at, ...near.road.pts.slice(0, near.seg).reverse()])), on = grow(clean([near.at, ...near.road.pts.slice(near.seg)]));
  return { pts: [...back.reverse(), ...on.slice(1)], stop: len(back), through: on.length > 1, name: near.road.name };
}

Object.assign(window, { placeCredit, PLACE_RADIUS, PLACE_CREDIT, readCoordinates, placeQuery, readPlace, fileRotation, placeFrame, nearestOnRoads, accessRoad, alignToRoad, surroundings, siteMargins, truckRoute, clipRing, inRing });
