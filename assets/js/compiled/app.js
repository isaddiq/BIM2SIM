(() => {
  const APP_NAME = "BIM2SIM";
  const APP_TAGLINE = "From IFC model to 4D simulation";
  const SAMPLES = [
    {
      id: "research-centre",
      name: "Research centre",
      file: "ResearchCentre.ifc",
      url: "assets/ifc/ResearchCentre.ifc",
      size: "1.2 MB",
      facts: "One four-storey building (IFC4) with base quantities, material layer, constituent and profile sets with densities, 40 steel IPE 300 beams, doors and windows in their openings, and a project classification.",
      credit: "Generated with IfcOpenShell for this project, MIT licence. Manufacturer data are illustrative.",
      creditUrl: "https://github.com/isaddiq/BIM2SIM/blob/main/LICENSE",
      bundled: true,
      downloadable: true
    },
    {
      id: "sample-4d",
      name: "Pavilion with a schedule",
      file: "Sample4D.ifc",
      url: "assets/ifc/Sample4D.ifc",
      size: "137 KB",
      facts: "A two-storey building (IFC4) that carries its own schedule: 21 activities with planned dates, some actual dates, links with lags, a working calendar and a handover milestone. Every quantity has a known value.",
      credit: "Generated with scripts/make_sample_4d.py for this project, MIT licence. Building and dates are invented.",
      creditUrl: "https://github.com/isaddiq/BIM2SIM/blob/main/scripts/make_sample_4d.py",
      bundled: true,
      downloadable: true
    }
  ];
  const SOURCE_REPO_URL = "https://github.com/isaddiq/BIM2SIM";
  const AUTHOR_URL = "https://isaddiq.github.io/";
  const COFFEE_URL = "https://buymeacoffee.com/saddiqr97z";
  const SLAB_CLASSES = ["IfcSlab", "IfcSlabStandardCase", "IfcSlabElementedCase", "IfcCovering", "IfcRoof"];
  const CATEGORY_COLORS = {
    light: { architecture: "#257de0", structure: "#f47230", mep: "#00b894", furnishing: "#f2a600", circulation: "#ee7fac", spaces: "#008a17", other: "#8e9b96" },
    dark: { architecture: "#338ced", structure: "#e76624", mep: "#00a888", furnishing: "#d28e05", circulation: "#e24d8b", spaces: "#0aac23", other: "#7c8a85" }
  };
  const STORAGE = { layout: "bim2sim-layout", theme: "bim2sim-theme", viewLayout: "bim2sim-view-layout", prefs: "bim2sim-prefs" };
  const DEFAULT_LAYOUT = { left: 320, right: 360, bottom: 220, chart: 430, strip: 250, bottomCollapsed: false, navCollapsed: false };
  const DEFAULT_PREFS = { autosave: true, autosaveDelay: 5, showAxes: true, showEdges: false };
  function readStorage(key) {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }
  function writeStorage(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (e) {
    }
  }
  function readJSON(key, fallback) {
    try {
      const v = JSON.parse(readStorage(key) || "null");
      return v && typeof v === "object" ? { ...fallback, ...v } : fallback;
    } catch (e) {
      return fallback;
    }
  }
  function initialLayout() {
    const p = readJSON(STORAGE.layout, DEFAULT_LAYOUT);
    return {
      left: clamp(Number(p.left) || DEFAULT_LAYOUT.left, 240, 520),
      right: clamp(Number(p.right) || DEFAULT_LAYOUT.right, 280, 620),
      bottom: clamp(Number(p.bottom) || DEFAULT_LAYOUT.bottom, 120, 480),
      chart: clamp(Number(p.chart) || DEFAULT_LAYOUT.chart, 160, 1200),
      strip: clamp(Number(p.strip) || DEFAULT_LAYOUT.strip, 90, 800),
      bottomCollapsed: !!p.bottomCollapsed,
      navCollapsed: !!p.navCollapsed
    };
  }
  function systemTheme() {
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  function moduleFromHash() {
    const id = (location.hash || "").replace(/^#\/?/, "");
    return [...MODULES, SETTINGS_MODULE].some((m) => m.id === id) ? id : "overview";
  }
  function formatTime(d) {
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  function viewerSignature(v) {
    return JSON.stringify([v.savedViews, v.selectionSets, v.annotations, v.measurements]);
  }
  function dataSignature(viewer, modules) {
    return `${viewerSignature(viewer)}|${JSON.stringify(modules || {})}`;
  }
  const SCHEDULE_MODULES = ["activities", "sequencing", "gantt", "simulation"];
  const WORKSPACE_MODULES = ["viewer", "quantities", ...SCHEDULE_MODULES];
  const TABLE_MODULES = ["quantities", "activities", "sequencing"];
  const CHART_HEIGHT = { gantt: "chart", simulation: "strip" };
  const MODULE_MODE = { quantities: "material", activities: "trade", sequencing: "trade", gantt: "trade" };
  const NO_MODES = [];
  const QUANTITY_MODES = ["material"];
  let ifcParseCount = 0;
  function BrandMark({ size = 32 }) {
    return /* @__PURE__ */ React.createElement("img", { className: "brand-mark", src: "assets/logos/bim2sim-mark.svg", width: size, height: size, alt: "" });
  }
  function TopBar(props) {
    const {
      model,
      project,
      saveStatus,
      onRename,
      onNew,
      onOpen,
      onSave,
      onSaveAs,
      onImport,
      exportItems,
      onSearch,
      searchRef,
      processing,
      onHelp,
      theme,
      onToggleTheme,
      onLoadSample,
      onHome,
      isHome,
      onAuto
    } = props;
    const [q, setQ] = useState("");
    const [focused, setFocused] = useState(false);
    const [menu, setMenu] = useState(false);
    const menuRef = useRef(null);
    useEffect(() => {
      if (!menu) return;
      const close = (e) => {
        var _a;
        if (!((_a = menuRef.current) == null ? void 0 : _a.contains(e.target))) setMenu(false);
      };
      const esc = (e) => {
        if (e.key === "Escape") setMenu(false);
      };
      window.addEventListener("pointerdown", close);
      window.addEventListener("keydown", esc);
      return () => {
        window.removeEventListener("pointerdown", close);
        window.removeEventListener("keydown", esc);
      };
    }, [menu]);
    useEffect(() => {
      if (!model) setQ("");
    }, [model]);
    const submit = (value) => {
      setQ(value);
      onSearch(value);
    };
    return /* @__PURE__ */ React.createElement("header", { className: "topbar" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "brand", onClick: onHome, "aria-label": `${APP_NAME} overview`, title: `${APP_NAME} \xB7 ${APP_TAGLINE}` }, /* @__PURE__ */ React.createElement(BrandMark, null), /* @__PURE__ */ React.createElement("span", { className: "brand-text" }, /* @__PURE__ */ React.createElement("span", { className: "brand-name", "aria-label": "BIM2SIM" }, "BIM2", /* @__PURE__ */ React.createElement("span", { className: "brand-sim" }, "SIM")), /* @__PURE__ */ React.createElement("span", { className: "brand-tag" }, APP_TAGLINE))), /* @__PURE__ */ React.createElement("span", { className: "tb-sep" }), /* @__PURE__ */ React.createElement(ProjectTitle, { name: project.name, onRename, status: saveStatus }), /* @__PURE__ */ React.createElement("div", { className: "tb-group", role: "group", "aria-label": "Project" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-ghost tb-btn", onClick: onNew, title: "New project" }, /* @__PURE__ */ React.createElement(Icons.FilePlus, { size: 15 }), /* @__PURE__ */ React.createElement("span", { className: "tb-label" }, "New")), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-ghost tb-btn", onClick: onOpen, title: "Open project" }, /* @__PURE__ */ React.createElement(Icons.FolderOpen, { size: 15 }), /* @__PURE__ */ React.createElement("span", { className: "tb-label" }, "Open")), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-ghost tb-btn", onClick: onSave, disabled: !model, title: "Save project (Ctrl+S)" }, /* @__PURE__ */ React.createElement(Icons.Save, { size: 15 }), /* @__PURE__ */ React.createElement("span", { className: "tb-label" }, "Save")), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-ghost tb-btn tb-saveas", onClick: onSaveAs, disabled: !model, title: "Save as a new project" }, /* @__PURE__ */ React.createElement("span", { className: "tb-label" }, "Save as\u2026"))), /* @__PURE__ */ React.createElement("div", { className: "topbar-spacer" }), /* @__PURE__ */ React.createElement("div", { className: "search", "data-disabled": !model }, /* @__PURE__ */ React.createElement(Icons.Search, { size: 15 }), /* @__PURE__ */ React.createElement(
      "input",
      {
        ref: searchRef,
        type: "search",
        "aria-label": "Search the model",
        placeholder: "Search classes, names, GlobalIds\u2026",
        value: q,
        disabled: !model,
        onFocus: () => setFocused(true),
        onBlur: () => setTimeout(() => setFocused(false), 150),
        onChange: (e) => setQ(e.target.value),
        onKeyDown: (e) => {
          if (e.key === "Enter") onSearch(q);
          if (e.key === "Escape") {
            setQ("");
            onSearch("");
            e.currentTarget.blur();
          }
        }
      }
    ), q ? /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.X, label: "Clear search", size: 13, className: "sm", onClick: () => submit("") }) : /* @__PURE__ */ React.createElement("kbd", null, "Ctrl K"), focused && !q && model && /* @__PURE__ */ React.createElement("div", { className: "search-hints", role: "listbox", "aria-label": "Search examples" }, SEARCH_EXAMPLES.map(([ex, what]) => /* @__PURE__ */ React.createElement("button", { key: ex, type: "button", role: "option", onMouseDown: (e) => {
      e.preventDefault();
      submit(ex);
    } }, /* @__PURE__ */ React.createElement("code", null, ex), /* @__PURE__ */ React.createElement("span", null, what))))), /* @__PURE__ */ React.createElement("button", { type: "button", className: `btn tb-btn ${model ? "btn-primary" : ""}`, disabled: !model, onClick: onAuto, title: model ? "Generate activities, links, dates and the simulation from the model" : "Open a model first" }, /* @__PURE__ */ React.createElement(Icons.Play, { size: 15 }), /* @__PURE__ */ React.createElement("span", { className: "tb-label" }, "Auto-generate 4D")), /* @__PURE__ */ React.createElement("button", { type: "button", className: `btn tb-btn ${model ? "" : "btn-primary"}`, onClick: onImport, title: "Import an IFC file (O)" }, /* @__PURE__ */ React.createElement(Icons.Upload, { size: 15 }), /* @__PURE__ */ React.createElement("span", { className: "tb-label" }, "Import IFC")), /* @__PURE__ */ React.createElement(ExportMenu, { disabled: !model, items: exportItems }), processing && /* @__PURE__ */ React.createElement("span", { className: "proc-chip", "data-state": processing.state, role: "status", title: processing.title || processing.text }, processing.state === "busy" ? /* @__PURE__ */ React.createElement("span", { className: "spinner sm" }) : /* @__PURE__ */ React.createElement(Icons.Check, { size: 13 }), /* @__PURE__ */ React.createElement("span", { className: "proc-text" }, processing.text)), /* @__PURE__ */ React.createElement("div", { className: "topbar-tools" }, /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.Help, label: "Help", shortcut: "?", onClick: onHelp }), /* @__PURE__ */ React.createElement(IconButton, { icon: theme === "dark" ? Icons.Sun : Icons.Moon, label: theme === "dark" ? "Use light theme" : "Use dark theme", onClick: onToggleTheme }), /* @__PURE__ */ React.createElement("div", { className: "menu-anchor", ref: menuRef }, /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.More, label: "More", "aria-haspopup": "menu", "aria-expanded": menu, onClick: () => setMenu((v) => !v) }), menu && /* @__PURE__ */ React.createElement("div", { className: "menu", role: "menu" }, SAMPLES.map((smp) => /* @__PURE__ */ React.createElement("button", { key: smp.id, type: "button", role: "menuitem", onClick: () => {
      setMenu(false);
      onLoadSample(smp);
    } }, /* @__PURE__ */ React.createElement(Icons.Cube, { size: 15 }), " Open sample: ", smp.name)), /* @__PURE__ */ React.createElement("div", { className: "menu-sep" }), /* @__PURE__ */ React.createElement("a", { role: "menuitem", href: SOURCE_REPO_URL, target: "_blank", rel: "noopener noreferrer" }, /* @__PURE__ */ React.createElement(Icons.Github, { size: 15 }), " Source code ", /* @__PURE__ */ React.createElement(Icons.External, { size: 12, className: "trail" })), /* @__PURE__ */ React.createElement("a", { role: "menuitem", href: AUTHOR_URL, target: "_blank", rel: "noopener noreferrer" }, /* @__PURE__ */ React.createElement(Icons.Globe, { size: 15 }), " Author ", /* @__PURE__ */ React.createElement(Icons.External, { size: 12, className: "trail" })))), isHome ? /* @__PURE__ */ React.createElement("a", { className: "coffee-btn", href: COFFEE_URL, target: "_blank", rel: "noopener noreferrer", title: "Support BIM2SIM on Buy Me a Coffee" }, /* @__PURE__ */ React.createElement(Icons.Coffee, { size: 16 }), /* @__PURE__ */ React.createElement("span", null, "Buy me a coffee")) : /* @__PURE__ */ React.createElement("a", { className: "icon-btn coffee-icon", href: COFFEE_URL, target: "_blank", rel: "noopener noreferrer", "aria-label": "Buy me a coffee", title: "Buy me a coffee" }, /* @__PURE__ */ React.createElement(Icons.Coffee, { size: 16 }))));
  }
  function SaveAsDialog({ initial, onClose, onSave }) {
    const [name, setName] = useState(initial);
    return /* @__PURE__ */ React.createElement(Modal, { title: "Save as a new project", onClose }, /* @__PURE__ */ React.createElement("form", { onSubmit: (e) => {
      e.preventDefault();
      if (name.trim()) onSave(name.trim());
    } }, /* @__PURE__ */ React.createElement("label", { className: "field-label", htmlFor: "saveas-name" }, "Project name"), /* @__PURE__ */ React.createElement("input", { id: "saveas-name", className: "text-input", autoFocus: true, maxLength: 120, value: name, onChange: (e) => setName(e.target.value) }), /* @__PURE__ */ React.createElement("p", { className: "pane-note" }, "You continue working on the copy. The original project stays in Open project as it was last saved."), /* @__PURE__ */ React.createElement("div", { className: "modal-actions" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn", onClick: onClose }, "Cancel"), /* @__PURE__ */ React.createElement("button", { type: "submit", className: "btn btn-primary", disabled: !name.trim() }, "Save copy"))));
  }
  function App() {
    const [themePref, setThemePref] = useState(() => {
      const t = readStorage(STORAGE.theme);
      return t === "light" || t === "dark" ? t : "system";
    });
    const [sysTheme, setSysTheme] = useState(systemTheme);
    const theme = themePref === "system" ? sysTheme : themePref;
    const [prefs, setPrefs] = useState(() => readJSON(STORAGE.prefs, DEFAULT_PREFS));
    const [layout, setLayout] = useState(initialLayout);
    const [viewLayout, setViewLayoutState] = useState(() => ["3d", "split", "plan"].includes(readStorage(STORAGE.viewLayout)) ? readStorage(STORAGE.viewLayout) : "3d");
    const [project, setProject] = useState(() => createProject());
    const [saved, setSaved] = useState(null);
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState(null);
    const [model, setModel] = useState(null);
    const [modelSha, setModelSha] = useState(null);
    const [secondaryReady, setSecondaryReady] = useState(false);
    const [loading, setLoading] = useState(null);
    const [recent, setRecent] = useState(null);
    const [storeError, setStoreError] = useState(null);
    const filesRef = useRef(/* @__PURE__ */ new Map());
    const [module, setModuleState] = useState(moduleFromHash);
    const [modal, setModal] = useState(null);
    const [confirmReq, setConfirmReq] = useState(null);
    const [viewMode, setViewMode] = useState("shaded");
    const [showEdges, setShowEdges] = useState(() => !!prefs.showEdges);
    const [showAxes, setShowAxes] = useState(() => prefs.showAxes !== false);
    const [showSpaces, setShowSpaces] = useState(false);
    const [explode, setExplode] = useState(0);
    const [sectionEnabled, setSectionEnabled] = useState(false);
    const [sectionBox, setSectionBox] = useState(null);
    const [measureMode, setMeasureMode] = useState(false);
    const [annoMode, setAnnoMode] = useState(false);
    const [levelId, setLevelId] = useState("all");
    const [planCut, setPlanCut] = useState({ enabled: false, y: 0 });
    const [slabsTransparent, setSlabsTransparent] = useState(false);
    const [planLevel, setPlanLevel] = useState(null);
    const [colorMode, setColorMode] = useState("normal");
    const [matFilter, setMatFilter] = useState({});
    const [matRow, setMatRow] = useState(null);
    const [leftTab, setLeftTab] = useState("spatial");
    const [log, setLog] = useState([]);
    const [toasts, setToasts] = useState([]);
    const [contextMenu, setContextMenu] = useState(null);
    const [viewerState, dispatch] = useReducer(viewerStateReducer, void 0, initialViewerState);
    const fileInputRef = useRef(null);
    const viewerRef = useRef(null);
    const bodyRef = useRef(null);
    const searchRef = useRef(null);
    const modelRef = useRef(null);
    modelRef.current = model;
    useEffect(() => {
      document.documentElement.setAttribute("data-theme", theme);
      writeStorage(STORAGE.theme, themePref);
    }, [theme, themePref]);
    useEffect(() => {
      if (!window.matchMedia) return;
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      const on = () => setSysTheme(mq.matches ? "dark" : "light");
      mq.addEventListener ? mq.addEventListener("change", on) : mq.addListener(on);
      return () => {
        mq.removeEventListener ? mq.removeEventListener("change", on) : mq.removeListener(on);
      };
    }, []);
    useEffect(() => {
      writeStorage(STORAGE.layout, JSON.stringify(layout));
    }, [layout]);
    useEffect(() => {
      writeStorage(STORAGE.prefs, JSON.stringify(prefs));
    }, [prefs]);
    useEffect(() => {
      setShowAxes(prefs.showAxes !== false);
    }, [prefs.showAxes]);
    useEffect(() => {
      setShowEdges(!!prefs.showEdges);
    }, [prefs.showEdges]);
    const setModule = useCallback((id) => {
      setModuleState(id);
      if (moduleFromHash() !== id || !location.hash) history.replaceState(null, "", `#${id}`);
    }, []);
    useEffect(() => {
      const on = () => setModuleState(moduleFromHash());
      window.addEventListener("hashchange", on);
      return () => window.removeEventListener("hashchange", on);
    }, []);
    useEffect(() => {
      setTimeout(() => {
        var _a;
        return (_a = viewerRef.current) == null ? void 0 : _a.scheduleResize();
      }, 0);
    }, [module, layout.navCollapsed]);
    useEffect(() => {
      const warm = () => {
        var _a;
        (_a = window.ensureWebIfc) == null ? void 0 : _a.call(window).catch(() => {
        });
      };
      if (typeof requestIdleCallback !== "undefined") {
        const h2 = requestIdleCallback(warm, { timeout: 2500 });
        return () => cancelIdleCallback(h2);
      }
      const h = setTimeout(warm, 300);
      return () => clearTimeout(h);
    }, []);
    const dismissToast = useCallback((id) => setToasts((ts) => ts.filter((x) => x.id !== id)), []);
    const toast = useCallback((t) => {
      const id = uid();
      setToasts((ts) => [...ts.slice(-3), { ...t, id }]);
      setTimeout(() => dismissToast(id), t.kind === "error" ? 7e3 : 3600);
    }, [dismissToast]);
    const addLog = useCallback((level, msg) => {
      setLog((l) => [...l, { time: (/* @__PURE__ */ new Date()).toLocaleTimeString([], { hour12: false }), level, msg }]);
    }, []);
    const confirm = useCallback((req) => new Promise((resolve) => {
      setConfirmReq({ ...req, resolve: (v) => {
        setConfirmReq(null);
        resolve(v);
      } });
    }), []);
    const refreshRecent = useCallback(() => {
      ProjectStore.list().then((list) => {
        setRecent(list);
        setStoreError(null);
      }).catch((err) => {
        setRecent([]);
        setStoreError(err.message || String(err));
      });
    }, []);
    useEffect(() => {
      refreshRecent();
    }, [refreshRecent]);
    useEffect(() => {
      countVisit(window.location.hostname);
    }, []);
    const registry = useMemo(() => model ? buildElementRegistry(model, "source") : null, [model]);
    const spatial = useMemo(() => {
      if (!model) return null;
      try {
        return buildSpatialIndex(model);
      } catch (err) {
        console.error(err);
        return null;
      }
    }, [model]);
    const summary = useMemo(() => model ? summarizeModel(model) : null, [model, secondaryReady]);
    const sig = useMemo(() => dataSignature(viewerState, project.modules), [viewerState.savedViews, viewerState.selectionSets, viewerState.annotations, viewerState.measurements, project.modules]);
    const qtySettings = project.modules && project.modules.quantities || EMPTY_QUANTITY_SETTINGS;
    const setQtySettings = useCallback((fn) => setProject((p) => {
      const cur = p.modules && p.modules.quantities || EMPTY_QUANTITY_SETTINGS;
      return { ...p, modules: { ...p.modules, quantities: typeof fn === "function" ? fn(cur) : fn } };
    }), []);
    const inventoryState = useQuantities(model, secondaryReady, qtySettings);
    const inventory = inventoryState.inventory;
    const sched = useSchedule({ model, takeoff: inventoryState.takeoff, project, setProject, toast });
    const costState = useCosts({ schedule: sched.schedule, takeoff: inventoryState.takeoff, project, setProject });
    const clock = useRef(null);
    if (!clock.current) clock.current = createClock();
    const simulation = useSimulation({ model, sched, costs: costState.costs, inventory, project, setProject, theme });
    const [schedUi, setSchedUi] = useState({ selected: [], link: null, dialog: null });
    const tradeMode = useMemo(() => {
      if (!sched.schedule || !model) return null;
      const byGid = /* @__PURE__ */ new Map();
      sched.schedule.activities.forEach((a) => a.elements.forEach((g) => byGid.set(g, a.trade)));
      const colors = /* @__PURE__ */ new Map(), groups = /* @__PURE__ */ new Map();
      model.elements.forEach((e) => {
        if (e.isType || !e.geometry) return;
        const id = byGid.get(componentIdOf(e));
        if (!id) return;
        const t = tradeById(sched.schedule.settings, id);
        colors.set(e.expressId, t.color);
        if (!groups.has(t.id)) groups.set(t.id, { id: t.id, label: t.label, color: t.color, ids: [] });
        groups.get(t.id).ids.push(e.expressId);
      });
      const order = [...sched.schedule.settings.trades.map((t) => t.id), "site", "unassigned"];
      return { colors, legend: { title: "Trade", items: [...groups.values()].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)), note: "Click a trade to isolate it. Elements in no activity keep their own colour." } };
    }, [sched.schedule, model]);
    const materialMode = useMemo(() => materialModeData(inventory, theme), [inventory, theme]);
    const colorModes = useMemo(() => [
      ...COLOR_MODES,
      ...inventory ? [{ id: "material", label: "Material", title: "Colour by material category (largest material of each element)" }] : [],
      ...tradeMode ? [{ id: "trade", label: "Trade", title: "Colour by the trade of the activity that builds the element" }] : []
    ].map((m) => m.id === MODULE_MODE[module] ? { ...m, pinned: true } : m), [inventory, module, !!tradeMode]);
    useEffect(() => {
      if (colorMode === "trade" && !tradeMode) setColorMode("normal");
      if (QUANTITY_MODES.includes(colorMode) && !inventory) setColorMode("normal");
    }, [inventory, colorMode, tradeMode]);
    const dirty = !!model && (!saved || saved.sig !== sig || saved.name !== project.name || saved.sha !== modelSha);
    const modeColors = useMemo(() => {
      if (colorMode === "material") return materialMode.colors;
      if (colorMode === "trade") return tradeMode ? tradeMode.colors : null;
      if (!summary || colorMode !== "category") return null;
      const pal = CATEGORY_COLORS[theme] || CATEGORY_COLORS.light;
      const m = /* @__PURE__ */ new Map();
      summary.groups.forEach((g) => g.ids.forEach((id) => m.set(id, pal[g.id] || pal.other)));
      return m;
    }, [summary, colorMode, theme, materialMode, tradeMode]);
    const modeLegend = useMemo(() => {
      if (colorMode === "material") return materialMode.legend;
      if (colorMode === "trade") return tradeMode ? tradeMode.legend : null;
      if (!summary || colorMode !== "category") return null;
      const pal = CATEGORY_COLORS[theme] || CATEGORY_COLORS.light;
      return {
        title: "Element category",
        items: summary.groups.filter((g) => g.withGeometry).map((g) => ({ id: g.id, label: g.name, color: pal[g.id] || pal.other, ids: g.ids })),
        note: "Click a category to isolate it. Openings and room volumes are not coloured."
      };
    }, [summary, colorMode, theme, materialMode, tradeMode]);
    const resetSession = useCallback(() => {
      var _a;
      dispatch({ type: "reset" });
      setSecondaryReady(false);
      setLevelId("all");
      setPlanCut({ enabled: false, y: 0 });
      setSlabsTransparent(false);
      setShowSpaces(false);
      setExplode(0);
      setSectionEnabled(false);
      setSectionBox(null);
      setMeasureMode(false);
      setAnnoMode(false);
      setContextMenu(null);
      setPlanLevel(null);
      setMatFilter({});
      setMatRow(null);
      setSchedUi({ selected: [], link: null, dialog: null });
      clock.current.pause();
      clock.current.set(0);
      (_a = viewerRef.current) == null ? void 0 : _a.clearMeasurements();
    }, []);
    const openModelBytes = useCallback(async (bytes, fileName, { source = "Opened", restore = null, restoreSaved = false } = {}) => {
      var _a;
      const previous = modelRef.current;
      const carry = !restore && previous && registry ? captureViewerData(viewerState, registry) : null;
      (_a = previous == null ? void 0 : previous.close) == null ? void 0 : _a.call(previous);
      setModel(null);
      resetSession();
      setLog([]);
      setLoading({ fileName, progress: 0.01, phase: "Starting" });
      addLog("info", `${source} <span class="hl">${fileName}</span> (${formatBytes(bytes.byteLength)})`);
      try {
        const file = new File([bytes], fileName, { type: "application/octet-stream" });
        const schema = await window.readIfcSchema(file);
        if (schema && !window.isSupportedIfcSchema(schema)) throw new Error(`Schema ${schema} is not supported. Use IFC2X3, IFC4 or IFC4X3.`);
        const [m, sha] = await Promise.all([
          window.loadRealIfc(file, {
            onProgress: (p, phase) => setLoading((l) => l ? { ...l, progress: p, phase: phase || l.phase } : l),
            onLog: addLog
          }),
          sha256Hex(bytes)
        ]);
        filesRef.current = /* @__PURE__ */ new Map([[sha, bytes]]);
        m.sourceKey = `ifc:${sha}:${++ifcParseCount}`;
        const base = restore || project;
        const reg = buildElementRegistry(m, "source");
        const nextProject = { ...base, models: [describeModel(m, sha, "source")] };
        setProject(nextProject);
        setModelSha(sha);
        setModel(m);
        setLoading(null);
        const data = restore ? restore.viewer : carry;
        if (data) {
          const restored = restoreViewerData(data, reg);
          dispatch({ type: "restore-data", data: restored });
          if (restored.missing) toast({ kind: "warn", msg: `${plural(restored.missing, "element reference")} not found in this model`, sub: "Views, sets or issues that pointed to them were kept without those elements." });
          setSaved(restoreSaved ? { sig: dataSignature(restored, nextProject.modules), name: nextProject.name, sha, at: new Date(nextProject.updatedAt), auto: false } : null);
        } else {
          setSaved(null);
        }
        toast({ kind: "ok", msg: `Opened ${fileName}`, sub: `${plural(m.elements.filter((e) => !e.isType).length, "element")}, ${m.schemaVersion}${reg.duplicateGlobalIds.length ? ` \xB7 ${plural(reg.duplicateGlobalIds.length, "duplicate GlobalId")}` : ""}` });
        m._ensureSecondaryData().then(() => {
          if (modelRef.current === m) setSecondaryReady(true);
        });
        return true;
      } catch (err) {
        console.error(err);
        addLog("error", `Could not open the file: ${err.message || err}`);
        setLoading(null);
        toast({ kind: "error", msg: `Could not open ${fileName}`, sub: String(err.message || err).slice(0, 160) });
        return false;
      }
    }, [addLog, toast, resetSession, project, registry, viewerState]);
    const loadIfcFile = useCallback(async (file, source = "Opened") => {
      if (!file) return;
      if (!/\.ifc$/i.test(file.name)) {
        toast({ kind: "error", msg: `${file.name} is not an .ifc file`, sub: "Choose a STEP-encoded .ifc file (IFC2x3, IFC4 or IFC4.3)." });
        return;
      }
      if (modelRef.current) {
        const ok = await confirm({
          title: "Replace the source model?",
          message: `${file.name} will replace ${modelRef.current.fileName} in \u201C${project.name}\u201D. Saved views, selection sets and issues are carried over for elements whose GlobalId also exists in the new file. To keep the current project unchanged, choose New project first.`,
          confirm: "Replace model"
        });
        if (!ok) return;
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      await openModelBytes(bytes, file.name, { source });
    }, [toast, confirm, openModelBytes, project.name]);
    const loadSample = useCallback(async (sample = SAMPLES[0]) => {
      try {
        if (!sample.bundled) setLoading({ fileName: sample.file, progress: 0.01, phase: "Downloading from the source" });
        const res = await fetch(sample.url);
        if (!res.ok) throw new Error(`The sample returned HTTP ${res.status}`);
        const blob = await res.blob();
        setLoading(null);
        await loadIfcFile(new File([blob], sample.file, { type: "application/octet-stream" }), `Opened sample \u201C${sample.name}\u201D`);
      } catch (err) {
        setLoading(null);
        toast({ kind: "error", msg: `Could not open \u201C${sample.name}\u201D`, sub: sample.bundled ? "Serve the site over HTTP (not file://) and try again." : "The source could not be reached. Check your connection and try again." });
      }
    }, [loadIfcFile, toast]);
    const onImport = useCallback(() => {
      var _a;
      return (_a = fileInputRef.current) == null ? void 0 : _a.click();
    }, []);
    const saveProject = useCallback(async ({ auto = false, asName = null } = {}) => {
      if (!model || !registry) return false;
      const now = /* @__PURE__ */ new Date();
      const base = asName ? { ...project, id: createProject().id, name: asName, createdAt: now.toISOString() } : project;
      const snapshot = { ...base, updatedAt: now.toISOString(), app: { ...APP_INFO }, viewer: captureViewerData(viewerState, registry) };
      setSaving(true);
      try {
        await ProjectStore.save(snapshot, filesRef.current);
        setProject((p) => p.id !== project.id ? p : { ...p, ...asName ? { id: snapshot.id, name: snapshot.name, createdAt: snapshot.createdAt } : null, updatedAt: snapshot.updatedAt, app: snapshot.app, viewer: snapshot.viewer });
        setSaved({ sig, name: snapshot.name, sha: modelSha, at: now, auto });
        setSaveError(null);
        refreshRecent();
        if (!auto) toast({ kind: "ok", msg: asName ? `Saved as \u201C${asName}\u201D` : "Project saved", sub: "Stored in this browser. Use Export > Project package to keep a copy elsewhere." });
        return true;
      } catch (err) {
        console.error(err);
        setSaveError(err.message || String(err));
        toast({ kind: "error", msg: "The project could not be saved", sub: String(err.message || err).slice(0, 160) });
        return false;
      } finally {
        setSaving(false);
      }
    }, [model, registry, project, viewerState, sig, modelSha, refreshRecent, toast]);
    useEffect(() => {
      if (!prefs.autosave || !dirty || saving || loading || saveError) return;
      const h = setTimeout(() => {
        saveProject({ auto: true });
      }, Math.max(1, prefs.autosaveDelay) * 1e3);
      return () => clearTimeout(h);
    }, [prefs.autosave, prefs.autosaveDelay, dirty, sig, project.name, saving, loading, saveError, saveProject]);
    const discardOk = useCallback(async (what) => {
      if (!dirty) return true;
      return confirm({ title: "Discard unsaved changes?", message: `\u201C${project.name}\u201D has changes that are not saved. ${what}`, confirm: "Discard changes", danger: true });
    }, [dirty, project.name, confirm]);
    const newProject = useCallback(async () => {
      var _a, _b;
      if (!await discardOk("Starting a new project discards them.")) return;
      (_b = (_a = modelRef.current) == null ? void 0 : _a.close) == null ? void 0 : _b.call(_a);
      setModel(null);
      setModelSha(null);
      resetSession();
      setLog([]);
      filesRef.current = /* @__PURE__ */ new Map();
      setProject(createProject());
      setSaved(null);
      setSaveError(null);
      setColorMode("normal");
      setModule("overview");
    }, [discardOk, resetSession, setModule]);
    const openStoredProject = useCallback(async (id) => {
      if (!await discardOk("Opening another project discards them.")) return;
      setModal(null);
      try {
        const stored = await ProjectStore.get(id);
        if (!stored) throw new Error("The project is no longer in the local store.");
        const p = validateProject(stored);
        const src = p.models[0];
        if (!src) throw new Error("The project has no source model.");
        const bytes = await ProjectStore.getFile(src.sha256);
        if (!bytes) throw new Error(`The IFC file ${src.fileName} is missing from the local store. Import it again to continue.`);
        if (await openModelBytes(bytes, src.fileName, { source: `Opened project \u201C${p.name}\u201D:`, restore: p, restoreSaved: true })) setModule("overview");
      } catch (err) {
        toast({ kind: "error", msg: "Could not open the project", sub: String(err.message || err).slice(0, 180) });
      }
    }, [discardOk, openModelBytes, toast, setModule]);
    const importPackage = useCallback(async (file) => {
      if (!await discardOk("Importing a package discards them.")) return;
      setModal(null);
      try {
        const { project: p, files, missingModels } = await unpackProject(new Uint8Array(await file.arrayBuffer()));
        if (missingModels.length) throw new Error(`The package does not contain ${missingModels.join(", ")}.`);
        const src = p.models[0];
        if (!src) throw new Error("The package has no source model.");
        if (await openModelBytes(files.get(src.sha256), src.fileName, { source: `Imported package \u201C${p.name}\u201D:`, restore: p, restoreSaved: false })) {
          setModule("overview");
          toast({ kind: "info", msg: `Imported \u201C${p.name}\u201D`, sub: prefs.autosave ? "It will be saved in this browser by autosave." : "Save it to keep it in this browser." });
        }
      } catch (err) {
        toast({ kind: "error", msg: `Could not import ${file.name}`, sub: String(err.message || err).slice(0, 180) });
      }
    }, [discardOk, openModelBytes, toast, setModule, prefs.autosave]);
    const deleteStoredProject = useCallback(async (p) => {
      const ok = await confirm({ title: "Delete this project?", message: `\u201C${p.name}\u201D and its stored IFC copy (unless another project uses it) will be removed from this browser. This cannot be undone.`, confirm: "Delete", danger: true });
      if (!ok) return false;
      await ProjectStore.delete(p.id);
      if (p.id === project.id) setSaved(null);
      refreshRecent();
      toast({ kind: "ok", msg: `Deleted \u201C${p.name}\u201D` });
      return true;
    }, [confirm, project.id, refreshRecent, toast]);
    const clearAllProjects = useCallback(async () => {
      const ok = await confirm({ title: "Delete all local projects?", message: "Every project and IFC copy saved in this browser will be removed. Export packages first if you need them. This cannot be undone.", confirm: "Delete all", danger: true });
      if (!ok) return false;
      await ProjectStore.clear();
      setSaved(null);
      refreshRecent();
      toast({ kind: "ok", msg: "All local projects deleted" });
      return true;
    }, [confirm, refreshRecent, toast]);
    const exportPackage = useCallback(async () => {
      if (!model || !registry) return;
      const snapshot = { ...project, updatedAt: (/* @__PURE__ */ new Date()).toISOString(), viewer: captureViewerData(viewerState, registry) };
      for (const ref of projectFileRefs(snapshot)) {
        if (!filesRef.current.has(ref.sha256)) {
          const bytes = await ProjectStore.getFile(ref.sha256).catch(() => null);
          if (bytes) filesRef.current.set(ref.sha256, bytes);
        }
      }
      const { schedule, plan } = sched, extra = [];
      if (schedule && plan && plan.total != null) {
        const opts = { costs: costState.costs, source: { fileName: model.fileName, sha256: modelSha } };
        extra.push(
          { name: "schedule/schedule.json", data: scheduleJson(schedule, plan, opts) },
          { name: "schedule/schedule.csv", data: scheduleCsv(schedule, plan, opts) },
          { name: "schedule/schedule.xml", data: scheduleMspdi(schedule, plan, { title: schedule.name }) },
          { name: "schedule/gantt.svg", data: ganttSvg(schedule, plan, { title: projectTitle(project, model), costs: costState.costs }) }
        );
        const enc = new TextEncoder(), files = [];
        for (const f of extra) {
          const b = enc.encode(f.data);
          files.push({ name: f.name, bytes: b.length, sha256: await sha256Hex(b) });
        }
        extra.push({ name: "manifest.json", data: JSON.stringify(scheduleManifest({ project: snapshot, schedule, plan, costs: costState.costs, costSettings: costState.settings, costData: costState.data, files }), null, 2) });
      }
      download(new Blob([packProject(snapshot, filesRef.current, extra)], { type: "application/zip" }), `${safeFileName(projectTitle(project, model))}.bim2sim.zip`, "application/zip");
      toast({ kind: "ok", msg: "Project package exported", sub: extra.length ? "Project, source IFC, schedule files and manifest" : "project.json and the source IFC" });
    }, [model, registry, project, viewerState, toast, sched.schedule, sched.plan, costState.costs, modelSha]);
    const screenshot = useCallback(() => {
      const v = viewerRef.current;
      if (!v || !model) return;
      const a = document.createElement("a");
      a.href = v.screenshot();
      a.download = `${model.fileName.replace(/\.[^.]+$/, "")}-bim2sim-view.png`;
      a.click();
      toast({ kind: "ok", msg: "Screenshot saved" });
    }, [model, toast]);
    const openVideo = useCallback(() => {
      setModule("simulation");
      setSchedUi((u) => ({ ...u, dialog: "video" }));
    }, [setModule]);
    const exportItems = useMemo(() => {
      const physical = summary ? summary.physicalIds.map((id) => model.byId.get(id)) : [];
      const sel = model ? [...viewerState.selectedIds].map((id) => model.byId.get(id)).filter(Boolean) : [];
      const hasPlan = !!(sched.plan && sched.plan.total != null);
      return [
        { label: "Schedule: Gantt, IFC, data", sub: hasPlan ? "SVG, PNG, PDF, IFC, CSV, JSON, Project XML" : "Generate a schedule first", icon: Icons.Gantt, disabled: !hasPlan, run: () => setSchedUi((u) => ({ ...u, dialog: "export" })) },
        { label: "Simulation: video, pictures", sub: hasPlan ? "MP4, WebM or PNG, made on this device" : "Generate a schedule first", icon: Icons.Simulation, disabled: !hasPlan, run: openVideo },
        { sep: true },
        { label: "Element list (CSV)", sub: `${plural(physical.length, "physical element")} with GlobalIds and materials`, icon: Icons.Table, run: () => exportElements(model, physical, "csv", toast, "elements") },
        { label: "Element list (JSON)", sub: "with property sets, quantities and materials", icon: Icons.Code, run: () => exportElements(model, physical, "json", toast, "elements") },
        { label: "Selected elements (CSV)", sub: sel.length ? plural(sel.length, "element") : "Nothing selected", icon: Icons.Check, disabled: !sel.length, run: () => exportElements(model, sel, "csv", toast, "selection") },
        { sep: true },
        { label: "3D view screenshot (PNG)", icon: Icons.Camera, run: () => {
          setModule("viewer");
          setTimeout(screenshot, 60);
        } },
        { label: "Project package (.zip)", sub: "project.json + source IFC, to open on another computer", icon: Icons.Package, run: exportPackage }
      ];
    }, [summary, model, viewerState.selectedIds, toast, screenshot, exportPackage, setModule, sched.plan, openVideo]);
    useEffect(() => {
      const over = (e) => {
        var _a, _b;
        if ((_b = (_a = e.dataTransfer) == null ? void 0 : _a.types) == null ? void 0 : _b.includes("Files")) e.preventDefault();
      };
      const drop = (e) => {
        var _a, _b;
        if (!((_b = (_a = e.dataTransfer) == null ? void 0 : _a.files) == null ? void 0 : _b.length)) return;
        e.preventDefault();
        const f = e.dataTransfer.files[0];
        if (/\.zip$/i.test(f.name)) importPackage(f);
        else loadIfcFile(f, "Dropped");
      };
      window.addEventListener("dragover", over);
      window.addEventListener("drop", drop);
      return () => {
        window.removeEventListener("dragover", over);
        window.removeEventListener("drop", drop);
      };
    }, [loadIfcFile, importPackage]);
    useEffect(() => {
      if (!dirty) return;
      const h = (e) => {
        e.preventDefault();
        e.returnValue = "";
      };
      window.addEventListener("beforeunload", h);
      return () => window.removeEventListener("beforeunload", h);
    }, [dirty]);
    const onPick = useCallback((id, e) => dispatch({ type: "select", ids: [id], multi: !!(e && (e.ctrlKey || e.metaKey || e.shiftKey)) }), []);
    const onZoomTo = useCallback((ids) => {
      var _a;
      return (_a = viewerRef.current) == null ? void 0 : _a.frameElements(ids);
    }, []);
    const isolateHere = useCallback((ids) => {
      var _a;
      dispatch({ type: "isolate", ids, force: true });
      const geo = ids.filter((id) => {
        var _a2, _b;
        return (_b = (_a2 = modelRef.current) == null ? void 0 : _a2.byId.get(id)) == null ? void 0 : _b.geometry;
      });
      if (geo.length) (_a = viewerRef.current) == null ? void 0 : _a.frameElements(geo);
    }, []);
    const applyDataset = useCallback(async () => {
      if (!inventory) return;
      const inUse = inventory.summary.categories.map((c) => c.id);
      const { applicable, text } = datasetMessage(inUse);
      if (!applicable.length) {
        toast({ kind: "info", msg: "No reference densities apply", sub: text });
        return;
      }
      const ok = await confirm({ title: `Apply ${REFERENCE_DENSITIES.name}?`, message: text, confirm: "Apply" });
      if (!ok) return;
      setQtySettings((s) => ({ ...s, datasets: Object.fromEntries(applicable.map((c) => [c, { value: REFERENCE_DENSITIES.values[c].value, dataset: REFERENCE_DENSITIES.name, reference: REFERENCE_DENSITIES.values[c].reference }])) }));
      toast({ kind: "ok", msg: "Reference densities applied", sub: applicable.map((c) => CATEGORY_LABEL[c]).join(", ") });
    }, [inventory, confirm, setQtySettings, toast]);
    useEffect(() => {
      const want = MODULE_MODE[module];
      if (!want || !model || QUANTITY_MODES.includes(want) && !inventory || want === "trade" && !tradeMode) return;
      setColorMode(want);
    }, [module, !!inventory, !!model, !!tradeMode]);
    const reportCtx = useMemo(() => model && summary ? {
      project,
      model,
      summary,
      inventory,
      takeoff: inventoryState.takeoff,
      schedule: sched.schedule,
      plan: sched.plan,
      costs: costState.costs,
      costSettings: costState.settings,
      costData: costState.data,
      simulation,
      sha256: modelSha
    } : null, [simulation.pictures, simulation.site, modelSha, project, model, summary, inventory, inventoryState.takeoff, sched.schedule, sched.plan, costState.costs, costState.data]);
    const workflow = useMemo(() => reportCtx ? workflowStats(reportCtx) : null, [reportCtx]);
    const showInViewer = useCallback((ids) => {
      setModule("viewer");
      dispatch({ type: "isolate", ids, force: true });
      const geo = ids.filter((id) => {
        var _a, _b;
        return (_b = (_a = modelRef.current) == null ? void 0 : _a.byId.get(id)) == null ? void 0 : _b.geometry;
      });
      setTimeout(() => {
        var _a;
        if (geo.length) (_a = viewerRef.current) == null ? void 0 : _a.frameElements(geo);
      }, 80);
    }, [setModule]);
    const onPickEvent = useCallback((e) => {
      if (e.expressId == null) {
        if (!e.multi) dispatch({ type: "clear-selection" });
        return;
      }
      dispatch({ type: "select", ids: [e.expressId], multi: e.multi });
    }, []);
    const onContext = useCallback((e, id) => {
      if (e.preventDefault) e.preventDefault();
      if (!modelRef.current) return;
      let ids = [...viewerState.selectedIds];
      if (id != null && !viewerState.selectedIds.has(id)) {
        ids = [id];
        dispatch({ type: "select", ids });
      }
      if (!ids.length) return;
      setContextMenu({ x: e.clientX, y: e.clientY, ids });
    }, [viewerState.selectedIds]);
    const onContextEvent = useCallback((e) => {
      if (e.expressId == null) return;
      onContext({ clientX: e.x, clientY: e.y }, e.expressId);
    }, [onContext]);
    const toggleSection = useCallback(() => {
      setSectionEnabled((on) => {
        var _a;
        if (!on) {
          const b = (_a = viewerRef.current) == null ? void 0 : _a.getModelBounds();
          if (b) setSectionBox({ ...b });
        }
        return !on;
      });
    }, []);
    const toggleMeasure = useCallback(() => setMeasureMode((on) => {
      if (!on) setAnnoMode(false);
      return !on;
    }), []);
    const toggleAnno = useCallback(() => setAnnoMode((on) => {
      if (!on) setMeasureMode(false);
      return !on;
    }), []);
    const levelFloorY = useCallback((id) => {
      const lv = spatial == null ? void 0 : spatial.levels.find((l) => l.id === Number(id));
      if (lv && lv.floorY != null) return lv.floorY;
      const els = model ? model.elements.filter((e) => e.storey && e.storey.expressId === Number(id) && e.bbox) : [];
      return els.length ? Math.min(...els.map((e) => e.bbox.min[1])) : 0;
    }, [spatial, model]);
    const onLevelChange = useCallback((id, { frame = true } = {}) => {
      var _a, _b;
      setLevelId(id);
      if (!model) return;
      if (id === "all") {
        dispatch({ type: "isolate", ids: [], force: true });
        setPlanCut((p) => ({ ...p, enabled: false }));
        (_a = viewerRef.current) == null ? void 0 : _a.frameAll();
        return;
      }
      const sid = Number(id);
      const ids = model.elements.filter((el) => el.storey && el.storey.expressId === sid).map((el) => el.expressId);
      if (!ids.length) {
        toast({ kind: "warn", msg: "This level contains no elements" });
        return;
      }
      dispatch({ type: "isolate", ids, force: true });
      setPlanCut((p) => p.enabled ? { enabled: true, y: levelFloorY(sid) + 1.2 } : p);
      if (frame) (_b = viewerRef.current) == null ? void 0 : _b.frameElements(ids.filter((i) => model.byId.get(i).geometry));
    }, [model, toast, levelFloorY]);
    const togglePlanCut = useCallback(() => {
      if (levelId === "all") return;
      setPlanCut((p) => {
        var _a;
        const next = { enabled: !p.enabled, y: levelFloorY(levelId) + 1.2 };
        if (next.enabled) (_a = viewerRef.current) == null ? void 0 : _a.setCameraPreset("top");
        return next;
      });
    }, [levelId, levelFloorY]);
    const onToggleSlabs = useCallback(() => {
      if (!model) return;
      const ids = SLAB_CLASSES.flatMap((c) => model.byClass.get(c) || []);
      setSlabsTransparent((on) => {
        dispatch({ type: "set-opacity-many", ids, opacity: on ? null : 0.15 });
        return !on;
      });
    }, [model]);
    const onFocusGroup = useCallback((group) => {
      var _a;
      if (!model) return;
      const ids = [];
      model.byClass.forEach((list, cls) => {
        if (classGroupOf(cls) === group) ids.push(...list.filter((id) => model.byId.get(id).geometry));
      });
      const label = group === "mep" ? "MEP" : "Structure";
      if (!ids.length) {
        toast({ kind: "warn", msg: `No ${label} elements in this model` });
        return;
      }
      dispatch({ type: "isolate", ids, force: true });
      (_a = viewerRef.current) == null ? void 0 : _a.frameElements(ids);
      toast({ kind: "info", msg: `Isolated ${label}`, sub: plural(ids.length, "element") });
    }, [model, toast]);
    const onResetFilters = useCallback(() => {
      var _a;
      if (!model) return;
      setLevelId("all");
      setPlanCut({ enabled: false, y: 0 });
      if (slabsTransparent) {
        dispatch({ type: "set-opacity-many", ids: SLAB_CLASSES.flatMap((c) => model.byClass.get(c) || []), opacity: null });
        setSlabsTransparent(false);
      }
      dispatch({ type: "show-all" });
      setExplode(0);
      (_a = viewerRef.current) == null ? void 0 : _a.frameAll();
    }, [model, slabsTransparent]);
    const onSaveView = useCallback(() => {
      var _a;
      dispatch({ type: "save-view", camera: (_a = viewerRef.current) == null ? void 0 : _a.getCameraState() });
      toast({ kind: "ok", msg: "View saved" });
    }, [toast]);
    const onRestoreView = useCallback((view) => {
      var _a;
      dispatch({ type: "restore-view", view });
      (_a = viewerRef.current) == null ? void 0 : _a.setCameraState(view.camera);
    }, []);
    const onSearch = useCallback((q) => {
      if (!model) return;
      if (!q || !q.trim()) {
        dispatch({ type: "clear-query" });
        return;
      }
      const { ids, match } = runQuery(model, q);
      dispatch({ type: "set-query", ids, match });
      setModule("viewer");
      if (layout.bottomCollapsed) setLayout((l) => ({ ...l, bottomCollapsed: false }));
      if (!ids.length) toast({ kind: "warn", msg: `No matches for \u201C${q}\u201D` });
    }, [model, toast, layout.bottomCollapsed, setModule]);
    useEffect(() => {
      const handler = (e) => {
        var _a, _b, _c;
        const tag = (_a = document.activeElement) == null ? void 0 : _a.tagName;
        const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || ((_b = document.activeElement) == null ? void 0 : _b.isContentEditable);
        if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "f")) {
          if (model) {
            e.preventDefault();
            (_c = searchRef.current) == null ? void 0 : _c.focus();
          }
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
          e.preventDefault();
          if (model && !modal) saveProject();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && !typing && !modal && !schedUi.dialog && ["z", "y"].includes(e.key.toLowerCase())) {
          if (!sched.schedule && !sched.canUndo && !sched.canRedo) return;
          e.preventDefault();
          if (e.key.toLowerCase() === "y" || e.shiftKey) sched.redo();
          else sched.undo();
          return;
        }
        if (typing || e.ctrlKey || e.metaKey || e.altKey || modal || confirmReq || schedUi.dialog) return;
        const sel = [...viewerState.selectedIds];
        const v = viewerRef.current;
        switch (e.key) {
          case "Escape":
            if (contextMenu) setContextMenu(null);
            else if (measureMode || annoMode) {
              setMeasureMode(false);
              setAnnoMode(false);
            } else dispatch({ type: "clear-selection" });
            return;
          case "?":
            setModal("help");
            return;
          case "o":
          case "O":
            onImport();
            return;
          default:
            break;
        }
        if (!model || !WORKSPACE_MODULES.includes(module)) return;
        switch (e.key.toLowerCase()) {
          case "f":
            if (sel.length) onZoomTo(sel);
            break;
          case "h":
            if (sel.length) dispatch({ type: "toggle-hide", ids: sel });
            break;
          case "i":
            if (sel.length) dispatch({ type: "isolate", ids: sel });
            break;
          case "a":
            dispatch({ type: "show-all" });
            break;
          case "m":
            toggleMeasure();
            break;
          case "p":
            toggleAnno();
            break;
          case "s":
            toggleSection();
            break;
          case "e":
            setShowEdges((x) => !x);
            break;
          case "x":
            setViewMode((m) => m === "xray" ? "shaded" : "xray");
            break;
          case "w":
            setViewMode((m) => m === "wireframe" ? "shaded" : "wireframe");
            break;
          case "1":
            v == null ? void 0 : v.setCameraPreset("iso");
            break;
          case "2":
            v == null ? void 0 : v.setCameraPreset("top");
            break;
          case "3":
            v == null ? void 0 : v.setCameraPreset("front");
            break;
          case "4":
            v == null ? void 0 : v.setCameraPreset("back");
            break;
          case "5":
            v == null ? void 0 : v.setCameraPreset("left");
            break;
          case "6":
            v == null ? void 0 : v.setCameraPreset("right");
            break;
          default:
            break;
        }
      };
      window.addEventListener("keydown", handler);
      return () => window.removeEventListener("keydown", handler);
    }, [model, module, modal, confirmReq, contextMenu, measureMode, annoMode, viewerState.selectedIds, onZoomTo, onImport, toggleMeasure, toggleAnno, toggleSection, saveProject, sched, schedUi.dialog]);
    const startResize = useCallback((edge, e) => {
      if (!model) return;
      e.preventDefault();
      const body = bodyRef.current;
      const rect = body.getBoundingClientRect();
      const start = { ...layout };
      const own = CHART_HEIGHT[module], low = own || "bottom";
      const sx = e.clientX, sy = e.clientY;
      let latest = start;
      document.body.classList.add("is-resizing");
      const move = (ev) => {
        var _a;
        const next = { ...start };
        if (edge === "left") next.left = clamp(start.left + ev.clientX - sx, 240, Math.max(240, rect.width - start.right - 420));
        if (edge === "right") next.right = clamp(start.right - (ev.clientX - sx), 280, Math.max(280, rect.width - start.left - 420));
        if (edge === "bottom") next[low] = clamp(start[low] - (ev.clientY - sy), 90, own ? rect.height - 160 : Math.min(480, rect.height - 240));
        latest = next;
        body.style.setProperty("--left-w", `${next.left}px`);
        body.style.setProperty("--right-w", `${next.right}px`);
        body.style.setProperty("--bottom-h", `${next[low]}px`);
        (_a = viewerRef.current) == null ? void 0 : _a.scheduleResize();
      };
      const up = () => {
        document.body.classList.remove("is-resizing");
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        setLayout(latest);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    }, [model, layout, module]);
    const toggleBottom = useCallback(() => {
      setLayout((l) => ({ ...l, bottomCollapsed: !l.bottomCollapsed }));
      setTimeout(() => {
        var _a;
        return (_a = viewerRef.current) == null ? void 0 : _a.scheduleResize();
      }, 0);
    }, []);
    const setViewLayout = useCallback((l) => {
      setViewLayoutState(l);
      writeStorage(STORAGE.viewLayout, l);
      setTimeout(() => {
        var _a;
        return (_a = viewerRef.current) == null ? void 0 : _a.scheduleResize();
      }, 0);
    }, []);
    const layoutSwitch = /* @__PURE__ */ React.createElement(LayoutSwitch, { layout: viewLayout, setLayout: setViewLayout });
    const planLevelId = levelId !== "all" ? Number(levelId) : planLevel != null ? planLevel : spatial ? (spatial.levels.find((l) => l.spaceIds.length && l.floorY != null) || spatial.levels.find((l) => l.floorY != null) || {}).id : null;
    const planElement = model ? /* @__PURE__ */ React.createElement(
      PlanView,
      {
        model,
        spatial,
        levelId: planLevelId,
        onLevelChange: (id) => {
          setPlanLevel(Number(id));
          if (levelId !== "all") onLevelChange(String(id), { frame: false });
        },
        theme,
        onSelectElement: (id, e) => id == null ? dispatch({ type: "clear-selection" }) : dispatch({ type: "select", ids: [id], multi: !!(e && (e.ctrlKey || e.metaKey || e.shiftKey)) }),
        layoutSwitch: viewLayout === "plan" ? layoutSwitch : null,
        selectedIds: viewerState.selectedIds,
        colorOverrides: modeColors
      }
    ) : null;
    const saveStatus = !model ? { state: "idle", text: "No model" } : saving ? { state: "busy", text: "Saving\u2026" } : saveError ? { state: "error", text: "Save failed" } : !saved ? { state: "dirty", text: prefs.autosave ? "Not saved yet" : "Not saved" } : dirty ? { state: "dirty", text: "Unsaved changes" } : { state: "ok", text: `${saved.auto ? "Autosaved" : "Saved"} ${formatTime(saved.at)}` };
    const processing = loading ? { state: "busy", text: `Parsing ${Math.round(loading.progress * 100)}%`, title: loading.phase } : model && !secondaryReady ? { state: "busy", text: "Indexing properties" } : model ? { state: "ok", text: "Model ready", title: `${model.fileName}: geometry, properties and relationships indexed` } : null;
    const saveInfo = saved ? `${formatWhen(saved.at.toISOString())}${saved.auto ? " (autosave)" : ""}${dirty ? ", with unsaved changes since" : ""}` : "Not saved yet";
    const bodyStyle = {
      "--left-w": `${layout.left}px`,
      "--right-w": `${layout.right}px`,
      "--bottom-h": layout.bottomCollapsed ? "40px" : `${layout.bottom}px`
    };
    const isViewer = module === "viewer";
    const isWorkspace = WORKSPACE_MODULES.includes(module);
    if (TABLE_MODULES.includes(module) && !layout.bottomCollapsed) bodyStyle["--bottom-h"] = `${Math.max(layout.bottom, 300)}px`;
    if (CHART_HEIGHT[module]) bodyStyle["--bottom-h"] = sched.plan ? `min(${layout[CHART_HEIGHT[module]]}px, calc(100% - 170px))` : "0px";
    if (SCHEDULE_MODULES.includes(module) && !sched.plan) bodyStyle["--bottom-h"] = "0px";
    let page = null;
    if (module === "overview") {
      page = model && summary ? /* @__PURE__ */ React.createElement(ProjectDashboard, { project, model, summary, spatial, saveInfo, onOpenModule: setModule, onShowIds: showInViewer, stats: workflow, hasSchedule: !!sched.schedule, onAuto: () => setSchedUi((u) => ({ ...u, dialog: "auto" })) }) : /* @__PURE__ */ React.createElement(StartPage, { samples: SAMPLES, onImport, onLoadSample: loadSample, onLoadFile: loadIfcFile, recent, storeError, onOpenProject: openStoredProject, onDeleteProject: deleteStoredProject, onOpenModule: setModule });
    } else if (module === "settings") {
      page = /* @__PURE__ */ React.createElement(
        SettingsPage,
        {
          prefs,
          setPrefs,
          themePref,
          setThemePref,
          onClearProjects: clearAllProjects,
          toast,
          onResetLayout: () => {
            setLayout(DEFAULT_LAYOUT);
            setViewLayout("3d");
            toast({ kind: "ok", msg: "Layout reset" });
          }
        }
      );
    } else if (module === "reports") {
      page = /* @__PURE__ */ React.createElement(
        ReportsPage,
        {
          ctx: reportCtx,
          toast,
          onExportPackage: exportPackage,
          onAuto: () => setSchedUi((u) => ({ ...u, dialog: "auto" })),
          onVideo: openVideo,
          exports: { sched, costs: costState.costs, model, bytes: modelSha ? filesRef.current.get(modelSha) : null, project }
        }
      );
    }
    return /* @__PURE__ */ React.createElement("div", { className: "app", "data-has-model": !!model }, /* @__PURE__ */ React.createElement(
      TopBar,
      {
        model,
        project,
        saveStatus,
        onRename: (name) => setProject((p) => ({ ...p, name })),
        onNew: newProject,
        onOpen: () => setModal("open"),
        onSave: () => saveProject(),
        onSaveAs: () => setModal("saveas"),
        onImport,
        exportItems,
        onSearch,
        searchRef,
        processing,
        onHelp: () => setModal("help"),
        theme,
        onToggleTheme: () => setThemePref(theme === "dark" ? "light" : "dark"),
        onLoadSample: loadSample,
        onHome: () => setModule("overview"),
        onAuto: () => setSchedUi((u) => ({ ...u, dialog: "auto" })),
        isHome: module === "overview" && !(model && summary)
      }
    ), /* @__PURE__ */ React.createElement("input", { ref: fileInputRef, type: "file", accept: ".ifc", hidden: true, onChange: async (e) => {
      var _a;
      const f = (_a = e.target.files) == null ? void 0 : _a[0];
      e.target.value = "";
      await loadIfcFile(f);
    } }), /* @__PURE__ */ React.createElement("div", { className: "app-main", "data-nav-collapsed": layout.navCollapsed }, /* @__PURE__ */ React.createElement(ModuleNav, { active: module, onChange: setModule, collapsed: layout.navCollapsed, onToggleCollapsed: () => setLayout((l) => ({ ...l, navCollapsed: !l.navCollapsed })) }), /* @__PURE__ */ React.createElement("div", { className: "app-body", ref: bodyRef, style: bodyStyle, "data-collapsed": layout.bottomCollapsed && !CHART_HEIGHT[module], "data-module": module, "data-schedule": !!sched.plan }, model && isWorkspace && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { className: "resize-handle rh-left", role: "separator", "aria-orientation": "vertical", "aria-label": "Resize left panel", onPointerDown: (e) => startResize("left", e) }), /* @__PURE__ */ React.createElement("div", { className: "resize-handle rh-right", role: "separator", "aria-orientation": "vertical", "aria-label": "Resize inspector", onPointerDown: (e) => startResize("right", e) }), (!layout.bottomCollapsed || CHART_HEIGHT[module]) && /* @__PURE__ */ React.createElement("div", { className: "resize-handle rh-bottom", role: "separator", "aria-orientation": "horizontal", "aria-label": "Resize bottom panel", onPointerDown: (e) => startResize("bottom", e), onDoubleClick: () => setLayout((l) => ({ ...l, bottom: DEFAULT_LAYOUT.bottom, chart: DEFAULT_LAYOUT.chart, strip: DEFAULT_LAYOUT.strip })) })), module === "quantities" && model && /* @__PURE__ */ React.createElement(
      QuantitiesSidebar,
      {
        inv: inventory,
        takeoff: inventoryState.takeoff,
        recalculate: inventoryState.recalculate,
        setSettings: setQtySettings,
        status: inventoryState.status,
        progress: inventoryState.progress,
        filter: matFilter,
        setFilter: setMatFilter,
        onShowIds: isolateHere,
        onApplyDataset: applyDataset,
        settings: qtySettings,
        theme,
        onClearDataset: () => setQtySettings((s) => ({ ...s, datasets: {} }))
      }
    ), module === "quantities" && model && /* @__PURE__ */ React.createElement(QuantitiesInspector, { inv: inventory, takeoff: inventoryState.takeoff, status: inventoryState.status, row: matRow, model, settings: qtySettings, setSettings: setQtySettings, onZoomTo, dispatch, toast }), module === "quantities" && model && /* @__PURE__ */ React.createElement(
      QuantitiesPanel,
      {
        inv: inventory,
        takeoff: inventoryState.takeoff,
        status: inventoryState.status,
        model,
        filter: matFilter,
        setFilter: setMatFilter,
        viewerState,
        dispatch,
        onZoomTo,
        activeRow: matRow,
        setActiveRow: setMatRow,
        collapsed: layout.bottomCollapsed,
        onToggleCollapsed: toggleBottom,
        toast
      }
    ), isViewer && /* @__PURE__ */ React.createElement(LeftSidebar, { model, viewerState, dispatch, onPick, onZoomTo, onContext, onSaveView, onRestoreView, tab: leftTab, setTab: setLeftTab }), /* @__PURE__ */ React.createElement(
      ViewerCanvas,
      {
        model,
        viewerRef,
        viewerState,
        dispatch,
        toast,
        theme,
        viewMode,
        setViewMode,
        showEdges,
        setShowEdges,
        showAxes,
        setShowAxes,
        showSpaces,
        setShowSpaces,
        explode,
        setExplode,
        sectionEnabled,
        toggleSection,
        sectionBox,
        setSectionBox,
        measureMode,
        toggleMeasure,
        annoMode,
        toggleAnno,
        levelId,
        onLevelChange,
        planCut,
        togglePlanCut,
        slabsTransparent,
        onToggleSlabs,
        onFocusGroup,
        onResetFilters,
        onPickEvent,
        onContextEvent,
        layout: viewLayout,
        layoutSwitch,
        planElement,
        colorMode,
        setColorMode,
        colorModes: module === "simulation" ? NO_MODES : colorModes,
        modeColors,
        modeLegend: isWorkspace && module !== "simulation" ? modeLegend : null,
        hint: null
      }
    ), isViewer && /* @__PURE__ */ React.createElement(Inspector, { model, viewerState, dispatch, onZoomTo, toast, onSelect: (id) => dispatch({ type: "select", ids: [id] }) }), isViewer && /* @__PURE__ */ React.createElement(
      BottomPanel,
      {
        model,
        viewerState,
        dispatch,
        log,
        onPick,
        onZoomTo,
        toast,
        collapsed: layout.bottomCollapsed,
        onToggleCollapsed: toggleBottom,
        viewerRef,
        secondaryReady
      }
    ), model && /* @__PURE__ */ React.createElement(
      ScheduleHost,
      {
        module,
        setModule,
        model,
        sched,
        costState,
        takeoff: inventoryState.takeoff,
        bytes: modelSha ? filesRef.current.get(modelSha) : null,
        viewerState,
        dispatch,
        onZoomTo,
        toast,
        ui: schedUi,
        setUi: setSchedUi,
        clock: clock.current,
        simulation,
        viewerRef,
        sha256: modelSha,
        onVideo: openVideo,
        onPackage: exportPackage,
        collapsed: layout.bottomCollapsed,
        onToggleCollapsed: toggleBottom
      }
    ), isWorkspace && !model && !loading && /* @__PURE__ */ React.createElement("div", { className: "viewer-empty" }, /* @__PURE__ */ React.createElement(EmptyState, { icon: Icons.Cube, title: "No model open", action: /* @__PURE__ */ React.createElement("div", { className: "empty-actions" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-primary", onClick: onImport }, /* @__PURE__ */ React.createElement(Icons.Upload, { size: 15 }), " Import IFC"), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn", onClick: () => setModal("open") }, /* @__PURE__ */ React.createElement(Icons.FolderOpen, { size: 15 }), " Open project"), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-ghost", onClick: () => loadSample(SAMPLES[0]) }, "Open a sample")) }, "Import an IFC file, or reopen a project saved in this browser.")), page && /* @__PURE__ */ React.createElement("div", { className: "page-host", "data-module": module }, page), loading && /* @__PURE__ */ React.createElement(LoadingOverlay, { fileName: loading.fileName, progress: loading.progress, phase: loading.phase, log }))), modal === "help" && /* @__PURE__ */ React.createElement(HelpDialog, { onClose: () => setModal(null), onOpenModule: setModule }), modal === "open" && /* @__PURE__ */ React.createElement(OpenProjectDialog, { onClose: () => setModal(null), onOpen: openStoredProject, onImportPackage: importPackage, onDelete: deleteStoredProject }), modal === "saveas" && /* @__PURE__ */ React.createElement(SaveAsDialog, { initial: `${project.name} (copy)`, onClose: () => setModal(null), onSave: async (name) => {
      setModal(null);
      await saveProject({ asName: name });
    } }), /* @__PURE__ */ React.createElement(ConfirmDialog, { request: confirmReq }), model && /* @__PURE__ */ React.createElement(ContextMenu, { menu: contextMenu, onClose: () => setContextMenu(null), dispatch, onZoomTo, model, toast }), /* @__PURE__ */ React.createElement(ToastContainer, { toasts, onDismiss: dismissToast }));
  }
  const root = ReactDOM.createRoot(document.getElementById("root"));
  root.render(/* @__PURE__ */ React.createElement(App, null));
})();
