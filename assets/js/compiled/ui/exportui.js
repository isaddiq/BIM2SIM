(() => {
  async function svgToPng(svg, scale) {
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    try {
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error("The chart could not be drawn."));
        img.src = url;
      });
      const w = img.naturalWidth, h = img.naturalHeight;
      const k = Math.min(scale, 16e3 / w, 16e3 / h, Math.sqrt(24e7 / (w * h)));
      const c = document.createElement("canvas");
      c.width = Math.round(w * k);
      c.height = Math.round(h * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise((resolve, reject) => c.toBlob((b) => b ? resolve(b) : reject(new Error("The picture is too large for this browser.")), "image/png"));
      return { blob, width: c.width, height: c.height, scale: k };
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  function printHtml(html, toast) {
    const w = window.open("", "_blank");
    if (!w) {
      toast({ kind: "error", msg: "Allow pop-ups to print" });
      return;
    }
    w.document.write(html.replace("</body>", "<script>setTimeout(function(){window.print()},300)<\/script></body>"));
    w.document.close();
  }
  const ExportItem = ({ icon: Icon, title, sub, onClick, disabled, busy }) => /* @__PURE__ */ React.createElement("button", { type: "button", className: "choice", onClick, disabled: disabled || busy }, busy ? /* @__PURE__ */ React.createElement("span", { className: "spinner sm" }) : /* @__PURE__ */ React.createElement(Icon, { size: 18 }), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("strong", null, title), /* @__PURE__ */ React.createElement("span", { className: "muted" }, sub)));
  function GanttExport({ schedule, plan, costs, project, fileName, toast }) {
    const [o, setO] = useState({ zoom: "fit", rows: "all", links: true, critical: true, costs: false });
    const [scale, setScale] = useState(2), [paper, setPaper] = useState("a4");
    const patch = (p) => setO((s) => ({ ...s, ...p }));
    const options = () => ({ title: project, zoom: o.zoom, links: o.links && o.rows === "all", critical: o.critical, costs: o.costs ? costs : null, collapsed: o.rows === "groups" ? summaryGroups(schedule, plan) : null });
    const name = `${safeFileName(project)}-gantt`;
    const check = (id, label, disabled) => /* @__PURE__ */ React.createElement("label", { className: "check-field" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: o[id] && !disabled, disabled, onChange: (e) => patch({ [id]: e.target.checked }) }), " ", label);
    const png = async () => {
      try {
        const r = await svgToPng(ganttSvg(schedule, plan, options()), scale);
        download(r.blob, `${name}.png`, "image/png");
        toast({ kind: "ok", msg: `Gantt chart saved, ${r.width} \xD7 ${r.height} pixels`, sub: r.scale < scale - 0.01 ? "Smaller than chosen: the browser limits the size of a picture. The SVG has no limit." : void 0 });
      } catch (e) {
        toast({ kind: "error", msg: "The Gantt chart could not be saved", sub: e.message });
      }
    };
    return /* @__PURE__ */ React.createElement("div", { className: "export-card" }, /* @__PURE__ */ React.createElement("div", { className: "export-options" }, /* @__PURE__ */ React.createElement("label", null, "Time scale ", /* @__PURE__ */ React.createElement("select", { className: "text-input", "aria-label": "Time scale", value: o.zoom, onChange: (e) => patch({ zoom: e.target.value }) }, /* @__PURE__ */ React.createElement("option", { value: "fit" }, "Fit the width"), Object.entries(GANTT_ZOOM).map(([id, z]) => /* @__PURE__ */ React.createElement("option", { key: id, value: id }, z.label)))), /* @__PURE__ */ React.createElement("label", null, "Rows ", /* @__PURE__ */ React.createElement("select", { className: "text-input", "aria-label": "Rows", value: o.rows, onChange: (e) => patch({ rows: e.target.value }) }, /* @__PURE__ */ React.createElement("option", { value: "all" }, "All activities"), /* @__PURE__ */ React.createElement("option", { value: "groups" }, "Storeys and trades only"))), check("links", "Links", o.rows !== "all"), check("critical", "Critical path"), check("costs", "Cost", !costs)), /* @__PURE__ */ React.createElement("div", { className: "export-buttons" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn", onClick: () => {
      download(ganttSvg(schedule, plan, options()), `${name}.svg`, "image/svg+xml");
      toast({ kind: "ok", msg: "Gantt chart saved as SVG" });
    } }, /* @__PURE__ */ React.createElement(Icons.Download, { size: 15 }), " SVG"), /* @__PURE__ */ React.createElement("span", { className: "btn-pair" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn", onClick: png }, /* @__PURE__ */ React.createElement(Icons.Download, { size: 15 }), " PNG"), /* @__PURE__ */ React.createElement("select", { className: "text-input", "aria-label": "Scale of the PNG", value: scale, onChange: (e) => setScale(Number(e.target.value)) }, [1, 2, 4].map((k) => /* @__PURE__ */ React.createElement("option", { key: k, value: k }, k, "\xD7")))), /* @__PURE__ */ React.createElement("span", { className: "btn-pair" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn", onClick: () => printHtml(ganttPrintHtml(schedule, plan, { ...options(), paper, project, fileName }), toast) }, /* @__PURE__ */ React.createElement(Icons.Report, { size: 15 }), " Print or PDF"), /* @__PURE__ */ React.createElement("select", { className: "text-input", "aria-label": "Paper", value: paper, onChange: (e) => setPaper(e.target.value) }, Object.entries(GANTT_PAPER).map(([id, p]) => /* @__PURE__ */ React.createElement("option", { key: id, value: id }, p.label))))), /* @__PURE__ */ React.createElement("p", { className: "pane-note" }, "Printed pages are landscape, always fit the width, and repeat the time axis, the legend and a title block.", o.links ? " Links between two pages are not drawn." : ""));
  }
  function ExportPanel({ sched, costs, model, bytes, project, toast, onVideo, onPackage }) {
    const { schedule, plan } = sched;
    const [busy, setBusy] = useState(false);
    const [report, setReport] = useState(null);
    const title = projectTitle(project, model), base = safeFileName(title);
    const save = (text, ext, mime, label) => {
      download(text, `${base}-schedule.${ext}`, mime);
      toast({ kind: "ok", msg: `${label} saved` });
    };
    const source = { fileName: model.fileName };
    const writeIfc = async () => {
      setBusy(true);
      await new Promise((r) => setTimeout(r, 30));
      try {
        const out = writeIfcSchedule(bytes, model, schedule, plan);
        const wrong = checkIfcSchedule(out.bytes, schedule, plan);
        if (wrong.length) throw new Error(`The copy did not read back the same, so it was not saved: ${wrong.slice(0, 2).join("; ")}`);
        const name = `${model.fileName.replace(/\.ifc$/i, "")}-4d.ifc`;
        download(new Blob([out.bytes], { type: "application/x-step" }), name, "application/x-step");
        toast({ kind: "ok", msg: `${name} saved`, sub: `${plural(out.tasks, "task")}, ${plural(out.links, "link")}; read back and compared` });
        if (out.warnings.length) setReport({ title: "IFC file with the schedule", errors: [], warnings: out.warnings });
      } catch (e) {
        toast({ kind: "error", msg: "The IFC file could not be written", sub: e.message });
      } finally {
        setBusy(false);
      }
    };
    return /* @__PURE__ */ React.createElement("div", { className: "export-panel" }, /* @__PURE__ */ React.createElement("section", null, /* @__PURE__ */ React.createElement("h3", null, "4D simulation"), /* @__PURE__ */ React.createElement(ExportItem, { icon: Icons.Simulation, title: "Video, frames or pictures", sub: "MP4 or WebM up to 4K, with the date, legend, Gantt strip and progress curve. Encoded on this device.", onClick: onVideo })), /* @__PURE__ */ React.createElement("section", null, /* @__PURE__ */ React.createElement("h3", null, "Gantt chart"), /* @__PURE__ */ React.createElement(GanttExport, { schedule, plan, costs, project: title, fileName: model.fileName, toast })), /* @__PURE__ */ React.createElement("section", null, /* @__PURE__ */ React.createElement("h3", null, "Model with the schedule"), /* @__PURE__ */ React.createElement(ExportItem, { icon: Icons.Cube, title: "IFC file with tasks, dates and links", sub: bytes ? "A copy of your file with the schedule added. Everything already in the file stays as it is." : "The source file is not in this browser.", disabled: !bytes, busy, onClick: writeIfc })), /* @__PURE__ */ React.createElement("section", null, /* @__PURE__ */ React.createElement("h3", null, "Data files"), /* @__PURE__ */ React.createElement("div", { className: "choice-list export-files" }, /* @__PURE__ */ React.createElement(ExportItem, { icon: Icons.Code, title: "BIM2SIM schedule (JSON)", sub: "Everything, with the source of each value. Can be imported again.", onClick: () => save(scheduleJson(schedule, plan, { costs, source }), "json", "application/json", "Schedule (JSON)") }), /* @__PURE__ */ React.createElement(ExportItem, { icon: Icons.Table, title: "Table (CSV)", sub: "Dates, predecessors, quantities, cost and GlobalIds. Can be imported again.", onClick: () => save(scheduleCsv(schedule, plan, { costs }), "csv", "text/csv", "Table (CSV)") }), /* @__PURE__ */ React.createElement(ExportItem, { icon: Icons.Gantt, title: "Microsoft Project XML", sub: "Tasks, calendar, links and lags, with the GlobalIds in the notes.", onClick: () => save(scheduleMspdi(schedule, plan, { title: schedule.name }), "xml", "application/xml", "Project XML") }), /* @__PURE__ */ React.createElement(ExportItem, { icon: Icons.Sequence, title: "Link graph (Graphviz DOT)", sub: "Activities and links as a graph.", onClick: () => save(scheduleDot(schedule, plan), "dot", "text/vnd.graphviz", "Link graph") }), onPackage && /* @__PURE__ */ React.createElement(ExportItem, { icon: Icons.Package, title: "Project package (.zip)", sub: "Project, source IFC, schedule files and a manifest with every input.", onClick: onPackage }))), report && /* @__PURE__ */ React.createElement(ImportReportDialog, { report, onClose: () => setReport(null) }));
  }
  const ScheduleExportDialog = ({ onClose, ...rest }) => /* @__PURE__ */ React.createElement(Modal, { title: "Export", onClose, wide: true, className: "export-modal" }, /* @__PURE__ */ React.createElement(ExportPanel, { ...rest }));
  Object.assign(window, { ExportPanel, ScheduleExportDialog, svgToPng, printHtml });
})();
