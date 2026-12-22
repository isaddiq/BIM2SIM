/**
 * The Activities and Sequencing modules: how elements are grouped into activities, which rules
 * link them, and the review of every automatic link.
 *
 * Automatic links count in the schedule until you reject them; the counter shows how many nobody
 * has looked at yet. A confirmed link means that a person agreed, not that the site allows it.
 */

/** Shown by every schedule module until there is a schedule. */
function NoSchedule({ onAuto, onImport, ready }) {
  return (
    <div className="viewer-empty no-schedule">
      <EmptyState icon={Icons.Gantt} title="No schedule yet" action={<div className="empty-actions"><button type="button" className="btn btn-primary" onClick={onAuto}><Icons.Play size={15} /> Auto-generate 4D</button><button type="button" className="btn" onClick={onImport}><Icons.Upload size={15} /> Import a schedule</button></div>}>
        Generate activities, links and dates from the model, or import CSV, Microsoft Project XML or a BIM2SIM schedule.{ready ? '' : ' Quantities are still being read.'}
      </EmptyState>
    </div>
  );
}

function ActivitiesSidebar({ sched, model, takeoff, costs, onTrades, onRates, onCalendar, onZones, onCost, onAuto, onImport, filter, setFilter }) {
  const { schedule, plan } = sched;
  const st = schedule.settings;
  const byTrade = [...st.trades, SITE_TRADE, UNASSIGNED].map(t => { const a = schedule.activities.filter(x => x.trade === t.id); return { t, n: a.length, days: a.reduce((d, x) => d + plan.rows.get(x.id).days, 0) }; }).filter(x => x.n);
  const max = Math.max(1, ...byTrade.map(x => x.days));
  const own = Object.keys(st.rates).length;
  const row = (label, value, button, onClick, src) => <li><span className="set-k">{label}</span><span className="set-v">{value} {src && <Prov source={src} />}</span><button type="button" className="link-btn" onClick={onClick}>{button}</button></li>;
  return (
    <aside className="side left-side mod-side" aria-label="Activity settings">
      <div className="side-scroll">
        <section className="mod-section">
          <h3 className="mod-h">{schedule.name}</h3>
          <div className="mini-kpis">
            <div><span className="v mono">{schedule.activities.length}</span><span className="k">activities</span></div>
            <div><span className="v mono">{fmtNum(plan.total, 1)}</span><span className="k">working days</span></div>
            <div><span className="v mono">{plan.critical.length}</span><span className="k">critical</span></div>
            <div><span className="v mono">{plan.finish}</span><span className="k">finish</span></div>
          </div>
          <div className="btn-row"><button type="button" className="btn btn-sm" onClick={onAuto}><Icons.Refresh size={14} /> Regenerate</button><button type="button" className="btn btn-sm" onClick={onImport}><Icons.Upload size={14} /> Import</button></div>
        </section>
        <section className="mod-section">
          <HeadTip title="Work by trade" tip="Sum of the durations of each trade in working days. Click a trade to filter the table." />
          <ul className="catbars">{byTrade.map(({ t, n, days }) => (
            <li key={t.id}><button type="button" aria-pressed={filter.trade === t.id} onClick={() => setFilter(f => ({ ...f, trade: f.trade === t.id ? null : t.id }))} title={`${t.label}: ${plural(n, 'activity', 'activities')}, ${fmtNum(days, 1)} days`}>
              <span className="swatch" style={{ background: t.color }} /><span className="cb-label">{t.label}</span><span className="cb-track"><span className="cb-bar" style={{ width: `${(days / max) * 100}%` }} /></span><span className="cb-value mono">{fmtNum(days, 1)}</span>
            </button></li>))}</ul>
        </section>
        <section className="mod-section">
          <h3 className="mod-h">Settings</h3>
          <ul className="set-list">
            {row('Start and calendar', `${schedule.calendar.start}, ${schedule.calendar.workingDays.length} days a week`, 'Edit', onCalendar, schedule.calendar.startSource)}
            {row('Trades and crews', `${st.trades.reduce((n, t) => n + t.crews, 0)} crews${st.level ? '' : ', no levelling'}`, 'Edit', onTrades, st.trades.some(t => t.source === 'user') ? 'user' : 'auto-default')}
            {row('Production rates', own ? `${own} of your own` : 'examples only', 'Edit', onRates, own ? 'user' : 'auto-default')}
            {row('Zones', st.zones.length ? plural(st.zones.length, 'zone') : 'none', 'Edit', onZones)}
            {row('Cost', costs ? formatMoney(costs.total, costs.currency) : 'no rates', 'Edit', onCost)}
          </ul>
        </section>
        <section className="mod-section">
          <h3 className="mod-h">Assumptions and warnings</h3>
          <CheckList items={[...plan.checks, ...schedule.notes]} onShow={ids => setFilter({ ids })} />
        </section>
      </div>
    </aside>
  );
}

function ActivitiesPanel({ sched, costs, selected, onSelect, filter, setFilter, collapsed, onToggleCollapsed, onExport }) {
  const { schedule, plan, edit, undo, redo, canUndo, canRedo } = sched;
  const [sort, onSort] = useSort({ key: null, dir: 1 });
  const storey = useMemo(() => new Map(schedule.storeys.map(s => [s.id, s.name])), [schedule.storeys]);
  const columns = [
    { key: 'code', label: 'No.', width: 48, render: a => <span className="mono muted">{a.code}</span>, sort: a => a.code },
    { key: 'name', label: 'Activity', width: 'minmax(170px, 2fr)', render: a => <span title={a.name}>{plan.rows.get(a.id).critical && <span className="crit-dot" title="On the critical path" />}{a.name}</span>, sort: a => a.name },
    { key: 'trade', label: 'Trade', width: 110, render: a => <span title={a.tradeBy ? `From ${a.tradeBy}` : ''}><span className="swatch" style={{ background: tradeById(schedule.settings, a.trade).color }} /> {tradeById(schedule.settings, a.trade).label}</span>, sort: a => tradeById(schedule.settings, a.trade).label },
    { key: 'storey', label: 'Storey', width: 90, render: a => storey.get(a.storeyId) || <span className="muted">—</span>, sort: a => storey.get(a.storeyId) },
    { key: 'n', label: 'Elements', width: 72, align: 'end', render: a => a.elements.length, sort: a => a.elements.length },
    { key: 'qty', label: 'Quantity', width: 90, align: 'end', render: a => { const q = plan.rows.get(a.id).quantity; return q ? <span title={PROVENANCE_LABEL[q.source]}>{fmtNum(q.value, 1)} {q.unit}</span> : <span className="muted">—</span>; }, sort: a => { const q = plan.rows.get(a.id).quantity; return q ? q.value : null; } },
    { key: 'days', label: 'Days', width: 56, align: 'end', render: a => fmtNum(plan.rows.get(a.id).days, 2), sort: a => plan.rows.get(a.id).days },
    { key: 'src', label: 'Duration from', width: 112, render: a => <Prov source={plan.rows.get(a.id).duration.source} detail={plan.rows.get(a.id).duration.detail} />, sort: a => plan.rows.get(a.id).duration.source },
    { key: 'start', label: 'Start', width: 88, render: a => <span className="mono">{plan.rows.get(a.id).start}</span>, sort: a => plan.rows.get(a.id).es },
    ...(costs ? [{ key: 'cost', label: 'Cost', width: 96, align: 'end', render: a => { const c = costs.byId.get(a.id); return c && c.value != null ? formatMoney(c.value, costs.currency) : <span className="muted">—</span>; }, sort: a => { const c = costs.byId.get(a.id); return c ? c.value : null; } }] : []),
  ];
  const text = (filter.text || '').toLowerCase();
  const rows = useMemo(() => sortRows(schedule.activities.filter(a => (!filter.trade || a.trade === filter.trade) && (!filter.ids || filter.ids.includes(a.id)) && (!text || `${a.code} ${a.name} ${a.ifcClass || ''}`.toLowerCase().includes(text) || a.elements.some(g => g.toLowerCase() === text))), columns, sort), [schedule, plan, filter, sort, costs]);
  return (
    <section className="bottom-panel inv-panel" aria-label="Activities" data-collapsed={collapsed}>
      <div className="bp-head"><div className="inv-tools">
        <strong className="inv-title"><Icons.Activities size={14} /> Activities</strong>
        <span className="btn-pair"><IconButton icon={Icons.Reset} label="Undo" shortcut="Ctrl+Z" size={15} disabled={!canUndo} onClick={undo} /><IconButton icon={Icons.Reset} label="Redo" shortcut="Ctrl+Y" size={15} className="mirror" disabled={!canRedo} onClick={redo} /></span>
        <div className="field-search inv-search"><Icons.Search size={14} /><input aria-label="Search the activities" placeholder="Search name, class, GlobalId" value={filter.text || ''} onChange={e => setFilter(f => ({ ...f, text: e.target.value }))} /></div>
        {(filter.trade || filter.ids) && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFilter(f => ({ text: f.text }))}><Icons.X size={13} /> Clear filter</button>}
        <span className="muted inv-count">{plural(rows.length, 'activity', 'activities')}</span>
        <span className="bp-spacer" />
        <button type="button" className="btn btn-ghost btn-sm" disabled={selected.length < 2} onClick={() => { if (edit(s => mergeActivities(s, selected))) onSelect([selected[0]], {}); }}>Merge {selected.length > 1 ? selected.length : ''}</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { const id = edit(s => addActivity(s)); if (id && id !== true) onSelect([id], {}); }}><Icons.Plus size={14} /> Add</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onExport}><Icons.Download size={14} /> Export</button>
        <IconButton icon={Icons.ChevronDown} label={collapsed ? 'Expand panel' : 'Collapse panel'} size={15} onClick={onToggleCollapsed} style={{ transform: collapsed ? 'rotate(180deg)' : '' }} />
      </div></div>
      {!collapsed && <div className="bp-body dt-host"><DataTable columns={columns} rows={rows} rowKey={a => a.id} activeKey={selected[selected.length - 1]} sortState={sort} onSort={onSort} onRowClick={(a, e) => onSelect([a.id], e)} rowClass={a => (selected.includes(a.id) ? 'is-sel' : '')} empty="No activity matches the filter." /></div>}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Sequencing
// ---------------------------------------------------------------------------
function SequencingSidebar({ sched, filter, setFilter, onRegenerate }) {
  const { schedule, plan, edit } = sched;
  const [changed, setChanged] = useState(false);
  const count = (f) => schedule.links.filter(f).length;
  const setRule = (id, patch) => { setChanged(true); edit(s => ({ ...s, settings: { ...s.settings, rules: { ...s.settings.rules, [id]: { ...s.settings.rules[id], ...patch } } } })); };
  const state = (id, label) => <button type="button" key={id} aria-pressed={filter.status === id} onClick={() => setFilter(f => ({ ...f, status: f.status === id ? null : id }))}>{label} <span className="mono">{count(l => l.status === id)}</span></button>;
  return (
    <aside className="side left-side mod-side" aria-label="Sequencing rules">
      <div className="side-scroll">
        <section className="mod-section">
          <HeadTip title="Review" tip="Automatic links count in the schedule until you reject them. Confirm the ones you agree with, so that you and others can see what was checked." />
          <div className="seg seg-fill" role="group" aria-label="Link status">{state('auto', 'Auto')}{state('confirmed', 'Confirmed')}{state('rejected', 'Rejected')}</div>
          <p className="mod-note">{plan.review ? `${plural(plan.review, 'automatic link')} not reviewed yet.` : 'Every automatic link has been reviewed.'}</p>
        </section>
        <section className="mod-section">
          <HeadTip title="Rules" tip="Each rule proposes links between elements; they are lifted to activities. When a loop appears, the weakest automatic link in it is dropped and reported." />
          {SEQUENCE_RULES.map(r => {
            const v = schedule.settings.rules[r.id];
            const n = count(l => l.rule === r.id && l.status !== 'rejected');
            if (!v && !n) return null;
            return (
              <div key={r.id} className="rule-card" data-off={v ? !v.on : false}>
                <label className="check-field">{v && <input type="checkbox" checked={v.on} onChange={e => setRule(r.id, { on: e.target.checked })} />}<strong>{r.label}</strong><button type="button" className="link-btn" aria-pressed={filter.rule === r.id} onClick={e => { e.preventDefault(); setFilter(f => ({ ...f, rule: f.rule === r.id ? null : r.id })); }}>{plural(n, 'link')}</button></label>
                <p className="mod-note">{r.from}</p>
                {v && v.on && r.params.map(p => <NumField key={p.id} label={p.label} value={v[p.id]} step={p.step} min={p.min} max={p.max} onChange={x => { if (x !== v[p.id]) setRule(r.id, { [p.id]: x }); }} />)}
              </div>
            );
          })}
          <button type="button" className={`btn btn-sm ${changed ? 'btn-primary' : ''}`} onClick={() => { setChanged(false); onRegenerate(); }}><Icons.Refresh size={14} /> Regenerate with these rules</button>
        </section>
        <section className="mod-section">
          <h3 className="mod-h">Critical path</h3>
          <p className="mod-note">{plural(plan.critical.length, 'activity', 'activities')} without float decide the finish on {plan.finish}.</p>
          <ol className="crit-list">{[...plan.critical].map(id => [id, plan.rows.get(id)]).sort((a, b) => a[1].es - b[1].es).map(([id, r]) => <li key={id}><button type="button" className="link-btn" onClick={() => setFilter({ act: id })}>{sched.nameOf(id)}</button> <span className="mono muted">{r.start}</span></li>)}</ol>
        </section>
      </div>
    </aside>
  );
}

function LinksPanel({ sched, active, setActive, filter, setFilter, collapsed, onToggleCollapsed, toast, dispatch, idsOf, onZoomTo }) {
  const { schedule, plan, edit, undo, redo, canUndo, canRedo } = sched;
  const [picked, setPicked] = useState(() => new Set());
  const [sort, onSort] = useSort({ key: null, dir: 1 });
  const nameOf = useMemo(() => new Map(schedule.activities.map(a => [a.id, a.name])), [schedule.activities]);
  const columns = [
    { key: 'pick', label: '', width: 34, render: l => <input type="checkbox" aria-label={`Select ${nameOf.get(l.from)} to ${nameOf.get(l.to)}`} checked={picked.has(l.id)} onClick={e => e.stopPropagation()} onChange={() => setPicked(p => { const n = new Set(p); n.has(l.id) ? n.delete(l.id) : n.add(l.id); return n; })} /> },
    { key: 'from', label: 'Before', width: 'minmax(150px, 1.4fr)', render: l => <span title={nameOf.get(l.from)}>{nameOf.get(l.from)}</span>, sort: l => nameOf.get(l.from) },
    { key: 'to', label: 'After', width: 'minmax(150px, 1.4fr)', render: l => <span title={nameOf.get(l.to)}>{nameOf.get(l.to)}</span>, sort: l => nameOf.get(l.to) },
    { key: 'type', label: 'Link', width: 74, render: l => <span className="mono">{l.type}{l.lag ? ` ${l.lag > 0 ? '+' : ''}${l.lag}d` : ''}</span>, sort: l => l.type },
    { key: 'rule', label: 'Rule', width: 'minmax(120px, 1fr)', render: l => <span title={RULE_BY_ID[l.rule].from}>{RULE_BY_ID[l.rule].label}</span>, sort: l => RULE_BY_ID[l.rule].label },
    { key: 'n', label: 'Element pairs', width: 96, align: 'end', render: l => l.count || '—', sort: l => l.count },
    { key: 'status', label: 'Status', width: 94, render: l => <StatusChip status={l.status} />, sort: l => l.status },
  ];
  const rows = useMemo(() => sortRows(schedule.links.filter(l => (!filter.status || l.status === filter.status) && (!filter.rule || l.rule === filter.rule) && (!filter.act || l.from === filter.act || l.to === filter.act) && (!filter.text || `${nameOf.get(l.from)} ${nameOf.get(l.to)}`.toLowerCase().includes(filter.text.toLowerCase()))), columns, sort), [schedule, filter, sort]);
  const chosen = rows.filter(l => picked.has(l.id)).map(l => l.id);
  const bulk = (status) => { edit(s => { const r = setLinksStatus(s, chosen, status); if (r.refused.length) toast({ kind: 'warn', msg: `${plural(r.refused.length, 'link')} not confirmed`, sub: 'They would close a loop.' }); return r; }); setPicked(new Set()); };
  const filtered = filter.status || filter.rule || filter.act;
  return (
    <section className="bottom-panel inv-panel" aria-label="Links" data-collapsed={collapsed}>
      <div className="bp-head"><div className="inv-tools">
        <strong className="inv-title"><Icons.Sequence size={14} /> Links</strong>
        <span className="btn-pair"><IconButton icon={Icons.Reset} label="Undo" shortcut="Ctrl+Z" size={15} disabled={!canUndo} onClick={undo} /><IconButton icon={Icons.Reset} label="Redo" shortcut="Ctrl+Y" size={15} className="mirror" disabled={!canRedo} onClick={redo} /></span>
        <div className="field-search inv-search"><Icons.Search size={14} /><input aria-label="Search the links" placeholder="Search activity" value={filter.text || ''} onChange={e => setFilter(f => ({ ...f, text: e.target.value }))} /></div>
        {filtered && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFilter(f => ({ text: f.text }))}><Icons.X size={13} /> Clear filter</button>}
        <label className="check-field"><input type="checkbox" checked={rows.length > 0 && chosen.length === rows.length} onChange={e => setPicked(new Set(e.target.checked ? rows.map(l => l.id) : []))} /> All {rows.length}</label>
        <span className="bp-spacer" />
        <button type="button" className="btn btn-sm" disabled={!chosen.length} onClick={() => bulk('confirmed')}><Icons.Check size={14} /> Confirm {chosen.length || ''}</button>
        <button type="button" className="btn btn-sm" disabled={!chosen.length} onClick={() => bulk('rejected')}><Icons.Ban size={14} /> Reject {chosen.length || ''}</button>
        <IconButton icon={Icons.ChevronDown} label={collapsed ? 'Expand panel' : 'Collapse panel'} size={15} onClick={onToggleCollapsed} style={{ transform: collapsed ? 'rotate(180deg)' : '' }} />
      </div></div>
      {!collapsed && <div className="bp-body dt-host"><DataTable columns={columns} rows={rows} rowKey={l => l.id} activeKey={active} sortState={sort} onSort={onSort} rowClass={l => (l.id === active ? 'is-sel' : '')} empty="No link matches the filter."
        onRowClick={l => { setActive(l.id); const by = new Map(schedule.activities.map(a => [a.id, a])); const ids = idsOf(l.pairs.length ? l.pairs.flat() : [...by.get(l.from).elements, ...by.get(l.to).elements]); dispatch({ type: 'select', ids }); if (ids.length) onZoomTo(ids); }} /></div>}
    </section>
  );
}

function LinkInspector({ sched, active, dispatch, idsOf, onZoomTo, onOpenActivity }) {
  const { schedule, plan, edit } = sched;
  const link = schedule.links.find(l => l.id === active);
  if (!link) return <aside className="side right-side" aria-label="Link"><EmptyState icon={Icons.Sequence} title="Select a link">Pick a row to see the rule, the elements behind it and its effect on the dates.</EmptyState></aside>;
  const rule = RULE_BY_ID[link.rule];
  const a = plan.rows.get(link.from), b = plan.rows.get(link.to);
  const show = (gids) => { const ids = idsOf(gids); dispatch({ type: 'select', ids }); if (ids.length) onZoomTo(ids); };
  const status = (s) => edit(x => { const r = setLinksStatus(x, [link.id], s); return r.refused.length ? { error: 'loop', loop: loopOf(x, link.from, link.to) } : r; });
  return (
    <aside className="side right-side" aria-label="Link">
      <header className="insp-header">
        <div className="insp-class"><StatusChip status={link.status} /> <Prov source={link.source} /></div>
        <h2 className="insp-name">{sched.nameOf(link.from)} → {sched.nameOf(link.to)}</h2>
        <div className="insp-actions">
          <button type="button" className="btn btn-sm" disabled={link.status === 'confirmed'} onClick={() => status('confirmed')}><Icons.Check size={14} /> Confirm</button>
          <button type="button" className="btn btn-sm" disabled={link.status === 'rejected'} onClick={() => status('rejected')}><Icons.Ban size={14} /> Reject</button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => onOpenActivity(link.to)}>Open activity</button>
        </div>
      </header>
      <div className="side-scroll">
        <Section title="Link" open onToggle={() => {}}>
          <Field label="Type" kind="select" value={link.type} options={Object.keys(LINK_TYPES).map(t => ({ id: t, label: t }))} onCommit={v => edit(s => updateLink(s, link.id, { type: v }))} />
          <Field label="Lag" unit="working days" kind="number" value={link.lag || 0} onCommit={v => edit(s => updateLink(s, link.id, { lag: v || 0 }))} />
          <div className="val-row"><span className="val-k">Before</span><span className="val-c mono">{a.start} to {a.finish}</span></div>
          <div className="val-row"><span className="val-k">After</span><span className="val-c mono">{b.start} to {b.finish}</span></div>
          <p className="val-note">{link.status === 'rejected' ? link.reason || 'Rejected: it has no effect on the dates.' : b.es > linkEarliestStart(link, a.es, a.ef, b.days) + 1e-6 ? 'Another link, a date or the crews hold the second activity longer than this link.' : 'This link sets the start of the second activity.'}</p>
        </Section>
        <Section title="Why" open onToggle={() => {}}>
          <p><strong>{rule.label}</strong></p>
          <p className="val-note">{link.why || `${rule.from}.`}</p>
          {link.also.length > 0 && <p className="val-note">Also found by: {link.also.map(r => RULE_BY_ID[r].label.toLowerCase()).join(', ')}.</p>}
          {link.pairs.length > 0 && <>
            <div className="btn-row"><button type="button" className="btn btn-sm" onClick={() => show(link.pairs.flat())}><Icons.Cube size={14} /> Show in 3D</button></div>
            <p className="val-note">{plural(link.count, 'element pair')}{link.count > link.pairs.length ? `, the first ${link.pairs.length} listed` : ''}</p>
            <ul className="gid-list">{link.pairs.map(([x, y]) => <li key={x + y}><button type="button" className="mono" onClick={() => show([x, y])}>{x} → {y}</button></li>)}</ul></>}
        </Section>
      </div>
    </aside>
  );
}

const PANEL_MODULES = ['activities', 'sequencing', 'gantt'];

/**
 * Panels and dialogs of the schedule modules around the shared 3D view. `ui` is the shared state
 * { selected, link, dialog } with its setter, so that the 3D view, table and chart stay in step.
 */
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
  const ids = useMemo(() => { const m = new Map(); model.elements.forEach(e => { if (!e.isType) { const g = componentIdOf(e); if (g && !m.has(g)) m.set(g, e.expressId); } }); return m; }, [model]);
  const idsOf = useCallback((gids) => [...new Set(gids.map(g => ids.get(g)).filter(x => x != null))], [ids]);
  const owner = useMemo(() => { const m = new Map(); if (schedule) schedule.activities.forEach(a => a.elements.forEach(g => m.set(g, a.id))); return m; }, [schedule]);
  const selected = useMemo(() => (schedule ? ui.selected.filter(id => schedule.activities.some(a => a.id === id)) : []), [ui.selected, schedule]);
  const setDialog = (dialog) => setUi(u => ({ ...u, dialog }));
  const setSelected = useCallback((list) => setUi(u => ({ ...u, selected: list })), [setUi]);

  // A bar or row selects its elements in 3D; Ctrl or Shift adds to the selection.
  const onSelect = useCallback((list, e) => {
    const multi = e && (e.ctrlKey || e.metaKey || e.shiftKey);
    const next = multi ? (list.every(id => selected.includes(id)) ? selected.filter(id => !list.includes(id)) : [...selected, ...list]) : list;
    setSelected(next);
    dispatch({ type: 'select', ids: idsOf(sched.schedule.activities.filter(a => next.includes(a.id)).flatMap(a => a.elements)) });
  }, [selected, setSelected, dispatch, idsOf, sched.schedule]);
  // A single element picked in 3D shows its activity.
  useEffect(() => {
    if (!schedule || viewerState.selectedIds.size !== 1) return;
    const el = model.byId.get([...viewerState.selectedIds][0]);
    const id = el && owner.get(componentIdOf(el));
    if (id && !ui.selected.includes(id)) setSelected([id]);
  }, [viewerState.selectedIds]);
  const onEdit = useCallback((id) => { setSelected([id]); setTimeout(() => { const n = document.querySelector('.right-side input[aria-label="Name"]'); if (n) { n.focus(); n.select(); } }, 60); }, [setSelected]);

  const readImport = async (file) => {
    try {
      const r = await importScheduleFile(file, model, schedule);
      if (r.schedule) { commit(r.schedule); setSelected([]); if (module !== 'gantt') setModule('gantt'); }
      if (r.errors.length || r.warnings.length) setReport({ title: r.schedule ? 'Schedule imported' : 'Nothing imported', subtitle: file.name, errors: r.errors, warnings: r.warnings });
      else toast({ kind: 'ok', msg: 'Schedule imported', sub: plural(r.schedule.activities.length, 'activity', 'activities') });
    } catch (err) { toast({ kind: 'error', msg: `Could not import ${file.name}`, sub: String(err.message || err).slice(0, 180) }); }
  };
  const onImport = () => importRef.current.click();
  const open = { onAuto: () => setDialog('auto'), onCalendar: () => setDialog('calendar'), onTrades: () => setDialog('trades'), onRates: () => setDialog('rates'), onZones: () => setDialog('zones'), onCost: () => setDialog('cost'), onExport: () => setDialog('export'), onImport };
  const close = () => setDialog(null);
  const three = { model, dispatch, idsOf, onZoomTo };
  const show = PANEL_MODULES.includes(module) || module === 'simulation';
  const editor = <ActivityEditor sched={sched} selected={selected} setSelected={setSelected} viewerState={viewerState} costs={costs} onOpenCost={open.onCost} onReview={() => { setLinkFilter({ status: 'auto' }); setModule('sequencing'); }} {...three} />;
  return (
    <>
      <input ref={importRef} type="file" accept=".csv,.xml,.json" hidden data-role="schedule-import" onChange={e => { const f = e.target.files[0]; e.target.value = ''; if (f) readImport(f); }} />
      {show && !plan && <NoSchedule onAuto={open.onAuto} onImport={onImport} ready={!!takeoff} />}
      {plan && module === 'activities' && <>
        <ActivitiesSidebar sched={sched} model={model} takeoff={takeoff} costs={costs} filter={actFilter} setFilter={setActFilter} {...open} />
        <ActivitiesPanel sched={sched} costs={costs} selected={selected} onSelect={onSelect} filter={actFilter} setFilter={setActFilter} collapsed={collapsed} onToggleCollapsed={onToggleCollapsed} onExport={open.onExport} />
        {editor}</>}
      {plan && module === 'sequencing' && <>
        <SequencingSidebar sched={sched} filter={linkFilter} setFilter={setLinkFilter} onRegenerate={open.onAuto} />
        <LinksPanel sched={sched} active={ui.link} setActive={id => setUi(u => ({ ...u, link: id }))} filter={linkFilter} setFilter={setLinkFilter} collapsed={collapsed} onToggleCollapsed={onToggleCollapsed} toast={toast} {...three} />
        <LinkInspector sched={sched} active={ui.link} onOpenActivity={id => { setSelected([id]); setModule('activities'); }} {...three} /></>}
      {plan && module === 'gantt' && <><GanttPanel sched={sched} selected={selected} onSelect={onSelect} onEdit={onEdit} costs={costs} options={options} setOptions={setOptions} {...open} {...three} />{editor}</>}
      {plan && module === 'simulation' && <SimulationModule sched={sched} costs={costs} takeoff={takeoff} simulation={simulation} viewerRef={viewerRef} viewerState={viewerState} clock={clock} selected={selected} onSelect={onSelect} toast={toast} bytes={bytes} sha256={sha256} exporting={ui.dialog === 'video'} setExporting={on => setDialog(on ? 'video' : null)}
        onOpenActivity={id => { setSelected([id]); setModule('activities'); }} onOpenCost={open.onCost} onOpenLinks={() => setModule('sequencing')} {...three} />}

      {ui.dialog === 'auto' && <AutoPlanDialog model={model} bytes={bytes} getTakeoff={() => takeoffRef.current} schedule={schedule} plan={plan} onClose={close}
        onDone={(next, r) => { commit(next); setSelected([]); setSummary({ ms: r.ms }); setUi(u => ({ ...u, dialog: 'summary' })); setModule('gantt'); }} />}
      {ui.dialog === 'summary' && plan && <PlanSummaryDialog schedule={schedule} plan={plan} ms={summary && summary.ms} onClose={close} onReview={() => { close(); setLinkFilter({ status: 'auto' }); setModule('sequencing'); }} onPlay={() => { close(); setModule('simulation'); clock.set(0); setTimeout(clock.play, 600); }} onShow={list => { close(); setActFilter({ ids: list }); setModule('activities'); }} />}
      {schedule && ui.dialog === 'calendar' && <CalendarDialog schedule={schedule} edit={sched.edit} onClose={close} />}
      {schedule && ui.dialog === 'trades' && <TradesDialog schedule={schedule} model={model} edit={sched.edit} onClose={close} onRegenerate={open.onAuto} />}
      {schedule && ui.dialog === 'rates' && <RatesDialog schedule={schedule} edit={sched.edit} onClose={close} />}
      {schedule && ui.dialog === 'zones' && <ZonesDialog schedule={schedule} model={model} bytes={bytes} selectedIds={viewerState.selectedIds} edit={sched.edit} onClose={close} onRegenerate={open.onAuto} toast={toast} />}
      {schedule && takeoff && ui.dialog === 'cost' && <CostDialog cost={costState} schedule={schedule} takeoff={takeoff} bytes={bytes} onClose={close} toast={toast} />}
      {plan && plan.total != null && ui.dialog === 'export' && <ScheduleExportDialog sched={sched} costs={costs} model={model} bytes={bytes} project={simulation.project} toast={toast} onClose={close} onVideo={onVideo} onPackage={onPackage} />}
      {report && <ImportReportDialog report={report} onClose={() => setReport(null)} />}
    </>
  );
}

Object.assign(window, { ScheduleHost, NoSchedule, ActivitiesSidebar, ActivitiesPanel, SequencingSidebar, LinksPanel, LinkInspector });
