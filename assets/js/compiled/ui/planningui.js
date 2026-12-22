(() => {
  function NoSchedule({ onAuto, onImport, ready }) {
    return /* @__PURE__ */ React.createElement("div", { className: "viewer-empty no-schedule" }, /* @__PURE__ */ React.createElement(EmptyState, { icon: Icons.Gantt, title: "No schedule yet", action: /* @__PURE__ */ React.createElement("div", { className: "empty-actions" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-primary", onClick: onAuto }, /* @__PURE__ */ React.createElement(Icons.Play, { size: 15 }), " Auto-generate 4D"), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn", onClick: onImport }, /* @__PURE__ */ React.createElement(Icons.Upload, { size: 15 }), " Import a schedule")) }, "Generate activities, links and dates from the model, or import CSV, Microsoft Project XML or a BIM2SIM schedule.", ready ? "" : " Quantities are still being read."));
  }
  function ActivitiesSidebar({ sched, model, takeoff, costs, onTrades, onRates, onCalendar, onZones, onCost, onAuto, onImport, filter, setFilter }) {
    const { schedule, plan } = sched;
    const st = schedule.settings;
    const byTrade = [...st.trades, SITE_TRADE, UNASSIGNED].map((t) => {
      const a = schedule.activities.filter((x) => x.trade === t.id);
      return { t, n: a.length, days: a.reduce((d, x) => d + plan.rows.get(x.id).days, 0) };
    }).filter((x) => x.n);
    const max = Math.max(1, ...byTrade.map((x) => x.days));
    const own = Object.keys(st.rates).length;
    const row = (label, value, button, onClick, src) => /* @__PURE__ */ React.createElement("li", null, /* @__PURE__ */ React.createElement("span", { className: "set-k" }, label), /* @__PURE__ */ React.createElement("span", { className: "set-v" }, value, " ", src && /* @__PURE__ */ React.createElement(Prov, { source: src })), /* @__PURE__ */ React.createElement("button", { type: "button", className: "link-btn", onClick }, button));
    return /* @__PURE__ */ React.createElement("aside", { className: "side left-side mod-side", "aria-label": "Activity settings" }, /* @__PURE__ */ React.createElement("div", { className: "side-scroll" }, /* @__PURE__ */ React.createElement("section", { className: "mod-section" }, /* @__PURE__ */ React.createElement("h3", { className: "mod-h" }, schedule.name), /* @__PURE__ */ React.createElement("div", { className: "mini-kpis" }, /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("span", { className: "v mono" }, schedule.activities.length), /* @__PURE__ */ React.createElement("span", { className: "k" }, "activities")), /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("span", { className: "v mono" }, fmtNum(plan.total, 1)), /* @__PURE__ */ React.createElement("span", { className: "k" }, "working days")), /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("span", { className: "v mono" }, plan.critical.length), /* @__PURE__ */ React.createElement("span", { className: "k" }, "critical")), /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("span", { className: "v mono" }, plan.finish), /* @__PURE__ */ React.createElement("span", { className: "k" }, "finish"))), /* @__PURE__ */ React.createElement("div", { className: "btn-row" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm", onClick: onAuto }, /* @__PURE__ */ React.createElement(Icons.Refresh, { size: 14 }), " Regenerate"), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm", onClick: onImport }, /* @__PURE__ */ React.createElement(Icons.Upload, { size: 14 }), " Import"))), /* @__PURE__ */ React.createElement("section", { className: "mod-section" }, /* @__PURE__ */ React.createElement(HeadTip, { title: "Work by trade", tip: "Sum of the durations of each trade in working days. Click a trade to filter the table." }), /* @__PURE__ */ React.createElement("ul", { className: "catbars" }, byTrade.map(({ t, n, days }) => /* @__PURE__ */ React.createElement("li", { key: t.id }, /* @__PURE__ */ React.createElement("button", { type: "button", "aria-pressed": filter.trade === t.id, onClick: () => setFilter((f) => ({ ...f, trade: f.trade === t.id ? null : t.id })), title: `${t.label}: ${plural(n, "activity", "activities")}, ${fmtNum(days, 1)} days` }, /* @__PURE__ */ React.createElement("span", { className: "swatch", style: { background: t.color } }), /* @__PURE__ */ React.createElement("span", { className: "cb-label" }, t.label), /* @__PURE__ */ React.createElement("span", { className: "cb-track" }, /* @__PURE__ */ React.createElement("span", { className: "cb-bar", style: { width: `${days / max * 100}%` } })), /* @__PURE__ */ React.createElement("span", { className: "cb-value mono" }, fmtNum(days, 1))))))), /* @__PURE__ */ React.createElement("section", { className: "mod-section" }, /* @__PURE__ */ React.createElement("h3", { className: "mod-h" }, "Settings"), /* @__PURE__ */ React.createElement("ul", { className: "set-list" }, row("Start and calendar", `${schedule.calendar.start}, ${schedule.calendar.workingDays.length} days a week`, "Edit", onCalendar, schedule.calendar.startSource), row("Trades and crews", `${st.trades.reduce((n, t) => n + t.crews, 0)} crews${st.level ? "" : ", no levelling"}`, "Edit", onTrades, st.trades.some((t) => t.source === "user") ? "user" : "auto-default"), row("Production rates", own ? `${own} of your own` : "examples only", "Edit", onRates, own ? "user" : "auto-default"), row("Zones", st.zones.length ? plural(st.zones.length, "zone") : "none", "Edit", onZones), row("Cost", costs ? formatMoney(costs.total, costs.currency) : "no rates", "Edit", onCost))), /* @__PURE__ */ React.createElement("section", { className: "mod-section" }, /* @__PURE__ */ React.createElement("h3", { className: "mod-h" }, "Assumptions and warnings"), /* @__PURE__ */ React.createElement(CheckList, { items: [...plan.checks, ...schedule.notes], onShow: (ids) => setFilter({ ids }) }))));
  }
  function ActivitiesPanel({ sched, costs, selected, onSelect, filter, setFilter, collapsed, onToggleCollapsed, onExport }) {
    const { schedule, plan, edit, undo, redo, canUndo, canRedo } = sched;
    const [sort, onSort] = useSort({ key: null, dir: 1 });
    const storey = useMemo(() => new Map(schedule.storeys.map((s) => [s.id, s.name])), [schedule.storeys]);
    const columns = [
      { key: "code", label: "No.", width: 48, render: (a) => /* @__PURE__ */ React.createElement("span", { className: "mono muted" }, a.code), sort: (a) => a.code },
      { key: "name", label: "Activity", width: "minmax(170px, 2fr)", render: (a) => /* @__PURE__ */ React.createElement("span", { title: a.name }, plan.rows.get(a.id).critical && /* @__PURE__ */ React.createElement("span", { className: "crit-dot", title: "On the critical path" }), a.name), sort: (a) => a.name },
      { key: "trade", label: "Trade", width: 110, render: (a) => /* @__PURE__ */ React.createElement("span", { title: a.tradeBy ? `From ${a.tradeBy}` : "" }, /* @__PURE__ */ React.createElement("span", { className: "swatch", style: { background: tradeById(schedule.settings, a.trade).color } }), " ", tradeById(schedule.settings, a.trade).label), sort: (a) => tradeById(schedule.settings, a.trade).label },
      { key: "storey", label: "Storey", width: 90, render: (a) => storey.get(a.storeyId) || /* @__PURE__ */ React.createElement("span", { className: "muted" }, "\u2014"), sort: (a) => storey.get(a.storeyId) },
      { key: "n", label: "Elements", width: 72, align: "end", render: (a) => a.elements.length, sort: (a) => a.elements.length },
      { key: "qty", label: "Quantity", width: 90, align: "end", render: (a) => {
        const q = plan.rows.get(a.id).quantity;
        return q ? /* @__PURE__ */ React.createElement("span", { title: PROVENANCE_LABEL[q.source] }, fmtNum(q.value, 1), " ", q.unit) : /* @__PURE__ */ React.createElement("span", { className: "muted" }, "\u2014");
      }, sort: (a) => {
        const q = plan.rows.get(a.id).quantity;
        return q ? q.value : null;
      } },
      { key: "days", label: "Days", width: 56, align: "end", render: (a) => fmtNum(plan.rows.get(a.id).days, 2), sort: (a) => plan.rows.get(a.id).days },
      { key: "src", label: "Duration from", width: 112, render: (a) => /* @__PURE__ */ React.createElement(Prov, { source: plan.rows.get(a.id).duration.source, detail: plan.rows.get(a.id).duration.detail }), sort: (a) => plan.rows.get(a.id).duration.source },
      { key: "start", label: "Start", width: 88, render: (a) => /* @__PURE__ */ React.createElement("span", { className: "mono" }, plan.rows.get(a.id).start), sort: (a) => plan.rows.get(a.id).es },
      ...costs ? [{ key: "cost", label: "Cost", width: 96, align: "end", render: (a) => {
        const c = costs.byId.get(a.id);
        return c && c.value != null ? formatMoney(c.value, costs.currency) : /* @__PURE__ */ React.createElement("span", { className: "muted" }, "\u2014");
      }, sort: (a) => {
        const c = costs.byId.get(a.id);
        return c ? c.value : null;
      } }] : []
    ];
    const text = (filter.text || "").toLowerCase();
    const rows = useMemo(() => sortRows(schedule.activities.filter((a) => (!filter.trade || a.trade === filter.trade) && (!filter.ids || filter.ids.includes(a.id)) && (!text || `${a.code} ${a.name} ${a.ifcClass || ""}`.toLowerCase().includes(text) || a.elements.some((g) => g.toLowerCase() === text))), columns, sort), [schedule, plan, filter, sort, costs]);
    return /* @__PURE__ */ React.createElement("section", { className: "bottom-panel inv-panel", "aria-label": "Activities", "data-collapsed": collapsed }, /* @__PURE__ */ React.createElement("div", { className: "bp-head" }, /* @__PURE__ */ React.createElement("div", { className: "inv-tools" }, /* @__PURE__ */ React.createElement("strong", { className: "inv-title" }, /* @__PURE__ */ React.createElement(Icons.Activities, { size: 14 }), " Activities"), /* @__PURE__ */ React.createElement("span", { className: "btn-pair" }, /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.Reset, label: "Undo", shortcut: "Ctrl+Z", size: 15, disabled: !canUndo, onClick: undo }), /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.Reset, label: "Redo", shortcut: "Ctrl+Y", size: 15, className: "mirror", disabled: !canRedo, onClick: redo })), /* @__PURE__ */ React.createElement("div", { className: "field-search inv-search" }, /* @__PURE__ */ React.createElement(Icons.Search, { size: 14 }), /* @__PURE__ */ React.createElement("input", { "aria-label": "Search the activities", placeholder: "Search name, class, GlobalId", value: filter.text || "", onChange: (e) => setFilter((f) => ({ ...f, text: e.target.value })) })), (filter.trade || filter.ids) && /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-ghost btn-sm", onClick: () => setFilter((f) => ({ text: f.text })) }, /* @__PURE__ */ React.createElement(Icons.X, { size: 13 }), " Clear filter"), /* @__PURE__ */ React.createElement("span", { className: "muted inv-count" }, plural(rows.length, "activity", "activities")), /* @__PURE__ */ React.createElement("span", { className: "bp-spacer" }), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-ghost btn-sm", disabled: selected.length < 2, onClick: () => {
      if (edit((s) => mergeActivities(s, selected))) onSelect([selected[0]], {});
    } }, "Merge ", selected.length > 1 ? selected.length : ""), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-ghost btn-sm", onClick: () => {
      const id = edit((s) => addActivity(s));
      if (id && id !== true) onSelect([id], {});
    } }, /* @__PURE__ */ React.createElement(Icons.Plus, { size: 14 }), " Add"), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-ghost btn-sm", onClick: onExport }, /* @__PURE__ */ React.createElement(Icons.Download, { size: 14 }), " Export"), /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.ChevronDown, label: collapsed ? "Expand panel" : "Collapse panel", size: 15, onClick: onToggleCollapsed, style: { transform: collapsed ? "rotate(180deg)" : "" } }))), !collapsed && /* @__PURE__ */ React.createElement("div", { className: "bp-body dt-host" }, /* @__PURE__ */ React.createElement(DataTable, { columns, rows, rowKey: (a) => a.id, activeKey: selected[selected.length - 1], sortState: sort, onSort, onRowClick: (a, e) => onSelect([a.id], e), rowClass: (a) => selected.includes(a.id) ? "is-sel" : "", empty: "No activity matches the filter." })));
  }
  function SequencingSidebar({ sched, filter, setFilter, onRegenerate }) {
    const { schedule, plan, edit } = sched;
    const [changed, setChanged] = useState(false);
    const count = (f) => schedule.links.filter(f).length;
    const setRule = (id, patch) => {
      setChanged(true);
      edit((s) => ({ ...s, settings: { ...s.settings, rules: { ...s.settings.rules, [id]: { ...s.settings.rules[id], ...patch } } } }));
    };
    const state = (id, label) => /* @__PURE__ */ React.createElement("button", { type: "button", key: id, "aria-pressed": filter.status === id, onClick: () => setFilter((f) => ({ ...f, status: f.status === id ? null : id })) }, label, " ", /* @__PURE__ */ React.createElement("span", { className: "mono" }, count((l) => l.status === id)));
    return /* @__PURE__ */ React.createElement("aside", { className: "side left-side mod-side", "aria-label": "Sequencing rules" }, /* @__PURE__ */ React.createElement("div", { className: "side-scroll" }, /* @__PURE__ */ React.createElement("section", { className: "mod-section" }, /* @__PURE__ */ React.createElement(HeadTip, { title: "Review", tip: "Automatic links count in the schedule until you reject them. Confirm the ones you agree with, so that you and others can see what was checked." }), /* @__PURE__ */ React.createElement("div", { className: "seg seg-fill", role: "group", "aria-label": "Link status" }, state("auto", "Auto"), state("confirmed", "Confirmed"), state("rejected", "Rejected")), /* @__PURE__ */ React.createElement("p", { className: "mod-note" }, plan.review ? `${plural(plan.review, "automatic link")} not reviewed yet.` : "Every automatic link has been reviewed.")), /* @__PURE__ */ React.createElement("section", { className: "mod-section" }, /* @__PURE__ */ React.createElement(HeadTip, { title: "Rules", tip: "Each rule proposes links between elements; they are lifted to activities. When a loop appears, the weakest automatic link in it is dropped and reported." }), SEQUENCE_RULES.map((r) => {
      const v = schedule.settings.rules[r.id];
      const n = count((l) => l.rule === r.id && l.status !== "rejected");
      if (!v && !n) return null;
      return /* @__PURE__ */ React.createElement("div", { key: r.id, className: "rule-card", "data-off": v ? !v.on : false }, /* @__PURE__ */ React.createElement("label", { className: "check-field" }, v && /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: v.on, onChange: (e) => setRule(r.id, { on: e.target.checked }) }), /* @__PURE__ */ React.createElement("strong", null, r.label), /* @__PURE__ */ React.createElement("button", { type: "button", className: "link-btn", "aria-pressed": filter.rule === r.id, onClick: (e) => {
        e.preventDefault();
        setFilter((f) => ({ ...f, rule: f.rule === r.id ? null : r.id }));
      } }, plural(n, "link"))), /* @__PURE__ */ React.createElement("p", { className: "mod-note" }, r.from), v && v.on && r.params.map((p) => /* @__PURE__ */ React.createElement(NumField, { key: p.id, label: p.label, value: v[p.id], step: p.step, min: p.min, max: p.max, onChange: (x) => {
        if (x !== v[p.id]) setRule(r.id, { [p.id]: x });
      } })));
    }), /* @__PURE__ */ React.createElement("button", { type: "button", className: `btn btn-sm ${changed ? "btn-primary" : ""}`, onClick: () => {
      setChanged(false);
      onRegenerate();
    } }, /* @__PURE__ */ React.createElement(Icons.Refresh, { size: 14 }), " Regenerate with these rules")), /* @__PURE__ */ React.createElement("section", { className: "mod-section" }, /* @__PURE__ */ React.createElement("h3", { className: "mod-h" }, "Critical path"), /* @__PURE__ */ React.createElement("p", { className: "mod-note" }, plural(plan.critical.length, "activity", "activities"), " without float decide the finish on ", plan.finish, "."), /* @__PURE__ */ React.createElement("ol", { className: "crit-list" }, [...plan.critical].map((id) => [id, plan.rows.get(id)]).sort((a, b) => a[1].es - b[1].es).map(([id, r]) => /* @__PURE__ */ React.createElement("li", { key: id }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "link-btn", onClick: () => setFilter({ act: id }) }, sched.nameOf(id)), " ", /* @__PURE__ */ React.createElement("span", { className: "mono muted" }, r.start)))))));
  }
  function LinksPanel({ sched, active, setActive, filter, setFilter, collapsed, onToggleCollapsed, toast, dispatch, idsOf, onZoomTo }) {
    const { schedule, plan, edit, undo, redo, canUndo, canRedo } = sched;
    const [picked, setPicked] = useState(() => /* @__PURE__ */ new Set());
    const [sort, onSort] = useSort({ key: null, dir: 1 });
    const nameOf = useMemo(() => new Map(schedule.activities.map((a) => [a.id, a.name])), [schedule.activities]);
    const columns = [
      { key: "pick", label: "", width: 34, render: (l) => /* @__PURE__ */ React.createElement("input", { type: "checkbox", "aria-label": `Select ${nameOf.get(l.from)} to ${nameOf.get(l.to)}`, checked: picked.has(l.id), onClick: (e) => e.stopPropagation(), onChange: () => setPicked((p) => {
        const n = new Set(p);
        n.has(l.id) ? n.delete(l.id) : n.add(l.id);
        return n;
      }) }) },
      { key: "from", label: "Before", width: "minmax(150px, 1.4fr)", render: (l) => /* @__PURE__ */ React.createElement("span", { title: nameOf.get(l.from) }, nameOf.get(l.from)), sort: (l) => nameOf.get(l.from) },
      { key: "to", label: "After", width: "minmax(150px, 1.4fr)", render: (l) => /* @__PURE__ */ React.createElement("span", { title: nameOf.get(l.to) }, nameOf.get(l.to)), sort: (l) => nameOf.get(l.to) },
      { key: "type", label: "Link", width: 74, render: (l) => /* @__PURE__ */ React.createElement("span", { className: "mono" }, l.type, l.lag ? ` ${l.lag > 0 ? "+" : ""}${l.lag}d` : ""), sort: (l) => l.type },
      { key: "rule", label: "Rule", width: "minmax(120px, 1fr)", render: (l) => /* @__PURE__ */ React.createElement("span", { title: RULE_BY_ID[l.rule].from }, RULE_BY_ID[l.rule].label), sort: (l) => RULE_BY_ID[l.rule].label },
      { key: "n", label: "Element pairs", width: 96, align: "end", render: (l) => l.count || "\u2014", sort: (l) => l.count },
      { key: "status", label: "Status", width: 94, render: (l) => /* @__PURE__ */ React.createElement(StatusChip, { status: l.status }), sort: (l) => l.status }
    ];
    const rows = useMemo(() => sortRows(schedule.links.filter((l) => (!filter.status || l.status === filter.status) && (!filter.rule || l.rule === filter.rule) && (!filter.act || l.from === filter.act || l.to === filter.act) && (!filter.text || `${nameOf.get(l.from)} ${nameOf.get(l.to)}`.toLowerCase().includes(filter.text.toLowerCase()))), columns, sort), [schedule, filter, sort]);
    const chosen = rows.filter((l) => picked.has(l.id)).map((l) => l.id);
    const bulk = (status) => {
      edit((s) => {
        const r = setLinksStatus(s, chosen, status);
        if (r.refused.length) toast({ kind: "warn", msg: `${plural(r.refused.length, "link")} not confirmed`, sub: "They would close a loop." });
        return r;
      });
      setPicked(/* @__PURE__ */ new Set());
    };
    const filtered = filter.status || filter.rule || filter.act;
    return /* @__PURE__ */ React.createElement("section", { className: "bottom-panel inv-panel", "aria-label": "Links", "data-collapsed": collapsed }, /* @__PURE__ */ React.createElement("div", { className: "bp-head" }, /* @__PURE__ */ React.createElement("div", { className: "inv-tools" }, /* @__PURE__ */ React.createElement("strong", { className: "inv-title" }, /* @__PURE__ */ React.createElement(Icons.Sequence, { size: 14 }), " Links"), /* @__PURE__ */ React.createElement("span", { className: "btn-pair" }, /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.Reset, label: "Undo", shortcut: "Ctrl+Z", size: 15, disabled: !canUndo, onClick: undo }), /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.Reset, label: "Redo", shortcut: "Ctrl+Y", size: 15, className: "mirror", disabled: !canRedo, onClick: redo })), /* @__PURE__ */ React.createElement("div", { className: "field-search inv-search" }, /* @__PURE__ */ React.createElement(Icons.Search, { size: 14 }), /* @__PURE__ */ React.createElement("input", { "aria-label": "Search the links", placeholder: "Search activity", value: filter.text || "", onChange: (e) => setFilter((f) => ({ ...f, text: e.target.value })) })), filtered && /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-ghost btn-sm", onClick: () => setFilter((f) => ({ text: f.text })) }, /* @__PURE__ */ React.createElement(Icons.X, { size: 13 }), " Clear filter"), /* @__PURE__ */ React.createElement("label", { className: "check-field" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: rows.length > 0 && chosen.length === rows.length, onChange: (e) => setPicked(new Set(e.target.checked ? rows.map((l) => l.id) : [])) }), " All ", rows.length), /* @__PURE__ */ React.createElement("span", { className: "bp-spacer" }), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm", disabled: !chosen.length, onClick: () => bulk("confirmed") }, /* @__PURE__ */ React.createElement(Icons.Check, { size: 14 }), " Confirm ", chosen.length || ""), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm", disabled: !chosen.length, onClick: () => bulk("rejected") }, /* @__PURE__ */ React.createElement(Icons.Ban, { size: 14 }), " Reject ", chosen.length || ""), /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.ChevronDown, label: collapsed ? "Expand panel" : "Collapse panel", size: 15, onClick: onToggleCollapsed, style: { transform: collapsed ? "rotate(180deg)" : "" } }))), !collapsed && /* @__PURE__ */ React.createElement("div", { className: "bp-body dt-host" }, /* @__PURE__ */ React.createElement(
      DataTable,
      {
        columns,
        rows,
        rowKey: (l) => l.id,
        activeKey: active,
        sortState: sort,
        onSort,
        rowClass: (l) => l.id === active ? "is-sel" : "",
        empty: "No link matches the filter.",
        onRowClick: (l) => {
          setActive(l.id);
          const by = new Map(schedule.activities.map((a) => [a.id, a]));
          const ids = idsOf(l.pairs.length ? l.pairs.flat() : [...by.get(l.from).elements, ...by.get(l.to).elements]);
          dispatch({ type: "select", ids });
          if (ids.length) onZoomTo(ids);
        }
      }
    )));
  }
  function LinkInspector({ sched, active, dispatch, idsOf, onZoomTo, onOpenActivity }) {
    const { schedule, plan, edit } = sched;
    const link = schedule.links.find((l) => l.id === active);
    if (!link) return /* @__PURE__ */ React.createElement("aside", { className: "side right-side", "aria-label": "Link" }, /* @__PURE__ */ React.createElement(EmptyState, { icon: Icons.Sequence, title: "Select a link" }, "Pick a row to see the rule, the elements behind it and its effect on the dates."));
    const rule = RULE_BY_ID[link.rule];
    const a = plan.rows.get(link.from), b = plan.rows.get(link.to);
    const show = (gids) => {
      const ids = idsOf(gids);
      dispatch({ type: "select", ids });
      if (ids.length) onZoomTo(ids);
    };
    const status = (s) => edit((x) => {
      const r = setLinksStatus(x, [link.id], s);
      return r.refused.length ? { error: "loop", loop: loopOf(x, link.from, link.to) } : r;
    });
    return /* @__PURE__ */ React.createElement("aside", { className: "side right-side", "aria-label": "Link" }, /* @__PURE__ */ React.createElement("header", { className: "insp-header" }, /* @__PURE__ */ React.createElement("div", { className: "insp-class" }, /* @__PURE__ */ React.createElement(StatusChip, { status: link.status }), " ", /* @__PURE__ */ React.createElement(Prov, { source: link.source })), /* @__PURE__ */ React.createElement("h2", { className: "insp-name" }, sched.nameOf(link.from), " \u2192 ", sched.nameOf(link.to)), /* @__PURE__ */ React.createElement("div", { className: "insp-actions" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm", disabled: link.status === "confirmed", onClick: () => status("confirmed") }, /* @__PURE__ */ React.createElement(Icons.Check, { size: 14 }), " Confirm"), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm", disabled: link.status === "rejected", onClick: () => status("rejected") }, /* @__PURE__ */ React.createElement(Icons.Ban, { size: 14 }), " Reject"), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm btn-ghost", onClick: () => onOpenActivity(link.to) }, "Open activity"))), /* @__PURE__ */ React.createElement("div", { className: "side-scroll" }, /* @__PURE__ */ React.createElement(Section, { title: "Link", open: true, onToggle: () => {
    } }, /* @__PURE__ */ React.createElement(Field, { label: "Type", kind: "select", value: link.type, options: Object.keys(LINK_TYPES).map((t) => ({ id: t, label: t })), onCommit: (v) => edit((s) => updateLink(s, link.id, { type: v })) }), /* @__PURE__ */ React.createElement(Field, { label: "Lag", unit: "working days", kind: "number", value: link.lag || 0, onCommit: (v) => edit((s) => updateLink(s, link.id, { lag: v || 0 })) }), /* @__PURE__ */ React.createElement("div", { className: "val-row" }, /* @__PURE__ */ React.createElement("span", { className: "val-k" }, "Before"), /* @__PURE__ */ React.createElement("span", { className: "val-c mono" }, a.start, " to ", a.finish)), /* @__PURE__ */ React.createElement("div", { className: "val-row" }, /* @__PURE__ */ React.createElement("span", { className: "val-k" }, "After"), /* @__PURE__ */ React.createElement("span", { className: "val-c mono" }, b.start, " to ", b.finish)), /* @__PURE__ */ React.createElement("p", { className: "val-note" }, link.status === "rejected" ? link.reason || "Rejected: it has no effect on the dates." : b.es > linkEarliestStart(link, a.es, a.ef, b.days) + 1e-6 ? "Another link, a date or the crews hold the second activity longer than this link." : "This link sets the start of the second activity.")), /* @__PURE__ */ React.createElement(Section, { title: "Why", open: true, onToggle: () => {
    } }, /* @__PURE__ */ React.createElement("p", null, /* @__PURE__ */ React.createElement("strong", null, rule.label)), /* @__PURE__ */ React.createElement("p", { className: "val-note" }, link.why || `${rule.from}.`), link.also.length > 0 && /* @__PURE__ */ React.createElement("p", { className: "val-note" }, "Also found by: ", link.also.map((r) => RULE_BY_ID[r].label.toLowerCase()).join(", "), "."), link.pairs.length > 0 && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { className: "btn-row" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm", onClick: () => show(link.pairs.flat()) }, /* @__PURE__ */ React.createElement(Icons.Cube, { size: 14 }), " Show in 3D")), /* @__PURE__ */ React.createElement("p", { className: "val-note" }, plural(link.count, "element pair"), link.count > link.pairs.length ? `, the first ${link.pairs.length} listed` : ""), /* @__PURE__ */ React.createElement("ul", { className: "gid-list" }, link.pairs.map(([x, y]) => /* @__PURE__ */ React.createElement("li", { key: x + y }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "mono", onClick: () => show([x, y]) }, x, " \u2192 ", y))))))));
  }
  const PANEL_MODULES = ["activities", "sequencing", "gantt"];
  function ScheduleHost({ module, setModule, model, sched, costState, takeoff, bytes, viewerState, dispatch, onZoomTo, toast, ui, setUi, collapsed, onToggleCollapsed, clock, simulation, viewerRef, sha256, onVideo, onPackage }) {
    const { schedule, plan, commit } = sched;
    const costs = costState.costs;
    const [actFilter, setActFilter] = useState({});
    const [linkFilter, setLinkFilter] = useState({});
    const [options, setOptions] = useState(DEFAULT_GANTT_OPTIONS);
    const [report, setReport] = useState(null);
    const [summary, setSummary] = useState(null);
    const importRef = useRef(null);
    const takeoffRef = useRef(null);
    takeoffRef.current = takeoff;
    const ids = useMemo(() => {
      const m = /* @__PURE__ */ new Map();
      model.elements.forEach((e) => {
        if (!e.isType) {
          const g = componentIdOf(e);
          if (g && !m.has(g)) m.set(g, e.expressId);
        }
      });
      return m;
    }, [model]);
    const idsOf = useCallback((gids) => [...new Set(gids.map((g) => ids.get(g)).filter((x) => x != null))], [ids]);
    const owner = useMemo(() => {
      const m = /* @__PURE__ */ new Map();
      if (schedule) schedule.activities.forEach((a) => a.elements.forEach((g) => m.set(g, a.id)));
      return m;
    }, [schedule]);
    const selected = useMemo(() => schedule ? ui.selected.filter((id) => schedule.activities.some((a) => a.id === id)) : [], [ui.selected, schedule]);
    const setDialog = (dialog) => setUi((u) => ({ ...u, dialog }));
    const setSelected = useCallback((list) => setUi((u) => ({ ...u, selected: list })), [setUi]);
    const onSelect = useCallback((list, e) => {
      const multi = e && (e.ctrlKey || e.metaKey || e.shiftKey);
      const next = multi ? list.every((id) => selected.includes(id)) ? selected.filter((id) => !list.includes(id)) : [...selected, ...list] : list;
      setSelected(next);
      dispatch({ type: "select", ids: idsOf(sched.schedule.activities.filter((a) => next.includes(a.id)).flatMap((a) => a.elements)) });
    }, [selected, setSelected, dispatch, idsOf, sched.schedule]);
    useEffect(() => {
      if (!schedule || viewerState.selectedIds.size !== 1) return;
      const el = model.byId.get([...viewerState.selectedIds][0]);
      const id = el && owner.get(componentIdOf(el));
      if (id && !ui.selected.includes(id)) setSelected([id]);
    }, [viewerState.selectedIds]);
    const onEdit = useCallback((id) => {
      setSelected([id]);
      setTimeout(() => {
        const n = document.querySelector('.right-side input[aria-label="Name"]');
        if (n) {
          n.focus();
          n.select();
        }
      }, 60);
    }, [setSelected]);
    const readImport = async (file) => {
      try {
        const r = await importScheduleFile(file, model, schedule);
        if (r.schedule) {
          commit(r.schedule);
          setSelected([]);
          if (module !== "gantt") setModule("gantt");
        }
        if (r.errors.length || r.warnings.length) setReport({ title: r.schedule ? "Schedule imported" : "Nothing imported", subtitle: file.name, errors: r.errors, warnings: r.warnings });
        else toast({ kind: "ok", msg: "Schedule imported", sub: plural(r.schedule.activities.length, "activity", "activities") });
      } catch (err) {
        toast({ kind: "error", msg: `Could not import ${file.name}`, sub: String(err.message || err).slice(0, 180) });
      }
    };
    const onImport = () => importRef.current.click();
    const open = { onAuto: () => setDialog("auto"), onCalendar: () => setDialog("calendar"), onTrades: () => setDialog("trades"), onRates: () => setDialog("rates"), onZones: () => setDialog("zones"), onCost: () => setDialog("cost"), onExport: () => setDialog("export"), onImport };
    const close = () => setDialog(null);
    const three = { model, dispatch, idsOf, onZoomTo };
    const show = PANEL_MODULES.includes(module) || module === "simulation";
    const editor = /* @__PURE__ */ React.createElement(ActivityEditor, { sched, selected, setSelected, viewerState, costs, onOpenCost: open.onCost, onReview: () => {
      setLinkFilter({ status: "auto" });
      setModule("sequencing");
    }, ...three });
    return /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("input", { ref: importRef, type: "file", accept: ".csv,.xml,.json", hidden: true, "data-role": "schedule-import", onChange: (e) => {
      const f = e.target.files[0];
      e.target.value = "";
      if (f) readImport(f);
    } }), show && !plan && /* @__PURE__ */ React.createElement(NoSchedule, { onAuto: open.onAuto, onImport, ready: !!takeoff }), plan && module === "activities" && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(ActivitiesSidebar, { sched, model, takeoff, costs, filter: actFilter, setFilter: setActFilter, ...open }), /* @__PURE__ */ React.createElement(ActivitiesPanel, { sched, costs, selected, onSelect, filter: actFilter, setFilter: setActFilter, collapsed, onToggleCollapsed, onExport: open.onExport }), editor), plan && module === "sequencing" && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(SequencingSidebar, { sched, filter: linkFilter, setFilter: setLinkFilter, onRegenerate: open.onAuto }), /* @__PURE__ */ React.createElement(LinksPanel, { sched, active: ui.link, setActive: (id) => setUi((u) => ({ ...u, link: id })), filter: linkFilter, setFilter: setLinkFilter, collapsed, onToggleCollapsed, toast, ...three }), /* @__PURE__ */ React.createElement(LinkInspector, { sched, active: ui.link, onOpenActivity: (id) => {
      setSelected([id]);
      setModule("activities");
    }, ...three })), plan && module === "gantt" && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(GanttPanel, { sched, selected, onSelect, onEdit, costs, options, setOptions, ...open, ...three }), editor), plan && module === "simulation" && /* @__PURE__ */ React.createElement(
      SimulationModule,
      {
        sched,
        costs,
        takeoff,
        simulation,
        viewerRef,
        viewerState,
        clock,
        selected,
        onSelect,
        toast,
        bytes,
        sha256,
        exporting: ui.dialog === "video",
        setExporting: (on) => setDialog(on ? "video" : null),
        onOpenActivity: (id) => {
          setSelected([id]);
          setModule("activities");
        },
        onOpenCost: open.onCost,
        onOpenLinks: () => setModule("sequencing"),
        ...three
      }
    ), ui.dialog === "auto" && /* @__PURE__ */ React.createElement(
      AutoPlanDialog,
      {
        model,
        bytes,
        getTakeoff: () => takeoffRef.current,
        schedule,
        plan,
        onClose: close,
        onDone: (next, r) => {
          commit(next);
          setSelected([]);
          setSummary({ ms: r.ms });
          setUi((u) => ({ ...u, dialog: "summary" }));
          setModule("gantt");
        }
      }
    ), ui.dialog === "summary" && plan && /* @__PURE__ */ React.createElement(PlanSummaryDialog, { schedule, plan, ms: summary && summary.ms, onClose: close, onReview: () => {
      close();
      setLinkFilter({ status: "auto" });
      setModule("sequencing");
    }, onPlay: () => {
      close();
      setModule("simulation");
      clock.set(0);
      setTimeout(clock.play, 600);
    }, onShow: (list) => {
      close();
      setActFilter({ ids: list });
      setModule("activities");
    } }), schedule && ui.dialog === "calendar" && /* @__PURE__ */ React.createElement(CalendarDialog, { schedule, edit: sched.edit, onClose: close }), schedule && ui.dialog === "trades" && /* @__PURE__ */ React.createElement(TradesDialog, { schedule, model, edit: sched.edit, onClose: close, onRegenerate: open.onAuto }), schedule && ui.dialog === "rates" && /* @__PURE__ */ React.createElement(RatesDialog, { schedule, edit: sched.edit, onClose: close }), schedule && ui.dialog === "zones" && /* @__PURE__ */ React.createElement(ZonesDialog, { schedule, model, bytes, selectedIds: viewerState.selectedIds, edit: sched.edit, onClose: close, onRegenerate: open.onAuto, toast }), schedule && takeoff && ui.dialog === "cost" && /* @__PURE__ */ React.createElement(CostDialog, { cost: costState, schedule, takeoff, bytes, onClose: close, toast }), plan && plan.total != null && ui.dialog === "export" && /* @__PURE__ */ React.createElement(ScheduleExportDialog, { sched, costs, model, bytes, project: simulation.project, toast, onClose: close, onVideo, onPackage }), report && /* @__PURE__ */ React.createElement(ImportReportDialog, { report, onClose: () => setReport(null) }));
  }
  Object.assign(window, { ScheduleHost, NoSchedule, ActivitiesSidebar, ActivitiesPanel, SequencingSidebar, LinksPanel, LinkInspector });
})();
