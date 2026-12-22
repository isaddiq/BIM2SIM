/**
 * Interactive Gantt chart in SVG: work breakdown, bars, links, critical path, actual dates.
 *
 * Direct editing: drag a bar to set "start no earlier than", drag its right end to set the
 * duration, drag from an end dot to another bar to add a link, click an arrow to edit it, and
 * click a table cell to type. Every change goes through the schedule functions in
 * core/autoplan.jsx, so a link that would close a loop is refused there.
 *
 * What it cannot do: a bar cannot start before its links and crews allow; it keeps the wish and
 * says so. Only rows in view are drawn; links are drawn when one of their ends is in view.
 */

const GROW = 28; // row height
const GHEAD = 44;
const GANTT_COLUMNS = [
  { id: 'code', label: 'No.', width: 40 }, { id: 'name', label: 'Activity', width: 210 }, { id: 'days', label: 'Days', width: 50, align: 'end' }, { id: 'start', label: 'Start', width: 84 }, { id: 'finish', label: 'Finish', width: 84 },
  { id: 'pred', label: 'Predecessors', width: 110 }, { id: 'crews', label: 'Crews', width: 46, align: 'end' }, { id: 'trade', label: 'Trade', width: 104 }, { id: 'progress', label: 'Done %', width: 54, align: 'end' }, { id: 'float', label: 'Float', width: 46, align: 'end' }, { id: 'cost', label: 'Cost', width: 90, align: 'end' }, { id: 'source', label: 'Duration from', width: 104 },
];
const DEFAULT_COLUMNS = ['code', 'name', 'days', 'start', 'pred'];

function GanttCell({ col, act, row, sched, costs, editing, setEditing }) {
  const { schedule, edit } = sched;
  const set = (field, value) => edit(s => setActivityField(s, act.id, field, value));
  const on = editing && editing.id === act.id && editing.col === col.id;
  const open = () => setEditing({ id: act.id, col: col.id });
  const done = () => setEditing(null);
  const input = (props) => <CommitInput autoFocus label={`${col.label} of ${act.name}`} onDone={done} {...props} />;
  const cell = (body, editor, title) => (on && editor ? editor : <button type="button" className="g-cell" title={title} onClick={e => { if (!editor) return; e.stopPropagation(); open(); }} tabIndex={editor ? 0 : -1}>{body}</button>);
  switch (col.id) {
    case 'code': return <span className="mono muted">{act.code}</span>;
    case 'name': return cell(<>{row.critical && <span className="crit-dot" title="On the critical path" />}{act.name}</>, input({ value: act.name, onCommit: v => v && set('name', v) }), act.name);
    case 'days': return act.milestone ? <span className="muted">0</span> : cell(<span className="mono" data-src={row.duration.source}>{fmtNum(row.days, 2)}</span>, input({ value: row.days, number: true, min: 0, onCommit: v => set('duration', v) }), `${PROVENANCE_LABEL[row.duration.source]}: ${row.duration.detail}`);
    case 'start': return cell(<span className="mono">{row.start}{act.notBefore && act.notBefore.source === 'user' ? <Icons.Pin size={10} /> : null}</span>, <input type="date" className="text-input" autoFocus defaultValue={row.start} aria-label={`Start of ${act.name}`} onBlur={e => { const v = e.target.value; done(); if (v && v !== row.start) set('notBefore', v); }} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = row.start; e.currentTarget.blur(); } }} />, act.notBefore ? `Not before ${act.notBefore.value} (${PROVENANCE_LABEL[act.notBefore.source]})` : 'Set by links and crews. Type a date for “start no earlier than”.');
    case 'finish': return <span className="mono">{row.finish}</span>;
    case 'pred': return cell(<span className="mono">{predecessorText(schedule, act.id)}</span>, input({ value: predecessorText(schedule, act.id), placeholder: '12FS+2d', onCommit: v => edit(s => setPredecessors(s, act.id, v || '')) }), predecessorText(schedule, act.id));
    case 'crews': return cell(<span className="mono">{act.crews}</span>, input({ value: act.crews, number: true, integer: true, min: 1, onCommit: v => v && set('crews', v) }));
    case 'trade': return cell(<><span className="swatch" style={{ background: tradeById(schedule.settings, act.trade).color }} /> {tradeById(schedule.settings, act.trade).label}</>, <select className="text-input" autoFocus value={act.trade} aria-label={`Trade of ${act.name}`} onBlur={done} onChange={e => { set('trade', e.target.value); done(); }}>{[...schedule.settings.trades, SITE_TRADE, UNASSIGNED].map(t => <option key={t.id} value={t.id}>{t.label}</option>)}</select>);
    case 'progress': return cell(<span className="mono">{act.progress ? act.progress.value : '—'}</span>, input({ value: act.progress ? act.progress.value : '', number: true, min: 0, max: 100, onCommit: v => set('progress', v) }));
    case 'float': return <span className="mono">{row.slack == null ? '—' : fmtNum(row.slack, 1)}</span>;
    case 'cost': { const c = costs && costs.byId.get(act.id); return <span className="mono">{c && c.value != null ? formatMoney(c.value, costs.currency) : '—'}</span>; }
    case 'source': return <Prov source={row.duration.source} detail={row.duration.detail} />;
    default: return null;
  }
}

/** Popup for one link: type, lag, origin, and confirm, reject or delete. */
function LinkPopup({ popup, sched, onClose, model, dispatch, idsOf, onZoomTo }) {
  const { schedule, edit } = sched;
  const link = popup.link ? schedule.links.find(l => l.id === popup.link) : null;
  const [type, setType] = useState(link ? link.type : popup.type || 'FS');
  const [lag, setLag] = useState(link ? link.lag || 0 : 0);
  const ref = useRef(null);
  useEffect(() => {
    const down = (e) => { if (ref.current && !ref.current.contains(e.target)) onClose(); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    ref.current.querySelector('select').focus();
    return () => { window.removeEventListener('pointerdown', down, true); window.removeEventListener('keydown', key, true); };
  }, []);
  if (popup.link && !link) return null;
  const from = link ? link.from : popup.from, to = link ? link.to : popup.to;
  const name = sched.nameOf;
  const style = { left: Math.min(popup.x, window.innerWidth - 320), top: Math.min(popup.y, window.innerHeight - 290) };
  const apply = (fn) => { if (edit(fn)) onClose(); };
  const n = Number(String(lag).replace(',', '.'));
  return ReactDOM.createPortal(
    <div className="link-pop" ref={ref} style={style} role="dialog" aria-label={link ? 'Edit link' : 'New link'}>
      <strong>{name(from)} → {name(to)}</strong>
      <div className="link-pop-row">
        <select className="text-input" aria-label="Link type" value={type} onChange={e => setType(e.target.value)}>{Object.keys(LINK_TYPES).map(t => <option key={t} value={t}>{{ FS: 'Finish to start (FS)', SS: 'Start to start (SS)', FF: 'Finish to finish (FF)', SF: 'Start to finish (SF)' }[t]}</option>)}</select>
        <label>Lag, days <input className="text-input" inputMode="decimal" aria-label="Lag in working days" value={lag} onChange={e => setLag(e.target.value)} /></label>
      </div>
      {link && <p className="pane-note">{RULE_BY_ID[link.rule].label}. {link.why || RULE_BY_ID[link.rule].from}. <StatusChip status={link.status} /></p>}
      {link && link.pairs.length > 0 && <button type="button" className="link-btn" onClick={() => { const ids = idsOf(link.pairs.flat()); dispatch({ type: 'select', ids }); onZoomTo(ids); }}>Show the {link.count} element {link.count === 1 ? 'pair' : 'pairs'} in 3D</button>}
      <div className="modal-actions">
        {link && <button type="button" className="btn btn-sm btn-ghost" onClick={() => apply(s => removeLink(s, link.id))}><Icons.Trash size={13} /> Delete</button>}
        {link && link.status === 'auto' && <button type="button" className="btn btn-sm" onClick={() => apply(s => setLinksStatus(s, [link.id], 'confirmed'))}>Confirm</button>}
        <button type="button" className="btn btn-sm btn-primary" disabled={!Number.isFinite(n)} onClick={() => apply(s => (link ? updateLink(s, link.id, { type, lag: n }) : addLink(s, from, to, type, n)))}>{link ? 'Apply' : 'Add link'}</button>
      </div>
    </div>, document.body);
}

function StatusChip({ status }) {
  const label = { auto: 'Automatic', confirmed: 'Confirmed', rejected: 'Rejected' }[status];
  return <span className="status-tag" data-status={status}>{label}</span>;
}

/**
 * The chart. Props: sched (from useSchedule), selected (activity ids), onSelect(ids, event), onEdit(id),
 * costs, zoom, options { links, critical, columns }, clock (simulation clock with a cursor, optional),
 * readOnly, and the 3D helpers for the link popup.
 */
function GanttChart({ sched, selected, onSelect, onEdit, costs, zoom, options, clock = null, readOnly = false, model, dispatch, idsOf, onZoomTo }) {
  const { schedule, plan, edit } = sched;
  const [collapsed, setCollapsed] = useState(() => new Set());
  const [view, setView] = useState({ top: 0, h: 400, left: 0, w: 900 });
  const [drag, setDrag] = useState(null);
  const [popup, setPopup] = useState(null);
  const [editing, setEditing] = useState(null);
  const [overLink, setOverLink] = useState(null);
  const hostRef = useRef(null);
  const rows = useMemo(() => visibleRows(wbsRows(schedule, plan), collapsed), [schedule, plan, collapsed]);
  const span = useMemo(() => ganttSpan(schedule, plan), [schedule, plan]);
  const px = GANTT_ZOOM[zoom].px;
  const cols = GANTT_COLUMNS.filter(c => options.columns.includes(c.id) && (c.id !== 'cost' || costs));
  const tableW = cols.reduce((n, c) => n + c.width, 0) + 8;
  const chartW = Math.max((span.to - span.from) * px, view.w - tableW);
  const lastDay = span.from + chartW / px;
  const x = (d) => (d - span.from) * px;
  const cal = plan.cal;
  const head = useMemo(() => timeHeader(cal.origin, span.from, Math.ceil(lastDay), zoom), [cal, span, zoom, Math.ceil(lastDay)]);
  const off = useMemo(() => daysOff(cal, span.from, Math.ceil(lastDay)), [cal, span, Math.ceil(lastDay)]);
  const sel = useMemo(() => new Set(selected), [selected]);
  const at = useMemo(() => new Map(rows.map((r, i) => [r.kind === 'activity' ? r.act.id : r.key, i])), [rows]);

  const measure = useCallback(() => { const el = hostRef.current; if (el) setView({ top: el.scrollTop, h: el.clientHeight, left: el.scrollLeft, w: el.clientWidth }); }, []);
  useEffect(() => { const ro = new ResizeObserver(measure); ro.observe(hostRef.current); measure(); return () => ro.disconnect(); }, []);
  // Bring the last selected activity into view.
  const active = selected[selected.length - 1];
  useEffect(() => {
    const el = hostRef.current, i = active != null ? at.get(active) : null;
    if (i == null || !el || drag) return;
    const top = i * GROW;
    if (top < el.scrollTop || top + GROW > el.scrollTop + el.clientHeight - GHEAD) el.scrollTop = Math.max(0, top - el.clientHeight / 3);
    const r = plan.rows.get(active);
    if (r && r.es != null) { const bx = x(cal.toCalendar(r.es)); if (bx < el.scrollLeft || bx > el.scrollLeft + el.clientWidth - tableW - 40) el.scrollLeft = Math.max(0, bx - 60); }
  }, [active]);

  const barOf = (id) => {
    const i = at.get(id);
    const r = plan.rows.get(id);
    if (i == null || !r || r.es == null) return null;
    const [a, b] = barSpan(cal, r).map(x);
    const point = !(r.days > 0);
    return { x0: point ? a - 7 : a, x1: point ? a + 7 : Math.max(b, a + 2), y: i * GROW + GROW / 2, i };
  };
  const dayAt = (clientX) => { const r = hostRef.current.getBoundingClientRect(); return span.from + (clientX - r.left + hostRef.current.scrollLeft - tableW) / px; };
  const rowAt = (clientY) => { const r = hostRef.current.getBoundingClientRect(); return Math.floor((clientY - r.top + hostRef.current.scrollTop - GHEAD) / GROW); };

  const startDrag = (e, kind, act) => {
    if (readOnly || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const r = plan.rows.get(act.id);
    const x0 = e.clientX, y0 = e.clientY, day0 = dayAt(e.clientX);
    const begin = cal.toCalendar(r.es), end = barSpan(cal, r)[1];
    let latest = null, moved = false;
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
      moved = true;
      const d = dayAt(ev.clientX) - day0;
      if (kind === 'move') { const es = Math.round(cal.fromCalendar(begin + d + 0.0001)); latest = { kind, id: act.id, es, label: cal.startDate(es) }; }
      else if (kind === 'end') { const ef = Math.max(r.es + 0.5, cal.fromCalendar(end + d)); const days = Math.max(1, Math.round(ef - r.es)); latest = { kind, id: act.id, days, label: `${days} d` }; }
      else {
        const i = rowAt(ev.clientY), over = rows[i] && rows[i].kind === 'activity' ? rows[i].act : null;
        const b = over && over.id !== act.id ? barOf(over.id) : null;
        const side = b && dayAt(ev.clientX) > span.from + (b.x0 + b.x1) / 2 / px && b.x1 - b.x0 > 24 ? 'F' : 'S';
        latest = { kind, id: act.id, to: b ? over.id : null, type: `${kind === 'link-start' ? 'S' : 'F'}${side}`, x: x(dayAt(ev.clientX)), y: ev.clientY - hostRef.current.getBoundingClientRect().top + hostRef.current.scrollTop - GHEAD };
      }
      setDrag(latest);
    };
    const finish = (ev, cancel) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('keydown', key, true);
      setDrag(null);
      if (cancel) return;
      onSelect([act.id], moved ? null : ev);
      if (!moved) return;
      if (!latest) return;
      if (latest.kind === 'move') { if (latest.es !== Math.round(r.es)) edit(s => setActivityField(s, act.id, 'notBefore', latest.label)); }
      else if (latest.kind === 'end') { if (latest.days !== r.days) edit(s => setActivityField(s, act.id, 'duration', latest.days)); }
      else if (latest.to) setPopup({ from: act.id, to: latest.to, type: latest.type, x: ev.clientX + 8, y: ev.clientY + 8 });
    };
    const up = (ev) => finish(ev, false);
    const key = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); finish(ev, true); } };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('keydown', key, true);
  };

  const first = Math.max(0, Math.floor(view.top / GROW) - 4), last = Math.min(rows.length, Math.ceil((view.top + view.h) / GROW) + 4);
  const shown = rows.slice(first, last);
  const vis = (i) => i >= first && i < last;
  const links = options.links ? schedule.links.filter(l => { if (l.status === 'rejected') return false; const a = at.get(l.from), b = at.get(l.to); return a != null && b != null && (vis(a) || vis(b)); }) : [];
  const today = (dateMs(localToday()) - dateMs(cal.origin)) / DAY_MS;
  const bodyH = Math.max(rows.length * GROW, view.h - GHEAD);
  const inX = (a, b) => b >= view.left - 200 && a <= view.left + view.w + 200;

  return (
    <div className="gantt" ref={hostRef} onScroll={measure} role="group" aria-label="Gantt chart" data-zoom={zoom}>
      <div className="g-head" style={{ width: tableW + chartW }}>
        <div className="g-corner" style={{ width: tableW }}>{cols.map(c => <span key={c.id} style={{ width: c.width }} data-align={c.align}>{c.label}</span>)}</div>
        <svg width={chartW} height={GHEAD} className="g-time" onPointerDown={clock ? e => clock.scrub(e, ev => cal.fromCalendar(dayAt(ev.clientX))) : undefined} style={clock ? { cursor: 'ew-resize' } : null}>
          {head.top.filter(c => inX(x(c.x0), x(c.x1))).map(c => <g key={c.x0}><path d={`M${x(c.x0)} 0V22`} className="g-tick" />{x(c.x1) - x(c.x0) > 30 && <text x={Math.max(x(c.x0), Math.min(view.left, x(c.x1) - 100)) + 5} y={15}>{x(c.x1) - x(c.x0) > c.label.length * 7 ? c.label : c.label.slice(0, 3)}</text>}</g>)}
          {head.bottom.filter(c => inX(x(c.x0), x(c.x1))).map(c => <g key={c.x0}><path d={`M${x(c.x0)} 22V44`} className="g-tick" />{x(c.x1) - x(c.x0) > c.label.length * 6.4 && <text x={x(c.x0) + 4} y={37} className="g-sub">{c.label}</text>}</g>)}
        </svg>
      </div>
      <div className="g-body" style={{ width: tableW + chartW, height: bodyH }}>
        <div className="g-table" style={{ width: tableW, height: bodyH }}>
          {shown.map((r, k) => {
            const i = first + k;
            if (r.kind === 'group') {
              const shut = collapsed.has(r.key);
              return (
                <div key={r.key} className="g-row is-group" style={{ top: i * GROW, height: GROW }}>
                  <button type="button" className="g-group" style={{ paddingLeft: 6 + r.level * 12 }} aria-expanded={!shut} onClick={() => setCollapsed(c => { const n = new Set(c); n.has(r.key) ? n.delete(r.key) : n.add(r.key); return n; })}><Icons.ChevronDown size={13} style={{ transform: shut ? 'rotate(-90deg)' : '' }} />{r.label}<span className="muted">{r.count}</span></button>
                </div>
              );
            }
            return (
              <div key={r.key} className="g-row" data-selected={sel.has(r.act.id)} data-id={r.act.id} style={{ top: i * GROW, height: GROW }} onClick={e => onSelect([r.act.id], e)} onDoubleClick={() => onEdit && onEdit(r.act.id)}>
                {cols.map(c => <div key={c.id} className="g-td" style={{ width: c.width, paddingLeft: c.id === 'name' ? 4 + r.level * 6 : undefined }} data-align={c.align}><GanttCell col={c} act={r.act} row={r.row} sched={sched} costs={costs} editing={readOnly ? null : editing} setEditing={readOnly ? () => {} : setEditing} /></div>)}
              </div>
            );
          })}
        </div>
        <svg className="g-chart" width={chartW} height={bodyH} data-drag={drag ? drag.kind : undefined}>
          {off.filter(([a, b]) => inX(x(a), x(b))).map(([a, b]) => <rect key={a} x={x(a)} y={0} width={(b - a) * px} height={bodyH} className="g-off" />)}
          {shown.map((r, k) => <rect key={r.key} x={0} y={(first + k) * GROW} width={chartW} height={GROW} className="g-band" data-selected={r.kind === 'activity' && sel.has(r.act.id)} data-group={r.kind === 'group'} onClick={e => { if (r.kind === 'activity') onSelect([r.act.id], e); }} />)}
          {today >= span.from && today <= lastDay && <path d={`M${x(today)} 0V${bodyH}`} className="g-today"><title>Today</title></path>}
          {links.map(l => {
            const a = barOf(l.from), b = barOf(l.to);
            if (!a || !b) return null;
            const p = linkPath(l.type, a, b);
            const crit = options.critical && plan.rows.get(l.from).critical && plan.rows.get(l.to).critical;
            const hot = sel.has(l.from) || sel.has(l.to) || overLink === l.id;
            return (
              <g key={l.id} className="g-link" data-critical={crit} data-status={l.status} data-hot={hot} data-link={l.id} onPointerEnter={() => setOverLink(l.id)} onPointerLeave={() => setOverLink(null)} onClick={e => { e.stopPropagation(); if (!readOnly) setPopup({ link: l.id, x: e.clientX + 8, y: e.clientY + 8 }); }}>
                <path d={p.line} className="hit" /><path d={p.line} /><path d={p.tip} />
                <title>{`${sched.nameOf(l.from)} → ${sched.nameOf(l.to)}\n${l.type}${l.lag ? ` ${l.lag > 0 ? '+' : ''}${l.lag} d` : ''} · ${RULE_BY_ID[l.rule].label} · ${l.status}`}</title>
              </g>
            );
          })}
          {shown.map((r) => {
            if (r.kind === 'group') {
              if (r.es == null) return null;
              const a = x(cal.toCalendar(r.es)), b = x(cal.toCalendar(r.ef, true)), y = at.get(r.key) * GROW;
              return <path key={r.key} className="g-sum" d={`M${a} ${y + 10}H${b}V${y + 18}L${b - 5} ${y + 14}H${a + 5}L${a} ${y + 18}Z`} />;
            }
            const b = barOf(r.act.id);
            if (!b) return null;
            const act = r.act, color = tradeById(schedule.settings, act.trade).color, y = b.i * GROW;
            const real = actualSpan(act, plan);
            const point = !(r.row.days > 0);
            const w = b.x1 - b.x0;
            return (
              <g key={r.key} className="g-act" data-id={act.id} data-critical={options.critical && r.row.critical} data-selected={sel.has(act.id)} onDoubleClick={() => onEdit && onEdit(act.id)}>
                {point ? <path className="g-bar g-mile" d={`M${b.x0 + 7} ${y + 7}l7 7l-7 7l-7 -7z`} onPointerDown={e => startDrag(e, 'move', act)} />
                  : <rect className="g-bar" x={b.x0} y={y + 6} width={w} height={14} rx={3} fill={color} onPointerDown={e => startDrag(e, 'move', act)} />}
                {!point && act.progress && act.progress.value > 0 && <rect className="g-done" x={b.x0} y={y + 16} width={(w * act.progress.value) / 100} height={4} />}
                {real && <rect className="g-real" x={x(real[0])} y={y + 22} width={(real[1] - real[0]) * px} height={3}><title>{`Actual: ${act.actualStart ? act.actualStart.value : '?'} to ${act.actualFinish ? act.actualFinish.value : 'running'}`}</title></rect>}
                {act.notBefore && act.notBefore.source === 'user' && <path className="g-pin" d={`M${x(cal.toCalendar(cal.offsetOf(act.notBefore.value)))} ${y + 4}v18`}><title>{`Start no earlier than ${act.notBefore.value}${r.row.heldBack ? '. Links or crews hold it back.' : ''}`}</title></path>}
                <title>{`${act.code} ${act.name}\n${r.row.start} to ${r.row.finish}, ${fmtNum(r.row.days, 2)} days\n${r.row.critical ? 'Critical' : `Float ${fmtNum(r.row.slack, 1)} days`}\n${PROVENANCE_LABEL[r.row.duration.source]}: ${r.row.duration.detail}`}</title>
                {!readOnly && !point && w > 10 && <rect className="g-grip" x={b.x1 - 5} y={y + 5} width={7} height={16} onPointerDown={e => startDrag(e, 'end', act)} />}
                {!readOnly && <circle className="g-dot" cx={b.x1 + 8} cy={y + 13} r={4} onPointerDown={e => startDrag(e, 'link-end', act)}><title>Drag to another bar to link from the finish</title></circle>}
                {!readOnly && <circle className="g-dot" cx={b.x0 - 8} cy={y + 13} r={4} onPointerDown={e => startDrag(e, 'link-start', act)}><title>Drag to another bar to link from the start</title></circle>}
                {b.x1 < chartW - 60 && <text className="g-label" x={b.x1 + 16} y={y + 17}>{act.name}</text>}
              </g>
            );
          })}
          {drag && drag.kind !== 'link-end' && drag.kind !== 'link-start' && (() => {
            const b = barOf(drag.id), r = plan.rows.get(drag.id);
            const a0 = drag.kind === 'move' ? x(cal.toCalendar(drag.es)) : b.x0;
            const a1 = drag.kind === 'move' ? Math.max(a0 + 4, x(cal.toCalendar(drag.es + r.days, true))) : x(cal.toCalendar(r.es + drag.days, true));
            return <g className="g-ghost"><rect x={a0} y={b.y - 9} width={Math.max(4, a1 - a0)} height={16} rx={3} /><text x={a1 + 6} y={b.y + 4}>{drag.label}</text></g>;
          })()}
          {drag && /^link/.test(drag.kind) && (() => { const b = barOf(drag.id); const t = drag.to ? barOf(drag.to) : null; return <g className="g-ghost"><path d={`M${drag.kind === 'link-end' ? b.x1 : b.x0} ${b.y}L${drag.x} ${drag.y}`} />{t && <rect x={t.x0 - 3} y={t.y - 11} width={t.x1 - t.x0 + 6} height={20} rx={4} />}{t && <text x={drag.x + 12} y={drag.y - 6}>{drag.type}</text>}</g>; })()}
        </svg>
        {clock && <GanttCursor clock={clock} place={(t) => tableW + x(cal.toCalendar(Math.max(0, Math.min(plan.total, t))))} height={bodyH} hostRef={hostRef} tableW={tableW} />}
      </div>
      {popup && <LinkPopup popup={popup} sched={sched} onClose={() => setPopup(null)} model={model} dispatch={dispatch} idsOf={idsOf} onZoomTo={onZoomTo} />}
    </div>
  );
}

/** The time cursor of the simulation. Moves by a style change, without rendering the chart again. */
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
  useEffect(() => { if (ref.current) ref.current.style.transform = `translateX(${place(clock.t)}px)`; });
  return <div className="g-cursor" ref={ref} style={{ height }} />;
}

/** Bottom panel of the Gantt module: toolbar and chart. */
function GanttPanel({ sched, selected, onSelect, onEdit, costs, model, dispatch, idsOf, onZoomTo, onCalendar, onTrades, onRates, onAuto, options, setOptions, onExport, clock, title = 'Gantt' }) {
  const { schedule, plan, edit, undo, redo, canUndo, canRedo } = sched;
  const [menu, setMenu] = useState(false);
  const menuRef = useRef(null);
  const set = (k, v) => setOptions(o => ({ ...o, [k]: v }));
  return (
    <section className="bottom-panel gantt-panel" aria-label={title}>
      <div className="bp-head">
        <div className="inv-tools">
          <span className="btn-pair"><IconButton icon={Icons.Reset} label="Undo" shortcut="Ctrl+Z" size={15} disabled={!canUndo} onClick={undo} /><IconButton icon={Icons.Reset} label="Redo" shortcut="Ctrl+Y" size={15} className="mirror" disabled={!canRedo} onClick={redo} /></span>
          <div className="seg" role="group" aria-label="Zoom">{Object.entries(GANTT_ZOOM).map(([id, z]) => <button key={id} type="button" aria-pressed={options.zoom === id} onClick={() => set('zoom', id)}>{z.label}</button>)}</div>
          <button type="button" className="chip-btn" aria-pressed={options.critical} onClick={() => set('critical', !options.critical)} title="Outline the activities that decide the finish date"><span className="crit-key" />Critical path</button>
          <button type="button" className="chip-btn" aria-pressed={options.links} onClick={() => set('links', !options.links)}>Links</button>
          <span ref={menuRef}><button type="button" className="btn btn-ghost btn-sm" aria-expanded={menu} onClick={() => setMenu(m => !m)}><Icons.Columns size={14} /> Columns</button></span>
          <FloatingPanel anchorRef={menuRef} open={menu} onClose={() => setMenu(false)} className="menu" label="Columns">
            {GANTT_COLUMNS.filter(c => c.id !== 'name').map(c => <label key={c.id} className="menu-check"><input type="checkbox" checked={options.columns.includes(c.id)} disabled={c.id === 'cost' && !costs} onChange={e => set('columns', e.target.checked ? [...options.columns, c.id] : options.columns.filter(x => x !== c.id))} /> <span>{c.label}</span></label>)}
          </FloatingPanel>
          <span className="bp-spacer" />
          <span className="muted">{plan.start} to {plan.finish} · {fmtNum(plan.total, 1)} days</span>
          <button type="button" className="btn btn-ghost btn-sm" title="Add an activity" onClick={() => { const id = edit(s => addActivity(s, { name: 'New activity' })); if (id && id !== true) { onSelect([id], {}); onEdit(id); } }}><Icons.Plus size={14} /> Add</button>
          <IconButton icon={Icons.Trash} label="Delete the selected activities" size={15} disabled={!selected.length} onClick={() => { edit(s => removeActivities(s, selected)); onSelect([], {}); }} />
          <IconButton icon={Icons.Clock} label="Working calendar" size={15} onClick={onCalendar} />
          <IconButton icon={Icons.Settings} label="Trades and crews" size={15} onClick={onTrades} />
          <button type="button" className="btn btn-ghost btn-sm" onClick={onExport}><Icons.Download size={14} /> Export</button>
        </div>
      </div>
      <div className="bp-body g-host"><GanttChart sched={sched} selected={selected} onSelect={onSelect} onEdit={onEdit} costs={costs} zoom={options.zoom} options={options} clock={clock} model={model} dispatch={dispatch} idsOf={idsOf} onZoomTo={onZoomTo} /></div>
    </section>
  );
}

Object.assign(window, { GanttChart, GanttPanel, StatusChip, DEFAULT_GANTT_OPTIONS: { zoom: 'week', critical: true, links: true, columns: DEFAULT_COLUMNS } });
