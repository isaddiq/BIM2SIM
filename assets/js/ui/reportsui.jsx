/**
 * Reports module (page): choose sections, preview the combined report, print it to PDF or save
 * it as HTML, with every export of the schedule below. Only sections with results are offered.
 */

function ReportsPage({ ctx, toast, onExportPackage, onAuto, onVideo, exports }) {
  const [off, setOff] = useState([]);
  const sections = useMemo(() => (ctx ? reportSections(ctx) : []), [ctx]);
  const chosen = useMemo(() => sections.map(s => s.id).filter(id => !off.includes(id)), [sections, off]);
  const stats = useMemo(() => (ctx ? workflowStats(ctx) : null), [ctx]);
  const html = useMemo(() => (ctx ? combinedReportHtml(ctx, chosen) : ''), [ctx, chosen]);
  if (!ctx) {
    return (
      <div className="page"><div className="page-inner page-narrow">
        <header className="page-head"><span className="page-icon"><Icons.Report size={22} /></span><div><h1>Export &amp; Reports</h1><p className="page-sub">Open a model to report on it.</p></div></header>
      </div></div>
    );
  }
  const toggle = (id) => setOff(c => (c.includes(id) ? c.filter(x => x !== id) : [...c, id]));
  const name = safeFileName(projectTitle(ctx.project, ctx.model)), hasPlan = !!(ctx.plan && ctx.plan.total != null);
  const openPrint = () => printHtml(html, toast);
  const stateOf = (id) => (stats[id] ? stats[id].state : 'done');
  return (
    <div className="page reports-page">
      <div className="page-inner">
        <header className="page-head">
          <span className="page-icon"><Icons.Report size={22} /></span>
          <div>
            <h1>Export &amp; Reports</h1>
            <p className="page-sub">The schedule of <b>{projectTitle(ctx.project, ctx.model)}</b> as video, chart, IFC file and data, and one report with methods, results and assumptions.</p>
          </div>
        </header>
        {hasPlan ? <section className="card export-host" aria-label="Exports"><ExportPanel {...exports} toast={toast} onVideo={onVideo} onPackage={onExportPackage} /></section>
          : <section className="card export-host"><p className="muted">There is no schedule yet. Generate one to export a video, a Gantt chart or an IFC file with tasks.</p><button type="button" className="btn btn-primary" onClick={onAuto}><Icons.Play size={15} /> Auto-generate 4D</button></section>}
        <h2 className="page-h2">Report</h2>
        <div className="report-layout">
          <aside className="card report-side">
            <HeadTip as="h2" className="" title="Sections" tip="The PDF comes from your browser's print dialog (choose Save as PDF). A section appears when its results exist. Pictures of the simulation come from its export: choose Pictures, then Add to the report." />
            <ul className="report-sections">
              {sections.map(s => (
                <li key={s.id}>
                  <label className="check-field"><input type="checkbox" checked={chosen.includes(s.id)} onChange={() => toggle(s.id)} /> {s.label}</label>
                  {stats[s.id] && <span className="sec-state" data-state={stateOf(s.id)}>{stateOf(s.id) === 'empty' ? 'No data' : stateOf(s.id) === 'started' ? 'In progress' : 'Ready'}</span>}
                </li>
              ))}
            </ul>
            <div className="report-actions">
              <button type="button" className="btn btn-primary block-btn" disabled={!chosen.length} onClick={openPrint}><Icons.Report size={15} /> Print or save as PDF</button>
              <button type="button" className="btn block-btn" disabled={!chosen.length} onClick={() => { download(html, `${name}-bim2sim-report.html`, 'text/html'); toast({ kind: 'ok', msg: 'Report saved as HTML' }); }}><Icons.Download size={15} /> Download HTML</button>
              <button type="button" className="btn block-btn" onClick={onExportPackage}><Icons.Package size={15} /> Project package (.zip)</button>
            </div>
          </aside>
          <section className="card report-preview" aria-label="Report preview">
            {chosen.length ? <iframe title="Report preview" sandbox="" srcDoc={html} /> : <p className="muted pad">Choose at least one section.</p>}
          </section>
        </div>
      </div>
    </div>
  );
}

/** Overview cards: what each module holds for this project. */
function ModuleCards({ stats, onOpenModule }) {
  const ids = MODULES.filter(m => stats[m.id]).map(m => m.id);
  return (
    <div className="module-cards">
      {ids.map(id => {
        const m = moduleById(id);
        const s = stats[id];
        const Icon = Icons[m.icon];
        return (
          <button key={id} type="button" className="card module-card" data-state={s.state} onClick={() => onOpenModule(id)}>
            <span className="mc-head"><Icon size={16} /><span className="mc-title">{m.title || m.label}</span><span className="mc-state">{s.state === 'empty' ? 'Not started' : s.state === 'started' ? 'In progress' : 'Ready'}</span></span>
            <span className="mc-figs">{s.figures.map(([v, k], i) => <span key={i} className="mc-fig"><span className="mc-v mono">{v}</span><span className="mc-k">{k}</span></span>)}</span>
            {s.note && <span className="mc-note">{s.note}</span>}
          </button>
        );
      })}
    </div>
  );
}

Object.assign(window, { ReportsPage, ModuleCards });
