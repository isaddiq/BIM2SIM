/**
 * "Place the building": search an address, load the roads and buildings around it from
 * OpenStreetMap, and put the building on the map by dragging and turning it.
 *
 * Requests are made only when the visitor presses Search or picks a result. Sent are the text of
 * the address and then its coordinates, never the model.
 *
 * All services are free and need no key, so any of them can be busy or down. Several independent ones
 * are tried in turn: the next starts when one fails or takes too long, and the first good map counts.
 * The Overpass servers come last because they are often overloaded.
 */

const TIMEOUT_MS = 15000;
const get = async (url, signal, options = {}) => {
  const res = await fetch(url, { ...options, signal });
  if (!res.ok) throw new Error(`error ${res.status}`);
  return res;
};

/**
 * The first source that gives a result. sources: [{ name, run(signal) }]. The next one starts after
 * `patience` ms or as soon as the running ones have failed; the others are stopped when one succeeds.
 */
async function firstOf(sources, patience) {
  const reasons = [], stops = [];
  return new Promise((resolve, reject) => {
    let next = 0, open = 0, done = false, timer = 0;
    const finish = (fn, v) => { done = true; clearTimeout(timer); stops.forEach(s => s.abort()); fn(v); };
    const start = () => {
      clearTimeout(timer);
      if (done || next >= sources.length) return;
      const s = sources[next++], stop = new AbortController(), limit = setTimeout(() => stop.abort(), TIMEOUT_MS);
      stops.push(stop);
      open++;
      timer = setTimeout(start, patience);
      s.run(stop.signal).then(v => { clearTimeout(limit); if (!done) finish(resolve, v); }, e => {
        clearTimeout(limit);
        if (done) return;
        reasons.push(`${s.name}: ${stop.signal.aborted ? 'no answer' : /^(error|no )/.test(e.message) ? e.message : 'not reachable'}`);
        open--;
        if (next < sources.length) { if (!open) start(); } else if (!open) finish(reject, new Error(reasons.join(', ')));
      });
    };
    start();
  });
}

const nominatim = (q) => ({ name: 'Nominatim', run: async (signal) => {
  const list = await (await get(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(q)}`, signal)).json();
  return list.map(r => ({ label: r.display_name, lat: Number(r.lat), lon: Number(r.lon) }));
} });
const photon = (q) => ({ name: 'Photon', run: async (signal) => {
  const list = (await (await get(`https://photon.komoot.io/api/?limit=5&q=${encodeURIComponent(q)}`, signal)).json()).features || [];
  return list.map(({ properties: p, geometry: g }) => ({ label: [...new Set([p.name, [p.street, p.housenumber].filter(Boolean).join(' '), [p.postcode, p.city || p.county].filter(Boolean).join(' '), p.state, p.country].filter(Boolean))].join(', '), lat: g.coordinates[1], lon: g.coordinates[0] }));
} });
async function findAddress(q) {
  const some = (s) => ({ ...s, run: async (signal) => { const list = await s.run(signal); if (!list.length) throw new Error('no result'); return list; } });
  try { return await firstOf([some(nominatim(q)), some(photon(q))], 4000); } catch (e) {
    if (/no result/.test(e.message)) return [];
    throw new Error(`The address search did not answer (${e.message}). Try again, or enter coordinates.`);
  }
}

const TILE_SERVERS = [
  { name: 'OpenFreeMap', schema: 'openmaptiles', credit: 'OpenFreeMap © OpenMapTiles, data © OpenStreetMap contributors', template: async (signal) => (await (await get('https://tiles.openfreemap.org/planet', signal)).json()).tiles[0] },
  { name: 'VersaTiles', schema: 'shortbread', credit: PLACE_CREDIT, template: async () => 'https://tiles.versatiles.org/tiles/osm/{z}/{x}/{y}' },
];
const tileSource = (server, at) => ({ name: server.name, run: async (signal) => {
  const url = await server.template(signal);
  const tiles = await Promise.all(tilesAround(at.lat, at.lon, PLACE_RADIUS).map(async ({ x, y }) => {
    const res = await get(url.replace('{z}', TILE_ZOOM).replace('{x}', x).replace('{y}', y), signal);
    return { x, y, bytes: new Uint8Array(await res.arrayBuffer()) };
  }));
  return { ...readPlace(tileElements(tiles, server.schema), at), via: server.name, credit: server.credit };
} });
const overpass = (host, at) => ({ name: host, run: async (signal) => {
  const text = await (await get(`https://${host}/api/interpreter`, signal, { method: 'POST', body: new URLSearchParams({ data: placeQuery(at.lat, at.lon) }) })).text();
  // An overloaded server can answer with an error page and status 200.
  if (text[0] !== '{') throw new Error('error page');
  return { ...readPlace(JSON.parse(text), at), via: 'Overpass', credit: PLACE_CREDIT };
} });
async function loadSurroundings(lat, lon) {
  const at = { lat, lon };
  try { return await firstOf([...TILE_SERVERS.map(s => tileSource(s, at)), overpass('overpass-api.de', at), overpass('overpass.private.coffee', at)], 5000); } catch (e) {
    throw new Error(`None of the free map services could be reached (${e.message}). Check the connection and any ad blocker, then try again.`);
  }
}

const MAP_FILL = { water: 'pm-water', forest: 'pm-forest', green: 'pm-green', paved: 'pm-paved' };

/** North-up plan of the surroundings with the building's outline, which can be dragged. */
function PlaceMap({ place, bounds, onMove }) {
  const [half, setHalf] = useState(110);
  const [drag, setDrag] = useState(null);
  const ref = useRef(null);
  const at = drag ? { ...place, east: drag.east, north: drag.north } : place;
  const f = placeFrame(at, bounds);
  const outline = [[bounds.min[0], bounds.min[2]], [bounds.max[0], bounds.min[2]], [bounds.max[0], bounds.max[2]], [bounds.min[0], bounds.max[2]]].map(f.toMap);
  const d = (pts, close) => `${pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${(-p[1]).toFixed(1)}`).join('')}${close ? 'Z' : ''}`;
  // The map does not change while the building is dragged.
  const base = useMemo(() => (
    <g>
      {place.areas.map((a, i) => <path key={`a${i}`} d={d(a.pts, true)} className={MAP_FILL[a.kind]} />)}
      {[...place.roads].sort((a, b) => a.width - b.width).map((r, i) => <path key={`r${i}`} d={d(r.pts)} className="pm-road" data-kind={isMinor(r) ? 'minor' : 'street'} strokeWidth={r.width}>{r.name && <title>{r.name}</title>}</path>)}
      {place.buildings.map((b, i) => <path key={`b${i}`} d={d(b.pts, true)} className="pm-building" />)}
    </g>), [place.areas, place.roads, place.buildings]);
  const point = (e) => { const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ref.current.getScreenCTM().inverse()); return [p.x, -p.y]; };
  const round = (v) => Math.round(v * 10) / 10;
  const down = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const s = point(e);
    setDrag({ dx: place.east - s[0], dy: place.north - s[1], east: place.east, north: place.north });
  };
  const move = (e) => { if (drag) { const p = point(e); setDrag(g => ({ ...g, east: round(p[0] + g.dx), north: round(p[1] + g.dy) })); } };
  const up = () => { if (drag) { onMove({ east: drag.east, north: drag.north }); setDrag(null); } };
  const key = (e) => { const s = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (s) { e.preventDefault(); onMove({ east: place.east + s[0], north: place.north + s[1] }); } };
  return (
    <div className="place-map">
      <svg ref={ref} viewBox={`${-half} ${-half * 0.42} ${half * 2} ${half * 0.84}`} role="group" aria-label="Map around the address">
        {base}
        <circle r={half / 60} className="pm-pin" />
        <path d={d(outline, true)} className="pm-model" tabIndex={0} role="button" aria-label="The building. Drag it, or use the arrow keys to move it by one metre." onPointerDown={down} onPointerMove={move} onPointerUp={up} onKeyDown={key} strokeWidth={half / 110} />
        <g transform={`translate(${half * 0.95} ${-half * 0.35}) scale(${half / 230})`} className="pm-north"><path d="M0 -7L4 5L0 2L-4 5Z" /><text y={13} textAnchor="middle">N</text></g>
        <g transform={`translate(${-half * 0.96} ${half * 0.39})`} className="pm-scale"><path d={`M0 0h${half > 90 ? 50 : 20}`} strokeWidth={half / 90} /><text y={-half / 45} fontSize={half / 32}>{half > 90 ? 50 : 20} m</text></g>
      </svg>
      <div className="place-zoom"><IconButton icon={Icons.Plus} label="Zoom in" size={15} onClick={() => setHalf(h => Math.max(35, h / 1.4))} /><IconButton icon={Icons.Minus} label="Zoom out" size={15} onClick={() => setHalf(h => Math.min(PLACE_RADIUS, h * 1.4))} /></div>
      <a className="place-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">{placeCredit(place)}</a>
    </div>
  );
}
const isMinor = (r) => ['footway', 'path', 'steps', 'cycleway', 'pedestrian'].includes(r.kind);

function PlaceDialog({ place, bounds, bytes, onSave, onRemove, onClose }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const again = useRef(null);
  const [draft, setDraft] = useState(place || null);
  const text = useMemo(() => (bytes ? stepText(bytes) : null), [bytes]);
  const file = useMemo(() => { const at = text && siteLocation(text); return at && at.lat != null && (at.lat || at.lon) ? at : null; }, [text]);
  const north = useMemo(() => (text ? fileRotation(text) : null), [text]);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const run = async (what, job) => { again.current = () => run(what, job); setBusy(what); setError(null); try { await job(); } catch (err) { if (alive.current) setError(navigator.onLine === false ? 'You are offline.' : err.message); } if (alive.current) setBusy(null); };

  const pick = (r, source = 'user') => run('Loading roads and buildings around the address…', async () => {
    const map = await loadSurroundings(r.lat, r.lon);
    if (!alive.current) return;
    const next = { label: r.label, lat: r.lat, lon: r.lon, source, date: new Date().toISOString().slice(0, 10), ...map, east: 0, north: 0, rotation: north || 0, rotationSource: north == null ? 'auto-default' : 'ifc-file' };
    // Without a true north in the file the building is put parallel to its street.
    if (north == null) { const a = alignToRoad(next); if (a) next.rotation = a.rotation; }
    setResults(null);
    setDraft(next);
  });
  const search = (e) => {
    e.preventDefault();
    const q = query.trim(), at = readCoordinates(q);
    if (!q || busy) return;
    if (at) pick({ ...at, label: `${at.lat}, ${at.lon}` });
    else run('Searching…', async () => { const list = await findAddress(q); if (alive.current) setResults(list); });
  };
  const set = (patch) => setDraft(d => ({ ...d, ...patch }));
  const align = draft && alignToRoad(draft, draft.rotation);
  const known = draft ? draft.buildings.filter(b => b.source !== 'default').length : 0;
  const over = draft ? surroundings(draft, bounds).replaced : 0;
  return (
    <Modal title="Place the building at an address" subtitle="Real roads and neighbouring buildings appear around the model in the simulation" wide onClose={onClose}>
      <form className="place-search" onSubmit={search}>
        <input className="text-input" autoFocus={!place} aria-label="Address or coordinates" placeholder="Street and number, city, or 52.3579, 4.8813" value={query} onChange={e => setQuery(e.target.value)} />
        <button type="submit" className="btn btn-primary" disabled={!!busy || !query.trim()}><Icons.Search size={15} /> Search</button>
        {file && <button type="button" className="btn" disabled={!!busy} onClick={() => pick({ lat: file.lat, lon: file.lon, label: `Location in the IFC file (${file.lat.toFixed(5)}, ${file.lon.toFixed(5)})` }, 'ifc-file')}>Use the location in the file</button>}
      </form>
      <p className="pane-note">Searching sends the address, and then its coordinates, to free map services with OpenStreetMap data. Your model is not sent.</p>
      {busy && <p className="place-status" role="status"><span className="spinner sm" /> {busy}</p>}
      {error && <p className="prov-warn" role="alert"><Icons.Alert size={13} /> {error} <button type="button" className="link-btn" onClick={() => again.current()}>Try again</button></p>}
      {results && !busy && (results.length
        ? <ul className="place-results">{results.map(r => <li key={`${r.lat},${r.lon}`}><button type="button" onClick={() => pick(r)}><Icons.Pin size={15} /><span>{r.label}</span></button></li>)}</ul>
        : <p className="pane-note">No address found. Add the city, or enter coordinates.</p>)}
      {draft && !busy && !results && <>
        <p className="place-label"><Icons.Pin size={15} /> <span>{draft.label}</span> <Prov source={draft.source} /></p>
        <PlaceMap place={draft} bounds={bounds} onMove={set} />
        <div className="place-tools">
          <label><span>Turn (degrees, clockwise)</span><input type="range" min={-180} max={180} step={0.5} aria-label="Turn the building" value={draft.rotation} onChange={e => set({ rotation: Number(e.target.value), rotationSource: 'user' })} /><CommitInput number label="Rotation in degrees" min={-180} max={180} value={draft.rotation} onCommit={v => v != null && set({ rotation: v, rotationSource: 'user' })} /></label>
          <Prov source={draft.rotationSource} detail={draft.rotationSource === 'auto-default' ? 'Parallel to the nearest street, because the file has no true north.' : draft.rotationSource === 'ifc-file' ? 'True north of the file.' : ''} />
          <button type="button" className="btn btn-sm" disabled={!align} title={align ? `Parallel to ${align.road}` : 'No street near by'} onClick={() => set({ rotation: align.rotation, rotationSource: 'user' })}>Align with the street</button>
          <button type="button" className="btn btn-sm" onClick={() => set({ east: 0, north: 0 })}>Back to the address</button>
        </div>
        <p className="pane-note">Drag the blue outline to its exact spot. {over ? `${plural(over, 'existing building')} under it ${over === 1 ? 'is' : 'are'} left out. ` : ''}{plural(draft.roads.length, 'road and path section')} and {plural(draft.buildings.length, 'building')}; {known} have a height in the map, the others are drawn 7 m high. The ground is flat.</p>
      </>}
      <div className="modal-actions">
        {place && <button type="button" className="btn btn-danger" onClick={onRemove}>Remove the address</button>}
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={!draft || !!busy} onClick={() => onSave(draft)}>Place the building</button>
      </div>
    </Modal>
  );
}

Object.assign(window, { PlaceDialog });
