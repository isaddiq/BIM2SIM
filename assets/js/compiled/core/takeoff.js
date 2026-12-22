(() => {
  const MEASURES = {
    volume: { id: "volume", label: "Volume", unit: "m\xB3" },
    area: { id: "area", label: "Area", unit: "m\xB2" },
    length: { id: "length", label: "Length", unit: "m" },
    count: { id: "count", label: "Count", unit: "pcs" }
  };
  const DEFAULT_MEASURES = {
    IfcFooting: "volume",
    IfcPile: "volume",
    IfcColumn: "volume",
    IfcColumnStandardCase: "volume",
    IfcSlab: "area",
    IfcSlabStandardCase: "area",
    IfcSlabElementedCase: "area",
    IfcWall: "area",
    IfcWallStandardCase: "area",
    IfcWallElementedCase: "area",
    IfcCurtainWall: "area",
    IfcRoof: "area",
    IfcCovering: "area",
    IfcPlate: "area",
    IfcPlateStandardCase: "area",
    IfcBeam: "length",
    IfcBeamStandardCase: "length",
    IfcMember: "length",
    IfcMemberStandardCase: "length",
    IfcRailing: "length",
    IfcPipeSegment: "length",
    IfcDuctSegment: "length",
    IfcCableCarrierSegment: "length",
    IfcCableSegment: "length",
    IfcFlowSegment: "length"
  };
  const DEFAULT_TOLERANCE = 5;
  const TAKEOFF_NAMES = {
    volume: [/^NetVolume$/i, /^GrossVolume$/i, /^Volume$/i],
    area: [/^NetSideArea$/i, /^NetArea$/i, /^NetCeilingArea$/i, /^NetFloorArea$/i, /^GrossSideArea$/i, /^GrossArea$/i, /^GrossCeilingArea$/i, /^GrossFloorArea$/i, /^Area$/i],
    length: [/^Length$/i, /^NetLength$/i, /^GrossLength$/i]
  };
  function meshFaceArea(g) {
    if (!g || !g.indices || !g.indices.length) return null;
    const p = g.positions, idx = g.indices;
    const bins = /* @__PURE__ */ new Map();
    let total = 0;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
      const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz);
      if (len < 1e-12) continue;
      const k = `${Math.round(nx / len * 50)},${Math.round(ny / len * 50)},${Math.round(nz / len * 50)}`;
      bins.set(k, (bins.get(k) || 0) + len / 2);
      total += len / 2;
    }
    const best = Math.max(0, ...bins.values());
    return best > 0 && best >= total * 0.2 ? best : null;
  }
  function meshLength(g) {
    if (!g || !g.positions || g.positions.length < 9) return null;
    const p = g.positions, n = p.length / 3;
    const mean = [0, 0, 0];
    for (let i = 0; i < p.length; i++) mean[i % 3] += p[i] / n;
    const c = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i] - mean[0], y = p[i + 1] - mean[1], z = p[i + 2] - mean[2];
      c[0] += x * x;
      c[1] += y * y;
      c[2] += z * z;
      c[3] += x * y;
      c[4] += x * z;
      c[5] += y * z;
    }
    let v = [1, 0.9, 0.8];
    for (let k = 0; k < 60; k++) {
      const w = [c[0] * v[0] + c[3] * v[1] + c[4] * v[2], c[3] * v[0] + c[1] * v[1] + c[5] * v[2], c[4] * v[0] + c[5] * v[1] + c[2] * v[2]];
      const l = Math.hypot(...w);
      if (l < 1e-12) return null;
      v = w.map((q) => q / l);
    }
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < p.length; i += 3) {
      const d = p[i] * v[0] + p[i + 1] * v[1] + p[i + 2] * v[2];
      if (d < lo) lo = d;
      if (d > hi) hi = d;
    }
    return hi - lo;
  }
  const _geomCache = /* @__PURE__ */ new WeakMap();
  function geometryMeasure(el, measure) {
    if (!el.geometry) return null;
    let c = _geomCache.get(el.geometry);
    if (!c) {
      c = {};
      _geomCache.set(el.geometry, c);
    }
    if (!(measure in c)) {
      if (measure === "volume") {
        const m = meshVolume(el.geometry);
        c.volume = m.closed && m.volume > 0 ? m.volume : null;
      } else c[measure] = measure === "area" ? meshFaceArea(el.geometry) : meshLength(el.geometry);
    }
    return c[measure];
  }
  function fileMeasure(el, measure) {
    for (const re of TAKEOFF_NAMES[measure] || []) {
      for (const qs of el.quantitySets || []) {
        const q = qs.properties.find((x) => x.kind === measure && re.test(x.name) && typeof x.value === "number" && x.value > 0);
        if (q) return { value: q.value, name: `${qs.name}.${q.name}` };
      }
    }
    return null;
  }
  const GEOMETRY_METHOD = { volume: "Closed mesh volume", area: "Largest flat face direction of the mesh", length: "Mesh extent along its main axis" };
  function measureOf(ifcClass, settings) {
    const own = settings && settings.measures && settings.measures[ifcClass];
    return MEASURES[own] ? { measure: own, source: "user" } : { measure: DEFAULT_MEASURES[ifcClass] || "count", source: "auto-default" };
  }
  function takeoffElement(el, settings = {}) {
    const { measure } = measureOf(el.ifcClass, settings);
    const tolerance = settings.tolerance >= 0 ? settings.tolerance : DEFAULT_TOLERANCE;
    const base = {
      globalId: el.globalId,
      expressId: el.expressId,
      ifcClass: el.ifcClass,
      name: el.name || "",
      storeyId: el.storey ? el.storey.globalId : null,
      storey: el.storey ? el.storey.name || el.storey.longName || "" : "",
      measure,
      unit: MEASURES[measure].unit,
      wanted: measure,
      check: null,
      note: null
    };
    if (measure === "count") return { ...base, value: 1, source: "count", method: "One piece per element" };
    const file = fileMeasure(el, measure);
    const geom = geometryMeasure(el, measure);
    if (file) {
      const check = geom > 0 ? { file: file.value, geometry: geom, diff: Math.abs(file.value - geom) / geom * 100 } : null;
      if (check) check.flagged = check.diff > tolerance;
      const d = el.bbox ? [0, 1, 2].map((a) => el.bbox.max[a] - el.bbox.min[a]) : null;
      const limit = d && { volume: d[0] * d[1] * d[2], area: 2 * (d[0] * d[1] + d[1] * d[2] + d[0] * d[2]), length: Math.hypot(...d) }[measure] * 1.05 + 0.01;
      if (limit == null || file.value <= limit) return { ...base, value: file.value, source: "ifc-file", method: file.name, check };
      if (geom > 0) return { ...base, value: geom, source: "ifc-geometry", method: GEOMETRY_METHOD[measure], check, note: `${file.name} = ${Number(file.value.toPrecision(6))} ${base.unit} was not used: it is larger than the element itself. The file may state the wrong unit.` };
    }
    if (geom > 0) return { ...base, value: geom, source: "ifc-geometry", method: GEOMETRY_METHOD[measure], note: file ? `${file.name} was not used.` : null };
    return { ...base, measure: "count", unit: MEASURES.count.unit, value: 1, source: "count", method: "One piece per element", note: `No ${MEASURES[measure].label.toLowerCase()} in the file or from the geometry` };
  }
  function takeoffModel(model, settings = {}) {
    const items = model.elements.filter((e) => isPhysicalElement(e)).map((el) => takeoffElement(el, settings));
    const byGid = /* @__PURE__ */ new Map();
    items.forEach((it) => {
      if (it.globalId) byGid.set(it.globalId, it);
    });
    return {
      items,
      byGid,
      flagged: items.filter((i) => i.check && i.check.flagged),
      countOnly: items.filter((i) => i.wanted !== "count" && i.measure === "count"),
      bySource: { "ifc-file": 0, "ifc-geometry": 0, count: 0, ...items.reduce((a, i) => {
        a[i.source] = (a[i.source] || 0) + 1;
        return a;
      }, {}) }
    };
  }
  function sumTakeoff(items) {
    const out = {};
    items.forEach((i) => {
      const o = out[i.unit] || (out[i.unit] = { unit: i.unit, measure: i.measure, value: 0, elements: 0, sources: {} });
      o.value += i.value;
      o.elements++;
      o.sources[i.source] = (o.sources[i.source] || 0) + 1;
    });
    return Object.values(out);
  }
  function takeoffCsv(items) {
    const head = ["GlobalId", "IfcClass", "Name", "Storey", "Measure", "Quantity", "Unit", "Source", "Method", "FileValue", "GeometryValue", "Difference_percent", "Flagged", "Note"];
    const n = (v) => v == null ? "" : Number(v.toPrecision(8));
    return [head.join(",")].concat(items.map((i) => [
      i.globalId,
      i.ifcClass,
      i.name,
      i.storey,
      i.measure,
      n(i.value),
      i.unit,
      i.source,
      i.method,
      n(i.check && i.check.file),
      n(i.check && i.check.geometry),
      i.check ? i.check.diff.toFixed(1) : "",
      i.check ? i.check.flagged ? "yes" : "no" : "",
      i.note
    ].map(csvCellPlain).join(","))).join("\n");
  }
  const PROVENANCE_LABEL = {
    "ifc-file": "IFC file",
    "ifc-geometry": "IFC geometry",
    count: "Count",
    rule: "Rule",
    "auto-default": "Example default",
    user: "You",
    csv: "CSV file",
    mspdi: "Project XML",
    dataset: "Dataset"
  };
  const PROVENANCE_HELP = {
    "ifc-file": "Read from the IFC file.",
    "ifc-geometry": "Measured on the 3D geometry in the IFC file.",
    count: "Neither the file nor the geometry gives this quantity, so elements are only counted.",
    rule: "Calculated by a rule from other values.",
    "auto-default": "An example value, not project data. Replace it with your own.",
    user: "Entered or changed by you.",
    csv: "Read from an imported CSV file.",
    mspdi: "Read from an imported Project XML file.",
    dataset: "From a published dataset; source and date are shown with the value."
  };
  Object.assign(window, {
    MEASURES,
    DEFAULT_MEASURES,
    DEFAULT_TOLERANCE,
    PROVENANCE_LABEL,
    PROVENANCE_HELP,
    meshFaceArea,
    meshLength,
    measureOf,
    takeoffElement,
    takeoffModel,
    sumTakeoff,
    takeoffCsv
  });
})();
