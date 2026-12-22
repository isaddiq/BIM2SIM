/**
 * Form controls and the import report shared by the modules. Fields commit on blur or Enter and
 * fall back to the last valid value; they do not explain why an entry was refused.
 */

function readTextFile(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error || new Error('The file could not be read.'));
    r.readAsText(file);
  });
}

/** Load a script that is not part of the first load (see LAZY in scripts/build.mjs), once. */
const _lazy = new Map();
function loadLazy(name) {
  const src = `assets/js/${name}`;
  if (!_lazy.has(src)) _lazy.set(src, new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => { _lazy.delete(src); s.remove(); reject(new Error(`Could not load ${src}`)); };
    document.head.appendChild(s);
  }));
  return _lazy.get(src);
}

/** Errors and warnings from an import, listed so nothing is dropped silently. */
function ImportReportDialog({ report, onClose }) {
  return (
    <Modal title={report.title} subtitle={report.subtitle} onClose={onClose}>
      {report.errors.length > 0 && (
        <>
          <h3 className="report-h">Rejected ({report.errors.length})</h3>
          <ul className="report-list" data-kind="error">{report.errors.slice(0, 200).map((e, i) => <li key={i}>{e}</li>)}</ul>
        </>
      )}
      {report.warnings.length > 0 && (
        <>
          <h3 className="report-h">Warnings ({report.warnings.length})</h3>
          <ul className="report-list" data-kind="warn">{report.warnings.slice(0, 200).map((e, i) => <li key={i}>{e}</li>)}</ul>
        </>
      )}
      {(report.errors.length > 200 || report.warnings.length > 200) && <p className="pane-note">Only the first 200 of each are listed.</p>}
      <div className="modal-actions"><button type="button" className="btn btn-primary" onClick={onClose}>Close</button></div>
    </Modal>
  );
}

/** One labelled field of a record: text, number or select. */
function Field({ label, value, onCommit, kind = 'text', options, unit, min, max, integer }) {
  const [draft, setDraft] = useState(value == null ? '' : String(value));
  useEffect(() => { setDraft(value == null ? '' : String(value)); }, [value]);
  const commit = () => {
    const t = draft.trim();
    if (kind === 'number') {
      if (t === '') { if (value != null) onCommit(null); return; }
      const n = Number(t.replace(',', '.'));
      if (!Number.isFinite(n) || (min != null && n < min) || (max != null && n > max) || (integer && !Number.isInteger(n))) { setDraft(value == null ? '' : String(value)); return; }
      if (n !== value) onCommit(n);
      return;
    }
    if ((t || null) !== (value || null)) onCommit(t || null);
  };
  return (
    <label className="form-row">
      <span className="form-k">{label}{unit ? <span className="muted"> {unit}</span> : null}</span>
      {kind === 'select' ? (
        <select className="text-input" value={value == null ? '' : String(value)} onChange={e => onCommit(e.target.value === '' ? null : (options.find(o => String(o.id) === e.target.value) || {}).id)}>
          {options.map(o => <option key={String(o.id)} value={o.id == null ? '' : String(o.id)}>{o.label}</option>)}
        </select>
      ) : (
        <input className="text-input" inputMode={kind === 'number' ? 'decimal' : undefined} value={draft} onChange={e => setDraft(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      )}
    </label>
  );
}

/** A plain input that commits on blur or Enter and restores the value on Escape or a wrong entry. */
function CommitInput({ value, onCommit, label, number, integer, min, max, placeholder, disabled, className = '', autoFocus, onDone }) {
  const text = value == null ? '' : String(value);
  const [draft, setDraft] = useState(text);
  const cancelled = useRef(false);
  useEffect(() => { setDraft(text); }, [text]);
  const commit = () => {
    const t = draft.trim();
    if (!cancelled.current && t !== text) {
      if (!number) onCommit(t || null);
      else if (t === '') onCommit(null);
      else {
        const n = Number(t.replace(',', '.'));
        if (!Number.isFinite(n) || (min != null && n < min) || (max != null && n > max) || (integer && !Number.isInteger(n))) setDraft(text);
        else onCommit(n);
      }
    }
    cancelled.current = false;
    if (onDone) onDone();
  };
  return <input className={`text-input ${className}`} aria-label={label} inputMode={number ? 'decimal' : undefined} placeholder={placeholder} disabled={disabled} autoFocus={autoFocus} value={draft} onChange={e => setDraft(e.target.value)} onBlur={commit}
    onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { cancelled.current = true; setDraft(text); e.currentTarget.blur(); } }} />;
}

/** A bounded number, for example a rule parameter. */
function NumField({ label, value, onChange, step = 0.05, min = 0, max = 1 }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => { setDraft(String(value)); }, [value]);
  const commit = () => {
    const n = Number(draft);
    if (Number.isFinite(n) && n >= min && n <= max) onChange(n); else setDraft(String(value));
  };
  return (
    <label className="num-field">
      <span>{label}</span>
      <input className="text-input" type="number" step={step} min={min} max={max} value={draft} onChange={e => setDraft(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); }} />
    </label>
  );
}

Object.assign(window, { readTextFile, loadLazy, ImportReportDialog, Field, CommitInput, NumField });
