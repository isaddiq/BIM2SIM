(() => {
  const TIMEOUT_MS = 15e3;
  const get = async (url, signal, options = {}) => {
    const res = await fetch(url, { ...options, signal });
    if (!res.ok) throw new Error(`error ${res.status}`);
    return res;
  };
  async function firstOf(sources, patience) {
    const reasons = [], stops = [];
    return new Promise((resolve, reject) => {
      let next = 0, open = 0, done = false, timer = 0;
      const finish = (fn, v) => {
        done = true;
        clearTimeout(timer);
        stops.forEach((s) => s.abort());
        fn(v);
      };
      const start = () => {
        clearTimeout(timer);
        if (done || next >= sources.length) return;
        const s = sources[next++], stop = new AbortController(), limit = setTimeout(() => stop.abort(), TIMEOUT_MS);
        stops.push(stop);
        open++;
        timer = setTimeout(start, patience);
        s.run(stop.signal).then((v) => {
          clearTimeout(limit);
          if (!done) finish(resolve, v);
        }, (e) => {
          clearTimeout(limit);
          if (done) return;
          reasons.push(`${s.name}: ${stop.signal.aborted ? "no answer" : /^(error|no )/.test(e.message) ? e.message : "not reachable"}`);
          open--;
          if (next < sources.length) {
            if (!open) start();
          } else if (!open) finish(reject, new Error(reasons.join(", ")));
        });
      };
      start();
    });
  }
  const nominatim = (q) => ({ name: "Nominatim", run: async (signal) => {
    const list = await (await get(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(q)}`, signal)).json();
    return list.map((r) => ({ label: r.display_name, lat: Number(r.lat), lon: Number(r.lon) }));
  } });
  const photon = (q) => ({ name: "Photon", run: async (signal) => {
    const list = (await (await get(`https://photon.komoot.io/api/?limit=5&q=${encodeURIComponent(q)}`, signal)).json()).features || [];
    return list.map(({ properties: p, geometry: g }) => ({ label: [...new Set([p.name, [p.street, p.housenumber].filter(Boolean).join(" "), [p.postcode, p.city || p.county].filter(Boolean).join(" "), p.state, p.country].filter(Boolean))].join(", "), lat: g.coordinates[1], lon: g.coordinates[0] }));
  } });
  async function findAddress(q) {
    const some = (s) => ({ ...s, run: async (signal) => {
      const list = await s.run(signal);
      if (!list.length) throw new Error("no result");
      return list;
    } });
    try {
      return await firstOf([some(nominatim(q)), some(photon(q))], 4e3);
    } catch (e) {
      if (/no result/.test(e.message)) return [];
      throw new Error(`The address search did not answer (${e.message}). Try again, or enter coordinates.`);
    }
  }
  const TILE_SERVERS = [
    { name: "OpenFreeMap", schema: "openmaptiles", credit: "OpenFreeMap \xA9 OpenMapTiles, data \xA9 OpenStreetMap contributors", template: async (signal) => (await (await get("https://tiles.openfreemap.org/planet", signal)).json()).tiles[0] },
    { name: "VersaTiles", schema: "shortbread", credit: PLACE_CREDIT, template: async () => "https://tiles.versatiles.org/tiles/osm/{z}/{x}/{y}" }
  ];
  const tileSource = (server, at) => ({ name: server.name, run: async (signal) => {
    const url = await server.template(signal);
    const tiles = await Promise.all(tilesAround(at.lat, at.lon, PLACE_RADIUS).map(async ({ x, y }) => {
      const res = await get(url.replace("{z}", TILE_ZOOM).replace("{x}", x).replace("{y}", y), signal);
      return { x, y, bytes: new Uint8Array(await res.arrayBuffer()) };
    }));
    return { ...readPlace(tileElements(tiles, server.schema), at), via: server.name, credit: server.credit };
  } });
  const overpass = (host, at) => ({ name: host, run: async (signal) => {
    const text = await (await get(`https://${host}/api/interpreter`, signal, { method: "POST", body: new URLSearchParams({ data: placeQuery(at.lat, at.lon) }) })).text();
    if (text[0] !== "{") throw new Error("error page");
    return { ...readPlace(JSON.parse(text), at), via: "Overpass", credit: PLACE_CREDIT };
  } });
  async function loadSurroundings(lat, lon) {
    const at = { lat, lon };
    try {
      return await firstOf([...TILE_SERVERS.map((s) => tileSource(s, at)), overpass("overpass-api.de", at), overpass("overpass.private.coffee", at)], 5e3);
    } catch (e) {
      throw new Error(`None of the free map services could be reached (${e.message}). Check the connection and any ad blocker, then try again.`);
    }
  }
  const MAP_FILL = { water: "pm-water", forest: "pm-forest", green: "pm-green", paved: "pm-paved" };
  function PlaceMap({ place, bounds, onMove }) {
    const [half, setHalf] = useState(110);
    const [drag, setDrag] = useState(null);
    const ref = useRef(null);
    const at = drag ? { ...place, east: drag.east, north: drag.north } : place;
    const f = placeFrame(at, bounds);
    const outline = [[bounds.min[0], bounds.min[2]], [bounds.max[0], bounds.min[2]], [bounds.max[0], bounds.max[2]], [bounds.min[0], bounds.max[2]]].map(f.toMap);
    const d = (pts, close) => `${pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${(-p[1]).toFixed(1)}`).join("")}${close ? "Z" : ""}`;
    const base = useMemo(() => /* @__PURE__ */ React.createElement("g", null, place.areas.map((a, i) => /* @__PURE__ */ React.createElement("path", { key: `a${i}`, d: d(a.pts, true), className: MAP_FILL[a.kind] })), [...place.roads].sort((a, b) => a.width - b.width).map((r, i) => /* @__PURE__ */ React.createElement("path", { key: `r${i}`, d: d(r.pts), className: "pm-road", "data-kind": isMinor(r) ? "minor" : "street", strokeWidth: r.width }, r.name && /* @__PURE__ */ React.createElement("title", null, r.name))), place.buildings.map((b, i) => /* @__PURE__ */ React.createElement("path", { key: `b${i}`, d: d(b.pts, true), className: "pm-building" }))), [place.areas, place.roads, place.buildings]);
    const point = (e) => {
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ref.current.getScreenCTM().inverse());
      return [p.x, -p.y];
    };
    const round = (v) => Math.round(v * 10) / 10;
    const down = (e) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      const s = point(e);
      setDrag({ dx: place.east - s[0], dy: place.north - s[1], east: place.east, north: place.north });
    };
    const move = (e) => {
      if (drag) {
        const p = point(e);
        setDrag((g) => ({ ...g, east: round(p[0] + g.dx), north: round(p[1] + g.dy) }));
      }
    };
    const up = () => {
      if (drag) {
        onMove({ east: drag.east, north: drag.north });
        setDrag(null);
      }
    };
    const key = (e) => {
      const s = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      if (s) {
        e.preventDefault();
        onMove({ east: place.east + s[0], north: place.north + s[1] });
      }
    };
    return /* @__PURE__ */ React.createElement("div", { className: "place-map" }, /* @__PURE__ */ React.createElement("svg", { ref, viewBox: `${-half} ${-half * 0.42} ${half * 2} ${half * 0.84}`, role: "group", "aria-label": "Map around the address" }, base, /* @__PURE__ */ React.createElement("circle", { r: half / 60, className: "pm-pin" }), /* @__PURE__ */ React.createElement("path", { d: d(outline, true), className: "pm-model", tabIndex: 0, role: "button", "aria-label": "The building. Drag it, or use the arrow keys to move it by one metre.", onPointerDown: down, onPointerMove: move, onPointerUp: up, onKeyDown: key, strokeWidth: half / 110 }), /* @__PURE__ */ React.createElement("g", { transform: `translate(${half * 0.95} ${-half * 0.35}) scale(${half / 230})`, className: "pm-north" }, /* @__PURE__ */ React.createElement("path", { d: "M0 -7L4 5L0 2L-4 5Z" }), /* @__PURE__ */ React.createElement("text", { y: 13, textAnchor: "middle" }, "N")), /* @__PURE__ */ React.createElement("g", { transform: `translate(${-half * 0.96} ${half * 0.39})`, className: "pm-scale" }, /* @__PURE__ */ React.createElement("path", { d: `M0 0h${half > 90 ? 50 : 20}`, strokeWidth: half / 90 }), /* @__PURE__ */ React.createElement("text", { y: -half / 45, fontSize: half / 32 }, half > 90 ? 50 : 20, " m"))), /* @__PURE__ */ React.createElement("div", { className: "place-zoom" }, /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.Plus, label: "Zoom in", size: 15, onClick: () => setHalf((h) => Math.max(35, h / 1.4)) }), /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.Minus, label: "Zoom out", size: 15, onClick: () => setHalf((h) => Math.min(PLACE_RADIUS, h * 1.4)) })), /* @__PURE__ */ React.createElement("a", { className: "place-credit", href: "https://www.openstreetmap.org/copyright", target: "_blank", rel: "noopener noreferrer" }, placeCredit(place)));
  }
  const isMinor = (r) => ["footway", "path", "steps", "cycleway", "pedestrian"].includes(r.kind);
  function PlaceDialog({ place, bounds, bytes, onSave, onRemove, onClose }) {
    const [query, setQuery] = useState("");
    const [results, setResults] = useState(null);
    const [busy, setBusy] = useState(null);
    const [error, setError] = useState(null);
    const again = useRef(null);
    const [draft, setDraft] = useState(place || null);
    const text = useMemo(() => bytes ? stepText(bytes) : null, [bytes]);
    const file = useMemo(() => {
      const at = text && siteLocation(text);
      return at && at.lat != null && (at.lat || at.lon) ? at : null;
    }, [text]);
    const north = useMemo(() => text ? fileRotation(text) : null, [text]);
    const alive = useRef(true);
    useEffect(() => {
      alive.current = true;
      return () => {
        alive.current = false;
      };
    }, []);
    const run = async (what, job) => {
      again.current = () => run(what, job);
      setBusy(what);
      setError(null);
      try {
        await job();
      } catch (err) {
        if (alive.current) setError(navigator.onLine === false ? "You are offline." : err.message);
      }
      if (alive.current) setBusy(null);
    };
    const pick = (r, source = "user") => run("Loading roads and buildings around the address\u2026", async () => {
      const map = await loadSurroundings(r.lat, r.lon);
      if (!alive.current) return;
      const next = { label: r.label, lat: r.lat, lon: r.lon, source, date: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10), ...map, east: 0, north: 0, rotation: north || 0, rotationSource: north == null ? "auto-default" : "ifc-file" };
      if (north == null) {
        const a = alignToRoad(next);
        if (a) next.rotation = a.rotation;
      }
      setResults(null);
      setDraft(next);
    });
    const search = (e) => {
      e.preventDefault();
      const q = query.trim(), at = readCoordinates(q);
      if (!q || busy) return;
      if (at) pick({ ...at, label: `${at.lat}, ${at.lon}` });
      else run("Searching\u2026", async () => {
        const list = await findAddress(q);
        if (alive.current) setResults(list);
      });
    };
    const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
    const align = draft && alignToRoad(draft, draft.rotation);
    const known = draft ? draft.buildings.filter((b) => b.source !== "default").length : 0;
    const over = draft ? surroundings(draft, bounds).replaced : 0;
    return /* @__PURE__ */ React.createElement(Modal, { title: "Place the building at an address", subtitle: "Real roads and neighbouring buildings appear around the model in the simulation", wide: true, onClose }, /* @__PURE__ */ React.createElement("form", { className: "place-search", onSubmit: search }, /* @__PURE__ */ React.createElement("input", { className: "text-input", autoFocus: !place, "aria-label": "Address or coordinates", placeholder: "Street and number, city, or 52.3579, 4.8813", value: query, onChange: (e) => setQuery(e.target.value) }), /* @__PURE__ */ React.createElement("button", { type: "submit", className: "btn btn-primary", disabled: !!busy || !query.trim() }, /* @__PURE__ */ React.createElement(Icons.Search, { size: 15 }), " Search"), file && /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn", disabled: !!busy, onClick: () => pick({ lat: file.lat, lon: file.lon, label: `Location in the IFC file (${file.lat.toFixed(5)}, ${file.lon.toFixed(5)})` }, "ifc-file") }, "Use the location in the file")), /* @__PURE__ */ React.createElement("p", { className: "pane-note" }, "Searching sends the address, and then its coordinates, to free map services with OpenStreetMap data. Your model is not sent."), busy && /* @__PURE__ */ React.createElement("p", { className: "place-status", role: "status" }, /* @__PURE__ */ React.createElement("span", { className: "spinner sm" }), " ", busy), error && /* @__PURE__ */ React.createElement("p", { className: "prov-warn", role: "alert" }, /* @__PURE__ */ React.createElement(Icons.Alert, { size: 13 }), " ", error, " ", /* @__PURE__ */ React.createElement("button", { type: "button", className: "link-btn", onClick: () => again.current() }, "Try again")), results && !busy && (results.length ? /* @__PURE__ */ React.createElement("ul", { className: "place-results" }, results.map((r) => /* @__PURE__ */ React.createElement("li", { key: `${r.lat},${r.lon}` }, /* @__PURE__ */ React.createElement("button", { type: "button", onClick: () => pick(r) }, /* @__PURE__ */ React.createElement(Icons.Pin, { size: 15 }), /* @__PURE__ */ React.createElement("span", null, r.label))))) : /* @__PURE__ */ React.createElement("p", { className: "pane-note" }, "No address found. Add the city, or enter coordinates.")), draft && !busy && !results && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("p", { className: "place-label" }, /* @__PURE__ */ React.createElement(Icons.Pin, { size: 15 }), " ", /* @__PURE__ */ React.createElement("span", null, draft.label), " ", /* @__PURE__ */ React.createElement(Prov, { source: draft.source })), /* @__PURE__ */ React.createElement(PlaceMap, { place: draft, bounds, onMove: set }), /* @__PURE__ */ React.createElement("div", { className: "place-tools" }, /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("span", null, "Turn (degrees, clockwise)"), /* @__PURE__ */ React.createElement("input", { type: "range", min: -180, max: 180, step: 0.5, "aria-label": "Turn the building", value: draft.rotation, onChange: (e) => set({ rotation: Number(e.target.value), rotationSource: "user" }) }), /* @__PURE__ */ React.createElement(CommitInput, { number: true, label: "Rotation in degrees", min: -180, max: 180, value: draft.rotation, onCommit: (v) => v != null && set({ rotation: v, rotationSource: "user" }) })), /* @__PURE__ */ React.createElement(Prov, { source: draft.rotationSource, detail: draft.rotationSource === "auto-default" ? "Parallel to the nearest street, because the file has no true north." : draft.rotationSource === "ifc-file" ? "True north of the file." : "" }), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm", disabled: !align, title: align ? `Parallel to ${align.road}` : "No street near by", onClick: () => set({ rotation: align.rotation, rotationSource: "user" }) }, "Align with the street"), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm", onClick: () => set({ east: 0, north: 0 }) }, "Back to the address")), /* @__PURE__ */ React.createElement("p", { className: "pane-note" }, "Drag the blue outline to its exact spot. ", over ? `${plural(over, "existing building")} under it ${over === 1 ? "is" : "are"} left out. ` : "", plural(draft.roads.length, "road and path section"), " and ", plural(draft.buildings.length, "building"), "; ", known, " have a height in the map, the others are drawn 7 m high. The ground is flat.")), /* @__PURE__ */ React.createElement("div", { className: "modal-actions" }, place && /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-danger", onClick: onRemove }, "Remove the address"), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn", onClick: onClose }, "Cancel"), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-primary", disabled: !draft || !!busy, onClick: () => onSave(draft) }, "Place the building")));
  }
  Object.assign(window, { PlaceDialog });
})();
