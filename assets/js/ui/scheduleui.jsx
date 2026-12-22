/**
 * Schedule state and the dialogs around it: the hook that holds the schedule with undo and redo,
 * "Auto-generate 4D" (generate, use the file's own schedule, or generate again with a
 * comparison), its summary, imports, and the calendar, trades, rates and zones editors.
 *
 * Changes apply at once: the schedule is stored in the project, its dates are always derived.
 * Undo covers the schedule only, not the 3D view, and starts afresh when another model opens.
 */

const UNDO_LIMIT = 100;

function useSchedule({ model, takeoff, project, setProject, toast }) {
  const schedule = (project.modules && project.modules.schedule) || null;
  const ref = useRef(null);
  ref.current = schedule;
  const history = useRef({ past: [], future: [] });
  const [, bump] = useState(0);
  const modelKey = model ? model.sourceKey : null;
  useEffect(() => { history.current = { past: [], future: [] }; bump(n => n + 1); }, [modelKey, project.id]);
  const store = useCallback((next) => {
    ref.current = next;
    setProject(p => { const modules = { ...p.modules }; if (next) modules.schedule = next; else delete modules.schedule; return { ...p, modules }; });
  }, [setProject]);
  const plan = useMemo(() => (schedule && takeoff ? computePlan(schedule, takeoff) : null), [schedule, takeoff]);
  const commit = useCallback((next) => {
    if (next === ref.current) return;
    const h = history.current;
    h.past.push(ref.current);
    if (h.past.length > UNDO_LIMIT) h.past.shift();
    h.future = [];
    store(next);
    bump(n => n + 1);
  }, [store]);
  const nameOf = useCallback((id) => { const a = ref.current && ref.current.activities.find(x => x.id === id); return a ? a.name : id; }, []);
  /** Run an edit: a function schedule → schedule, { schedule } or { error }. Returns true when it was applied. */
  const edit = useCallback((fn) => {
    if (!ref.current) return false;
    const r = fn(ref.current);
    if (!r) return false;
    if (r.error === 'loop') { toast({ kind: 'error', msg: 'This link would close a loop', sub: [...r.loop, r.loop[0]].map(nameOf).join(' → ').slice(0, 220) }); return false; }
    if (r.error) { toast({ kind: 'error', msg: r.error === 'unknown' ? `No activity “${r.text}”` : r.error, sub: 'Write predecessors as 12, 12FS+2d or 14SS, separated by commas.' }); return false; }
    commit(r.schedule || r);
    return r.id || true;
  }, [commit, toast, nameOf]);
  const undo = useCallback(() => { const h = history.current; if (!h.past.length) return; h.future.push(ref.current); store(h.past.pop()); bump(n => n + 1); }, [store]);
  const redo = useCallback(() => { const h = history.current; if (!h.future.length) return; h.past.push(ref.current); store(h.future.pop()); bump(n => n + 1); }, [store]);
  return { schedule, plan, edit, commit, undo, redo, canUndo: history.current.past.length > 0, canRedo: history.current.future.length > 0, nameOf };
}

/** The dated snapshots of cost indices and country outlines, fetched from this site once needed. */
const _dataCache = new Map();
function siteData(file) {
  if (!_dataCache.has(file)) _dataCache.set(file, fetch(`assets/data/${file}`).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }).catch(err => { _dataCache.delete(file); throw err; }));
  return _dataCache.get(file);
}

// ---------------------------------------------------------------------------
// Auto-generate 4D
// ---------------------------------------------------------------------------
const PLAN_STEPS = [['file', 'Looking for a schedule in the file'], ['quantities', 'Reading quantities'], ['activities', 'Grouping elements into activities'], ['links', 'Finding the construction order'], ['plan', 'Durations, critical path and crews']];
const pause = () => new Promise(r => setTimeout(r, 30));

/**
 * Dialog flow. Props: model, bytes (the IFC file), getTakeoff() → take-off or null while it is being
 * read, schedule (current or null), onDone(schedule, summary), onClose.
 */
function AutoPlanDialog({ model, bytes, getTakeoff, schedule, plan, onDone, onClose }) {
  const [phase, setPhase] = useState('run'); // run → choose → run → compare → done
  const [step, setStep] = useState('file');
  const [imported, setImported] = useState(null);
  const [mode, setMode] = useState('keep');
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const live = useRef(true);
  const edited = !!schedule && (schedule.source !== 'generated' || schedule.activities.some(a => Object.values(a.src).includes('user') || ['duration', 'notBefore', 'progress', 'actualStart', 'actualFinish'].some(f => a[f] && a[f].source === 'user')) || schedule.links.some(l => l.source === 'user' || l.reviewed) || schedule.removed.length > 0);

  const waitTakeoff = async () => { while (live.current && !getTakeoff()) await new Promise(r => setTimeout(r, 120)); return getTakeoff(); };
  const generate = async (how) => {
    try {
      const t0 = performance.now();
      setPhase('run');
      setStep('quantities'); await pause();
      const takeoff = await waitTakeoff();
      if (!live.current) return;
      setStep('activities'); await pause();
      if (!live.current) return;
      setStep('links'); await pause();
      if (!live.current) return;
      const next = how === 'file' ? scheduleFromImport(imported, model, { base: schedule ? { ...schedule, removed: [] } : null, start: localToday() })
        : how === 'keep' ? regenerateSchedule(model, schedule) : generateSchedule(model, { base: schedule ? { ...schedule, removed: [] } : null, start: localToday() });
      setStep('plan'); await pause();
      if (!live.current) return;
      const nextPlan = computePlan(next, takeoff);
      const r = { schedule: next, plan: nextPlan, ms: performance.now() - t0 };
      setResult(r);
      if (schedule && plan) { r.diff = diffSchedules(schedule, plan, next, nextPlan); setPhase('compare'); } else onDone(next, r);
    } catch (err) { console.error(err); setError(err.message || String(err)); }
  };
  useEffect(() => {
    live.current = true;
    (async () => {
      try {
        await pause();
        let found = null;
        if (bytes) { const text = stepText(bytes); if (hasIfcTasks(text)) found = matchSchedule(readIfcSchedule(text), model); }
        if (!live.current) return;
        setImported(found);
        if (found || schedule) setPhase('choose'); else generate('new');
      } catch (err) { console.error(err); setError(err.message || String(err)); }
    })();
    return () => { live.current = false; };
  }, []);

  if (error) return <Modal title="Auto-generate 4D" onClose={onClose}><p className="prov-warn"><Icons.Alert size={14} /> {error}</p><div className="modal-actions"><button type="button" className="btn btn-primary" onClick={onClose}>Close</button></div></Modal>;
  if (phase === 'choose') {
    const leaves = imported ? imported.tasks.filter(t => !t.summary) : [];
    return (
      <Modal title="Auto-generate 4D" subtitle={schedule ? 'This project already has a schedule' : 'The IFC file contains a schedule'} onClose={onClose}>
        <div className="choice-list">
          {imported && (
            <button type="button" className="choice" onClick={() => generate('file')}>
              <Icons.Report size={18} /><span><strong>Use the schedule in the file</strong><span className="muted">“{imported.name || 'Schedule'}”: {plural(leaves.length, 'activity', 'activities')}, {plural(imported.links.length, 'link')}, starting {String(imported.start || 'without a date').slice(0, 10)}. Its dates and links are read, not recalculated from quantities.{schedule ? ' Replaces the current schedule.' : ''}</span></span>
            </button>
          )}
          {schedule && (
            <button type="button" className="choice" onClick={() => { setMode('keep'); generate('keep'); }} autoFocus>
              <Icons.Refresh size={18} /><span><strong>Keep my edits and regenerate the rest</strong><span className="muted">Values, links and activities you entered or reviewed stay. You see the differences before anything changes.</span></span>
            </button>
          )}
          <button type="button" className="choice" onClick={() => { setMode('new'); generate('new'); }}>
            <Icons.Play size={18} /><span><strong>{schedule ? 'Replace everything' : 'Generate a new one'}</strong><span className="muted">Activities, links and durations from the model, with the current settings.{edited ? ' Your edits are lost; you can undo this.' : ''}</span></span>
          </button>
        </div>
      </Modal>
    );
  }
  if (phase === 'compare') {
    const d = result.diff;
    const none = !d.added.length && !d.removed.length && !d.changed.length && !d.linksAdded && !d.linksRemoved;
    const list = (title, items) => (items.length ? <><h3 className="report-h">{title} ({items.length})</h3><ul className="report-list">{items.slice(0, 40).map((x, i) => <li key={i}>{x}</li>)}{items.length > 40 && <li className="muted">and {items.length - 40} more</li>}</ul></> : null);
    return (
      <Modal title="What will change" subtitle={`Finish ${d.finish[0] || '—'} → ${d.finish[1] || '—'} · ${d.linksAdded} links added, ${d.linksRemoved} removed`} onClose={onClose}>
        {none ? <p>Nothing changes.</p> : <>{list('New activities', d.added)}{list('Removed activities', d.removed)}{list('Changed activities', d.changed.map(c => `${c.name}: ${c.what.join(', ')}`))}</>}
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className={`btn ${mode === 'new' && edited ? 'btn-danger' : 'btn-primary'}`} onClick={() => onDone(result.schedule, result)}>{mode === 'new' && edited ? 'Replace my edits' : 'Apply'}</button>
        </div>
      </Modal>
    );
  }
  const at = PLAN_STEPS.findIndex(s => s[0] === step);
  return (
    <Modal title="Auto-generate 4D" subtitle="Everything runs on this device" onClose={onClose}>
      <ol className="plan-steps">{PLAN_STEPS.map(([id, label], i) => <li key={id} data-state={i < at ? 'done' : i === at ? 'busy' : 'todo'}>{i < at ? <Icons.Check size={14} /> : i === at ? <span className="spinner sm" /> : <span className="dot-todo" />}{label}</li>)}</ol>
      <div className="modal-actions"><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
    </Modal>
  );
}

function CheckList({ items, onShow }) {
  if (!items.length) return <p className="muted">No assumptions or warnings.</p>;
  return (
    <ul className="check-list">
      {items.map((n, i) => (
        <li key={i} data-level={n.level}>
          {n.level === 'warn' ? <Icons.Alert size={14} /> : <Icons.Info size={14} />}
          <span>{n.text}</span>
          {onShow && n.ids && n.ids.length > 0 && <button type="button" className="link-btn" onClick={() => onShow(n.ids)}>Show</button>}
        </li>
      ))}
    </ul>
  );
}

function PlanSummaryDialog({ schedule, plan, ms, onClose, onReview, onPlay, onShow }) {
  const level = plan.level;
  const longest = plan.critical.map(id => schedule.activities.find(a => a.id === id)).filter(Boolean);
  return (
    <Modal title="Schedule ready" subtitle={schedule.name} onClose={onClose}>
      <div className="mini-kpis sum-kpis">
        <div><span className="v mono">{schedule.activities.length}</span><span className="k">activities</span></div>
        <div><span className="v mono">{schedule.links.filter(l => l.status !== 'rejected').length}</span><span className="k">links</span></div>
        <div><span className="v mono">{fmtNum(plan.total, 1)}</span><span className="k">working days</span></div>
        <div><span className="v mono">{plan.finish}</span><span className="k">finish</span></div>
      </div>
      {level && level.total > level.base + 1e-6 && <p>With enough crews the critical path is {fmtNum(level.base, 1)} days. The available crews make it {fmtNum(level.total, 1)} days{level.causes.length ? `, mostly because of ${tradeById(schedule.settings, level.causes[0].trade).label}` : ''}.</p>}
      <details><summary>{plural(longest.length, 'critical activity', 'critical activities')}</summary><p className="muted">{longest.map(a => a.name).join(' → ')}</p></details>
      <h3 className="report-h">Assumptions and warnings</h3>
      <CheckList items={[...plan.checks, ...schedule.notes]} onShow={onShow} />
      <p className="pane-note">A planning aid. It does not replace the judgement of a planner or a structural engineer.{ms ? ` Calculated in ${(ms / 1000).toFixed(1)} s.` : ''}</p>
      <div className="modal-actions">
        <button type="button" className="btn" onClick={onReview} disabled={!plan.review}>Review automatic links ({plan.review})</button>
        <button type="button" className="btn" onClick={onPlay}><Icons.Play size={14} /> Play 4D</button>
        <button type="button" className="btn btn-primary" onClick={onClose}>Open the Gantt chart</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Import from CSV, Project XML or BIM2SIM JSON
// ---------------------------------------------------------------------------
async function importScheduleFile(file, model, base) {
  const text = await readTextFile(file);
  if (/\.json$/i.test(file.name) || /^\s*\{/.test(text)) {
    const s = readScheduleJson(text, model);
    return { schedule: s.schedule, errors: [], warnings: s.warnings };
  }
  const raw = /^\s*</.test(text) ? readMspdi(text) : readCsvSchedule(text);
  if (!raw.tasks.length) return { schedule: null, errors: raw.errors && raw.errors.length ? raw.errors : ['The file has no activities.'], warnings: raw.warnings };
  const m = matchSchedule(raw, model);
  const warnings = [...m.warnings, ...m.unmatched.map(u => `Activity ${u.task}: element ${u.globalId} is not in this model.`)];
  if (m.withoutDates.length) warnings.push(`Without dates or duration: ${m.withoutDates.slice(0, 20).join(', ')}.`);
  return { schedule: scheduleFromImport(m, model, { base: base ? { ...base, removed: [] } : null, start: localToday() }), errors: raw.errors || [], warnings };
}

// ---------------------------------------------------------------------------
// Settings dialogs
// ---------------------------------------------------------------------------
function CalendarDialog({ schedule, edit, onClose }) {
  const c = schedule.calendar;
  const [draft, setDraft] = useState({ ...c, holidays: c.holidays.join('\n') });
  const set = (k, v) => setDraft(d => ({ ...d, [k]: v }));
  const holidays = draft.holidays.split(/[\s,;]+/).filter(Boolean);
  const wrong = holidays.filter(h => !cleanDate(h));
  const ok = draft.workingDays.length > 0 && cleanDate(draft.start) && !wrong.length && draft.hoursPerDay > 0;
  const save = () => {
    const next = { ...c, workingDays: [...draft.workingDays].sort(), hoursPerDay: Number(draft.hoursPerDay), dayStart: Number(draft.dayStart), holidays: [...new Set(holidays)].sort(), start: draft.start };
    if (next.start !== c.start) next.startSource = 'user';
    if (JSON.stringify([next.workingDays, next.hoursPerDay, next.dayStart, next.holidays]) !== JSON.stringify([c.workingDays, c.hoursPerDay, c.dayStart, c.holidays])) next.source = 'user';
    edit(s => ({ ...s, calendar: next }));
    onClose();
  };
  return (
    <Modal title="Working calendar" subtitle="Applies to the whole project" onClose={onClose}>
      <label className="form-row"><span className="form-k">Project start <Prov source={c.startSource} /></span><input type="date" className="text-input" value={draft.start} onChange={e => set('start', e.target.value)} /></label>
      <div className="form-row"><span className="form-k">Working days <Prov source={c.source} /></span>
        <span className="weekdays">{WEEKDAYS.map((w, i) => <label key={w} className="check-field"><input type="checkbox" checked={draft.workingDays.includes(i + 1)} onChange={e => set('workingDays', e.target.checked ? [...draft.workingDays, i + 1] : draft.workingDays.filter(x => x !== i + 1))} /> {w.slice(0, 3)}</label>)}</span>
      </div>
      <label className="form-row"><span className="form-k">Hours per day</span><input type="number" min="1" max="24" step="0.5" className="text-input" value={draft.hoursPerDay} onChange={e => set('hoursPerDay', e.target.value)} /></label>
      <label className="form-row"><span className="form-k">Work starts at, hour</span><input type="number" min="0" max="23" className="text-input" value={draft.dayStart} onChange={e => set('dayStart', e.target.value)} /></label>
      <label className="field-label" htmlFor="cal-holidays">Holidays and days off, one date per line (YYYY-MM-DD)</label>
      <textarea id="cal-holidays" className="text-input area" rows={6} value={draft.holidays} onChange={e => set('holidays', e.target.value)} placeholder={'2026-12-25\n2026-12-26'} />
      {wrong.length > 0 && <p className="prov-warn"><Icons.Alert size={13} /> Not a date: {wrong.join(', ')}</p>}
      <div className="modal-actions"><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" disabled={!ok} onClick={save}>Save calendar</button></div>
    </Modal>
  );
}

/** Trades: order, crews, colours, and the class table. Order and classes need a new generation. */
function TradesDialog({ schedule, model, edit, onClose, onRegenerate }) {
  const st = schedule.settings;
  const [changed, setChanged] = useState(false);
  const setTrade = (id, patch) => edit(s => ({ ...s, settings: { ...s.settings, trades: s.settings.trades.map(t => (t.id === id ? { ...t, ...patch, source: 'user' } : t)) } }));
  const move = (i, d) => { setChanged(true); edit(s => { const t = [...s.settings.trades]; [t[i], t[i + d]] = [t[i + d], t[i]]; return { ...s, settings: { ...s.settings, trades: t } }; }); };
  const classes = useMemo(() => [...new Set(model.elements.filter(isPhysicalElement).map(e => baseClass(e.ifcClass)))].sort(), [model]);
  const setClass = (cls, id) => { setChanged(true); edit(s => { const tradeOf = { ...s.settings.tradeOf }; if (!id) delete tradeOf[cls]; else tradeOf[cls] = id; return { ...s, settings: { ...s.settings, tradeOf } }; }); };
  return (
    <Modal title="Trades and crews" subtitle="Order of work, crews at the same time, and which class belongs to which trade" onClose={onClose}>
      <table className="dtbl compact plain">
        <thead><tr><th>Order</th><th>Trade</th><th>Crews</th><th>Colour</th></tr></thead>
        <tbody>{st.trades.map((t, i) => (
          <tr key={t.id}>
            <td><span className="order-btns"><IconButton icon={Icons.ChevronDown} label={`Move ${t.label} earlier`} size={13} className="sm flip" disabled={i === 0} onClick={() => move(i, -1)} /><IconButton icon={Icons.ChevronDown} label={`Move ${t.label} later`} size={13} className="sm" disabled={i === st.trades.length - 1} onClick={() => move(i, 1)} /></span></td>
            <td>{t.label}</td>
            <td><input className="text-input" type="number" min="1" max="50" aria-label={`Crews for ${t.label}`} value={t.crews} onChange={e => { const n = Math.round(Number(e.target.value)); if (n >= 1 && n <= 50) setTrade(t.id, { crews: n }); }} /></td>
            <td><input type="color" aria-label={`Colour of ${t.label}`} value={t.color} onChange={e => setTrade(t.id, { color: e.target.value })} /></td>
          </tr>))}</tbody>
      </table>
      <label className="check-field pad-y"><input type="checkbox" checked={st.level} onChange={e => edit(s => ({ ...s, settings: { ...s.settings, level: e.target.checked } }))} /> Limit parallel work to the crews above (levelling)</label>
      <label className="check-field"><input type="checkbox" checked={st.crane !== false} onChange={e => { setChanged(true); edit(s => ({ ...s, settings: { ...s.settings, crane: e.target.checked } })); }} /> Add activities for erecting and removing a tower crane</label>
      <h3 className="report-h">Class to trade</h3>
      <table className="dtbl compact plain">
        <thead><tr><th>IFC class</th><th>Trade</th><th>Set by</th></tr></thead>
        <tbody>{classes.map(c => (
          <tr key={c}><td className="mono">{c}</td>
            <td><select className="text-input" aria-label={`Trade of ${c}`} value={st.tradeOf[c] || ''} onChange={e => setClass(c, e.target.value)}><option value="">Automatic: {DEFAULT_TRADE_OF[c] ? tradeById(st, DEFAULT_TRADE_OF[c]).label : 'unassigned'}{c === 'IfcWall' ? ' or by its properties' : ''}</option>{st.trades.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}</select></td>
            <td><Prov source={st.tradeOf[c] ? 'user' : 'auto-default'} /></td></tr>))}</tbody>
      </table>
      <div className="modal-actions">{changed && <button type="button" className="btn" onClick={() => { onClose(); onRegenerate(); }}><Icons.Refresh size={14} /> Regenerate with these settings</button>}<button type="button" className="btn btn-primary" onClick={onClose}>Done</button></div>
    </Modal>
  );
}

function RatesDialog({ schedule, edit, onClose }) {
  const st = schedule.settings;
  const classes = [...new Set(schedule.activities.map(a => a.ifcClass).filter(Boolean))].sort();
  const set = (cls, patch) => edit(s => { const cur = rateFor(s.settings, cls) || { measure: 'count', value: 1 }; const { source, ...rest } = { ...cur, ...patch }; return { ...s, settings: { ...s.settings, rates: { ...s.settings.rates, [cls]: { note: null, ...rest, ...('note' in patch ? {} : { note: rest.note === RATE_NOTE ? null : rest.note }) } } } }; });
  const reset = (cls) => edit(s => { const rates = { ...s.settings.rates }; delete rates[cls]; return { ...s, settings: { ...s.settings, rates } }; });
  return (
    <Modal title="Production rates" subtitle="Output of one crew in one working day" onClose={onClose} wide>
      <p className="pane-note"><Icons.Alert size={13} /> The rates marked “Example default” are invented orders of magnitude. Replace them with your own records before you rely on a date.</p>
      <table className="dtbl compact plain">
        <thead><tr><th>IFC class</th><th>Rate per crew and day</th><th>Measure</th><th>Reference</th><th>Source</th><th /></tr></thead>
        <tbody>{classes.map(c => {
          const r = rateFor(st, c);
          return (
            <tr key={c}><td className="mono">{c}</td>
              <td><CommitInput label={`Rate for ${c}`} value={r ? r.value : ''} number min={0.001} onCommit={v => (v == null ? reset(c) : set(c, { value: v }))} /></td>
              <td><select className="text-input" aria-label={`Measure of the rate for ${c}`} value={r ? r.measure : 'count'} onChange={e => set(c, { measure: e.target.value })}>{Object.values(MEASURES).map(m => <option key={m.id} value={m.id}>{m.unit} ({m.label.toLowerCase()})</option>)}</select></td>
              <td><CommitInput label={`Reference for ${c}`} value={r && r.source === 'user' ? r.note || '' : ''} placeholder={r && r.source !== 'user' ? RATE_NOTE : 'Where it comes from'} onCommit={v => set(c, { note: v })} /></td>
              <td><Prov source={r ? r.source : 'auto-default'} detail={r ? null : 'No rate: the default duration applies.'} /></td>
              <td>{r && r.source === 'user' && <button type="button" className="link-btn" onClick={() => reset(c)}>Reset</button>}</td></tr>
          );
        })}</tbody>
      </table>
      <Field label="Default duration without a rate" unit="days" kind="number" min={0.5} value={st.defaultDuration} onCommit={v => v && edit(s => ({ ...s, settings: { ...s.settings, defaultDuration: v } }))} />
      <div className="modal-actions"><button type="button" className="btn btn-primary" onClick={onClose}>Done</button></div>
    </Modal>
  );
}

/** Plan zones: rectangles that split the activities of a storey. From IfcZone or from selected elements. */
function ZonesDialog({ schedule, model, bytes, selectedIds, edit, onClose, onRegenerate, toast }) {
  const zones = schedule.settings.zones;
  const [name, setName] = useState(`Zone ${zones.length + 1}`);
  const [changed, setChanged] = useState(false);
  const store = (f) => { setChanged(true); edit(s => ({ ...s, settings: { ...s.settings, zones: f(s.settings.zones) } })); };
  const boxes = [...selectedIds].map(id => model.byId.get(id)).filter(e => e && e.bbox).map(e => e.bbox);
  const add = () => { store(z => [...z, { id: `zone-${Date.now().toString(36)}`, name: name.trim() || 'Zone', source: 'user', min: [Math.min(...boxes.map(b => b.min[0])), Math.min(...boxes.map(b => b.min[2]))], max: [Math.max(...boxes.map(b => b.max[0])), Math.max(...boxes.map(b => b.max[2]))] }]); setName(`Zone ${zones.length + 2}`); };
  const read = () => { const found = zonesFromIfc(model, bytes ? stepText(bytes) : ''); if (!found.length) { toast({ kind: 'info', msg: 'The file has no IfcZone with spaces' }); return; } store(z => [...z.filter(x => x.source !== 'ifc-file'), ...found]); };
  return (
    <Modal title="Zones" subtitle="Split each storey into parts that are built one after another or in parallel" onClose={onClose}>
      {zones.length ? <table className="dtbl compact plain"><thead><tr><th>Zone</th><th>Size in plan</th><th>Source</th><th /></tr></thead><tbody>{zones.map(z => <tr key={z.id}><td>{z.name}</td><td className="mono">{(z.max[0] - z.min[0]).toFixed(1)} × {(z.max[1] - z.min[1]).toFixed(1)} m</td><td><Prov source={z.source} /></td><td><button type="button" className="link-btn" onClick={() => store(l => l.filter(x => x.id !== z.id))}>Remove</button></td></tr>)}</tbody></table> : <p className="muted">No zones: every storey is one part.</p>}
      <p className="pane-note">Select elements in the 3D view, then add a zone around them. An element belongs to the first zone that contains its centre in plan.</p>
      <div className="btn-row">
        <input className="text-input" style={{ width: 160 }} aria-label="Zone name" value={name} onChange={e => setName(e.target.value)} />
        <button type="button" className="btn" disabled={!boxes.length} onClick={add}>Add from selection ({boxes.length})</button>
        <button type="button" className="btn" onClick={read}>Read from IfcZone</button>
      </div>
      <div className="modal-actions">{changed && <button type="button" className="btn" onClick={() => { onClose(); onRegenerate(); }}><Icons.Refresh size={14} /> Regenerate with these zones</button>}<button type="button" className="btn btn-primary" onClick={onClose}>Done</button></div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Activity editor (right panel of Activities, Gantt and 4D Simulation)
// ---------------------------------------------------------------------------
function ValueRow({ label, source, detail, children, onReset }) {
  return <div className="val-row"><span className="val-k">{label}</span><span className="val-c">{children}</span><span className="val-s">{source && <Prov source={source} detail={detail} />}{onReset && <button type="button" className="link-btn" title="Back to the automatic value" onClick={onReset}>Reset</button>}</span></div>;
}

function ActivityEditor({ sched, selected, setSelected, viewerState, dispatch, model, idsOf, onZoomTo, costs, onOpenCost, onReview }) {
  const { schedule, plan, edit } = sched;
  const act = selected.length ? schedule.activities.find(a => a.id === selected[selected.length - 1]) : null;
  if (!act || !plan) {
    return (
      <aside className="side right-side" aria-label="Activity">
        <EmptyState icon={Icons.Activities} title="Select an activity">Pick a bar, a row or an element in the 3D view. Every value shows where it comes from.</EmptyState>
        <div className="side-scroll pad"><CheckList items={[...plan ? plan.checks : [], ...schedule.notes]} onShow={ids => setSelected(ids)} /></div>
      </aside>
    );
  }
  const set = (field, value) => edit(s => setActivityField(s, act.id, field, value));
  const r = plan.rows.get(act.id);
  const picked = [...viewerState.selectedIds].map(id => model.byId.get(id)).filter(Boolean).map(componentIdOf).filter(Boolean);
  const mine = new Set(act.elements);
  const inside = picked.filter(g => mine.has(g)), outside = picked.filter(g => !mine.has(g));
  const byId = new Map(schedule.activities.map(a => [a.id, a]));
  const links = schedule.links.filter(l => l.status !== 'rejected' && (l.from === act.id || l.to === act.id));
  const cost = costs && costs.byId.get(act.id);
  const from3d = (gids) => { const ids = idsOf(gids); dispatch({ type: 'select', ids }); if (ids.length) onZoomTo(ids); };
  const trades = [...schedule.settings.trades, SITE_TRADE, UNASSIGNED];
  return (
    <aside className="side right-side" aria-label="Activity">
      <header className="insp-header">
        <div className="insp-class"><span className="mono">{act.code}</span>{r.critical && <span className="crit-chip">Critical</span>}{selected.length > 1 && <span className="insp-multi">{selected.length} selected</span>}</div>
        <h2 className="insp-name">{act.name}</h2>
        <div className="insp-actions">
          <button type="button" className="btn btn-sm" disabled={!act.elements.length} onClick={() => from3d(act.elements)}><Icons.Cube size={14} /> View in 3D</button>
          {selected.length > 1 && <button type="button" className="btn btn-sm" onClick={() => { if (edit(s => mergeActivities(s, selected))) setSelected([selected[0]]); }}><Icons.Layers size={14} /> Merge {selected.length}</button>}
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => { edit(s => removeActivities(s, selected)); setSelected([]); }}><Icons.Trash size={14} /> Delete</button>
        </div>
      </header>
      <div className="side-scroll">
        <Section title="Schedule" open onToggle={() => {}}>
          <ValueRow label="Name" source={act.src.name}><CommitInput label="Name" value={act.name} onCommit={v => v && set('name', v)} /></ValueRow>
          <ValueRow label="Trade" source={act.src.trade} detail={act.tradeBy ? `From ${act.tradeBy}.` : null}><select className="text-input" aria-label="Trade" value={act.trade} onChange={e => set('trade', e.target.value)}>{trades.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}</select></ValueRow>
          <ValueRow label="Days" source={r.duration.source} detail={r.duration.detail} onReset={act.duration && act.duration.source === 'user' ? () => set('duration', null) : null}><CommitInput label="Duration in working days" value={r.days} number min={0} onCommit={v => set('duration', v)} disabled={act.milestone} /></ValueRow>
          <p className="val-note">{r.duration.detail}{r.duration.warn ? <span className="prov-warn"><Icons.Alert size={12} /> {r.duration.warn}</span> : null}</p>
          <ValueRow label="Start"><span className="mono">{r.start || '—'}</span></ValueRow>
          <ValueRow label="Finish"><span className="mono">{r.finish || '—'}</span></ValueRow>
          {r.drivenBy && byId.has(r.drivenBy.from) && <p className="val-note">Start set by <button type="button" className="link-btn" onClick={() => setSelected([r.drivenBy.from])}>{byId.get(r.drivenBy.from).name}</button> ({RULE_BY_ID[r.drivenBy.rule] ? RULE_BY_ID[r.drivenBy.rule].label.toLowerCase() : 'the same crew'}).</p>}
          <ValueRow label="Not before" source={act.notBefore && act.notBefore.source} onReset={act.notBefore ? () => set('notBefore', null) : null}><input type="date" className="text-input" aria-label="Not before" value={act.notBefore ? act.notBefore.value : ''} onChange={e => set('notBefore', e.target.value || null)} /></ValueRow>
          {r.heldBack && <p className="val-note prov-warn"><Icons.Info size={12} /> Links or crews hold it back to {r.start}.</p>}
          <ValueRow label="Float"><span className="mono">{r.slack == null ? '—' : `${fmtNum(r.slack, 1)} days`}</span></ValueRow>
          <ValueRow label="Crews"><CommitInput label="Crews" value={act.crews} number min={1} integer onCommit={v => v && set('crews', v)} /></ValueRow>
          <label className="check-field"><input type="checkbox" checked={act.milestone} onChange={e => set('milestone', e.target.checked)} /> Milestone</label>
        </Section>
        <Section title={`Links (${links.length})`} open onToggle={() => {}}>
          <ValueRow label="Predecessors"><CommitInput label="Predecessors" value={predecessorText(schedule, act.id)} placeholder="12FS+2d, 14SS" onCommit={v => edit(s => setPredecessors(s, act.id, v || ''))} /></ValueRow>
          <ul className="link-list">{links.map(l => { const other = byId.get(l.from === act.id ? l.to : l.from); return <li key={l.id}><button type="button" className="link-btn" onClick={() => setSelected([other.id])}>{l.from === act.id ? 'Before' : 'After'} {other.name}</button> <span className="mono muted">{l.type}{l.lag ? ` ${l.lag > 0 ? '+' : ''}${l.lag}d` : ''}</span> <span className="muted" title={RULE_BY_ID[l.rule].from}>{RULE_BY_ID[l.rule].label}</span><IconButton icon={Icons.X} label="Remove link" size={12} className="sm" onClick={() => edit(s => removeLink(s, l.id))} /></li>; })}</ul>
          {onReview && plan.review > 0 && <button type="button" className="link-btn" onClick={onReview}>Review automatic links ({plan.review})</button>}
        </Section>
        <Section title="Progress" open onToggle={() => {}}>
          <ValueRow label="Actual start" source={act.actualStart && act.actualStart.source}><input type="date" className="text-input" aria-label="Actual start" value={act.actualStart ? act.actualStart.value : ''} onChange={e => set('actualStart', e.target.value || null)} /></ValueRow>
          <ValueRow label="Actual finish" source={act.actualFinish && act.actualFinish.source}><input type="date" className="text-input" aria-label="Actual finish" value={act.actualFinish ? act.actualFinish.value : ''} onChange={e => set('actualFinish', e.target.value || null)} /></ValueRow>
          <ValueRow label="Done, %" source={act.progress && act.progress.source}><CommitInput label="Progress in percent" value={act.progress ? act.progress.value : ''} number min={0} max={100} onCommit={v => set('progress', v)} /></ValueRow>
        </Section>
        <Section title={`Elements (${act.elements.length})`} open onToggle={() => {}}>
          {r.quantity && <ValueRow label="Quantity" source={r.quantity.source}><span className="mono">{fmtNum(r.quantity.value, 2)} {r.quantity.unit}</span></ValueRow>}
          <p className="pane-note">{picked.length ? `${plural(picked.length, 'element')} selected in 3D: ${inside.length} in this activity.` : 'Select elements in the 3D view to add, remove or split them off.'}</p>
          <div className="btn-row">
            <button type="button" className="btn btn-sm" disabled={!outside.length} onClick={() => edit(s => assignElements(s, act.id, outside))}>Add {outside.length || ''}</button>
            <button type="button" className="btn btn-sm" disabled={!inside.length} onClick={() => edit(s => unassignElements(s, act.id, inside))}>Remove {inside.length || ''}</button>
            <button type="button" className="btn btn-sm" disabled={!inside.length || inside.length === act.elements.length} onClick={() => { const id = edit(s => splitActivity(s, act.id, inside)); if (id && id !== true) setSelected([id]); }}>Split off {inside.length || ''}</button>
          </div>
          <ul className="gid-list">{act.elements.slice(0, 60).map(g => <li key={g}><button type="button" className="mono" onClick={() => from3d([g])}>{g}</button></li>)}{act.elements.length > 60 && <li className="muted">and {act.elements.length - 60} more</li>}</ul>
        </Section>
        <Section title="Cost" open onToggle={() => {}}>
          {cost && cost.value != null ? <CostBreakdown cost={cost} currency={costs.currency} /> : <p className="pane-note">{cost && cost.missing.length ? cost.missing.join('. ') : 'No cost yet.'}</p>}
          <button type="button" className="btn btn-sm" onClick={onOpenCost}>Cost settings…</button>
        </Section>
      </div>
    </aside>
  );
}

Object.assign(window, { useSchedule, siteData, AutoPlanDialog, PlanSummaryDialog, CheckList, importScheduleFile, CalendarDialog, TradesDialog, RatesDialog, ZonesDialog, ActivityEditor, ValueRow });
