(() => {
  const GROW = 28;
  const GHEAD = 44;
  const GANTT_COLUMNS = [
    { id: "code", label: "No.", width: 40 },
    { id: "name", label: "Activity", width: 210 },
    { id: "days", label: "Days", width: 50, align: "end" },
    { id: "start", label: "Start", width: 84 },
    { id: "finish", label: "Finish", width: 84 },
    { id: "pred", label: "Predecessors", width: 110 },
    { id: "crews", label: "Crews", width: 46, align: "end" },
    { id: "trade", label: "Trade", width: 104 },
    { id: "progress", label: "Done %", width: 54, align: "end" },
    { id: "float", label: "Float", width: 46, align: "end" },
    { id: "cost", label: "Cost", width: 90, align: "end" },
    { id: "source", label: "Duration from", width: 104 }
  ];
  const DEFAULT_COLUMNS = ["code", "name", "days", "start", "pred"];
  function GanttCell({ col, act, row, sched, costs, editing, setEditing }) {
    const { schedule, edit } = sched;
    const set = (field, value) => edit((s) => setActivityField(s, act.id, field, value));
    const on = editing && editing.id === act.id && editing.col === col.id;
    const open = () => setEditing({ id: act.id, col: col.id });
    const done = () => setEditing(null);
    const input = (props) => /* @__PURE__ */ React.createElement(CommitInput, { autoFocus: true, label: `${col.label} of ${act.name}`, onDone: done, ...props });
    const cell = (body, editor, title) => on && editor ? editor : /* @__PURE__ */ React.createElement("button", { type: "button", className: "g-cell", title, onClick: (e) => {
      if (!editor) return;
      e.stopPropagation();
      open();
    }, tabIndex: editor ? 0 : -1 }, body);
    switch (col.id) {
      case "code":
        return /* @__PURE__ */ React.createElement("span", { className: "mono muted" }, act.code);
      case "name":
        return cell(/* @__PURE__ */ React.createElement(React.Fragment, null, row.critical && /* @__PURE__ */ React.createElement("span", { className: "crit-dot", title: "On the critical path" }), act.name), input({ value: act.name, onCommit: (v) => v && set("name", v) }), act.name);
      case "days":
        return act.milestone ? /* @__PURE__ */ React.createElement("span", { className: "muted" }, "0") : cell(/* @__PURE__ */ React.createElement("span", { className: "mono", "data-src": row.duration.source }, fmtNum(row.days, 2)), input({ value: row.days, number: true, min: 0, onCommit: (v) => set("duration", v) }), `${PROVENANCE_LABEL[row.duration.source]}: ${row.duration.detail}`);
      case "start":
        return cell(/* @__PURE__ */ React.createElement("span", { className: "mono" }, row.start, act.notBefore && act.notBefore.source === "user" ? /* @__PURE__ */ React.createElement(Icons.Pin, { size: 10 }) : null), /* @__PURE__ */ React.createElement("input", { type: "date", className: "text-input", autoFocus: true, defaultValue: row.start, "aria-label": `Start of ${act.name}`, onBlur: (e) => {
          const v = e.target.value;
          done();
          if (v && v !== row.start) set("notBefore", v);
        }, onKeyDown: (e) => {
          e.stopPropagation();
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            e.currentTarget.value = row.start;
            e.currentTarget.blur();
          }
        } }), act.notBefore ? `Not before ${act.notBefore.value} (${PROVENANCE_LABEL[act.notBefore.source]})` : "Set by links and crews. Type a date for \u201Cstart no earlier than\u201D.");
      case "finish":
        return /* @__PURE__ */ React.createElement("span", { className: "mono" }, row.finish);
      case "pred":
        return cell(/* @__PURE__ */ React.createElement("span", { className: "mono" }, predecessorText(schedule, act.id)), input({ value: predecessorText(schedule, act.id), placeholder: "12FS+2d", onCommit: (v) => edit((s) => setPredecessors(s, act.id, v || "")) }), predecessorText(schedule, act.id));
      case "crews":
        return cell(/* @__PURE__ */ React.createElement("span", { className: "mono" }, act.crews), input({ value: act.crews, number: true, integer: true, min: 1, onCommit: (v) => v && set("crews", v) }));
      case "trade":
        return cell(/* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("span", { className: "swatch", style: { background: tradeById(schedule.settings, act.trade).color } }), " ", tradeById(schedule.settings, act.trade).label), /* @__PURE__ */ React.createElement("select", { className: "text-input", autoFocus: true, value: act.trade, "aria-label": `Trade of ${act.name}`, onBlur: done, onChange: (e) => {
          set("trade", e.target.value);
          done();
        } }, [...schedule.settings.trades, SITE_TRADE, UNASSIGNED].map((t) => /* @__PURE__ */ React.createElement("option", { key: t.id, value: t.id }, t.label))));
      case "progress":
        return cell(/* @__PURE__ */ React.createElement("span", { className: "mono" }, act.progress ? act.progress.value : "\u2014"), input({ value: act.progress ? act.progress.value : "", number: true, min: 0, max: 100, onCommit: (v) => set("progress", v) }));
      case "float":
        return /* @__PURE__ */ React.createElement("span", { className: "mono" }, row.slack == null ? "\u2014" : fmtNum(row.slack, 1));
      case "cost": {
        const c = costs && costs.byId.get(act.id);
        return /* @__PURE__ */ React.createElement("span", { className: "mono" }, c && c.value != null ? formatMoney(c.value, costs.currency) : "\u2014");
      }
      case "source":
        return /* @__PURE__ */ React.createElement(Prov, { source: row.duration.source, detail: row.duration.detail });
      default:
        return null;
    }
  }
  function LinkPopup({ popup, sched, onClose, model, dispatch, idsOf, onZoomTo }) {
    const { schedule, edit } = sched;
    const link = popup.link ? schedule.links.find((l) => l.id === popup.link) : null;
    const [type, setType] = useState(link ? link.type : popup.type || "FS");
    const [lag, setLag] = useState(link ? link.lag || 0 : 0);
    const ref = useRef(null);
    useEffect(() => {
      const down = (e) => {
        if (ref.current && !ref.current.contains(e.target)) onClose();
      };
      const key = (e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      };
      window.addEventListener("pointerdown", down, true);
      window.addEventListener("keydown", key, true);
      ref.current.querySelector("select").focus();
      return () => {
        window.removeEventListener("pointerdown", down, true);
        window.removeEventListener("keydown", key, true);
      };
    }, []);
    if (popup.link && !link) return null;
    const from = link ? link.from : popup.from, to = link ? link.to : popup.to;
    const name = sched.nameOf;
    const style = { left: Math.min(popup.x, window.innerWidth - 320), top: Math.min(popup.y, window.innerHeight - 290) };
    const apply = (fn) => {
      if (edit(fn)) onClose();
    };
    const n = Number(String(lag).replace(",", "."));
    return ReactDOM.createPortal(
      /* @__PURE__ */ React.createElement("div", { className: "link-pop", ref, style, role: "dialog", "aria-label": link ? "Edit link" : "New link" }, /* @__PURE__ */ React.createElement("strong", null, name(from), " \u2192 ", name(to)), /* @__PURE__ */ React.createElement("div", { className: "link-pop-row" }, /* @__PURE__ */ React.createElement("select", { className: "text-input", "aria-label": "Link type", value: type, onChange: (e) => setType(e.target.value) }, Object.keys(LINK_TYPES).map((t) => /* @__PURE__ */ React.createElement("option", { key: t, value: t }, { FS: "Finish to start (FS)", SS: "Start to start (SS)", FF: "Finish to finish (FF)", SF: "Start to finish (SF)" }[t]))), /* @__PURE__ */ React.createElement("label", null, "Lag, days ", /* @__PURE__ */ React.createElement("input", { className: "text-input", inputMode: "decimal", "aria-label": "Lag in working days", value: lag, onChange: (e) => setLag(e.target.value) }))), link && /* @__PURE__ */ React.createElement("p", { className: "pane-note" }, RULE_BY_ID[link.rule].label, ". ", link.why || RULE_BY_ID[link.rule].from, ". ", /* @__PURE__ */ React.createElement(StatusChip, { status: link.status })), link && link.pairs.length > 0 && /* @__PURE__ */ React.createElement("button", { type: "button", className: "link-btn", onClick: () => {
        const ids = idsOf(link.pairs.flat());
        dispatch({ type: "select", ids });
        onZoomTo(ids);
      } }, "Show the ", link.count, " element ", link.count === 1 ? "pair" : "pairs", " in 3D"), /* @__PURE__ */ React.createElement("div", { className: "modal-actions" }, link && /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm btn-ghost", onClick: () => apply((s) => removeLink(s, link.id)) }, /* @__PURE__ */ React.createElement(Icons.Trash, { size: 13 }), " Delete"), link && link.status === "auto" && /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm", onClick: () => apply((s) => setLinksStatus(s, [link.id], "confirmed")) }, "Confirm"), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm btn-primary", disabled: !Number.isFinite(n), onClick: () => apply((s) => link ? updateLink(s, link.id, { type, lag: n }) : addLink(s, from, to, type, n)) }, link ? "Apply" : "Add link"))),
      document.body
    );
  }
  function StatusChip({ status }) {
    const label = { auto: "Automatic", confirmed: "Confirmed", rejected: "Rejected" }[status];
    return /* @__PURE__ */ React.createElement("span", { className: "status-tag", "data-status": status }, label);
  }
  function GanttChart({ sched, selected, onSelect, onEdit, costs, zoom, options, clock = null, readOnly = false, model, dispatch, idsOf, onZoomTo }) {
    const { schedule, plan, edit } = sched;
    const [collapsed, setCollapsed] = useState(() => /* @__PURE__ */ new Set());
    const [view, setView] = useState({ top: 0, h: 400, left: 0, w: 900 });
    const [drag, setDrag] = useState(null);
    const [popup, setPopup] = useState(null);
    const [editing, setEditing] = useState(null);
    const [overLink, setOverLink] = useState(null);
    const hostRef = useRef(null);
    const rows = useMemo(() => visibleRows(wbsRows(schedule, plan), collapsed), [schedule, plan, collapsed]);
    const span = useMemo(() => ganttSpan(schedule, plan), [schedule, plan]);
    const px = GANTT_ZOOM[zoom].px;
    const cols = GANTT_COLUMNS.filter((c) => options.columns.includes(c.id) && (c.id !== "cost" || costs));
    const tableW = cols.reduce((n, c) => n + c.width, 0) + 8;
    const chartW = Math.max((span.to - span.from) * px, view.w - tableW);
    const lastDay = span.from + chartW / px;
    const x = (d) => (d - span.from) * px;
    const cal = plan.cal;
    const head = useMemo(() => timeHeader(cal.origin, span.from, Math.ceil(lastDay), zoom), [cal, span, zoom, Math.ceil(lastDay)]);
    const off = useMemo(() => daysOff(cal, span.from, Math.ceil(lastDay)), [cal, span, Math.ceil(lastDay)]);
    const sel = useMemo(() => new Set(selected), [selected]);
    const at = useMemo(() => new Map(rows.map((r, i) => [r.kind === "activity" ? r.act.id : r.key, i])), [rows]);
    const measure = useCallback(() => {
      const el = hostRef.current;
      if (el) setView({ top: el.scrollTop, h: el.clientHeight, left: el.scrollLeft, w: el.clientWidth });
    }, []);
    useEffect(() => {
      const ro = new ResizeObserver(measure);
      ro.observe(hostRef.current);
      measure();
      return () => ro.disconnect();
    }, []);
    const active = selected[selected.length - 1];
    useEffect(() => {
      const el = hostRef.current, i = active != null ? at.get(active) : null;
      if (i == null || !el || drag) return;
      const top = i * GROW;
      if (top < el.scrollTop || top + GROW > el.scrollTop + el.clientHeight - GHEAD) el.scrollTop = Math.max(0, top - el.clientHeight / 3);
      const r = plan.rows.get(active);
      if (r && r.es != null) {
        const bx = x(cal.toCalendar(r.es));
        if (bx < el.scrollLeft || bx > el.scrollLeft + el.clientWidth - tableW - 40) el.scrollLeft = Math.max(0, bx - 60);
      }
    }, [active]);
    const barOf = (id) => {
      const i = at.get(id);
      const r = plan.rows.get(id);
      if (i == null || !r || r.es == null) return null;
      const [a, b] = barSpan(cal, r).map(x);
      const point = !(r.days > 0);
      return { x0: point ? a - 7 : a, x1: point ? a + 7 : Math.max(b, a + 2), y: i * GROW + GROW / 2, i };
    };
    const dayAt = (clientX) => {
      const r = hostRef.current.getBoundingClientRect();
      return span.from + (clientX - r.left + hostRef.current.scrollLeft - tableW) / px;
    };
    const rowAt = (clientY) => {
      const r = hostRef.current.getBoundingClientRect();
      return Math.floor((clientY - r.top + hostRef.current.scrollTop - GHEAD) / GROW);
    };
    const startDrag = (e, kind, act) => {
      if (readOnly || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const r = plan.rows.get(act.id);
      const x0 = e.clientX, y0 = e.clientY, day0 = dayAt(e.clientX);
      const begin = cal.toCalendar(r.es), end = barSpan(cal, r)[1];
      let latest = null, moved = false;
      const move = (ev) => {
        if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
        moved = true;
        const d = dayAt(ev.clientX) - day0;
        if (kind === "move") {
          const es = Math.round(cal.fromCalendar(begin + d + 1e-4));
          latest = { kind, id: act.id, es, label: cal.startDate(es) };
        } else if (kind === "end") {
          const ef = Math.max(r.es + 0.5, cal.fromCalendar(end + d));
          const days = Math.max(1, Math.round(ef - r.es));
          latest = { kind, id: act.id, days, label: `${days} d` };
        } else {
          const i = rowAt(ev.clientY), over = rows[i] && rows[i].kind === "activity" ? rows[i].act : null;
          const b = over && over.id !== act.id ? barOf(over.id) : null;
          const side = b && dayAt(ev.clientX) > span.from + (b.x0 + b.x1) / 2 / px && b.x1 - b.x0 > 24 ? "F" : "S";
          latest = { kind, id: act.id, to: b ? over.id : null, type: `${kind === "link-start" ? "S" : "F"}${side}`, x: x(dayAt(ev.clientX)), y: ev.clientY - hostRef.current.getBoundingClientRect().top + hostRef.current.scrollTop - GHEAD };
        }
        setDrag(latest);
      };
      const finish = (ev, cancel) => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("keydown", key, true);
        setDrag(null);
        if (cancel) return;
        onSelect([act.id], moved ? null : ev);
        if (!moved) return;
        if (!latest) return;
        if (latest.kind === "move") {
          if (latest.es !== Math.round(r.es)) edit((s) => setActivityField(s, act.id, "notBefore", latest.label));
        } else if (latest.kind === "end") {
          if (latest.days !== r.days) edit((s) => setActivityField(s, act.id, "duration", latest.days));
        } else if (latest.to) setPopup({ from: act.id, to: latest.to, type: latest.type, x: ev.clientX + 8, y: ev.clientY + 8 });
      };
      const up = (ev) => finish(ev, false);
      const key = (ev) => {
        if (ev.key === "Escape") {
          ev.stopPropagation();
          finish(ev, true);
        }
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("keydown", key, true);
    };
    const first = Math.max(0, Math.floor(view.top / GROW) - 4), last = Math.min(rows.length, Math.ceil((view.top + view.h) / GROW) + 4);
    const shown = rows.slice(first, last);
    const vis = (i) => i >= first && i < last;
    const links = options.links ? schedule.links.filter((l) => {
      if (l.status === "rejected") return false;
      const a = at.get(l.from), b = at.get(l.to);
      return a != null && b != null && (vis(a) || vis(b));
    }) : [];
    const today = (dateMs(localToday()) - dateMs(cal.origin)) / DAY_MS;
    const bodyH = Math.max(rows.length * GROW, view.h - GHEAD);
    const inX = (a, b) => b >= view.left - 200 && a <= view.left + view.w + 200;
    return /* @__PURE__ */ React.createElement("div", { className: "gantt", ref: hostRef, onScroll: measure, role: "group", "aria-label": "Gantt chart", "data-zoom": zoom }, /* @__PURE__ */ React.createElement("div", { className: "g-head", style: { width: tableW + chartW } }, /* @__PURE__ */ React.createElement("div", { className: "g-corner", style: { width: tableW } }, cols.map((c) => /* @__PURE__ */ React.createElement("span", { key: c.id, style: { width: c.width }, "data-align": c.align }, c.label))), /* @__PURE__ */ React.createElement("svg", { width: chartW, height: GHEAD, className: "g-time", onPointerDown: clock ? (e) => clock.scrub(e, (ev) => cal.fromCalendar(dayAt(ev.clientX))) : void 0, style: clock ? { cursor: "ew-resize" } : null }, head.top.filter((c) => inX(x(c.x0), x(c.x1))).map((c) => /* @__PURE__ */ React.createElement("g", { key: c.x0 }, /* @__PURE__ */ React.createElement("path", { d: `M${x(c.x0)} 0V22`, className: "g-tick" }), x(c.x1) - x(c.x0) > 30 && /* @__PURE__ */ React.createElement("text", { x: Math.max(x(c.x0), Math.min(view.left, x(c.x1) - 100)) + 5, y: 15 }, x(c.x1) - x(c.x0) > c.label.length * 7 ? c.label : c.label.slice(0, 3)))), head.bottom.filter((c) => inX(x(c.x0), x(c.x1))).map((c) => /* @__PURE__ */ React.createElement("g", { key: c.x0 }, /* @__PURE__ */ React.createElement("path", { d: `M${x(c.x0)} 22V44`, className: "g-tick" }), x(c.x1) - x(c.x0) > c.label.length * 6.4 && /* @__PURE__ */ React.createElement("text", { x: x(c.x0) + 4, y: 37, className: "g-sub" }, c.label))))), /* @__PURE__ */ React.createElement("div", { className: "g-body", style: { width: tableW + chartW, height: bodyH } }, /* @__PURE__ */ React.createElement("div", { className: "g-table", style: { width: tableW, height: bodyH } }, shown.map((r, k) => {
      const i = first + k;
      if (r.kind === "group") {
        const shut = collapsed.has(r.key);
        return /* @__PURE__ */ React.createElement("div", { key: r.key, className: "g-row is-group", style: { top: i * GROW, height: GROW } }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "g-group", style: { paddingLeft: 6 + r.level * 12 }, "aria-expanded": !shut, onClick: () => setCollapsed((c) => {
          const n = new Set(c);
          n.has(r.key) ? n.delete(r.key) : n.add(r.key);
          return n;
        }) }, /* @__PURE__ */ React.createElement(Icons.ChevronDown, { size: 13, style: { transform: shut ? "rotate(-90deg)" : "" } }), r.label, /* @__PURE__ */ React.createElement("span", { className: "muted" }, r.count)));
      }
      return /* @__PURE__ */ React.createElement("div", { key: r.key, className: "g-row", "data-selected": sel.has(r.act.id), "data-id": r.act.id, style: { top: i * GROW, height: GROW }, onClick: (e) => onSelect([r.act.id], e), onDoubleClick: () => onEdit && onEdit(r.act.id) }, cols.map((c) => /* @__PURE__ */ React.createElement("div", { key: c.id, className: "g-td", style: { width: c.width, paddingLeft: c.id === "name" ? 4 + r.level * 6 : void 0 }, "data-align": c.align }, /* @__PURE__ */ React.createElement(GanttCell, { col: c, act: r.act, row: r.row, sched, costs, editing: readOnly ? null : editing, setEditing: readOnly ? () => {
      } : setEditing }))));
    })), /* @__PURE__ */ React.createElement("svg", { className: "g-chart", width: chartW, height: bodyH, "data-drag": drag ? drag.kind : void 0 }, off.filter(([a, b]) => inX(x(a), x(b))).map(([a, b]) => /* @__PURE__ */ React.createElement("rect", { key: a, x: x(a), y: 0, width: (b - a) * px, height: bodyH, className: "g-off" })), shown.map((r, k) => /* @__PURE__ */ React.createElement("rect", { key: r.key, x: 0, y: (first + k) * GROW, width: chartW, height: GROW, className: "g-band", "data-selected": r.kind === "activity" && sel.has(r.act.id), "data-group": r.kind === "group", onClick: (e) => {
      if (r.kind === "activity") onSelect([r.act.id], e);
    } })), today >= span.from && today <= lastDay && /* @__PURE__ */ React.createElement("path", { d: `M${x(today)} 0V${bodyH}`, className: "g-today" }, /* @__PURE__ */ React.createElement("title", null, "Today")), links.map((l) => {
      const a = barOf(l.from), b = barOf(l.to);
      if (!a || !b) return null;
      const p = linkPath(l.type, a, b);
      const crit = options.critical && plan.rows.get(l.from).critical && plan.rows.get(l.to).critical;
      const hot = sel.has(l.from) || sel.has(l.to) || overLink === l.id;
      return /* @__PURE__ */ React.createElement("g", { key: l.id, className: "g-link", "data-critical": crit, "data-status": l.status, "data-hot": hot, "data-link": l.id, onPointerEnter: () => setOverLink(l.id), onPointerLeave: () => setOverLink(null), onClick: (e) => {
        e.stopPropagation();
        if (!readOnly) setPopup({ link: l.id, x: e.clientX + 8, y: e.clientY + 8 });
      } }, /* @__PURE__ */ React.createElement("path", { d: p.line, className: "hit" }), /* @__PURE__ */ React.createElement("path", { d: p.line }), /* @__PURE__ */ React.createElement("path", { d: p.tip }), /* @__PURE__ */ React.createElement("title", null, `${sched.nameOf(l.from)} \u2192 ${sched.nameOf(l.to)}
${l.type}${l.lag ? ` ${l.lag > 0 ? "+" : ""}${l.lag} d` : ""} \xB7 ${RULE_BY_ID[l.rule].label} \xB7 ${l.status}`));
    }), shown.map((r) => {
      if (r.kind === "group") {
        if (r.es == null) return null;
        const a = x(cal.toCalendar(r.es)), b2 = x(cal.toCalendar(r.ef, true)), y2 = at.get(r.key) * GROW;
        return /* @__PURE__ */ React.createElement("path", { key: r.key, className: "g-sum", d: `M${a} ${y2 + 10}H${b2}V${y2 + 18}L${b2 - 5} ${y2 + 14}H${a + 5}L${a} ${y2 + 18}Z` });
      }
      const b = barOf(r.act.id);
      if (!b) return null;
      const act = r.act, color = tradeById(schedule.settings, act.trade).color, y = b.i * GROW;
      const real = actualSpan(act, plan);
      const point = !(r.row.days > 0);
      const w = b.x1 - b.x0;
      return /* @__PURE__ */ React.createElement("g", { key: r.key, className: "g-act", "data-id": act.id, "data-critical": options.critical && r.row.critical, "data-selected": sel.has(act.id), onDoubleClick: () => onEdit && onEdit(act.id) }, point ? /* @__PURE__ */ React.createElement("path", { className: "g-bar g-mile", d: `M${b.x0 + 7} ${y + 7}l7 7l-7 7l-7 -7z`, onPointerDown: (e) => startDrag(e, "move", act) }) : /* @__PURE__ */ React.createElement("rect", { className: "g-bar", x: b.x0, y: y + 6, width: w, height: 14, rx: 3, fill: color, onPointerDown: (e) => startDrag(e, "move", act) }), !point && act.progress && act.progress.value > 0 && /* @__PURE__ */ React.createElement("rect", { className: "g-done", x: b.x0, y: y + 16, width: w * act.progress.value / 100, height: 4 }), real && /* @__PURE__ */ React.createElement("rect", { className: "g-real", x: x(real[0]), y: y + 22, width: (real[1] - real[0]) * px, height: 3 }, /* @__PURE__ */ React.createElement("title", null, `Actual: ${act.actualStart ? act.actualStart.value : "?"} to ${act.actualFinish ? act.actualFinish.value : "running"}`)), act.notBefore && act.notBefore.source === "user" && /* @__PURE__ */ React.createElement("path", { className: "g-pin", d: `M${x(cal.toCalendar(cal.offsetOf(act.notBefore.value)))} ${y + 4}v18` }, /* @__PURE__ */ React.createElement("title", null, `Start no earlier than ${act.notBefore.value}${r.row.heldBack ? ". Links or crews hold it back." : ""}`)), /* @__PURE__ */ React.createElement("title", null, `${act.code} ${act.name}
${r.row.start} to ${r.row.finish}, ${fmtNum(r.row.days, 2)} days
${r.row.critical ? "Critical" : `Float ${fmtNum(r.row.slack, 1)} days`}
${PROVENANCE_LABEL[r.row.duration.source]}: ${r.row.duration.detail}`), !readOnly && !point && w > 10 && /* @__PURE__ */ React.createElement("rect", { className: "g-grip", x: b.x1 - 5, y: y + 5, width: 7, height: 16, onPointerDown: (e) => startDrag(e, "end", act) }), !readOnly && /* @__PURE__ */ React.createElement("circle", { className: "g-dot", cx: b.x1 + 8, cy: y + 13, r: 4, onPointerDown: (e) => startDrag(e, "link-end", act) }, /* @__PURE__ */ React.createElement("title", null, "Drag to another bar to link from the finish")), !readOnly && /* @__PURE__ */ React.createElement("circle", { className: "g-dot", cx: b.x0 - 8, cy: y + 13, r: 4, onPointerDown: (e) => startDrag(e, "link-start", act) }, /* @__PURE__ */ React.createElement("title", null, "Drag to another bar to link from the start")), b.x1 < chartW - 60 && /* @__PURE__ */ React.createElement("text", { className: "g-label", x: b.x1 + 16, y: y + 17 }, act.name));
    }), drag && drag.kind !== "link-end" && drag.kind !== "link-start" && (() => {
      const b = barOf(drag.id), r = plan.rows.get(drag.id);
      const a0 = drag.kind === "move" ? x(cal.toCalendar(drag.es)) : b.x0;
      const a1 = drag.kind === "move" ? Math.max(a0 + 4, x(cal.toCalendar(drag.es + r.days, true))) : x(cal.toCalendar(r.es + drag.days, true));
      return /* @__PURE__ */ React.createElement("g", { className: "g-ghost" }, /* @__PURE__ */ React.createElement("rect", { x: a0, y: b.y - 9, width: Math.max(4, a1 - a0), height: 16, rx: 3 }), /* @__PURE__ */ React.createElement("text", { x: a1 + 6, y: b.y + 4 }, drag.label));
    })(), drag && /^link/.test(drag.kind) && (() => {
      const b = barOf(drag.id);
      const t = drag.to ? barOf(drag.to) : null;
      return /* @__PURE__ */ React.createElement("g", { className: "g-ghost" }, /* @__PURE__ */ React.createElement("path", { d: `M${drag.kind === "link-end" ? b.x1 : b.x0} ${b.y}L${drag.x} ${drag.y}` }), t && /* @__PURE__ */ React.createElement("rect", { x: t.x0 - 3, y: t.y - 11, width: t.x1 - t.x0 + 6, height: 20, rx: 4 }), t && /* @__PURE__ */ React.createElement("text", { x: drag.x + 12, y: drag.y - 6 }, drag.type));
    })()), clock && /* @__PURE__ */ React.createElement(GanttCursor, { clock, place: (t) => tableW + x(cal.toCalendar(Math.max(0, Math.min(plan.total, t)))), height: bodyH, hostRef, tableW })), popup && /* @__PURE__ */ React.createElement(LinkPopup, { popup, sched, onClose: () => setPopup(null), model, dispatch, idsOf, onZoomTo }));
  }
  function GanttCursor({ clock, place, height, hostRef, tableW }) {
    const ref = useRef(null);
    const placeRef = useRef(place);
    placeRef.current = place;
    useEffect(() => clock.on((t, playing) => {
      const left = placeRef.current(t);
      if (ref.current) ref.current.style.transform = `translateX(${left}px)`;
      const el = hostRef.current;
      if (playing && el && (left > el.scrollLeft + el.clientWidth - 40 || left < el.scrollLeft + tableW)) el.scrollLeft = Math.max(0, left - tableW - 60);
    }), [clock]);
    useEffect(() => {
      if (ref.current) ref.current.style.transform = `translateX(${place(clock.t)}px)`;
    });
    return /* @__PURE__ */ React.createElement("div", { className: "g-cursor", ref, style: { height } });
  }
  function GanttPanel({ sched, selected, onSelect, onEdit, costs, model, dispatch, idsOf, onZoomTo, onCalendar, onTrades, onRates, onAuto, options, setOptions, onExport, clock, title = "Gantt" }) {
    const { schedule, plan, edit, undo, redo, canUndo, canRedo } = sched;
    const [menu, setMenu] = useState(false);
    const menuRef = useRef(null);
    const set = (k, v) => setOptions((o) => ({ ...o, [k]: v }));
    return /* @__PURE__ */ React.createElement("section", { className: "bottom-panel gantt-panel", "aria-label": title }, /* @__PURE__ */ React.createElement("div", { className: "bp-head" }, /* @__PURE__ */ React.createElement("div", { className: "inv-tools" }, /* @__PURE__ */ React.createElement("span", { className: "btn-pair" }, /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.Reset, label: "Undo", shortcut: "Ctrl+Z", size: 15, disabled: !canUndo, onClick: undo }), /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.Reset, label: "Redo", shortcut: "Ctrl+Y", size: 15, className: "mirror", disabled: !canRedo, onClick: redo })), /* @__PURE__ */ React.createElement("div", { className: "seg", role: "group", "aria-label": "Zoom" }, Object.entries(GANTT_ZOOM).map(([id, z]) => /* @__PURE__ */ React.createElement("button", { key: id, type: "button", "aria-pressed": options.zoom === id, onClick: () => set("zoom", id) }, z.label))), /* @__PURE__ */ React.createElement("button", { type: "button", className: "chip-btn", "aria-pressed": options.critical, onClick: () => set("critical", !options.critical), title: "Outline the activities that decide the finish date" }, /* @__PURE__ */ React.createElement("span", { className: "crit-key" }), "Critical path"), /* @__PURE__ */ React.createElement("button", { type: "button", className: "chip-btn", "aria-pressed": options.links, onClick: () => set("links", !options.links) }, "Links"), /* @__PURE__ */ React.createElement("span", { ref: menuRef }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-ghost btn-sm", "aria-expanded": menu, onClick: () => setMenu((m) => !m) }, /* @__PURE__ */ React.createElement(Icons.Columns, { size: 14 }), " Columns")), /* @__PURE__ */ React.createElement(FloatingPanel, { anchorRef: menuRef, open: menu, onClose: () => setMenu(false), className: "menu", label: "Columns" }, GANTT_COLUMNS.filter((c) => c.id !== "name").map((c) => /* @__PURE__ */ React.createElement("label", { key: c.id, className: "menu-check" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: options.columns.includes(c.id), disabled: c.id === "cost" && !costs, onChange: (e) => set("columns", e.target.checked ? [...options.columns, c.id] : options.columns.filter((x) => x !== c.id)) }), " ", /* @__PURE__ */ React.createElement("span", null, c.label)))), /* @__PURE__ */ React.createElement("span", { className: "bp-spacer" }), /* @__PURE__ */ React.createElement("span", { className: "muted" }, plan.start, " to ", plan.finish, " \xB7 ", fmtNum(plan.total, 1), " days"), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-ghost btn-sm", title: "Add an activity", onClick: () => {
      const id = edit((s) => addActivity(s, { name: "New activity" }));
      if (id && id !== true) {
        onSelect([id], {});
        onEdit(id);
      }
    } }, /* @__PURE__ */ React.createElement(Icons.Plus, { size: 14 }), " Add"), /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.Trash, label: "Delete the selected activities", size: 15, disabled: !selected.length, onClick: () => {
      edit((s) => removeActivities(s, selected));
      onSelect([], {});
    } }), /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.Clock, label: "Working calendar", size: 15, onClick: onCalendar }), /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.Settings, label: "Trades and crews", size: 15, onClick: onTrades }), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-ghost btn-sm", onClick: onExport }, /* @__PURE__ */ React.createElement(Icons.Download, { size: 14 }), " Export"))), /* @__PURE__ */ React.createElement("div", { className: "bp-body g-host" }, /* @__PURE__ */ React.createElement(GanttChart, { sched, selected, onSelect, onEdit, costs, zoom: options.zoom, options, clock, model, dispatch, idsOf, onZoomTo })));
  }
  Object.assign(window, { GanttChart, GanttPanel, StatusChip, DEFAULT_GANTT_OPTIONS: { zoom: "week", critical: true, links: true, columns: DEFAULT_COLUMNS } });
})();
