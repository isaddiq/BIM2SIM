/**
 * Reads map tiles (Mapbox Vector Tile 2, protocol buffers) and turns the ones around an address into the
 * same elements the Overpass servers send, so that core/place.jsx has one way of reading a map.
 *
 * Known schemas: OpenMapTiles (OpenFreeMap) and Shortbread (VersaTiles). Tiles are at zoom 14, so points
 * are rounded to about half a metre, holes in areas are left out, and street names are matched by position.
 * No DOM and no requests here.
 */

const TILE_ZOOM = 14;
const tileX = (lon) => ((lon + 180) / 360) * 2 ** TILE_ZOOM;
const tileY = (lat) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** TILE_ZOOM;

/** Tiles that cover a circle: [{ x, y }]. */
function tilesAround(lat, lon, radius) {
  const dLat = radius / 111000, dLon = radius / (111000 * Math.cos((lat * Math.PI) / 180));
  const out = [], n = 2 ** TILE_ZOOM;
  for (let y = Math.floor(tileY(lat + dLat)); y <= Math.floor(tileY(lat - dLat)); y++) for (let x = Math.floor(tileX(lon - dLon)); x <= Math.floor(tileX(lon + dLon)); x++) if (y >= 0 && y < n) out.push({ x: ((x % n) + n) % n, y });
  return out;
}

/** Bytes of a tile → Map(layer name → { extent, features: [{ type, tags, parts }] }) for the wanted layers. */
function readTile(bytes, wanted) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), dec = new TextDecoder();
  let p = 0;
  const varint = () => { let v = 0, m = 1, b; do { if (p >= bytes.length) throw new Error('The map tile is damaged.'); b = bytes[p++]; v += (b & 127) * m; m *= 128; } while (b > 127); return v; };
  const signed = (v) => (v % 2 ? -(v + 1) / 2 : v / 2);
  const layers = new Map();
  const value = (end) => {
    let out = null;
    while (p < end) {
      const key = varint(), f = key >> 3;
      if (f === 1) { const n = varint(); out = dec.decode(bytes.subarray(p, p + n)); p += n; } else if (f === 2) { out = dv.getFloat32(p, true); p += 4; } else if (f === 3) { out = dv.getFloat64(p, true); p += 8; } else { const v = varint(); out = f === 6 ? signed(v) : f === 7 ? !!v : v; }
    }
    return out;
  };
  const skip = (wire) => { if (wire === 0) varint(); else if (wire === 1) p += 8; else if (wire === 2) { const n = varint(); p += n; } else if (wire === 5) p += 4; else throw new Error('The map tile is damaged.'); };
  const layer = (end) => {
    const keys = [], values = [], raw = [];
    let name = '', extent = 4096;
    while (p < end) {
      const key = varint(), f = key >> 3, wire = key & 7;
      if (wire === 2 && f >= 1 && f <= 4) {
        const n = varint(), stop = p + n;
        if (f === 1) name = dec.decode(bytes.subarray(p, stop)); else if (f === 2) raw.push([p, stop]); else if (f === 3) keys.push(dec.decode(bytes.subarray(p, stop))); else values.push(value(stop));
        p = stop;
      } else if (f === 5 && wire === 0) extent = varint(); else skip(wire);
    }
    if (!wanted.has(name)) return;
    const features = raw.map(([a, b]) => {
      const tags = {}, parts = [];
      let type = 0;
      p = a;
      while (p < b) {
        const key = varint(), f = key >> 3, wire = key & 7;
        if (f === 2 && wire === 2) { const stop = varint() + p; while (p < stop) { const k = varint(), v = varint(); tags[keys[k]] = values[v]; } } else if (f === 3 && wire === 0) type = varint();
        else if (f === 4 && wire === 2) {
          const stop = varint() + p;
          let x = 0, y = 0, cur = null;
          while (p < stop) {
            const c = varint(), id = c & 7;
            if (id === 7) { if (cur && cur.length) cur.push(cur[0]); continue; }
            for (let k = c >> 3; k > 0; k--) { x += signed(varint()); y += signed(varint()); if (id === 1) { cur = [[x, y]]; parts.push(cur); } else if (cur) cur.push([x, y]); }
          }
        } else skip(wire);
      }
      return { type, tags, parts };
    });
    layers.set(name, { extent, features });
  };
  while (p < bytes.length) { const key = varint(), wire = key & 7; if (key >> 3 === 3 && wire === 2) { const stop = varint() + p; layer(stop); p = stop; } else skip(wire); }
  return layers;
}

const ringSign = (r) => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return s; };
const ROAD_OF = { minor: 'residential', minor_construction: 'construction', busway: 'busway', bus_guideway: 'busway', raceway: 'service' };

/** What a feature of each schema is, in OpenStreetMap words; null for what is not drawn. */
const TILE_SCHEMAS = {
  openmaptiles: {
    layers: ['building', 'transportation', 'transportation_name', 'water', 'landcover', 'park'],
    names: { layer: 'transportation_name', of: t => t.name },
    // 5 m is what the tiles give a building without a height.
    tags: (layer, t) => (layer === 'building' ? (t.hide_3d ? null : { building: 'yes', ...(t.render_height > 0 && t.render_height !== 5 ? { height: t.render_height } : {}) })
      : layer === 'transportation' ? (/rail|transit|pier|ferry|aerialway|construction/.test(t.class) ? null : { highway: t.class === 'path' ? (t.subclass || 'path') : ROAD_OF[t.class] || t.class, ...(t.brunnel === 'tunnel' ? { tunnel: 'yes' } : {}), ...(t.layer < 0 ? { layer: t.layer } : {}) })
        : layer === 'water' ? (t.brunnel === 'tunnel' ? null : { natural: 'water' }) : layer === 'landcover' ? (t.class === 'wood' ? { landuse: 'forest' } : t.class === 'grass' ? { landuse: 'grass' } : null) : layer === 'park' ? { leisure: 'park' } : null),
  },
  shortbread: {
    layers: ['buildings', 'streets', 'street_polygons', 'street_labels', 'water_polygons', 'land'],
    names: { layer: 'street_labels', of: t => t.name },
    tags: (layer, t) => (layer === 'buildings' ? { building: 'yes' } : layer === 'streets' ? (t.rail ? null : { highway: t.kind, ...(t.name ? { name: t.name } : {}), ...(t.tunnel ? { tunnel: 'yes' } : {}) }) : layer === 'street_polygons' ? (t.tunnel ? null : { highway: t.kind })
      : layer === 'water_polygons' ? { natural: 'water' } : /^(forest|grass|meadow|park|garden|village_green|recreation_ground)$/.test(t.kind) ? (t.kind === 'forest' ? { landuse: 'forest' } : { leisure: 'park' }) : null),
  },
};

/** Tiles [{ x, y, bytes }] → { elements } as readPlace takes them. */
function tileElements(tiles, schemaName) {
  const schema = TILE_SCHEMAS[schemaName], wanted = new Set(schema.layers), n = 2 ** TILE_ZOOM;
  const elements = [], named = [];
  tiles.forEach(({ x, y, bytes }) => {
    readTile(bytes, wanted).forEach(({ extent, features }, layer) => {
      const point = ([px, py]) => ({ lon: ((x + px / extent) / n) * 360 - 180, lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + py / extent)) / n))) * 180) / Math.PI });
      const isName = schema.names.layer === layer;
      features.forEach(f => {
        if (f.type < 2) return;
        if (isName) { const name = schema.names.of(f.tags); if (name && f.type === 2) f.parts.forEach(q => named.push({ name, pts: q.map(point) })); return; }
        const tags = schema.tags(layer, f.tags);
        if (!tags) return;
        // Outer rings turn clockwise on the screen; the others are holes.
        f.parts.forEach(q => { if (f.type === 3 && ringSign(q) <= 0) return; elements.push({ type: 'way', tags: f.type === 3 && tags.highway ? { ...tags, area: 'yes' } : { ...tags }, geometry: q.map(point) }); });
      });
    });
  });
  // Names come as lines of their own: a road takes the name of the line that runs along it.
  if (named.length) {
    const k = Math.cos((named[0].pts[0].lat * Math.PI) / 180) * 111000;
    const lines = named.map(l => ({ name: l.name, pts: l.pts.map(p => [p.lon * k, p.lat * 111000]) }));
    lines.forEach(l => { l.box = [Math.min(...l.pts.map(p => p[0])), Math.min(...l.pts.map(p => p[1])), Math.max(...l.pts.map(p => p[0])), Math.max(...l.pts.map(p => p[1]))]; });
    const near = (q, l) => l.pts.some((a, i) => { const b = l.pts[i + 1]; if (!b) return false; const dx = b[0] - a[0], dy = b[1] - a[1], f = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(q[0] - a[0] - f * dx, q[1] - a[1] - f * dy) < 1.5; });
    elements.forEach(e => {
      if (!e.tags.highway || e.tags.area || e.geometry.length < 2) return;
      const g = e.geometry.map(p => [p.lon * k, p.lat * 111000]), i = Math.floor((g.length - 1) / 2), q = [(g[i][0] + g[i + 1][0]) / 2, (g[i][1] + g[i + 1][1]) / 2];
      const hit = lines.find(l => q[0] > l.box[0] - 2 && q[0] < l.box[2] + 2 && q[1] > l.box[1] - 2 && q[1] < l.box[3] + 2 && near(q, l));
      if (hit) e.tags.name = hit.name;
    });
  }
  return { elements };
}

Object.assign(window, { TILE_ZOOM, tilesAround, readTile, tileElements });
