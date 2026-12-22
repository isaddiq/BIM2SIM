/**
 * Every export of the schedule in one panel: Gantt image and print, the IFC file with the schedule, data
 * files, video and pictures. Used in Export & Reports and as a dialog from the schedule modules.
 *
 * Files are made on this device. PDF comes from the print dialog of the browser. The Gantt image is cut
 * down in scale when it would be larger than a browser canvas can be; the panel says so.
 */

/** SVG text → PNG blob at a scale; the scale is lowered when the picture would be too large. */
async function svgToPng(svg, scale) {
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(new Error('The chart could not be drawn.')); img.src = url; });
    const w = img.naturalWidth, h = img.naturalHeight;
    const k = Math.min(scale, 16000 / w, 16000 / h, Math.sqrt(2.4e8 / (w * h)));
    const c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((resolve, reject) => c.toBlob(b => (b ? resolve(b) : reject(new Error('The picture is too large for this browser.'))), 'image/png'));
    return { blob, width: c.width, height: c.height, scale: k };
  } finally { URL.revokeObjectURL(url); }
}

/** Open a document in a new tab and print it. */
function printHtml(html, toast) {
  const w = window.open('', '_blank');
  if (!w) { toast({ kind: 'error', msg: 'Allow pop-ups to print' }); return; }
  w.document.write(html.replace('</body>', '<script>setTimeout(function(){window.print()},300)<\/script></body>'));
  w.document.close();
}

const ExportItem = ({ icon: Icon, title, sub, onClick, disabled, busy }) => (
  <button type="button" className="choice" onClick={onClick} disabled={disabled || busy}>{busy ? <span className="spinner sm" /> : <Icon size={18} />}<span><strong>{title}</strong><span className="muted">{sub}</span></span></button>
);

function GanttExport({ schedule, plan, costs, project, fileName, toast }) {
  const [o, setO] = useState({ zoom: 'fit', rows: 'all', links: true, critical: true, costs: false });
  const [scale, setScale] = useState(2), [paper, setPaper] = useState('a4');
  const patch = (p) => setO(s => ({ ...s, ...p }));
  const options = () => ({ title: project, zoom: o.zoom, links: o.links && o.rows === 'all', critical: o.critical, costs: o.costs ? costs : null, collapsed: o.rows === 'groups' ? summaryGroups(schedule, plan) : null });
  const name = `${safeFileName(project)}-gantt`;
  const check = (id, label, disabled) => <label className="check-field"><input type="checkbox" checked={o[id] && !disabled} disabled={disabled} onChange={e => patch({ [id]: e.target.checked })} /> {label}</label>;
  const png = async () => {
    try {
      const r = await svgToPng(ganttSvg(schedule, plan, options()), scale);
      download(r.blob, `${name}.png`, 'image/png');
      toast({ kind: 'ok', msg: `Gantt chart saved, ${r.width} × ${r.height} pixels`, sub: r.scale < scale - 0.01 ? 'Smaller than chosen: the browser limits the size of a picture. The SVG has no limit.' : undefined });
    } catch (e) { toast({ kind: 'error', msg: 'The Gantt chart could not be saved', sub: e.message }); }
  };
  return (
    <div className="export-card">
      <div className="export-options">
        <label>Time scale <select className="text-input" aria-label="Time scale" value={o.zoom} onChange={e => patch({ zoom: e.target.value })}><option value="fit">Fit the width</option>{Object.entries(GANTT_ZOOM).map(([id, z]) => <option key={id} value={id}>{z.label}</option>)}</select></label>
        <label>Rows <select className="text-input" aria-label="Rows" value={o.rows} onChange={e => patch({ rows: e.target.value })}><option value="all">All activities</option><option value="groups">Storeys and trades only</option></select></label>
        {check('links', 'Links', o.rows !== 'all')}{check('critical', 'Critical path')}{check('costs', 'Cost', !costs)}
      </div>
      <div className="export-buttons">
        <button type="button" className="btn" onClick={() => { download(ganttSvg(schedule, plan, options()), `${name}.svg`, 'image/svg+xml'); toast({ kind: 'ok', msg: 'Gantt chart saved as SVG' }); }}><Icons.Download size={15} /> SVG</button>
        <span className="btn-pair"><button type="button" className="btn" onClick={png}><Icons.Download size={15} /> PNG</button><select className="text-input" aria-label="Scale of the PNG" value={scale} onChange={e => setScale(Number(e.target.value))}>{[1, 2, 4].map(k => <option key={k} value={k}>{k}×</option>)}</select></span>
        <span className="btn-pair"><button type="button" className="btn" onClick={() => printHtml(ganttPrintHtml(schedule, plan, { ...options(), paper, project, fileName }), toast)}><Icons.Report size={15} /> Print or PDF</button><select className="text-input" aria-label="Paper" value={paper} onChange={e => setPaper(e.target.value)}>{Object.entries(GANTT_PAPER).map(([id, p]) => <option key={id} value={id}>{p.label}</option>)}</select></span>
      </div>
      <p className="pane-note">Printed pages are landscape, always fit the width, and repeat the time axis, the legend and a title block.{o.links ? ' Links between two pages are not drawn.' : ''}</p>
    </div>
  );
}

function ExportPanel({ sched, costs, model, bytes, project, toast, onVideo, onPackage }) {
  const { schedule, plan } = sched;
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState(null);
  const title = projectTitle(project, model), base = safeFileName(title);
  const save = (text, ext, mime, label) => { download(text, `${base}-schedule.${ext}`, mime); toast({ kind: 'ok', msg: `${label} saved` }); };
  const source = { fileName: model.fileName };
  const writeIfc = async () => {
    setBusy(true);
    await new Promise(r => setTimeout(r, 30));
    try {
      const out = writeIfcSchedule(bytes, model, schedule, plan);
      const wrong = checkIfcSchedule(out.bytes, schedule, plan);
      if (wrong.length) throw new Error(`The copy did not read back the same, so it was not saved: ${wrong.slice(0, 2).join('; ')}`);
      const name = `${model.fileName.replace(/\.ifc$/i, '')}-4d.ifc`;
      download(new Blob([out.bytes], { type: 'application/x-step' }), name, 'application/x-step');
      toast({ kind: 'ok', msg: `${name} saved`, sub: `${plural(out.tasks, 'task')}, ${plural(out.links, 'link')}; read back and compared` });
      if (out.warnings.length) setReport({ title: 'IFC file with the schedule', errors: [], warnings: out.warnings });
    } catch (e) { toast({ kind: 'error', msg: 'The IFC file could not be written', sub: e.message }); } finally { setBusy(false); }
  };
  return (
    <div className="export-panel">
      <section><h3>4D simulation</h3><ExportItem icon={Icons.Simulation} title="Video, frames or pictures" sub="MP4 or WebM up to 4K, with the date, legend, Gantt strip and progress curve. Encoded on this device." onClick={onVideo} /></section>
      <section><h3>Gantt chart</h3><GanttExport schedule={schedule} plan={plan} costs={costs} project={title} fileName={model.fileName} toast={toast} /></section>
      <section><h3>Model with the schedule</h3><ExportItem icon={Icons.Cube} title="IFC file with tasks, dates and links" sub={bytes ? 'A copy of your file with the schedule added. Everything already in the file stays as it is.' : 'The source file is not in this browser.'} disabled={!bytes} busy={busy} onClick={writeIfc} /></section>
      <section><h3>Data files</h3><div className="choice-list export-files">
        <ExportItem icon={Icons.Code} title="BIM2SIM schedule (JSON)" sub="Everything, with the source of each value. Can be imported again." onClick={() => save(scheduleJson(schedule, plan, { costs, source }), 'json', 'application/json', 'Schedule (JSON)')} />
        <ExportItem icon={Icons.Table} title="Table (CSV)" sub="Dates, predecessors, quantities, cost and GlobalIds. Can be imported again." onClick={() => save(scheduleCsv(schedule, plan, { costs }), 'csv', 'text/csv', 'Table (CSV)')} />
        <ExportItem icon={Icons.Gantt} title="Microsoft Project XML" sub="Tasks, calendar, links and lags, with the GlobalIds in the notes." onClick={() => save(scheduleMspdi(schedule, plan, { title: schedule.name }), 'xml', 'application/xml', 'Project XML')} />
        <ExportItem icon={Icons.Sequence} title="Link graph (Graphviz DOT)" sub="Activities and links as a graph." onClick={() => save(scheduleDot(schedule, plan), 'dot', 'text/vnd.graphviz', 'Link graph')} />
        {onPackage && <ExportItem icon={Icons.Package} title="Project package (.zip)" sub="Project, source IFC, schedule files and a manifest with every input." onClick={onPackage} />}
      </div></section>
      {report && <ImportReportDialog report={report} onClose={() => setReport(null)} />}
    </div>
  );
}

const ScheduleExportDialog = ({ onClose, ...rest }) => <Modal title="Export" onClose={onClose} wide className="export-modal"><ExportPanel {...rest} /></Modal>;

Object.assign(window, { ExportPanel, ScheduleExportDialog, svgToPng, printHtml });
