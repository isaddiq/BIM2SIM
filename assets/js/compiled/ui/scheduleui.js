(() => {
  const UNDO_LIMIT = 100;
  function useSchedule({ model, takeoff, project, setProject, toast }) {
    const schedule = project.modules && project.modules.schedule || null;
    const ref = useRef(null);
    ref.current = schedule;
    const history = useRef({ past: [], future: [] });
    const [, bump] = useState(0);
    const modelKey = model ? model.sourceKey : null;
    useEffect(() => {
      history.current = { past: [], future: [] };
      bump((n) => n + 1);
    }, [modelKey, project.id]);
    const store = useCallback((next) => {
      ref.current = next;
      setProject((p) => {
        const modules = { ...p.modules };
        if (next) modules.schedule = next;
        else delete modules.schedule;
        return { ...p, modules };
      });
    }, [setProject]);
    const plan = useMemo(() => schedule && takeoff ? computePlan(schedule, takeoff) : null, [schedule, takeoff]);
    const commit = useCallback((next) => {
      if (next === ref.current) return;
      const h = history.current;
      h.past.push(ref.current);
      if (h.past.length > UNDO_LIMIT) h.past.shift();
      h.future = [];
      store(next);
      bump((n) => n + 1);
    }, [store]);
    const nameOf = useCallback((id) => {
      const a = ref.current && ref.current.activities.find((x) => x.id === id);
      return a ? a.name : id;
    }, []);
    const edit = useCallback((fn) => {
      if (!ref.current) return false;
      const r = fn(ref.current);
      if (!r) return false;
      if (r.error === "loop") {
        toast({ kind: "error", msg: "This link would close a loop", sub: [...r.loop, r.loop[0]].map(nameOf).join(" \u2192 ").slice(0, 220) });
        return false;
      }
      if (r.error) {
        toast({ kind: "error", msg: r.error === "unknown" ? `No activity \u201C${r.text}\u201D` : r.error, sub: "Write predecessors as 12, 12FS+2d or 14SS, separated by commas." });
        return false;
      }
      commit(r.schedule || r);
      return r.id || true;
    }, [commit, toast, nameOf]);
    const undo = useCallback(() => {
      const h = history.current;
      if (!h.past.length) return;
      h.future.push(ref.current);
      store(h.past.pop());
      bump((n) => n + 1);
    }, [store]);
    const redo = useCallback(() => {
      const h = history.current;
      if (!h.future.length) return;
      h.past.push(ref.current);
      store(h.future.pop());
      bump((n) => n + 1);
    }, [store]);
    return { schedule, plan, edit, commit, undo, redo, canUndo: history.current.past.length > 0, canRedo: history.current.future.length > 0, nameOf };
  }
  const _dataCache = /* @__PURE__ */ new Map();
  function siteData(file) {
    if (!_dataCache.has(file)) _dataCache.set(file, fetch(`assets/data/${file}`).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    }).catch((err) => {
      _dataCache.delete(file);
      throw err;
    }));
    return _dataCache.get(file);
  }
  const PLAN_STEPS = [["file", "Looking for a schedule in the file"], ["quantities", "Reading quantities"], ["activities", "Grouping elements into activities"], ["links", "Finding the construction order"], ["plan", "Durations, critical path and crews"]];
  const pause = () => new Promise((r) => setTimeout(r, 30));
  function AutoPlanDialog({ model, bytes, getTakeoff, schedule, plan, onDone, onClose }) {
    const [phase, setPhase] = useState("run");
    const [step, setStep] = useState("file");
    const [imported, setImported] = useState(null);
    const [mode, setMode] = useState("keep");
    const [result, setResult] = useState(null);
    const [error, setError] = useState(null);
    const live = useRef(true);
    const edited = !!schedule && (schedule.source !== "generated" || schedule.activities.some((a) => Object.values(a.src).includes("user") || ["duration", "notBefore", "progress", "actualStart", "actualFinish"].some((f) => a[f] && a[f].source === "user")) || schedule.links.some((l) => l.source === "user" || l.reviewed) || schedule.removed.length > 0);
    const waitTakeoff = async () => {
      while (live.current && !getTakeoff()) await new Promise((r) => setTimeout(r, 120));
      return getTakeoff();
    };
    const generate = async (how) => {
      try {
        const t0 = performance.now();
        setPhase("run");
        setStep("quantities");
        await pause();
        const takeoff = await waitTakeoff();
        if (!live.current) return;
        setStep("activities");
        await pause();
        if (!live.current) return;
        setStep("links");
        await pause();
        if (!live.current) return;
        const next = how === "file" ? scheduleFromImport(imported, model, { base: schedule ? { ...schedule, removed: [] } : null, start: localToday() }) : how === "keep" ? regenerateSchedule(model, schedule) : generateSchedule(model, { base: schedule ? { ...schedule, removed: [] } : null, start: localToday() });
        setStep("plan");
        await pause();
        if (!live.current) return;
        const nextPlan = computePlan(next, takeoff);
        const r = { schedule: next, plan: nextPlan, ms: performance.now() - t0 };
        setResult(r);
        if (schedule && plan) {
          r.diff = diffSchedules(schedule, plan, next, nextPlan);
          setPhase("compare");
        } else onDone(next, r);
      } catch (err) {
        console.error(err);
        setError(err.message || String(err));
      }
    };
    useEffect(() => {
      live.current = true;
      (async () => {
        try {
          await pause();
          let found = null;
          if (bytes) {
            const text = stepText(bytes);
            if (hasIfcTasks(text)) found = matchSchedule(readIfcSchedule(text), model);
          }
          if (!live.current) return;
          setImported(found);
          if (found || schedule) setPhase("choose");
          else generate("new");
        } catch (err) {
          console.error(err);
          setError(err.message || String(err));
        }
      })();
      return () => {
        live.current = false;
      };
    }, []);
    if (error) return /* @__PURE__ */ React.createElement(Modal, { title: "Auto-generate 4D", onClose }, /* @__PURE__ */ React.createElement("p", { className: "prov-warn" }, /* @__PURE__ */ React.createElement(Icons.Alert, { size: 14 }), " ", error), /* @__PURE__ */ React.createElement("div", { className: "modal-actions" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-primary", onClick: onClose }, "Close")));
    if (phase === "choose") {
      const leaves = imported ? imported.tasks.filter((t) => !t.summary) : [];
      return /* @__PURE__ */ React.createElement(Modal, { title: "Auto-generate 4D", subtitle: schedule ? "This project already has a schedule" : "The IFC file contains a schedule", onClose }, /* @__PURE__ */ React.createElement("div", { className: "choice-list" }, imported && /* @__PURE__ */ React.createElement("button", { type: "button", className: "choice", onClick: () => generate("file") }, /* @__PURE__ */ React.createElement(Icons.Report, { size: 18 }), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("strong", null, "Use the schedule in the file"), /* @__PURE__ */ React.createElement("span", { className: "muted" }, "\u201C", imported.name || "Schedule", "\u201D: ", plural(leaves.length, "activity", "activities"), ", ", plural(imported.links.length, "link"), ", starting ", String(imported.start || "without a date").slice(0, 10), ". Its dates and links are read, not recalculated from quantities.", schedule ? " Replaces the current schedule." : ""))), schedule && /* @__PURE__ */ React.createElement("button", { type: "button", className: "choice", onClick: () => {
        setMode("keep");
        generate("keep");
      }, autoFocus: true }, /* @__PURE__ */ React.createElement(Icons.Refresh, { size: 18 }), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("strong", null, "Keep my edits and regenerate the rest"), /* @__PURE__ */ React.createElement("span", { className: "muted" }, "Values, links and activities you entered or reviewed stay. You see the differences before anything changes."))), /* @__PURE__ */ React.createElement("button", { type: "button", className: "choice", onClick: () => {
        setMode("new");
        generate("new");
      } }, /* @__PURE__ */ React.createElement(Icons.Play, { size: 18 }), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("strong", null, schedule ? "Replace everything" : "Generate a new one"), /* @__PURE__ */ React.createElement("span", { className: "muted" }, "Activities, links and durations from the model, with the current settings.", edited ? " Your edits are lost; you can undo this." : "")))));
    }
    if (phase === "compare") {
      const d = result.diff;
      const none = !d.added.length && !d.removed.length && !d.changed.length && !d.linksAdded && !d.linksRemoved;
      const list = (title, items) => items.length ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("h3", { className: "report-h" }, title, " (", items.length, ")"), /* @__PURE__ */ React.createElement("ul", { className: "report-list" }, items.slice(0, 40).map((x, i) => /* @__PURE__ */ React.createElement("li", { key: i }, x)), items.length > 40 && /* @__PURE__ */ React.createElement("li", { className: "muted" }, "and ", items.length - 40, " more"))) : null;
      return /* @__PURE__ */ React.createElement(Modal, { title: "What will change", subtitle: `Finish ${d.finish[0] || "\u2014"} \u2192 ${d.finish[1] || "\u2014"} \xB7 ${d.linksAdded} links added, ${d.linksRemoved} removed`, onClose }, none ? /* @__PURE__ */ React.createElement("p", null, "Nothing changes.") : /* @__PURE__ */ React.createElement(React.Fragment, null, list("New activities", d.added), list("Removed activities", d.removed), list("Changed activities", d.changed.map((c) => `${c.name}: ${c.what.join(", ")}`))), /* @__PURE__ */ React.createElement("div", { className: "modal-actions" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn", onClick: onClose }, "Cancel"), /* @__PURE__ */ React.createElement("button", { type: "button", className: `btn ${mode === "new" && edited ? "btn-danger" : "btn-primary"}`, onClick: () => onDone(result.schedule, result) }, mode === "new" && edited ? "Replace my edits" : "Apply")));
    }
    const at = PLAN_STEPS.findIndex((s) => s[0] === step);
    return /* @__PURE__ */ React.createElement(Modal, { title: "Auto-generate 4D", subtitle: "Everything runs on this device", onClose }, /* @__PURE__ */ React.createElement("ol", { className: "plan-steps" }, PLAN_STEPS.map(([id, label], i) => /* @__PURE__ */ React.createElement("li", { key: id, "data-state": i < at ? "done" : i === at ? "busy" : "todo" }, i < at ? /* @__PURE__ */ React.createElement(Icons.Check, { size: 14 }) : i === at ? /* @__PURE__ */ React.createElement("span", { className: "spinner sm" }) : /* @__PURE__ */ React.createElement("span", { className: "dot-todo" }), label))), /* @__PURE__ */ React.createElement("div", { className: "modal-actions" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn", onClick: onClose }, "Cancel")));
  }
  function CheckList({ items, onShow }) {
    if (!items.length) return /* @__PURE__ */ React.createElement("p", { className: "muted" }, "No assumptions or warnings.");
    return /* @__PURE__ */ React.createElement("ul", { className: "check-list" }, items.map((n, i) => /* @__PURE__ */ React.createElement("li", { key: i, "data-level": n.level }, n.level === "warn" ? /* @__PURE__ */ React.createElement(Icons.Alert, { size: 14 }) : /* @__PURE__ */ React.createElement(Icons.Info, { size: 14 }), /* @__PURE__ */ React.createElement("span", null, n.text), onShow && n.ids && n.ids.length > 0 && /* @__PURE__ */ React.createElement("button", { type: "button", className: "link-btn", onClick: () => onShow(n.ids) }, "Show"))));
  }
  function PlanSummaryDialog({ schedule, plan, ms, onClose, onReview, onPlay, onShow }) {
    const level = plan.level;
    const longest = plan.critical.map((id) => schedule.activities.find((a) => a.id === id)).filter(Boolean);
    return /* @__PURE__ */ React.createElement(Modal, { title: "Schedule ready", subtitle: schedule.name, onClose }, /* @__PURE__ */ React.createElement("div", { className: "mini-kpis sum-kpis" }, /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("span", { className: "v mono" }, schedule.activities.length), /* @__PURE__ */ React.createElement("span", { className: "k" }, "activities")), /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("span", { className: "v mono" }, schedule.links.filter((l) => l.status !== "rejected").length), /* @__PURE__ */ React.createElement("span", { className: "k" }, "links")), /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("span", { className: "v mono" }, fmtNum(plan.total, 1)), /* @__PURE__ */ React.createElement("span", { className: "k" }, "working days")), /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("span", { className: "v mono" }, plan.finish), /* @__PURE__ */ React.createElement("span", { className: "k" }, "finish"))), level && level.total > level.base + 1e-6 && /* @__PURE__ */ React.createElement("p", null, "With enough crews the critical path is ", fmtNum(level.base, 1), " days. The available crews make it ", fmtNum(level.total, 1), " days", level.causes.length ? `, mostly because of ${tradeById(schedule.settings, level.causes[0].trade).label}` : "", "."), /* @__PURE__ */ React.createElement("details", null, /* @__PURE__ */ React.createElement("summary", null, plural(longest.length, "critical activity", "critical activities")), /* @__PURE__ */ React.createElement("p", { className: "muted" }, longest.map((a) => a.name).join(" \u2192 "))), /* @__PURE__ */ React.createElement("h3", { className: "report-h" }, "Assumptions and warnings"), /* @__PURE__ */ React.createElement(CheckList, { items: [...plan.checks, ...schedule.notes], onShow }), /* @__PURE__ */ React.createElement("p", { className: "pane-note" }, "A planning aid. It does not replace the judgement of a planner or a structural engineer.", ms ? ` Calculated in ${(ms / 1e3).toFixed(1)} s.` : ""), /* @__PURE__ */ React.createElement("div", { className: "modal-actions" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn", onClick: onReview, disabled: !plan.review }, "Review automatic links (", plan.review, ")"), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn", onClick: onPlay }, /* @__PURE__ */ React.createElement(Icons.Play, { size: 14 }), " Play 4D"), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-primary", onClick: onClose }, "Open the Gantt chart")));
  }
  async function importScheduleFile(file, model, base) {
    const text = await readTextFile(file);
    if (/\.json$/i.test(file.name) || /^\s*\{/.test(text)) {
      const s = readScheduleJson(text, model);
      return { schedule: s.schedule, errors: [], warnings: s.warnings };
    }
    const raw = /^\s*</.test(text) ? readMspdi(text) : readCsvSchedule(text);
    if (!raw.tasks.length) return { schedule: null, errors: raw.errors && raw.errors.length ? raw.errors : ["The file has no activities."], warnings: raw.warnings };
    const m = matchSchedule(raw, model);
    const warnings = [...m.warnings, ...m.unmatched.map((u) => `Activity ${u.task}: element ${u.globalId} is not in this model.`)];
    if (m.withoutDates.length) warnings.push(`Without dates or duration: ${m.withoutDates.slice(0, 20).join(", ")}.`);
    return { schedule: scheduleFromImport(m, model, { base: base ? { ...base, removed: [] } : null, start: localToday() }), errors: raw.errors || [], warnings };
  }
  function CalendarDialog({ schedule, edit, onClose }) {
    const c = schedule.calendar;
    const [draft, setDraft] = useState({ ...c, holidays: c.holidays.join("\n") });
    const set = (k, v) => setDraft((d) => ({ ...d, [k]: v }));
    const holidays = draft.holidays.split(/[\s,;]+/).filter(Boolean);
    const wrong = holidays.filter((h) => !cleanDate(h));
    const ok = draft.workingDays.length > 0 && cleanDate(draft.start) && !wrong.length && draft.hoursPerDay > 0;
    const save = () => {
      const next = { ...c, workingDays: [...draft.workingDays].sort(), hoursPerDay: Number(draft.hoursPerDay), dayStart: Number(draft.dayStart), holidays: [...new Set(holidays)].sort(), start: draft.start };
      if (next.start !== c.start) next.startSource = "user";
      if (JSON.stringify([next.workingDays, next.hoursPerDay, next.dayStart, next.holidays]) !== JSON.stringify([c.workingDays, c.hoursPerDay, c.dayStart, c.holidays])) next.source = "user";
      edit((s) => ({ ...s, calendar: next }));
      onClose();
    };
    return /* @__PURE__ */ React.createElement(Modal, { title: "Working calendar", subtitle: "Applies to the whole project", onClose }, /* @__PURE__ */ React.createElement("label", { className: "form-row" }, /* @__PURE__ */ React.createElement("span", { className: "form-k" }, "Project start ", /* @__PURE__ */ React.createElement(Prov, { source: c.startSource })), /* @__PURE__ */ React.createElement("input", { type: "date", className: "text-input", value: draft.start, onChange: (e) => set("start", e.target.value) })), /* @__PURE__ */ React.createElement("div", { className: "form-row" }, /* @__PURE__ */ React.createElement("span", { className: "form-k" }, "Working days ", /* @__PURE__ */ React.createElement(Prov, { source: c.source })), /* @__PURE__ */ React.createElement("span", { className: "weekdays" }, WEEKDAYS.map((w, i) => /* @__PURE__ */ React.createElement("label", { key: w, className: "check-field" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: draft.workingDays.includes(i + 1), onChange: (e) => set("workingDays", e.target.checked ? [...draft.workingDays, i + 1] : draft.workingDays.filter((x) => x !== i + 1)) }), " ", w.slice(0, 3))))), /* @__PURE__ */ React.createElement("label", { className: "form-row" }, /* @__PURE__ */ React.createElement("span", { className: "form-k" }, "Hours per day"), /* @__PURE__ */ React.createElement("input", { type: "number", min: "1", max: "24", step: "0.5", className: "text-input", value: draft.hoursPerDay, onChange: (e) => set("hoursPerDay", e.target.value) })), /* @__PURE__ */ React.createElement("label", { className: "form-row" }, /* @__PURE__ */ React.createElement("span", { className: "form-k" }, "Work starts at, hour"), /* @__PURE__ */ React.createElement("input", { type: "number", min: "0", max: "23", className: "text-input", value: draft.dayStart, onChange: (e) => set("dayStart", e.target.value) })), /* @__PURE__ */ React.createElement("label", { className: "field-label", htmlFor: "cal-holidays" }, "Holidays and days off, one date per line (YYYY-MM-DD)"), /* @__PURE__ */ React.createElement("textarea", { id: "cal-holidays", className: "text-input area", rows: 6, value: draft.holidays, onChange: (e) => set("holidays", e.target.value), placeholder: "2026-12-25\n2026-12-26" }), wrong.length > 0 && /* @__PURE__ */ React.createElement("p", { className: "prov-warn" }, /* @__PURE__ */ React.createElement(Icons.Alert, { size: 13 }), " Not a date: ", wrong.join(", ")), /* @__PURE__ */ React.createElement("div", { className: "modal-actions" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn", onClick: onClose }, "Cancel"), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-primary", disabled: !ok, onClick: save }, "Save calendar")));
  }
  function TradesDialog({ schedule, model, edit, onClose, onRegenerate }) {
    const st = schedule.settings;
    const [changed, setChanged] = useState(false);
    const setTrade = (id, patch) => edit((s) => ({ ...s, settings: { ...s.settings, trades: s.settings.trades.map((t) => t.id === id ? { ...t, ...patch, source: "user" } : t) } }));
    const move = (i, d) => {
      setChanged(true);
      edit((s) => {
        const t = [...s.settings.trades];
        [t[i], t[i + d]] = [t[i + d], t[i]];
        return { ...s, settings: { ...s.settings, trades: t } };
      });
    };
    const classes = useMemo(() => [...new Set(model.elements.filter(isPhysicalElement).map((e) => baseClass(e.ifcClass)))].sort(), [model]);
    const setClass = (cls, id) => {
      setChanged(true);
      edit((s) => {
        const tradeOf = { ...s.settings.tradeOf };
        if (!id) delete tradeOf[cls];
        else tradeOf[cls] = id;
        return { ...s, settings: { ...s.settings, tradeOf } };
      });
    };
    return /* @__PURE__ */ React.createElement(Modal, { title: "Trades and crews", subtitle: "Order of work, crews at the same time, and which class belongs to which trade", onClose }, /* @__PURE__ */ React.createElement("table", { className: "dtbl compact plain" }, /* @__PURE__ */ React.createElement("thead", null, /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("th", null, "Order"), /* @__PURE__ */ React.createElement("th", null, "Trade"), /* @__PURE__ */ React.createElement("th", null, "Crews"), /* @__PURE__ */ React.createElement("th", null, "Colour"))), /* @__PURE__ */ React.createElement("tbody", null, st.trades.map((t, i) => /* @__PURE__ */ React.createElement("tr", { key: t.id }, /* @__PURE__ */ React.createElement("td", null, /* @__PURE__ */ React.createElement("span", { className: "order-btns" }, /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.ChevronDown, label: `Move ${t.label} earlier`, size: 13, className: "sm flip", disabled: i === 0, onClick: () => move(i, -1) }), /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.ChevronDown, label: `Move ${t.label} later`, size: 13, className: "sm", disabled: i === st.trades.length - 1, onClick: () => move(i, 1) }))), /* @__PURE__ */ React.createElement("td", null, t.label), /* @__PURE__ */ React.createElement("td", null, /* @__PURE__ */ React.createElement("input", { className: "text-input", type: "number", min: "1", max: "50", "aria-label": `Crews for ${t.label}`, value: t.crews, onChange: (e) => {
      const n = Math.round(Number(e.target.value));
      if (n >= 1 && n <= 50) setTrade(t.id, { crews: n });
    } })), /* @__PURE__ */ React.createElement("td", null, /* @__PURE__ */ React.createElement("input", { type: "color", "aria-label": `Colour of ${t.label}`, value: t.color, onChange: (e) => setTrade(t.id, { color: e.target.value }) })))))), /* @__PURE__ */ React.createElement("label", { className: "check-field pad-y" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: st.level, onChange: (e) => edit((s) => ({ ...s, settings: { ...s.settings, level: e.target.checked } })) }), " Limit parallel work to the crews above (levelling)"), /* @__PURE__ */ React.createElement("label", { className: "check-field" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: st.crane !== false, onChange: (e) => {
      setChanged(true);
      edit((s) => ({ ...s, settings: { ...s.settings, crane: e.target.checked } }));
    } }), " Add activities for erecting and removing a tower crane"), /* @__PURE__ */ React.createElement("h3", { className: "report-h" }, "Class to trade"), /* @__PURE__ */ React.createElement("table", { className: "dtbl compact plain" }, /* @__PURE__ */ React.createElement("thead", null, /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("th", null, "IFC class"), /* @__PURE__ */ React.createElement("th", null, "Trade"), /* @__PURE__ */ React.createElement("th", null, "Set by"))), /* @__PURE__ */ React.createElement("tbody", null, classes.map((c) => /* @__PURE__ */ React.createElement("tr", { key: c }, /* @__PURE__ */ React.createElement("td", { className: "mono" }, c), /* @__PURE__ */ React.createElement("td", null, /* @__PURE__ */ React.createElement("select", { className: "text-input", "aria-label": `Trade of ${c}`, value: st.tradeOf[c] || "", onChange: (e) => setClass(c, e.target.value) }, /* @__PURE__ */ React.createElement("option", { value: "" }, "Automatic: ", DEFAULT_TRADE_OF[c] ? tradeById(st, DEFAULT_TRADE_OF[c]).label : "unassigned", c === "IfcWall" ? " or by its properties" : ""), st.trades.map((t) => /* @__PURE__ */ React.createElement("option", { key: t.id, value: t.id }, t.label)))), /* @__PURE__ */ React.createElement("td", null, /* @__PURE__ */ React.createElement(Prov, { source: st.tradeOf[c] ? "user" : "auto-default" })))))), /* @__PURE__ */ React.createElement("div", { className: "modal-actions" }, changed && /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn", onClick: () => {
      onClose();
      onRegenerate();
    } }, /* @__PURE__ */ React.createElement(Icons.Refresh, { size: 14 }), " Regenerate with these settings"), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-primary", onClick: onClose }, "Done")));
  }
  function RatesDialog({ schedule, edit, onClose }) {
    const st = schedule.settings;
    const classes = [...new Set(schedule.activities.map((a) => a.ifcClass).filter(Boolean))].sort();
    const set = (cls, patch) => edit((s) => {
      const cur = rateFor(s.settings, cls) || { measure: "count", value: 1 };
      const { source, ...rest } = { ...cur, ...patch };
      return { ...s, settings: { ...s.settings, rates: { ...s.settings.rates, [cls]: { note: null, ...rest, ..."note" in patch ? {} : { note: rest.note === RATE_NOTE ? null : rest.note } } } } };
    });
    const reset = (cls) => edit((s) => {
      const rates = { ...s.settings.rates };
      delete rates[cls];
      return { ...s, settings: { ...s.settings, rates } };
    });
    return /* @__PURE__ */ React.createElement(Modal, { title: "Production rates", subtitle: "Output of one crew in one working day", onClose, wide: true }, /* @__PURE__ */ React.createElement("p", { className: "pane-note" }, /* @__PURE__ */ React.createElement(Icons.Alert, { size: 13 }), " The rates marked \u201CExample default\u201D are invented orders of magnitude. Replace them with your own records before you rely on a date."), /* @__PURE__ */ React.createElement("table", { className: "dtbl compact plain" }, /* @__PURE__ */ React.createElement("thead", null, /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("th", null, "IFC class"), /* @__PURE__ */ React.createElement("th", null, "Rate per crew and day"), /* @__PURE__ */ React.createElement("th", null, "Measure"), /* @__PURE__ */ React.createElement("th", null, "Reference"), /* @__PURE__ */ React.createElement("th", null, "Source"), /* @__PURE__ */ React.createElement("th", null))), /* @__PURE__ */ React.createElement("tbody", null, classes.map((c) => {
      const r = rateFor(st, c);
      return /* @__PURE__ */ React.createElement("tr", { key: c }, /* @__PURE__ */ React.createElement("td", { className: "mono" }, c), /* @__PURE__ */ React.createElement("td", null, /* @__PURE__ */ React.createElement(CommitInput, { label: `Rate for ${c}`, value: r ? r.value : "", number: true, min: 1e-3, onCommit: (v) => v == null ? reset(c) : set(c, { value: v }) })), /* @__PURE__ */ React.createElement("td", null, /* @__PURE__ */ React.createElement("select", { className: "text-input", "aria-label": `Measure of the rate for ${c}`, value: r ? r.measure : "count", onChange: (e) => set(c, { measure: e.target.value }) }, Object.values(MEASURES).map((m) => /* @__PURE__ */ React.createElement("option", { key: m.id, value: m.id }, m.unit, " (", m.label.toLowerCase(), ")")))), /* @__PURE__ */ React.createElement("td", null, /* @__PURE__ */ React.createElement(CommitInput, { label: `Reference for ${c}`, value: r && r.source === "user" ? r.note || "" : "", placeholder: r && r.source !== "user" ? RATE_NOTE : "Where it comes from", onCommit: (v) => set(c, { note: v }) })), /* @__PURE__ */ React.createElement("td", null, /* @__PURE__ */ React.createElement(Prov, { source: r ? r.source : "auto-default", detail: r ? null : "No rate: the default duration applies." })), /* @__PURE__ */ React.createElement("td", null, r && r.source === "user" && /* @__PURE__ */ React.createElement("button", { type: "button", className: "link-btn", onClick: () => reset(c) }, "Reset")));
    }))), /* @__PURE__ */ React.createElement(Field, { label: "Default duration without a rate", unit: "days", kind: "number", min: 0.5, value: st.defaultDuration, onCommit: (v) => v && edit((s) => ({ ...s, settings: { ...s.settings, defaultDuration: v } })) }), /* @__PURE__ */ React.createElement("div", { className: "modal-actions" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-primary", onClick: onClose }, "Done")));
  }
  function ZonesDialog({ schedule, model, bytes, selectedIds, edit, onClose, onRegenerate, toast }) {
    const zones = schedule.settings.zones;
    const [name, setName] = useState(`Zone ${zones.length + 1}`);
    const [changed, setChanged] = useState(false);
    const store = (f) => {
      setChanged(true);
      edit((s) => ({ ...s, settings: { ...s.settings, zones: f(s.settings.zones) } }));
    };
    const boxes = [...selectedIds].map((id) => model.byId.get(id)).filter((e) => e && e.bbox).map((e) => e.bbox);
    const add = () => {
      store((z) => [...z, { id: `zone-${Date.now().toString(36)}`, name: name.trim() || "Zone", source: "user", min: [Math.min(...boxes.map((b) => b.min[0])), Math.min(...boxes.map((b) => b.min[2]))], max: [Math.max(...boxes.map((b) => b.max[0])), Math.max(...boxes.map((b) => b.max[2]))] }]);
      setName(`Zone ${zones.length + 2}`);
    };
    const read = () => {
      const found = zonesFromIfc(model, bytes ? stepText(bytes) : "");
      if (!found.length) {
        toast({ kind: "info", msg: "The file has no IfcZone with spaces" });
        return;
      }
      store((z) => [...z.filter((x) => x.source !== "ifc-file"), ...found]);
    };
    return /* @__PURE__ */ React.createElement(Modal, { title: "Zones", subtitle: "Split each storey into parts that are built one after another or in parallel", onClose }, zones.length ? /* @__PURE__ */ React.createElement("table", { className: "dtbl compact plain" }, /* @__PURE__ */ React.createElement("thead", null, /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("th", null, "Zone"), /* @__PURE__ */ React.createElement("th", null, "Size in plan"), /* @__PURE__ */ React.createElement("th", null, "Source"), /* @__PURE__ */ React.createElement("th", null))), /* @__PURE__ */ React.createElement("tbody", null, zones.map((z) => /* @__PURE__ */ React.createElement("tr", { key: z.id }, /* @__PURE__ */ React.createElement("td", null, z.name), /* @__PURE__ */ React.createElement("td", { className: "mono" }, (z.max[0] - z.min[0]).toFixed(1), " \xD7 ", (z.max[1] - z.min[1]).toFixed(1), " m"), /* @__PURE__ */ React.createElement("td", null, /* @__PURE__ */ React.createElement(Prov, { source: z.source })), /* @__PURE__ */ React.createElement("td", null, /* @__PURE__ */ React.createElement("button", { type: "button", className: "link-btn", onClick: () => store((l) => l.filter((x) => x.id !== z.id)) }, "Remove")))))) : /* @__PURE__ */ React.createElement("p", { className: "muted" }, "No zones: every storey is one part."), /* @__PURE__ */ React.createElement("p", { className: "pane-note" }, "Select elements in the 3D view, then add a zone around them. An element belongs to the first zone that contains its centre in plan."), /* @__PURE__ */ React.createElement("div", { className: "btn-row" }, /* @__PURE__ */ React.createElement("input", { className: "text-input", style: { width: 160 }, "aria-label": "Zone name", value: name, onChange: (e) => setName(e.target.value) }), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn", disabled: !boxes.length, onClick: add }, "Add from selection (", boxes.length, ")"), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn", onClick: read }, "Read from IfcZone")), /* @__PURE__ */ React.createElement("div", { className: "modal-actions" }, changed && /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn", onClick: () => {
      onClose();
      onRegenerate();
    } }, /* @__PURE__ */ React.createElement(Icons.Refresh, { size: 14 }), " Regenerate with these zones"), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-primary", onClick: onClose }, "Done")));
  }
  function ValueRow({ label, source, detail, children, onReset }) {
    return /* @__PURE__ */ React.createElement("div", { className: "val-row" }, /* @__PURE__ */ React.createElement("span", { className: "val-k" }, label), /* @__PURE__ */ React.createElement("span", { className: "val-c" }, children), /* @__PURE__ */ React.createElement("span", { className: "val-s" }, source && /* @__PURE__ */ React.createElement(Prov, { source, detail }), onReset && /* @__PURE__ */ React.createElement("button", { type: "button", className: "link-btn", title: "Back to the automatic value", onClick: onReset }, "Reset")));
  }
  function ActivityEditor({ sched, selected, setSelected, viewerState, dispatch, model, idsOf, onZoomTo, costs, onOpenCost, onReview }) {
    const { schedule, plan, edit } = sched;
    const act = selected.length ? schedule.activities.find((a) => a.id === selected[selected.length - 1]) : null;
    if (!act || !plan) {
      return /* @__PURE__ */ React.createElement("aside", { className: "side right-side", "aria-label": "Activity" }, /* @__PURE__ */ React.createElement(EmptyState, { icon: Icons.Activities, title: "Select an activity" }, "Pick a bar, a row or an element in the 3D view. Every value shows where it comes from."), /* @__PURE__ */ React.createElement("div", { className: "side-scroll pad" }, /* @__PURE__ */ React.createElement(CheckList, { items: [...plan ? plan.checks : [], ...schedule.notes], onShow: (ids) => setSelected(ids) })));
    }
    const set = (field, value) => edit((s) => setActivityField(s, act.id, field, value));
    const r = plan.rows.get(act.id);
    const picked = [...viewerState.selectedIds].map((id) => model.byId.get(id)).filter(Boolean).map(componentIdOf).filter(Boolean);
    const mine = new Set(act.elements);
    const inside = picked.filter((g) => mine.has(g)), outside = picked.filter((g) => !mine.has(g));
    const byId = new Map(schedule.activities.map((a) => [a.id, a]));
    const links = schedule.links.filter((l) => l.status !== "rejected" && (l.from === act.id || l.to === act.id));
    const cost = costs && costs.byId.get(act.id);
    const from3d = (gids) => {
      const ids = idsOf(gids);
      dispatch({ type: "select", ids });
      if (ids.length) onZoomTo(ids);
    };
    const trades = [...schedule.settings.trades, SITE_TRADE, UNASSIGNED];
    return /* @__PURE__ */ React.createElement("aside", { className: "side right-side", "aria-label": "Activity" }, /* @__PURE__ */ React.createElement("header", { className: "insp-header" }, /* @__PURE__ */ React.createElement("div", { className: "insp-class" }, /* @__PURE__ */ React.createElement("span", { className: "mono" }, act.code), r.critical && /* @__PURE__ */ React.createElement("span", { className: "crit-chip" }, "Critical"), selected.length > 1 && /* @__PURE__ */ React.createElement("span", { className: "insp-multi" }, selected.length, " selected")), /* @__PURE__ */ React.createElement("h2", { className: "insp-name" }, act.name), /* @__PURE__ */ React.createElement("div", { className: "insp-actions" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm", disabled: !act.elements.length, onClick: () => from3d(act.elements) }, /* @__PURE__ */ React.createElement(Icons.Cube, { size: 14 }), " View in 3D"), selected.length > 1 && /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm", onClick: () => {
      if (edit((s) => mergeActivities(s, selected))) setSelected([selected[0]]);
    } }, /* @__PURE__ */ React.createElement(Icons.Layers, { size: 14 }), " Merge ", selected.length), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm btn-ghost", onClick: () => {
      edit((s) => removeActivities(s, selected));
      setSelected([]);
    } }, /* @__PURE__ */ React.createElement(Icons.Trash, { size: 14 }), " Delete"))), /* @__PURE__ */ React.createElement("div", { className: "side-scroll" }, /* @__PURE__ */ React.createElement(Section, { title: "Schedule", open: true, onToggle: () => {
    } }, /* @__PURE__ */ React.createElement(ValueRow, { label: "Name", source: act.src.name }, /* @__PURE__ */ React.createElement(CommitInput, { label: "Name", value: act.name, onCommit: (v) => v && set("name", v) })), /* @__PURE__ */ React.createElement(ValueRow, { label: "Trade", source: act.src.trade, detail: act.tradeBy ? `From ${act.tradeBy}.` : null }, /* @__PURE__ */ React.createElement("select", { className: "text-input", "aria-label": "Trade", value: act.trade, onChange: (e) => set("trade", e.target.value) }, trades.map((t) => /* @__PURE__ */ React.createElement("option", { key: t.id, value: t.id }, t.label)))), /* @__PURE__ */ React.createElement(ValueRow, { label: "Days", source: r.duration.source, detail: r.duration.detail, onReset: act.duration && act.duration.source === "user" ? () => set("duration", null) : null }, /* @__PURE__ */ React.createElement(CommitInput, { label: "Duration in working days", value: r.days, number: true, min: 0, onCommit: (v) => set("duration", v), disabled: act.milestone })), /* @__PURE__ */ React.createElement("p", { className: "val-note" }, r.duration.detail, r.duration.warn ? /* @__PURE__ */ React.createElement("span", { className: "prov-warn" }, /* @__PURE__ */ React.createElement(Icons.Alert, { size: 12 }), " ", r.duration.warn) : null), /* @__PURE__ */ React.createElement(ValueRow, { label: "Start" }, /* @__PURE__ */ React.createElement("span", { className: "mono" }, r.start || "\u2014")), /* @__PURE__ */ React.createElement(ValueRow, { label: "Finish" }, /* @__PURE__ */ React.createElement("span", { className: "mono" }, r.finish || "\u2014")), r.drivenBy && byId.has(r.drivenBy.from) && /* @__PURE__ */ React.createElement("p", { className: "val-note" }, "Start set by ", /* @__PURE__ */ React.createElement("button", { type: "button", className: "link-btn", onClick: () => setSelected([r.drivenBy.from]) }, byId.get(r.drivenBy.from).name), " (", RULE_BY_ID[r.drivenBy.rule] ? RULE_BY_ID[r.drivenBy.rule].label.toLowerCase() : "the same crew", ")."), /* @__PURE__ */ React.createElement(ValueRow, { label: "Not before", source: act.notBefore && act.notBefore.source, onReset: act.notBefore ? () => set("notBefore", null) : null }, /* @__PURE__ */ React.createElement("input", { type: "date", className: "text-input", "aria-label": "Not before", value: act.notBefore ? act.notBefore.value : "", onChange: (e) => set("notBefore", e.target.value || null) })), r.heldBack && /* @__PURE__ */ React.createElement("p", { className: "val-note prov-warn" }, /* @__PURE__ */ React.createElement(Icons.Info, { size: 12 }), " Links or crews hold it back to ", r.start, "."), /* @__PURE__ */ React.createElement(ValueRow, { label: "Float" }, /* @__PURE__ */ React.createElement("span", { className: "mono" }, r.slack == null ? "\u2014" : `${fmtNum(r.slack, 1)} days`)), /* @__PURE__ */ React.createElement(ValueRow, { label: "Crews" }, /* @__PURE__ */ React.createElement(CommitInput, { label: "Crews", value: act.crews, number: true, min: 1, integer: true, onCommit: (v) => v && set("crews", v) })), /* @__PURE__ */ React.createElement("label", { className: "check-field" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: act.milestone, onChange: (e) => set("milestone", e.target.checked) }), " Milestone")), /* @__PURE__ */ React.createElement(Section, { title: `Links (${links.length})`, open: true, onToggle: () => {
    } }, /* @__PURE__ */ React.createElement(ValueRow, { label: "Predecessors" }, /* @__PURE__ */ React.createElement(CommitInput, { label: "Predecessors", value: predecessorText(schedule, act.id), placeholder: "12FS+2d, 14SS", onCommit: (v) => edit((s) => setPredecessors(s, act.id, v || "")) })), /* @__PURE__ */ React.createElement("ul", { className: "link-list" }, links.map((l) => {
      const other = byId.get(l.from === act.id ? l.to : l.from);
      return /* @__PURE__ */ React.createElement("li", { key: l.id }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "link-btn", onClick: () => setSelected([other.id]) }, l.from === act.id ? "Before" : "After", " ", other.name), " ", /* @__PURE__ */ React.createElement("span", { className: "mono muted" }, l.type, l.lag ? ` ${l.lag > 0 ? "+" : ""}${l.lag}d` : ""), " ", /* @__PURE__ */ React.createElement("span", { className: "muted", title: RULE_BY_ID[l.rule].from }, RULE_BY_ID[l.rule].label), /* @__PURE__ */ React.createElement(IconButton, { icon: Icons.X, label: "Remove link", size: 12, className: "sm", onClick: () => edit((s) => removeLink(s, l.id)) }));
    })), onReview && plan.review > 0 && /* @__PURE__ */ React.createElement("button", { type: "button", className: "link-btn", onClick: onReview }, "Review automatic links (", plan.review, ")")), /* @__PURE__ */ React.createElement(Section, { title: "Progress", open: true, onToggle: () => {
    } }, /* @__PURE__ */ React.createElement(ValueRow, { label: "Actual start", source: act.actualStart && act.actualStart.source }, /* @__PURE__ */ React.createElement("input", { type: "date", className: "text-input", "aria-label": "Actual start", value: act.actualStart ? act.actualStart.value : "", onChange: (e) => set("actualStart", e.target.value || null) })), /* @__PURE__ */ React.createElement(ValueRow, { label: "Actual finish", source: act.actualFinish && act.actualFinish.source }, /* @__PURE__ */ React.createElement("input", { type: "date", className: "text-input", "aria-label": "Actual finish", value: act.actualFinish ? act.actualFinish.value : "", onChange: (e) => set("actualFinish", e.target.value || null) })), /* @__PURE__ */ React.createElement(ValueRow, { label: "Done, %", source: act.progress && act.progress.source }, /* @__PURE__ */ React.createElement(CommitInput, { label: "Progress in percent", value: act.progress ? act.progress.value : "", number: true, min: 0, max: 100, onCommit: (v) => set("progress", v) }))), /* @__PURE__ */ React.createElement(Section, { title: `Elements (${act.elements.length})`, open: true, onToggle: () => {
    } }, r.quantity && /* @__PURE__ */ React.createElement(ValueRow, { label: "Quantity", source: r.quantity.source }, /* @__PURE__ */ React.createElement("span", { className: "mono" }, fmtNum(r.quantity.value, 2), " ", r.quantity.unit)), /* @__PURE__ */ React.createElement("p", { className: "pane-note" }, picked.length ? `${plural(picked.length, "element")} selected in 3D: ${inside.length} in this activity.` : "Select elements in the 3D view to add, remove or split them off."), /* @__PURE__ */ React.createElement("div", { className: "btn-row" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm", disabled: !outside.length, onClick: () => edit((s) => assignElements(s, act.id, outside)) }, "Add ", outside.length || ""), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm", disabled: !inside.length, onClick: () => edit((s) => unassignElements(s, act.id, inside)) }, "Remove ", inside.length || ""), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm", disabled: !inside.length || inside.length === act.elements.length, onClick: () => {
      const id = edit((s) => splitActivity(s, act.id, inside));
      if (id && id !== true) setSelected([id]);
    } }, "Split off ", inside.length || "")), /* @__PURE__ */ React.createElement("ul", { className: "gid-list" }, act.elements.slice(0, 60).map((g) => /* @__PURE__ */ React.createElement("li", { key: g }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "mono", onClick: () => from3d([g]) }, g))), act.elements.length > 60 && /* @__PURE__ */ React.createElement("li", { className: "muted" }, "and ", act.elements.length - 60, " more"))), /* @__PURE__ */ React.createElement(Section, { title: "Cost", open: true, onToggle: () => {
    } }, cost && cost.value != null ? /* @__PURE__ */ React.createElement(CostBreakdown, { cost, currency: costs.currency }) : /* @__PURE__ */ React.createElement("p", { className: "pane-note" }, cost && cost.missing.length ? cost.missing.join(". ") : "No cost yet."), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm", onClick: onOpenCost }, "Cost settings\u2026"))));
  }
  Object.assign(window, { useSchedule, siteData, AutoPlanDialog, PlanSummaryDialog, CheckList, importScheduleFile, CalendarDialog, TradesDialog, RatesDialog, ZonesDialog, ActivityEditor, ValueRow });
})();
