(() => {
  function readTextFile(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(r.error || new Error("The file could not be read."));
      r.readAsText(file);
    });
  }
  const _lazy = /* @__PURE__ */ new Map();
  function loadLazy(name) {
    const src = `assets/js/${name}`;
    if (!_lazy.has(src)) _lazy.set(src, new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = () => resolve();
      s.onerror = () => {
        _lazy.delete(src);
        s.remove();
        reject(new Error(`Could not load ${src}`));
      };
      document.head.appendChild(s);
    }));
    return _lazy.get(src);
  }
  function ImportReportDialog({ report, onClose }) {
    return /* @__PURE__ */ React.createElement(Modal, { title: report.title, subtitle: report.subtitle, onClose }, report.errors.length > 0 && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("h3", { className: "report-h" }, "Rejected (", report.errors.length, ")"), /* @__PURE__ */ React.createElement("ul", { className: "report-list", "data-kind": "error" }, report.errors.slice(0, 200).map((e, i) => /* @__PURE__ */ React.createElement("li", { key: i }, e)))), report.warnings.length > 0 && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("h3", { className: "report-h" }, "Warnings (", report.warnings.length, ")"), /* @__PURE__ */ React.createElement("ul", { className: "report-list", "data-kind": "warn" }, report.warnings.slice(0, 200).map((e, i) => /* @__PURE__ */ React.createElement("li", { key: i }, e)))), (report.errors.length > 200 || report.warnings.length > 200) && /* @__PURE__ */ React.createElement("p", { className: "pane-note" }, "Only the first 200 of each are listed."), /* @__PURE__ */ React.createElement("div", { className: "modal-actions" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-primary", onClick: onClose }, "Close")));
  }
  function Field({ label, value, onCommit, kind = "text", options, unit, min, max, integer }) {
    const [draft, setDraft] = useState(value == null ? "" : String(value));
    useEffect(() => {
      setDraft(value == null ? "" : String(value));
    }, [value]);
    const commit = () => {
      const t = draft.trim();
      if (kind === "number") {
        if (t === "") {
          if (value != null) onCommit(null);
          return;
        }
        const n = Number(t.replace(",", "."));
        if (!Number.isFinite(n) || min != null && n < min || max != null && n > max || integer && !Number.isInteger(n)) {
          setDraft(value == null ? "" : String(value));
          return;
        }
        if (n !== value) onCommit(n);
        return;
      }
      if ((t || null) !== (value || null)) onCommit(t || null);
    };
    return /* @__PURE__ */ React.createElement("label", { className: "form-row" }, /* @__PURE__ */ React.createElement("span", { className: "form-k" }, label, unit ? /* @__PURE__ */ React.createElement("span", { className: "muted" }, " ", unit) : null), kind === "select" ? /* @__PURE__ */ React.createElement("select", { className: "text-input", value: value == null ? "" : String(value), onChange: (e) => onCommit(e.target.value === "" ? null : (options.find((o) => String(o.id) === e.target.value) || {}).id) }, options.map((o) => /* @__PURE__ */ React.createElement("option", { key: String(o.id), value: o.id == null ? "" : String(o.id) }, o.label))) : /* @__PURE__ */ React.createElement("input", { className: "text-input", inputMode: kind === "number" ? "decimal" : void 0, value: draft, onChange: (e) => setDraft(e.target.value), onBlur: commit, onKeyDown: (e) => {
      if (e.key === "Enter") e.currentTarget.blur();
    } }));
  }
  function CommitInput({ value, onCommit, label, number, integer, min, max, placeholder, disabled, className = "", autoFocus, onDone }) {
    const text = value == null ? "" : String(value);
    const [draft, setDraft] = useState(text);
    const cancelled = useRef(false);
    useEffect(() => {
      setDraft(text);
    }, [text]);
    const commit = () => {
      const t = draft.trim();
      if (!cancelled.current && t !== text) {
        if (!number) onCommit(t || null);
        else if (t === "") onCommit(null);
        else {
          const n = Number(t.replace(",", "."));
          if (!Number.isFinite(n) || min != null && n < min || max != null && n > max || integer && !Number.isInteger(n)) setDraft(text);
          else onCommit(n);
        }
      }
      cancelled.current = false;
      if (onDone) onDone();
    };
    return /* @__PURE__ */ React.createElement(
      "input",
      {
        className: `text-input ${className}`,
        "aria-label": label,
        inputMode: number ? "decimal" : void 0,
        placeholder,
        disabled,
        autoFocus,
        value: draft,
        onChange: (e) => setDraft(e.target.value),
        onBlur: commit,
        onKeyDown: (e) => {
          e.stopPropagation();
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            cancelled.current = true;
            setDraft(text);
            e.currentTarget.blur();
          }
        }
      }
    );
  }
  function NumField({ label, value, onChange, step = 0.05, min = 0, max = 1 }) {
    const [draft, setDraft] = useState(String(value));
    useEffect(() => {
      setDraft(String(value));
    }, [value]);
    const commit = () => {
      const n = Number(draft);
      if (Number.isFinite(n) && n >= min && n <= max) onChange(n);
      else setDraft(String(value));
    };
    return /* @__PURE__ */ React.createElement("label", { className: "num-field" }, /* @__PURE__ */ React.createElement("span", null, label), /* @__PURE__ */ React.createElement("input", { className: "text-input", type: "number", step, min, max, value: draft, onChange: (e) => setDraft(e.target.value), onBlur: commit, onKeyDown: (e) => {
      if (e.key === "Enter") commit();
    } }));
  }
  Object.assign(window, { readTextFile, loadLazy, ImportReportDialog, Field, CommitInput, NumField });
})();
