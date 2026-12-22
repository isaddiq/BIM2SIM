(() => {
  function useClock(clock, every = 100) {
    const [t, setT] = useState(clock.t);
    useEffect(() => {
      let last = 0, timer = 0;
      const show = () => {
        last = performance.now();
        setT(clock.t);
      };
      const off = clock.on(() => {
        clearTimeout(timer);
        if (performance.now() - last >= every) show();
        else timer = setTimeout(show, every);
      });
      return () => {
        off();
        clearTimeout(timer);
      };
    }, [clock, every]);
    return t;
  }
  function usePlaying(clock) {
    const [on, setOn] = useState(clock.playing);
    useEffect(() => clock.on((_, p) => setOn(p)), [clock]);
    return on;
  }
  function useWidth(ref, initial = 300) {
    const [w, setW] = useState(initial);
    useEffect(() => {
      const ro = new ResizeObserver(() => {
        if (ref.current) setW(Math.max(200, ref.current.clientWidth));
      });
      ro.observe(ref.current);
      return () => ro.disconnect();
    }, []);
    return w;
  }
  const DEFAULT_SIMULATION = { mode: "trade", ghost: false, tolerance: 1, speed: null, loop: false, zoom: "week" };
  const pct = (x) => `${Math.round(x * 100)}%`;
  const longDate = (iso) => (/* @__PURE__ */ new Date(`${iso}T00:00:00Z`)).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const shortDate = (iso) => (/* @__PURE__ */ new Date(`${iso}T00:00:00Z`)).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const monthName = (m, year) => (/* @__PURE__ */ new Date(`${m}-01T00:00:00Z`)).toLocaleDateString("en-GB", { month: "short", ...year ? { year: "2-digit" } : {}, timeZone: "UTC" });
  function speedOptions(schedule) {
    const week = Math.max(1, (schedule.calendar.workingDays || [1, 2, 3, 4, 5]).length), month = week * 52 / 12;
    return [["0.5d", "Half a day per second", 0.5], ["1d", "1 day per second", 1], ["2d", "2 days per second", 2], ["1w", "1 week per second", week], ["2w", "2 weeks per second", 2 * week], ["1m", "1 month per second", month], ["3m", "3 months per second", 3 * month]].map(([id, label, days]) => ({ id, label, days }));
  }
  function pickSpeed(options, id, total) {
    return options.find((o) => o.id === id) || options.reduce((a, b) => Math.abs(Math.log(total / b.days / 30)) < Math.abs(Math.log(total / a.days / 30)) ? b : a);
  }
  const modeColor = (mode, act, index, plan, settings) => mode === "activity" ? ACTIVITY_COLORS[index % ACTIVITY_COLORS.length] : mode === "critical" ? plan.rows.get(act.id).critical ? CRITICAL_COLOR : "#8e9b96" : tradeById(settings, act.trade).color;
  function simulationLegend({ mode, schedule, plan, costs, idsOf }) {
    if (mode === "trade") {
      return { title: "Trade", items: [...schedule.settings.trades, SITE_TRADE, UNASSIGNED].map((t) => ({ id: t.id, label: t.label, color: t.color, ids: idsOf(schedule.activities.filter((a) => a.trade === t.id).flatMap((a) => a.elements)) })).filter((i) => i.ids.length), note: "Coloured while the activity runs, then the colours of the model." };
    }
    if (mode === "activity") return { title: "Activity", items: [], note: "Each activity has its own colour while it runs; the names are listed with the date. Colours repeat after seven." };
    if (mode === "critical") {
      const split = (c) => idsOf(schedule.activities.filter((a) => plan.rows.get(a.id).critical === c).flatMap((a) => a.elements));
      return { title: "Critical path", items: [{ id: "crit", label: "Critical", color: CRITICAL_COLOR, ids: split(true) }, { id: "other", label: "Has slack", color: "#8e9b96", ids: split(false) }] };
    }
    if (mode === "variance") return { title: "Planned and actual", items: Object.entries(VARIANCE).map(([id, label]) => ({ id, label, color: VARIANCE_COLORS[id], ids: [] })), note: "Overdue elements that are not built are shown see-through." };
    const max = Math.max(1, ...[...costs.byId.values()].map((c) => c.value || 0));
    return { title: "Cost of the activity", items: COST_RAMP.map((color, i) => ({ id: String(i), label: formatMoney(max * i / (COST_RAMP.length - 1), costs.currency), color, ids: [] })), note: "Indicative estimate. Grey: no cost." };
  }
  function SimLegend({ legend, dispatch, viewerState }) {
    const iso = viewerState.isolatedIds;
    return /* @__PURE__ */ React.createElement("div", { className: "hud-card mode-legend sim-legend", role: "group", "aria-label": `Legend: ${legend.title}` }, /* @__PURE__ */ React.createElement("div", { className: "hud-card-head" }, /* @__PURE__ */ React.createElement("span", null, legend.title)), /* @__PURE__ */ React.createElement("ul", null, legend.items.map((i) => /* @__PURE__ */ React.createElement("li", { key: i.id }, i.ids.length ? /* @__PURE__ */ React.createElement("button", { type: "button", title: `Isolate ${i.label}`, "aria-pressed": iso.size === i.ids.length && i.ids.every((x) => iso.has(x)), onClick: () => dispatch({ type: "isolate", ids: i.ids }) }, /* @__PURE__ */ React.createElement("span", { className: "swatch", style: { background: i.color } }), /* @__PURE__ */ React.createElement("span", { className: "legend-label" }, i.label), /* @__PURE__ */ React.createElement("span", { className: "mono legend-count" }, i.ids.length.toLocaleString())) : /* @__PURE__ */ React.createElement("span", { className: "legend-row" }, /* @__PURE__ */ React.createElement("span", { className: "swatch", style: { background: i.color } }), /* @__PURE__ */ React.createElement("span", { className: "legend-label" }, i.label))))), legend.note && /* @__PURE__ */ React.createElement("p", { className: "hud-hint" }, legend.note));
  }
  function DateOverlay({ clock, schedule, plan, costs, actual, mode }) {
    const t = useClock(clock);
    const s = stateAt(schedule, plan, t, { costs });
    const index = new Map(schedule.activities.map((a, i) => [a.id, i]));
    const real = actual.any && t <= actual.status + 1e-9 ? progressCurve(schedule, plan, { actual }).actual : null;
    return /* @__PURE__ */ React.createElement("div", { className: "hud-card sim-date", "aria-label": "Simulation state" }, /* @__PURE__ */ React.createElement("div", { className: "sim-day" }, /* @__PURE__ */ React.createElement("strong", null, longDate(s.date)), /* @__PURE__ */ React.createElement("span", { className: "muted" }, "Day ", s.day, " of ", Math.ceil(plan.total))), /* @__PURE__ */ React.createElement("div", { className: "sim-meter", role: "img", "aria-label": `${pct(s.workPct)} complete by duration` }, /* @__PURE__ */ React.createElement("span", { style: { width: pct(s.workPct) } })), /* @__PURE__ */ React.createElement("div", { className: "sim-line" }, /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("b", null, pct(s.workPct)), " by duration"), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("b", null, pct(s.countPct)), " by elements"), costs && /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("b", null, formatMoney(s.cost, costs.currency)), " ", pct(costs.total ? s.cost / costs.total : 0))), real && /* @__PURE__ */ React.createElement("div", { className: "sim-line" }, /* @__PURE__ */ React.createElement("span", null, "Actual: ", /* @__PURE__ */ React.createElement("b", null, pct(real[Math.min(real.length - 1, Math.floor(t))] / Math.max(1e-9, schedule.activities.reduce((n, a) => n + (a.milestone ? 0 : plan.rows.get(a.id).days), 0)))), " by duration")), /* @__PURE__ */ React.createElement("ul", { className: "sim-active" }, s.active.slice(0, 4).map((a) => {
      const act = schedule.activities[index.get(a.id)];
      return /* @__PURE__ */ React.createElement("li", { key: a.id }, /* @__PURE__ */ React.createElement("span", { className: "swatch", style: { background: modeColor(mode, act, index.get(a.id), plan, schedule.settings) } }), /* @__PURE__ */ React.createElement("span", { className: "legend-label" }, a.name), /* @__PURE__ */ React.createElement("span", { className: "mono muted" }, pct(a.f)));
    }), s.active.length > 4 && /* @__PURE__ */ React.createElement("li", { className: "muted" }, "and ", s.active.length - 4, " more"), !s.active.length && /* @__PURE__ */ React.createElement("li", { className: "muted" }, t >= plan.total - 1e-6 ? "Construction finished" : "No activity is running")), s.next && /* @__PURE__ */ React.createElement("div", { className: "sim-next" }, /* @__PURE__ */ React.createElement("span", { className: "ms-key" }), s.next.name, ": ", shortDate(s.next.date)));
  }
  function ProgressCurve({ schedule, plan, costs, actual, clock }) {
    const [weight, setWeight] = useState("work");
    const [hover, setHover] = useState(null);
    const ref = useRef(null);
    const w = useWidth(ref), h = 170, L = 34, R = 10, T = 12, B = 22;
    const t = useClock(clock);
    const kind = weight === "cost" && !costs ? "work" : weight;
    const curve = useMemo(() => progressCurve(schedule, plan, { weight: kind, costs, actual }), [schedule, plan, kind, costs, actual]);
    const x = (d) => L + (w - L - R) * d / Math.max(1, curve.days), y = (v) => T + (h - T - B) * (1 - (curve.total ? v / curve.total : 0));
    const path = (list) => list.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("");
    const months = useMemo(() => {
      const out = [];
      let last = null;
      for (let k = 0; k <= curve.days; k++) {
        const m = plan.cal.startDate(k).slice(0, 7);
        if (m !== last) {
          out.push({ k, m });
          last = m;
        }
      }
      return out;
    }, [curve, plan]);
    const every = Math.max(1, Math.ceil(months.length / Math.max(1, Math.floor((w - L) / 46))));
    const say = (v) => kind === "cost" ? `${formatMoney(v, costs.currency)} (${pct(v / (curve.total || 1))})` : pct(v / (curve.total || 1));
    const at = hover == null ? null : { day: hover, planned: curve.planned[hover], actual: curve.actual[hover] };
    const hasActual = curve.actual.length > 0;
    return /* @__PURE__ */ React.createElement("div", { className: "chart", ref }, /* @__PURE__ */ React.createElement("div", { className: "seg seg-fill", role: "group", "aria-label": "Measure" }, [["work", "Duration"], ["count", "Elements"], ["cost", "Cost"]].map(([id, label]) => /* @__PURE__ */ React.createElement("button", { key: id, type: "button", "aria-pressed": kind === id, disabled: id === "cost" && !costs, title: id === "cost" && !costs ? "Set up cost first" : void 0, onClick: () => setWeight(id) }, label))), /* @__PURE__ */ React.createElement(
      "svg",
      {
        width: w,
        height: h,
        role: "img",
        "aria-label": `Cumulative progress by ${kind}`,
        onPointerLeave: () => setHover(null),
        onPointerMove: (e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setHover(Math.max(0, Math.min(curve.days, Math.round((e.clientX - r.left - L) / (w - L - R) * curve.days))));
        },
        onPointerDown: (e) => {
          const r = e.currentTarget.getBoundingClientRect();
          clock.scrub(e, (ev) => (ev.clientX - r.left - L) / (w - L - R) * curve.days);
        }
      },
      [0, 0.25, 0.5, 0.75, 1].map((f) => /* @__PURE__ */ React.createElement("g", { key: f }, /* @__PURE__ */ React.createElement("path", { d: `M${L} ${y(f * curve.total)}H${w - R}`, className: "c-grid" }), /* @__PURE__ */ React.createElement("text", { x: L - 6, y: y(f * curve.total) + 4, textAnchor: "end", className: "c-tick" }, pct(f)))),
      months.filter((_, i) => i % every === 0).map((m) => /* @__PURE__ */ React.createElement("text", { key: m.m, x: Math.min(x(m.k), w - 24), y: h - 6, className: "c-tick" }, monthName(m.m))),
      /* @__PURE__ */ React.createElement("path", { d: path(curve.planned), className: "c-line s1" }),
      hasActual && /* @__PURE__ */ React.createElement("path", { d: path(curve.actual), className: "c-line s2" }),
      /* @__PURE__ */ React.createElement("path", { d: `M${x(Math.min(t, curve.days))} ${T}V${h - B}`, className: "c-now" }),
      at && /* @__PURE__ */ React.createElement("path", { d: `M${x(at.day)} ${T}V${h - B}`, className: "c-cross" }),
      at && at.planned != null && /* @__PURE__ */ React.createElement("circle", { cx: x(at.day), cy: y(at.planned), r: 4, className: "c-dot s1" }),
      at && at.actual != null && /* @__PURE__ */ React.createElement("circle", { cx: x(at.day), cy: y(at.actual), r: 4, className: "c-dot s2" })
    ), at && /* @__PURE__ */ React.createElement("div", { className: "chart-tip", style: { left: Math.max(0, Math.min(w - 150, x(at.day) - 75)) } }, /* @__PURE__ */ React.createElement("b", null, shortDate(plan.cal.startDate(at.day))), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("i", { className: "s1" }), "Planned ", say(at.planned)), at.actual != null && /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("i", { className: "s2" }), "Actual ", say(at.actual))), /* @__PURE__ */ React.createElement("div", { className: "chart-legend" }, /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("i", { className: "s1" }), "Planned"), hasActual ? /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("i", { className: "s2" }), "Actual") : /* @__PURE__ */ React.createElement("span", { className: "muted" }, "No actual dates entered")), /* @__PURE__ */ React.createElement("details", { className: "chart-table" }, /* @__PURE__ */ React.createElement("summary", null, "Show as table"), /* @__PURE__ */ React.createElement("table", null, /* @__PURE__ */ React.createElement("thead", null, /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("th", null, "Start of"), /* @__PURE__ */ React.createElement("th", null, "Planned"), hasActual && /* @__PURE__ */ React.createElement("th", null, "Actual"))), /* @__PURE__ */ React.createElement("tbody", null, [...months, { k: curve.days, m: null }].map((m) => /* @__PURE__ */ React.createElement("tr", { key: m.m || "end" }, /* @__PURE__ */ React.createElement("td", null, m.m ? monthName(m.m, true) : "Finish"), /* @__PURE__ */ React.createElement("td", null, say(curve.planned[m.k])), hasActual && /* @__PURE__ */ React.createElement("td", null, curve.actual[m.k] != null ? say(curve.actual[m.k]) : "\u2014")))))));
  }
  function CostBars({ schedule, plan, costs }) {
    const [hover, setHover] = useState(null);
    const ref = useRef(null);
    const w = useWidth(ref), h = 130, T = 16, B = 20;
    const list = useMemo(() => costPerMonth(schedule, plan, costs), [schedule, plan, costs]);
    const max = Math.max(1, ...list.map((m) => m.value)), slot = w / Math.max(1, list.length), bw = Math.min(24, slot - 2);
    const top = list.findIndex((m) => m.value === max), every = Math.max(1, Math.ceil(32 / slot));
    const money = (v) => formatMoney(v, costs.currency);
    return /* @__PURE__ */ React.createElement("div", { className: "chart", ref }, /* @__PURE__ */ React.createElement("svg", { width: w, height: h, role: "img", "aria-label": "Planned cost per month", onPointerLeave: () => setHover(null) }, /* @__PURE__ */ React.createElement("path", { d: `M0 ${h - B}H${w}`, className: "c-grid" }), list.map((m, i) => {
      const bh = (h - T - B) * m.value / max, bx = i * slot + (slot - bw) / 2, by = h - B - bh, r = Math.min(4, bh);
      return /* @__PURE__ */ React.createElement("g", { key: m.month, onPointerEnter: () => setHover(i) }, /* @__PURE__ */ React.createElement("rect", { x: i * slot, y: 0, width: slot, height: h, fill: "transparent" }), /* @__PURE__ */ React.createElement("path", { className: "c-bar", "data-hot": hover === i, d: `M${bx} ${h - B}V${by + r}Q${bx} ${by} ${bx + r} ${by}H${bx + bw - r}Q${bx + bw} ${by} ${bx + bw} ${by + r}V${h - B}Z` }), i % every === 0 && /* @__PURE__ */ React.createElement("text", { x: i * slot + slot / 2, y: h - 5, textAnchor: "middle", className: "c-tick" }, monthName(m.month)));
    }), top >= 0 && hover == null && /* @__PURE__ */ React.createElement("text", { x: Math.max(34, Math.min(w - 34, top * slot + slot / 2)), y: 11, textAnchor: "middle", className: "c-label" }, money(max))), hover != null && /* @__PURE__ */ React.createElement("div", { className: "chart-tip", style: { left: Math.max(0, Math.min(w - 130, hover * slot + slot / 2 - 65)), top: 0 } }, /* @__PURE__ */ React.createElement("b", null, monthName(list[hover].month, true)), /* @__PURE__ */ React.createElement("span", null, money(list[hover].value))), /* @__PURE__ */ React.createElement("details", { className: "chart-table" }, /* @__PURE__ */ React.createElement("summary", null, "Show as table"), /* @__PURE__ */ React.createElement("table", null, /* @__PURE__ */ React.createElement("thead", null, /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("th", null, "Month"), /* @__PURE__ */ React.createElement("th", null, "Cost"))), /* @__PURE__ */ React.createElement("tbody", null, list.map((m) => /* @__PURE__ */ React.createElement("tr", { key: m.month }, /* @__PURE__ */ React.createElement("td", null, monthName(m.month, true)), /* @__PURE__ */ React.createElement("td", null, money(m.value))))))));
  }
  function ProgressTab({ clock, schedule, plan, costs, takeoff, actual, onSelect, onOpenCost }) {
    const t = useClock(clock, 200);
    const s = stateAt(schedule, plan, t, { costs, takeoff });
    const all = useMemo(() => stateAt(schedule, plan, plan.total, { takeoff }).installed, [schedule, plan, takeoff]);
    const done = new Map(s.installed.map((i) => [`${i.trade}|${i.unit}`, i.value]));
    return /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("section", { className: "mod-section" }, /* @__PURE__ */ React.createElement("h3", { className: "mod-h" }, "Progress"), /* @__PURE__ */ React.createElement(ProgressCurve, { schedule, plan, costs, actual, clock })), /* @__PURE__ */ React.createElement("section", { className: "mod-section" }, /* @__PURE__ */ React.createElement(HeadTip, { title: "Cost", tip: COST_CAVEAT }), costs ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { className: "mini-kpis" }, /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("span", { className: "v mono" }, formatMoney(s.cost, costs.currency)), /* @__PURE__ */ React.createElement("span", { className: "k" }, "To date, ", pct(costs.total ? s.cost / costs.total : 0))), /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("span", { className: "v mono" }, formatMoney(costs.total, costs.currency)), /* @__PURE__ */ React.createElement("span", { className: "k" }, "Budget", costs.priced < costs.of ? `, ${costs.priced} of ${costs.of} activities priced` : ""))), /* @__PURE__ */ React.createElement("h4", { className: "chart-title" }, "Planned cost per month"), /* @__PURE__ */ React.createElement(CostBars, { schedule, plan, costs }), costs.example && /* @__PURE__ */ React.createElement("p", { className: "pane-note" }, "Uses example rates: replace them with project data.")) : /* @__PURE__ */ React.createElement("p", { className: "pane-note" }, "No unit rates yet. ", /* @__PURE__ */ React.createElement("button", { type: "button", className: "link-btn", onClick: onOpenCost }, "Set up cost"))), /* @__PURE__ */ React.createElement("section", { className: "mod-section" }, /* @__PURE__ */ React.createElement(HeadTip, { title: "Installed quantities", tip: "Quantity of each activity from the take-off times its planned progress, which is assumed to be even over its working days." }), /* @__PURE__ */ React.createElement("table", { className: "sim-table" }, /* @__PURE__ */ React.createElement("thead", null, /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("th", null, "Trade"), /* @__PURE__ */ React.createElement("th", null, "Installed"), /* @__PURE__ */ React.createElement("th", null, "Total"))), /* @__PURE__ */ React.createElement("tbody", null, all.map((i) => {
      const v = done.get(`${i.trade}|${i.unit}`) || 0;
      const tr = tradeById(schedule.settings, i.trade);
      return /* @__PURE__ */ React.createElement("tr", { key: `${i.trade}|${i.unit}` }, /* @__PURE__ */ React.createElement("td", null, /* @__PURE__ */ React.createElement("span", { className: "swatch", style: { background: tr.color } }), tr.label), /* @__PURE__ */ React.createElement("td", { className: "mono" }, fmtNum(v, 1)), /* @__PURE__ */ React.createElement("td", { className: "mono" }, fmtNum(i.value, 1), " ", i.unit));
    })))), /* @__PURE__ */ React.createElement("section", { className: "mod-section" }, /* @__PURE__ */ React.createElement("h3", { className: "mod-h" }, "Running now"), s.active.length ? /* @__PURE__ */ React.createElement("ul", { className: "sim-running" }, s.active.map((a) => /* @__PURE__ */ React.createElement("li", { key: a.id }, /* @__PURE__ */ React.createElement("button", { type: "button", onClick: (e) => onSelect([a.id], e) }, /* @__PURE__ */ React.createElement("span", null, a.name), /* @__PURE__ */ React.createElement("span", { className: "mono" }, pct(a.f)), /* @__PURE__ */ React.createElement("i", { style: { width: pct(a.f) } }))))) : /* @__PURE__ */ React.createElement("p", { className: "pane-note" }, "No activity is running at this time.")));
  }
  const SwitchRow = ({ label, hint, checked, onChange, disabled }) => /* @__PURE__ */ React.createElement("label", { className: "switch-row" }, /* @__PURE__ */ React.createElement("span", null, label, hint && /* @__PURE__ */ React.createElement("small", null, hint)), /* @__PURE__ */ React.createElement("input", { type: "checkbox", className: "switch", checked, disabled, onChange: (e) => onChange(e.target.checked) }));
  const NumRow = ({ label, unit, value, onCommit, min, max }) => /* @__PURE__ */ React.createElement("label", { className: "switch-row" }, /* @__PURE__ */ React.createElement("span", null, label, unit && /* @__PURE__ */ React.createElement("small", null, unit)), /* @__PURE__ */ React.createElement(CommitInput, { number: true, label, value, min, max, onCommit: (v) => {
    if (v != null) onCommit(v);
  } }));
  function DisplayTab({ mode, setSim, sim, actual, costs, site, setSite, onOpenCost, hasCast }) {
    const need = { variance: !actual.any && "Needs actual dates. Enter them for an activity under Activities, or import a schedule that has them.", cost: !costs && "Needs unit rates." };
    return /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("section", { className: "mod-section" }, /* @__PURE__ */ React.createElement("h3", { className: "mod-h" }, "Colour by"), /* @__PURE__ */ React.createElement("div", { className: "radio-list", role: "radiogroup", "aria-label": "Colour by" }, Object.entries(PLAY_MODES).map(([id, label]) => /* @__PURE__ */ React.createElement("label", { key: id, "data-disabled": !!need[id] }, /* @__PURE__ */ React.createElement("input", { type: "radio", name: "sim-mode", checked: mode === id, disabled: !!need[id], onChange: () => setSim({ mode: id }) }), /* @__PURE__ */ React.createElement("span", null, label, need[id] && /* @__PURE__ */ React.createElement("small", null, need[id], id === "cost" && /* @__PURE__ */ React.createElement(React.Fragment, null, " ", /* @__PURE__ */ React.createElement("button", { type: "button", className: "link-btn", onClick: onOpenCost }, "Set up cost"))))))), mode === "variance" && /* @__PURE__ */ React.createElement(NumRow, { label: "Tolerance", unit: "working days that still count as on time", value: sim.tolerance, min: 0, max: 60, onCommit: (v) => setSim({ tolerance: v }) })), /* @__PURE__ */ React.createElement("section", { className: "mod-section" }, /* @__PURE__ */ React.createElement(HeadTip, { title: "Construction order inside an activity", tip: "Elements appear from the bottom up, then away from the start point. This is a display rule, not planning data: the schedule only fixes when the activity starts and ends." }), /* @__PURE__ */ React.createElement("label", { className: "switch-row" }, /* @__PURE__ */ React.createElement("span", null, "Start point"), /* @__PURE__ */ React.createElement("select", { className: "text-input", "aria-label": "Start point", value: site.corner, onChange: (e) => setSite({ corner: e.target.value }) }, Object.entries(START_CORNERS).map(([id, l]) => /* @__PURE__ */ React.createElement("option", { key: id, value: id }, l)))), /* @__PURE__ */ React.createElement(SwitchRow, { label: "Show what is not started", hint: "As a faint grey shape", checked: sim.ghost, onChange: (v) => setSim({ ghost: v }) }), /* @__PURE__ */ React.createElement(NumRow, { label: "Concrete curing", unit: hasCast ? "working days shown in grey" : "no concrete elements found in this model", value: site.curing, min: 0, max: 90, onCommit: (v) => setSite({ curing: v }) })), /* @__PURE__ */ React.createElement("section", { className: "mod-section" }, /* @__PURE__ */ React.createElement("h3", { className: "mod-h" }, "Camera and light"), /* @__PURE__ */ React.createElement(SwitchRow, { label: "Turn the camera slowly while playing", checked: site.drift, onChange: (v) => setSite({ drift: v }) }), /* @__PURE__ */ React.createElement(SwitchRow, { label: "Soft shadows", hint: "Slower on weak graphics hardware", checked: site.shadows, onChange: (v) => setSite({ shadows: v }) })));
  }
  function SiteTab({ site, setSite, crane, layout, hasCraneTask, elements, map, margins, onPlace }) {
    const on = site.level !== "none";
    const setCrane = (k) => (v) => setSite({ craneAt: { ...site.craneAt, [k]: v } });
    return /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("section", { className: "mod-section" }, /* @__PURE__ */ React.createElement(HeadTip, { title: "Address", tip: "Roads, green areas and neighbouring buildings come from OpenStreetMap when you search for an address. Only the address and its coordinates are sent, never the model." }), site.place ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("p", { className: "place-label" }, /* @__PURE__ */ React.createElement(Icons.Pin, { size: 15 }), " ", /* @__PURE__ */ React.createElement("span", null, site.place.label)), /* @__PURE__ */ React.createElement("p", { className: "pane-note" }, /* @__PURE__ */ React.createElement(Prov, { source: site.place.source }), " Map of ", site.place.date, ". ", map.replaced ? `${plural(map.replaced, "existing building")} replaced by the model. ` : "", layout.route.name ? `Access from ${layout.route.name}.` : ""), margins.crossed && /* @__PURE__ */ React.createElement("p", { className: "prov-warn" }, /* @__PURE__ */ React.createElement(Icons.Alert, { size: 13 }), " A road or a neighbour runs through the building outline. Move or turn the building."), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm", onClick: onPlace }, "Move, turn or change")) : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("p", { className: "pane-note" }, "Without an address the building stands on an invented plot."), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-primary", onClick: onPlace }, /* @__PURE__ */ React.createElement(Icons.Pin, { size: 15 }), " Set the address"))), /* @__PURE__ */ React.createElement("section", { className: "mod-section" }, /* @__PURE__ */ React.createElement(HeadTip, { title: "Site context", tip: "Drawn from the footprint of the building and the schedule. It is an illustration, not a site or traffic plan." }), /* @__PURE__ */ React.createElement("div", { className: "seg seg-fill", role: "group", "aria-label": "Detail" }, Object.entries(SITE_LEVELS).map(([id, l]) => /* @__PURE__ */ React.createElement("button", { key: id, type: "button", "aria-pressed": site.level === id, onClick: () => setSite(sitePreset(id)) }, l))), on && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(SwitchRow, { label: "Tower crane", checked: site.crane, onChange: (v) => setSite({ crane: v }) }), map && /* @__PURE__ */ React.createElement(SwitchRow, { label: "Neighbouring buildings", checked: site.neighbours, onChange: (v) => setSite({ neighbours: v }) }), /* @__PURE__ */ React.createElement(SwitchRow, { label: map ? "Roads and paths of the map" : "Access road and gate", checked: site.road, onChange: (v) => setSite({ road: v }) }), /* @__PURE__ */ React.createElement(SwitchRow, { label: "Site fence", checked: site.fence, onChange: (v) => setSite({ fence: v }) }), /* @__PURE__ */ React.createElement(SwitchRow, { label: "Delivery truck", hint: "On days when a structure or envelope activity starts", checked: site.truck && site.road, disabled: !site.road, onChange: (v) => setSite({ truck: v }) }), /* @__PURE__ */ React.createElement(SwitchRow, { label: "Scaffolding", hint: elements > 5e3 ? "Off for large models" : "Around storeys while their envelope is built", checked: site.scaffold, onChange: (v) => setSite({ scaffold: v }) }), /* @__PURE__ */ React.createElement(NumRow, { label: "Margin around the building", unit: map ? "m, less where a road or neighbour is close" : "m", value: site.margin, min: 6, max: 100, onCommit: (v) => setSite({ margin: v }) }), /* @__PURE__ */ React.createElement("label", { className: "switch-row" }, /* @__PURE__ */ React.createElement("span", null, "Side of the gate"), /* @__PURE__ */ React.createElement("select", { className: "text-input", "aria-label": "Side of the gate", value: site.side || "", onChange: (e) => setSite({ side: e.target.value || null }) }, /* @__PURE__ */ React.createElement("option", { value: "" }, map ? "Towards the street" : "Same side as the crane"), Object.entries(SITE_SIDES).map(([id, l]) => /* @__PURE__ */ React.createElement("option", { key: id, value: id }, l)))))), on && site.crane && /* @__PURE__ */ React.createElement("section", { className: "mod-section" }, /* @__PURE__ */ React.createElement("div", { className: "mod-h-row" }, /* @__PURE__ */ React.createElement("h3", { className: "mod-h" }, "Crane"), /* @__PURE__ */ React.createElement(Prov, { source: Object.keys(site.craneAt).length ? "user" : "auto-default" })), /* @__PURE__ */ React.createElement("p", { className: "pane-note" }, "Drag the round handle in the 3D view, or enter values. The ring shows the reach of the jib."), /* @__PURE__ */ React.createElement("div", { className: "num-grid" }, [["x", "X", -1e6, 1e6], ["z", "Z", -1e6, 1e6], ["height", "Height", 5, 400], ["radius", "Jib length", 5, 150]].map(([k, l, a, b]) => /* @__PURE__ */ React.createElement("label", { key: k }, /* @__PURE__ */ React.createElement("span", null, l, " (m)"), /* @__PURE__ */ React.createElement(CommitInput, { number: true, label: `Crane ${l}`, value: Math.round(crane[k] * 10) / 10, min: a, max: b, onCommit: (v) => v != null && setCrane(k)(v) })))), !crane.covers && /* @__PURE__ */ React.createElement("p", { className: "prov-warn" }, /* @__PURE__ */ React.createElement(Icons.Alert, { size: 13 }), " The jib does not reach every corner. The farthest is ", fmtNum(crane.reach, 1), " m away."), crane.inside && /* @__PURE__ */ React.createElement("p", { className: "prov-warn" }, /* @__PURE__ */ React.createElement(Icons.Alert, { size: 13 }), " The crane stands inside the building outline."), Object.keys(site.craneAt).length > 0 && /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm", onClick: () => setSite({ craneAt: {} }) }, /* @__PURE__ */ React.createElement(Icons.Reset, { size: 14 }), " Place automatically"), /* @__PURE__ */ React.createElement("p", { className: "pane-note" }, CRANE_CAVEAT, " ", hasCraneTask ? "Erection and removal are activities of the schedule; hiding the crane here does not change the dates." : "The schedule has no activities for erecting and removing it.")));
  }
  function ElementCard({ model, id, timeline, schedule, plan, onOpen }) {
    const el = model.byId.get(id), rec = timeline.find((e) => e.id === id);
    if (!el || !rec) return null;
    const act = rec.activity >= 0 ? schedule.activities[rec.activity] : null, r = act && plan.rows.get(act.id);
    return /* @__PURE__ */ React.createElement("section", { className: "mod-section sim-element" }, /* @__PURE__ */ React.createElement("h3", { className: "mod-h" }, "Selected element"), /* @__PURE__ */ React.createElement("strong", null, elementLabel(el)), /* @__PURE__ */ React.createElement("span", { className: "mono muted" }, rec.gid), act ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { className: "sim-row" }, /* @__PURE__ */ React.createElement("span", null, "Activity"), /* @__PURE__ */ React.createElement("button", { type: "button", className: "link-btn", onClick: () => onOpen(act.id) }, act.name)), /* @__PURE__ */ React.createElement("div", { className: "sim-row" }, /* @__PURE__ */ React.createElement("span", null, "Planned"), /* @__PURE__ */ React.createElement("span", null, r.start, " to ", r.finish, " ", /* @__PURE__ */ React.createElement(Prov, { source: r.duration.source, detail: r.duration.detail }))), /* @__PURE__ */ React.createElement("div", { className: "sim-row" }, /* @__PURE__ */ React.createElement("span", null, "Appears"), /* @__PURE__ */ React.createElement("span", null, plan.cal.startDate(rec.start), " to ", plan.cal.finishDate(rec.end), " ", /* @__PURE__ */ React.createElement(Prov, { source: "rule", detail: "Order inside the activity: from the bottom up, then away from the start point." }))), /* @__PURE__ */ React.createElement("div", { className: "sim-row" }, /* @__PURE__ */ React.createElement("span", null, "Trade"), /* @__PURE__ */ React.createElement("span", null, tradeById(schedule.settings, act.trade).label, " ", /* @__PURE__ */ React.createElement(Prov, { source: act.src && act.src.trade })))) : /* @__PURE__ */ React.createElement("p", { className: "pane-note" }, "In no activity, so it is shown at the very end. Add it to an activity to give it a date."));
  }
  function SimulationBar({ clock, schedule, plan, sim, setSim, speeds, speed, onExport }) {
    const playing = usePlaying(clock);
    const range = useRef(null), dateRef = useRef(null), fill = useRef(null);
    const stops = useMemo(() => [.../* @__PURE__ */ new Set([0, ...schedule.activities.filter((a) => a.milestone).map((a) => plan.rows.get(a.id).es).filter((x) => x != null), plan.total])].sort((a, b) => a - b), [schedule, plan]);
    const week = speeds.find((s) => s.id === "1w").days;
    useEffect(() => clock.on((t) => {
      if (range.current) {
        range.current.value = t;
        range.current.setAttribute("aria-valuetext", longDate(plan.cal.startDate(Math.min(t, Math.max(0, plan.total - 1e-3)))));
      }
      if (fill.current) fill.current.style.width = `${t / Math.max(1e-6, plan.total) * 100}%`;
      if (dateRef.current) dateRef.current.textContent = shortDate(plan.cal.startDate(Math.min(t, Math.max(0, plan.total - 1e-3))));
    }), [clock, plan]);
    const go = (t) => {
      clock.pause();
      clock.set(t);
    };
    const step = (d) => go(d > 0 ? Math.floor(clock.t + 1e-6) + d : Math.ceil(clock.t - 1e-6) + d);
    const hop = (d) => {
      const s = d > 0 ? stops.find((x) => x > clock.t + 1e-6) : [...stops].reverse().find((x) => x < clock.t - 1e-6);
      if (s != null) go(s);
    };
    return /* @__PURE__ */ React.createElement("div", { className: "bp-head sim-bar" }, /* @__PURE__ */ React.createElement("div", { className: "sim-keys", role: "group", "aria-label": "Playback" }, /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.Skip, className: "flip", label: "Previous milestone, or the start", size: 16, onClick: () => hop(-1) }), /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.StepWeek, className: "flip", label: "Back one week", size: 16, onClick: () => step(-week) }), /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.ChevronRight, className: "flip", label: "Back one day", size: 16, onClick: () => step(-1) }), /* @__PURE__ */ React.createElement("button", { type: "button", className: "play-btn", "aria-label": playing ? "Pause" : "Play", title: `${playing ? "Pause" : "Play"} (Space)`, onClick: clock.toggle }, playing ? /* @__PURE__ */ React.createElement(Icons.Pause, { size: 18 }) : /* @__PURE__ */ React.createElement(Icons.Play, { size: 18 })), /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.ChevronRight, label: "Forward one day", size: 16, onClick: () => step(1) }), /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.StepWeek, label: "Forward one week", size: 16, onClick: () => step(week) }), /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.Skip, label: "Next milestone, or the finish", size: 16, onClick: () => hop(1) })), /* @__PURE__ */ React.createElement("span", { className: "sim-now mono", ref: dateRef }), /* @__PURE__ */ React.createElement("div", { className: "sim-scrub" }, /* @__PURE__ */ React.createElement("div", { className: "sim-track" }, /* @__PURE__ */ React.createElement("span", { ref: fill }), stops.slice(1, -1).map((s) => /* @__PURE__ */ React.createElement("i", { key: s, style: { left: `${s / plan.total * 100}%` } }))), /* @__PURE__ */ React.createElement(
      "input",
      {
        type: "range",
        ref: range,
        "aria-label": "Time",
        min: 0,
        max: plan.total,
        step: 0.02,
        defaultValue: clock.t,
        onPointerDown: () => clock.pause(),
        onInput: (e) => clock.set(Number(e.target.value)),
        onKeyDown: (e) => {
          const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: week, PageDown: -week }[e.key];
          if (d) {
            e.preventDefault();
            step(d);
          }
        }
      }
    )), /* @__PURE__ */ React.createElement("select", { className: "text-input sim-speed", "aria-label": "Speed", value: speed.id, onChange: (e) => setSim({ speed: e.target.value }) }, speeds.map((s) => /* @__PURE__ */ React.createElement("option", { key: s.id, value: s.id }, s.label))), /* @__PURE__ */ React.createElement("button", { type: "button", className: "chip-btn", "aria-pressed": sim.loop, onClick: () => setSim({ loop: !sim.loop }) }, /* @__PURE__ */ React.createElement(Icons.Refresh, { size: 14 }), " Loop"), /* @__PURE__ */ React.createElement("div", { className: "seg", role: "group", "aria-label": "Zoom of the Gantt strip" }, Object.entries(GANTT_ZOOM).map(([id, z]) => /* @__PURE__ */ React.createElement("button", { key: id, type: "button", "aria-pressed": sim.zoom === id, onClick: () => setSim({ zoom: id }) }, z.label))), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm sim-export", onClick: onExport }, /* @__PURE__ */ React.createElement(Icons.Download, { size: 14 }), " Export video"));
  }
  function VideoExport({ viewer, playback, site3d, scene, ...rest }) {
    const [parts, setParts] = useState(null);
    useEffect(() => {
      let gone = false;
      const wait = () => {
        if (gone) return;
        const p = { viewer, playback: playback.current, site: site3d.current };
        if (viewer && p.playback && (p.site || !scene)) setParts(p);
        else setTimeout(wait, 60);
      };
      Promise.all([loadLazy("compiled/viewer/videoexport.js"), loadLazy("compiled/ui/videoui.js")]).then(wait, (e) => {
        rest.toast({ kind: "error", msg: "The export could not be loaded", sub: e.message });
        rest.onClose();
      });
      return () => {
        gone = true;
      };
    }, [viewer, scene]);
    return parts ? /* @__PURE__ */ React.createElement(window.VideoDialog, { parts, scene, ...rest }) : null;
  }
  function CraneHandle({ viewer, crane, ground, onDrag, onMove }) {
    const ref = useRef(null);
    const at = useRef(null);
    const place = useCallback(() => {
      const p = at.current || crane, s = viewer.worldToScreen(viewer.modelToWorld([p.x, ground, p.z]));
      if (ref.current) {
        ref.current.style.display = s.behind ? "none" : "";
        ref.current.style.transform = `translate(${s.x - 13}px, ${s.y - 13}px)`;
      }
    }, [viewer, crane, ground]);
    useEffect(() => {
      at.current = null;
      place();
      return viewer.on("camera", place);
    }, [place]);
    const down = (e) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const p = viewer.groundPoint(ev, ground);
        if (p) {
          at.current = p;
          onDrag(p);
          place();
        }
      };
      const el = e.currentTarget;
      const up = () => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        if (at.current) onMove(at.current);
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
    };
    const key = (e) => {
      const d = { ArrowLeft: [-0.5, 0], ArrowRight: [0.5, 0], ArrowUp: [0, -0.5], ArrowDown: [0, 0.5] }[e.key];
      if (d) {
        e.preventDefault();
        e.stopPropagation();
        onMove({ x: crane.x + d[0], z: crane.z + d[1] });
      }
    };
    return /* @__PURE__ */ React.createElement("button", { type: "button", ref, className: "crane-handle", "aria-label": "Move the crane (drag, or arrow keys)", title: "Drag to move the crane", onPointerDown: down, onKeyDown: key }, /* @__PURE__ */ React.createElement(Icons.Grip, { size: 14 }));
  }
  function useSimulation({ model, sched, costs, inventory, project, setProject, theme }) {
    const { schedule, plan } = sched;
    const modules = project.modules || {};
    const bounds = useMemo(() => model ? buildingBounds(model) : null, [model]);
    const elements = useMemo(() => model ? model.elements.filter((e) => e.geometry && !e.isType && isPhysicalElement(e)).length : 0, [model]);
    const sim = useMemo(() => ({ ...DEFAULT_SIMULATION, ...modules.simulation }), [modules.simulation]);
    const site = useMemo(() => ({ ...defaultSiteSettings(window.innerWidth < 760, elements), ...modules.site }), [modules.site, elements]);
    const put = (key) => (patch) => setProject((p) => ({ ...p, modules: { ...p.modules, [key]: { ...p.modules && p.modules[key], ...patch } } }));
    const setSim = useCallback(put("simulation"), [setProject]), setSite = useCallback(put("site"), [setProject]);
    const map = useMemo(() => bounds && site.place ? surroundings(site.place, bounds) : null, [bounds, site.place]);
    const margins = useMemo(() => map ? siteMargins(bounds, site.margin, map) : null, [bounds, site.margin, map]);
    const crane = useMemo(() => bounds ? craneLayout(bounds, site.craneAt, margins) : null, [bounds, site.craneAt, margins]);
    const layout = useMemo(() => bounds ? siteLayout(bounds, site, crane, map, margins) : null, [bounds, site.margin, site.side, crane, map, margins]);
    const from = useMemo(() => bounds ? startPoint(site.corner, bounds, crane) : [0, 0], [bounds, site.corner, crane]);
    const concrete = useMemo(() => {
      const s = /* @__PURE__ */ new Set();
      if (inventory) primaryCategoryByElement(inventory.rows).forEach((v, id) => {
        if (/concrete/i.test(v.category)) s.add(id);
      });
      return s;
    }, [inventory]);
    const ready = !!(model && schedule && plan && plan.total != null && bounds);
    const timeline = useMemo(() => ready ? elementTimeline(model, schedule, plan, { from, concrete }) : [], [ready, model, schedule, plan, from, concrete]);
    const actual = useMemo(() => ready ? actualProgress(schedule, plan) : { any: false, byId: /* @__PURE__ */ new Map(), status: null }, [ready, schedule, plan]);
    const mode = sim.mode === "variance" && !actual.any || sim.mode === "cost" && !costs ? "trade" : sim.mode;
    const scene = useMemo(() => ready && site.level !== "none" ? { settings: site, dark: theme === "dark", map, bounds, crane, layout, lifts: craneLifts(timeline), window: craneWindow(schedule, plan), trucks: truckVisits(schedule, plan), scaffold: site.scaffold ? scaffoldBays(model, schedule, plan, bounds) : null } : null, [ready, theme, map, site, bounds, crane, layout, timeline, schedule, plan]);
    const [pictures, setPictures] = useState([]);
    useEffect(() => setPictures([]), [model]);
    return { project, pictures, setPictures, ready, bounds, map, margins, elements, sim, setSim, site, setSite, crane, layout, from, timeline, actual, mode, scene, hasCast: timeline.some((e) => e.cast) };
  }
  function SimulationModule({ model, sched, costs, takeoff, simulation, viewerRef, viewerState, dispatch, onZoomTo, clock, selected, onSelect, onOpenActivity, onOpenCost, onOpenLinks, idsOf, toast, bytes, sha256, exporting, setExporting }) {
    const { schedule, plan } = sched;
    const { ready, bounds, map, margins, elements, sim, setSim, site, setSite, crane, layout, from, timeline, actual, mode, scene } = simulation;
    const [tab, setTab] = useState("progress");
    const [viewer, setViewer] = useState(null);
    const [placing, setPlacing] = useState(false);
    const playback = useRef(null), site3d = useRef(null), drift = useRef(false), fresh = useRef(true);
    drift.current = site.drift;
    const speeds = useMemo(() => speedOptions(schedule), [schedule]);
    const speed = pickSpeed(speeds, sim.speed, Math.max(1, plan.total || 1));
    useEffect(() => {
      const v = viewerRef.current;
      if (!v) return void 0;
      const check = () => setViewer(v.loaded && v.model === model ? v : null);
      check();
      return v.on("loaded", check);
    }, [model]);
    useEffect(() => {
      clock.end = plan.total || 0;
      clock.set(clock.t);
    }, [clock, plan]);
    useEffect(() => {
      clock.speed = speed.days;
      clock.loop = sim.loop;
    }, [clock, speed.days, sim.loop]);
    useEffect(() => {
      if (!viewer || !ready) return void 0;
      const pb = new Playback(viewer);
      playback.current = pb;
      const off = viewer.onFrame((dt) => {
        clock.advance(dt);
        if (clock.playing && drift.current) viewer.orbitBy(dt * 0.06, 0);
        const changed = pb.update(clock.t) || fresh.current;
        if (changed && site3d.current) site3d.current.update(clock.t);
        fresh.current = false;
        return changed;
      });
      return () => {
        off();
        clock.pause();
        pb.dispose();
        playback.current = null;
      };
    }, [viewer, ready]);
    useEffect(() => {
      if (playback.current) playback.current.setSchedule({ timeline, schedule, plan, actual, costs, from });
    }, [viewer, ready, timeline, schedule, plan, actual, costs, from]);
    useEffect(() => {
      if (playback.current) playback.current.setOptions({ mode, ghost: sim.ghost, tolerance: sim.tolerance, curing: site.curing });
    }, [viewer, ready, mode, sim.ghost, sim.tolerance, site.curing]);
    useEffect(() => {
      if (!viewer) return void 0;
      let gone = false;
      if (scene) {
        loadLazy("compiled/viewer/sitescene.js").then(() => {
          if (gone) return;
          const s = new SiteScene(scene);
          site3d.current = s;
          fresh.current = true;
          viewer.setOverlay("site", s.group);
          viewer.setShowGrid(false);
          viewer.setSurroundings(scene.map ? scene.map.radius : 0);
          if (viewer.axes) viewer.axes.visible = false;
          viewer.setShadows(site.shadows);
        }, (err) => toast({ kind: "error", msg: "The site context could not be loaded", sub: err.message }));
      } else viewer.setShadows(site.shadows);
      return () => {
        gone = true;
        if (site3d.current) site3d.current.dispose();
        site3d.current = null;
        viewer.removeOverlay("site");
        viewer.setShowGrid(true);
        viewer.setSurroundings(0);
        if (viewer.axes) viewer.axes.visible = viewer.showAxes !== false;
        viewer.setShadows(false);
      };
    }, [viewer, scene]);
    const showCrane = !!scene && site.crane;
    const editCrane = tab === "site" && showCrane;
    useEffect(() => {
      if (!viewer) return;
      const id = setInterval(() => {
        if (site3d.current) {
          site3d.current.showReach(editCrane);
          viewer.invalidate();
          clearInterval(id);
        }
      }, 60);
      return () => clearInterval(id);
    }, [viewer, scene, editCrane]);
    useEffect(() => {
      const key = (e) => {
        const el = document.activeElement;
        if (e.code !== "Space" || e.ctrlKey || e.metaKey || e.altKey || document.querySelector(".modal") || el && (/^(TEXTAREA|SELECT|BUTTON|A|SUMMARY)$/.test(el.tagName) || el.tagName === "INPUT" && el.type !== "range")) return;
        e.preventDefault();
        clock.toggle();
      };
      window.addEventListener("keydown", key);
      return () => window.removeEventListener("keydown", key);
    }, [clock]);
    const legend = useMemo(() => ready ? simulationLegend({ mode, schedule, plan, costs, idsOf }) : null, [ready, mode, schedule, plan, costs, idsOf]);
    const strip = useMemo(() => ({ zoom: sim.zoom, critical: mode === "critical", links: false, columns: ["name"] }), [sim.zoom, mode]);
    if (!ready) {
      return /* @__PURE__ */ React.createElement("div", { className: "viewer-empty no-schedule" }, /* @__PURE__ */ React.createElement(EmptyState, { icon: Icons.Alert, title: "The simulation cannot run", action: plan.total == null ? /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-primary", onClick: onOpenLinks }, "Open Sequencing") : null }, plan.total == null ? "The links form a loop, so no dates can be calculated." : "This model has no element geometry."));
    }
    const one = viewerState.selectedIds.size === 1 ? [...viewerState.selectedIds][0] : null;
    return /* @__PURE__ */ React.createElement(React.Fragment, null, viewer && ReactDOM.createPortal(
      /* @__PURE__ */ React.createElement("div", { className: "hud sim-hud" }, /* @__PURE__ */ React.createElement(DateOverlay, { clock, schedule, plan, costs, actual, mode }), /* @__PURE__ */ React.createElement(SimLegend, { legend, dispatch, viewerState }), map && scene && /* @__PURE__ */ React.createElement("a", { className: "place-credit", href: "https://www.openstreetmap.org/copyright", target: "_blank", rel: "noopener noreferrer" }, placeCredit(site.place)), editCrane && /* @__PURE__ */ React.createElement(CraneHandle, { viewer, crane, ground: layout.ground, onDrag: (p) => {
        if (site3d.current) {
          site3d.current.craneRoot.position.set(p.x, layout.ground, p.z);
          viewer.invalidate();
        }
      }, onMove: (p) => setSite({ craneAt: { ...site.craneAt, x: p.x, z: p.z } }) })),
      viewer.host
    ), placing && /* @__PURE__ */ React.createElement(
      PlaceDialog,
      {
        place: site.place,
        bounds,
        bytes,
        onClose: () => setPlacing(false),
        onRemove: () => {
          setSite({ place: null });
          setPlacing(false);
        },
        onSave: (place) => {
          setSite({ place, craneAt: {}, side: null, ...site.level === "none" ? sitePreset("construction") : {} });
          setPlacing(false);
        }
      }
    ), exporting && /* @__PURE__ */ React.createElement(
      VideoExport,
      {
        viewer,
        playback,
        site3d,
        scene,
        schedule,
        plan,
        costs,
        takeoff,
        actual,
        mode,
        legend,
        timeline,
        clock,
        toast,
        credit: map && scene ? placeCredit(site.place) : null,
        place: site.place,
        project: projectTitle(simulation.project, model),
        fileName: model.fileName,
        sha256,
        saved: sim.video,
        onSave: (video) => setSim({ video }),
        views: viewerState.savedViews.map((v) => v.camera).filter(Boolean),
        pictures: simulation.pictures,
        setPictures: simulation.setPictures,
        onClose: () => setExporting(false)
      }
    ), /* @__PURE__ */ React.createElement("section", { className: "bottom-panel sim-panel", "aria-label": "Playback" }, /* @__PURE__ */ React.createElement(SimulationBar, { clock, schedule, plan, sim, setSim, speeds, speed, onExport: () => setExporting(true) }), /* @__PURE__ */ React.createElement("div", { className: "bp-body g-host" }, /* @__PURE__ */ React.createElement(GanttChart, { sched, selected, onSelect, zoom: sim.zoom, options: strip, clock, readOnly: true, model, dispatch, idsOf, onZoomTo }))), /* @__PURE__ */ React.createElement("aside", { className: "side right-side mod-side", "aria-label": "Simulation settings" }, /* @__PURE__ */ React.createElement("div", { className: "seg seg-fill sim-tabs", role: "tablist", "aria-label": "Simulation" }, [["progress", "Progress"], ["display", "Display"], ["site", "Site"]].map(([id, l]) => /* @__PURE__ */ React.createElement("button", { key: id, type: "button", role: "tab", "aria-selected": tab === id, "aria-pressed": tab === id, onClick: () => setTab(id) }, l))), /* @__PURE__ */ React.createElement("div", { className: "side-scroll" }, one != null && /* @__PURE__ */ React.createElement(ElementCard, { model, id: one, timeline, schedule, plan, onOpen: onOpenActivity }), tab === "progress" && /* @__PURE__ */ React.createElement(ProgressTab, { clock, schedule, plan, costs, takeoff, actual, onSelect, onOpenCost }), tab === "display" && /* @__PURE__ */ React.createElement(DisplayTab, { mode, sim, setSim, actual, costs, site, setSite, onOpenCost, hasCast: simulation.hasCast }), tab === "site" && /* @__PURE__ */ React.createElement(SiteTab, { site, setSite, crane, layout, hasCraneTask: !!plan.rows.get("crane-erect"), elements, map, margins, onPlace: () => setPlacing(true) }), /* @__PURE__ */ React.createElement("section", { className: "mod-section" }, /* @__PURE__ */ React.createElement(Caveat, { text: "A planning aid. It does not replace a planner or a structural engineer.", title: "What the simulation leaves out" }, "Temporary works, site logistics and safety are not checked. The site, the crane and the order of elements inside an activity are illustrations.")))));
  }
  Object.assign(window, { useSimulation, SimulationModule, simulationLegend, speedOptions, pickSpeed, modeColor });
})();
