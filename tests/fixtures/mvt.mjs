// Writes a map tile (Mapbox Vector Tile 2) for the tests: the opposite of assets/js/core/mvt.jsx, written
// separately. mapTile(json, x, y) turns the stored Overpass answer into the OpenMapTiles layers.
const varint = (v) => { const out = []; do { let b = v % 128; v = Math.floor(v / 128); if (v) b |= 128; out.push(b); } while (v); return out; };
const block = (field, bytes) => [...varint(field * 8 + 2), ...varint(bytes.length), ...bytes];
const utf8 = (s) => [...new TextEncoder().encode(s)];
const zigzag = (v) => (v < 0 ? -v * 2 - 1 : v * 2);

/** layers: { name: [{ type: 2 | 3, tags, parts: [[[x, y], …]] }] } → bytes. */
export function encodeTile(layers) {
  const out = [];
  for (const [name, features] of Object.entries(layers)) {
    const keys = [], values = [], body = [...varint(15 * 8), 2, ...block(1, utf8(name))];
    for (const f of features) {
      const tags = Object.entries(f.tags).flatMap(([k, v]) => { if (!keys.includes(k)) keys.push(k); const s = JSON.stringify(v); if (!values.includes(s)) values.push(s); return [...varint(keys.indexOf(k)), ...varint(values.indexOf(s))]; });
      const geometry = [];
      let px = 0, py = 0;
      for (const part of f.parts) {
        const pts = f.type === 3 ? part.slice(0, -1) : part;
        pts.forEach(([x, y], i) => { if (i === 0) geometry.push(...varint(9)); if (i === 1) geometry.push(...varint((pts.length - 1) * 8 + 2)); geometry.push(...varint(zigzag(x - px)), ...varint(zigzag(y - py))); px = x; py = y; });
        if (f.type === 3) geometry.push(...varint(15));
      }
      body.push(...block(2, [...block(2, tags), ...varint(3 * 8), f.type, ...block(4, geometry)]));
    }
    keys.forEach(k => body.push(...block(3, utf8(k))));
    values.forEach(s => { const v = JSON.parse(s); body.push(...block(4, typeof v === 'string' ? block(1, utf8(v)) : typeof v === 'boolean' ? [...varint(7 * 8), v ? 1 : 0] : Number.isInteger(v) ? (v < 0 ? [...varint(6 * 8), ...varint(zigzag(v))] : [...varint(5 * 8), ...varint(v)]) : [...varint(3 * 8 + 1), ...new Uint8Array(new Float64Array([v]).buffer)])); });
    body.push(...varint(5 * 8), ...varint(4096));
    out.push(...block(3, body));
  }
  return new Uint8Array(out);
}

export function mapTile(json, tx, ty) {
  const n = 2 ** 14, layers = { building: [], transportation: [], transportation_name: [], water: [], park: [] };
  const point = ({ lat, lon }) => [Math.round((((lon + 180) / 360) * n - tx) * 4096), Math.round((((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n - ty) * 4096)];
  const area = (r) => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return s; };
  const ring = (g) => { const r = g.map(point); return area(r) > 0 ? r : r.reverse(); };
  json.elements.filter(e => e.type === 'way' && e.geometry).forEach(({ tags: t, geometry: g }) => {
    if (t.building) layers.building.push({ type: 3, tags: { render_height: Number(t.height) || (t['building:levels'] ? Math.round(t['building:levels'] * 3.66 * 10) / 10 : 5) }, parts: [ring(g)] });
    else if (t.highway) {
      const line = g.map(point), minor = /^(residential|unclassified|living_street)$/.test(t.highway), path = /^(footway|cycleway|path|steps|pedestrian)$/.test(t.highway);
      layers.transportation.push({ type: 2, tags: { class: minor ? 'minor' : path ? 'path' : t.highway, ...(path ? { subclass: t.highway } : {}), ...(t.tunnel ? { brunnel: 'tunnel' } : {}) }, parts: [line] });
      if (t.name) layers.transportation_name.push({ type: 2, tags: { name: t.name, class: 'minor' }, parts: [line] });
    } else if (t.natural === 'water') layers.water.push({ type: 3, tags: { class: 'lake' }, parts: [ring(g)] });
    else if (t.leisure) layers.park.push({ type: 3, tags: { class: 'park' }, parts: [ring(g)] });
  });
  return encodeTile(layers);
}
