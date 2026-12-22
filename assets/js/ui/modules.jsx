/**
 * BIM2SIM modules: the registry behind the left navigation, the Overview (start page and
 * project dashboard) and Settings. Every figure shown comes from the loaded model.
 */

const MODULES = [
  { id: 'overview', label: 'Overview', icon: 'Dashboard' },
  { id: 'viewer', label: 'IFC Viewer', icon: 'Cube' },
  {
    id: 'quantities', label: 'Quantities', title: 'Quantities', icon: 'Material',
    summary: 'Every building element with its materials, quantities and mass, traceable to its GlobalId and to where each value comes from.',
  },
  { id: 'activities', label: 'Activities', title: 'Activities', icon: 'Activities', summary: 'Groups the elements into construction activities and gives each one a duration.' },
  { id: 'sequencing', label: 'Sequencing', title: 'Sequencing', icon: 'Sequence', summary: 'Proposes which activity must come before which, and lets you review every link.' },
  { id: 'gantt', label: 'Gantt', title: 'Gantt', icon: 'Gantt', summary: 'The schedule as a Gantt chart that you can edit by hand.' },
  { id: 'simulation', label: '4D Simulation', title: '4D Simulation', icon: 'Simulation', summary: 'Plays the schedule on the 3D model, with progress, quantities and cost to date.' },
  {
    id: 'reports', label: 'Export & Reports', title: 'Export & Reports', icon: 'Report',
    summary: 'Video, Gantt chart, IFC file with the schedule, data files, and a printable report with methods, results and assumptions.',
  },
];

const SETTINGS_MODULE = { id: 'settings', label: 'Settings', icon: 'Settings' };

function moduleById(id) {
  return MODULES.find(m => m.id === id) || (id === SETTINGS_MODULE.id ? SETTINGS_MODULE : MODULES[0]);
}

// ---------------------------------------------------------------------------
// Left navigation
// ---------------------------------------------------------------------------
function ModuleNav({ active, onChange, collapsed, onToggleCollapsed }) {
  const item = (m) => {
    const Icon = Icons[m.icon];
    return (
      <li key={m.id}>
        <button type="button" className="modnav-item" aria-current={active === m.id ? 'page' : undefined} title={collapsed ? `${m.title || m.label}` : undefined} onClick={() => onChange(m.id)}>
          <Icon size={17} />
          <span className="modnav-label">{m.label}</span>
        </button>
      </li>
    );
  };
  return (
    <nav className="modnav" aria-label="Modules" data-collapsed={collapsed}>
      <ul className="modnav-list">{MODULES.map(item)}</ul>
      <ul className="modnav-list modnav-foot">
        {item(SETTINGS_MODULE)}
        <li>
          <button type="button" className="modnav-item modnav-collapse" onClick={onToggleCollapsed} aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'} title={collapsed ? 'Expand navigation' : 'Collapse navigation'}>
            <Icons.PanelLeft size={17} />
            <span className="modnav-label">Collapse</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}

// ---------------------------------------------------------------------------
// Overview: start page without a model, project dashboard with one
// ---------------------------------------------------------------------------
const WORKFLOW = [
  { id: 'viewer', step: 'Open', text: 'Open an IFC model and explore it' },
  { id: 'quantities', step: 'Measure', text: 'Read quantities and materials' },
  { id: 'activities', step: 'Plan', text: 'Group elements into activities' },
  { id: 'sequencing', step: 'Link', text: 'Set the construction order' },
  { id: 'gantt', step: 'Schedule', text: 'Edit dates on the Gantt chart' },
  { id: 'simulation', step: 'Simulate', text: 'Play the schedule in 3D' },
  { id: 'reports', step: 'Export', text: 'Save reports and files' },
];

function WorkflowStrip({ onOpenModule }) {
  return (
    <ol className="workflow" aria-label="Workflow from IFC model to 4D simulation">
      {WORKFLOW.map((w, i) => {
        const m = moduleById(w.id);
        const Icon = Icons[m.icon];
        return (
          <li key={w.id}>
            <button type="button" onClick={() => onOpenModule(w.id)}>
              <span className="wf-num">{i + 1}</span>
              <span className="wf-icon"><Icon size={18} /></span>
              <span className="wf-step">{w.step}</span>
              <span className="wf-text">{w.text}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function formatBytes(bytes) {
  if (bytes == null) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatWhen(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function StartPage({ samples, onImport, onLoadSample, onLoadFile, recent, onOpenProject, onDeleteProject, onOpenModule, storeError }) {
  const [over, setOver] = useState(false);
  return (
    <div className="page start-page" onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={e => { if (e.currentTarget === e.target) setOver(false); }} onDrop={e => {
      e.preventDefault();
      setOver(false);
      const file = e.dataTransfer?.files?.[0];
      if (file) onLoadFile(file, 'Dropped');
    }}>
      <div className="page-inner">
        <section className="hero">
          <div className="hero-text">
            <p className="eyebrow"><Icons.Simulation size={14} /> 4D BIM in the browser</p>
            <h1>From IFC model to construction schedule and 4D simulation</h1>
            <p className="lead">Open an IFC file and press one button: BIM2SIM groups the elements into activities, links them, calculates dates and plays the construction in 3D. Then change anything by hand and export a video, a Gantt chart or the IFC file with the schedule. Your files are never uploaded.</p>
            <div className="hero-actions">
              <button type="button" className="btn btn-primary" onClick={onImport}><Icons.Upload size={15} /> Import IFC</button>
              <button type="button" className="btn" onClick={() => onLoadSample(samples[0])}>Try a sample model</button>
            </div>
            <button type="button" className="dropzone" data-over={over} onClick={onImport}>
              <Icons.Upload size={18} />
              <span>Drop a <code>.ifc</code> file anywhere on this page</span>
              <span className="muted">IFC2x3, IFC4 or IFC4.3, read locally with web-ifc</span>
            </button>
          </div>
          <section className="card recent" aria-label="Local projects">
            <h2><Icons.FolderOpen size={16} /> Local projects</h2>
            {storeError ? <p className="muted">{storeError}</p>
              : !recent ? <p className="muted">Reading the local project store…</p>
                : recent.length === 0 ? <p className="muted">No saved projects yet. Import a model; with autosave on, the project is saved in this browser as you work.</p>
                  : (
                    <ul className="recent-list">
                      {recent.slice(0, 6).map(p => (
                        <li key={p.id}>
                          <button type="button" className="recent-open" onClick={() => onOpenProject(p.id)}>
                            <span className="recent-name">{p.name}</span>
                            <span className="recent-meta">{projectSourceText(p)} · {formatWhen(p.updatedAt)}</span>
                          </button>
                          <IconButton icon={Icons.Trash} label={`Delete ${p.name}`} size={14} className="sm" onClick={() => onDeleteProject(p)} />
                        </li>
                      ))}
                    </ul>
                  )}
          </section>
        </section>

        <section aria-label="Workflow">
          <h2 className="section-h">Workflow</h2>
          <WorkflowStrip onOpenModule={onOpenModule} />
        </section>

        <section aria-label="Sample models">
          <h2 className="section-h">Samples</h2>
          <div className="sample-grid">
            {samples.map(smp => (
              <article key={smp.id} className="card sample-card">
                <div className="sample-head">
                  <Icons.Building size={18} />
                  <h3>{smp.name}</h3>
                  <span className="mono muted">{smp.size}</span>
                </div>
                <p>{smp.facts}</p>
                <p className="sample-credit"><a href={smp.creditUrl} target="_blank" rel="noopener noreferrer">{smp.credit}</a></p>
                <div className="sample-actions">
                  <button type="button" className="btn btn-sm" onClick={() => onLoadSample(smp)}>{smp.bundled ? 'Open' : 'Download and open'}</button>
                  {smp.downloadable && <a className="btn btn-sm btn-ghost" href={smp.url} download={smp.file}><Icons.Download size={14} /> Download .ifc</a>}
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

/** The IFC file a stored project is built on, for project lists. */
function projectSourceText(p) {
  return (p.models || []).map(m => m.fileName).join(', ') || 'No model';
}

/** Horizontal bars for one measure (a count), sorted by the caller. One hue; the label carries identity. */
function CountBars({ rows, total, onPick, unit = 'elements' }) {
  const max = Math.max(1, ...rows.map(r => r.value));
  return (
    <ul className="countbars">
      {rows.map(r => (
        <li key={r.id}>
          <button type="button" onClick={() => onPick(r)} title={`${r.label}: ${r.value.toLocaleString()} ${unit}${total ? ` (${Math.round((r.value / total) * 100)}%)` : ''}. Click to show them in the IFC Viewer.`}>
            <span className="cb-label">{r.label}</span>
            <span className="cb-track"><span className="cb-bar" style={{ width: `${(r.value / max) * 100}%` }} /></span>
            <span className="cb-value mono">{r.value.toLocaleString()}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function ReadinessRow({ label, have, total, note, missingIds, onShowMissing }) {
  if (have == null) {
    return <li className="ready-row"><span className="ready-label">{label}</span><span className="muted">Indexing…</span></li>;
  }
  const pct = total ? have / total : 0;
  const level = pct >= 0.95 ? 'good' : pct >= 0.5 ? 'partial' : 'low';
  const word = { good: 'Good', partial: 'Partial', low: 'Low' }[level];
  const I = level === 'good' ? Icons.Check : Icons.Alert;
  return (
    <li className="ready-row" data-level={level}>
      <span className="ready-label">{label}{note && <span className="ready-note">{note}</span>}</span>
      <span className="ready-meter" aria-hidden="true"><span style={{ width: `${pct * 100}%` }} /></span>
      <span className="ready-value mono">{have.toLocaleString()} / {total.toLocaleString()}</span>
      <span className="ready-status"><I size={13} /> {word}</span>
      {missingIds && missingIds.length > 0
        ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => onShowMissing(missingIds)}>Show {missingIds.length.toLocaleString()} without</button>
        : <span />}
    </li>
  );
}

function ProjectDashboard({ project, model, summary, spatial, saveInfo, onOpenModule, onShowIds, stats, hasSchedule, onAuto }) {
  const s = summary;
  const total = s.physicalCount;
  const missing = (have) => {
    if (!have) return null;
    const set = new Set(have);
    return s.physicalIds.filter(id => !set.has(id));
  };
  const storeyRows = [...s.storeys].reverse().map(st => ({ id: st.id, label: st.name, value: st.ids.length, ids: st.ids }));
  if (s.noStorey.length) storeyRows.push({ id: 'none', label: 'Not in a storey', value: s.noStorey.length, ids: s.noStorey });
  const src = project.models[0];
  return (
    <div className="page">
      <div className="page-inner">
        <header className="page-head dash-head">
          <span className="page-icon"><Icons.Dashboard size={22} /></span>
          <div className="dash-title">
            <h1>{project.name}</h1>
            <p className="page-sub">
              <span className="mono">{model.fileName}</span> · {model.schemaVersion} · {formatBytes(model.fileSize)}
              {model.project && model.project.name ? <> · IFC project “{model.project.name}”</> : null}
            </p>
          </div>
          <div className="btn-row head-actions">
            <button type="button" className="btn" onClick={() => onOpenModule('viewer')}><Icons.Cube size={15} /> Open in IFC Viewer</button>
            {hasSchedule ? <button type="button" className="btn btn-primary" onClick={() => onOpenModule('gantt')}><Icons.Gantt size={15} /> Open the schedule</button> : <button type="button" className="btn btn-primary" onClick={onAuto}><Icons.Play size={15} /> Auto-generate 4D</button>}
          </div>
        </header>

        <div className="kpis">
          <div className="kpi"><span className="kpi-v mono">{total.toLocaleString()}</span><span className="kpi-k">Physical elements</span></div>
          <div className="kpi"><span className="kpi-v mono">{s.withGeometry.toLocaleString()}</span><span className="kpi-k">With 3D geometry</span></div>
          <div className="kpi"><span className="kpi-v mono">{model.storeys.length}</span><span className="kpi-k">Storeys</span></div>
          <div className="kpi"><span className="kpi-v mono">{s.classCount}</span><span className="kpi-k">IFC classes</span></div>
          <div className="kpi"><span className="kpi-v mono">{s.typeObjects.toLocaleString()}</span><span className="kpi-k">Type objects</span></div>
        </div>

        {stats && (
          <section aria-label="Module status">
            <h2 className="section-h">Modules</h2>
            <ModuleCards stats={stats} onOpenModule={onOpenModule} />
          </section>
        )}

        <div className="dash-grid">
          <section className="card">
            <HeadTip as="h2" className="" title="Elements by category" tip="Physical elements grouped by the discipline of their IFC class. Click a bar to show those elements in the IFC Viewer." />
            <CountBars rows={s.groups.map(g => ({ id: g.id, label: g.name, value: g.ids.length, ids: g.ids }))} total={total} onPick={r => onShowIds(r.ids)} />
          </section>
          <section className="card">
            <HeadTip as="h2" className="" title="Elements by storey" tip="Physical elements contained in each storey (IfcRelContainedInSpatialStructure), top storey first. Click a bar to show them in the IFC Viewer." />
            <CountBars rows={storeyRows} total={total} onPick={r => onShowIds(r.ids)} />
          </section>
          <section className="card span-2">
            <HeadTip as="h2" className="" title="Data readiness" tip="Which elements carry the IFC information that quantities and the schedule build on. This counts whether the information is present, not whether it is correct or complete." />
            <ul className="ready-list">
              <ReadinessRow label="Material association" note="IfcRelAssociatesMaterial on the element or its type" have={s.withMaterial && s.withMaterial.length} total={total} missingIds={missing(s.withMaterial)} onShowMissing={onShowIds} />
              <ReadinessRow label="Property sets" note="on the element or its type" have={s.withProperties && s.withProperties.length} total={total} missingIds={missing(s.withProperties)} onShowMissing={onShowIds} />
              <ReadinessRow label="Classification reference" note="IfcRelAssociatesClassification" have={s.withClassification && s.withClassification.length} total={total} missingIds={missing(s.withClassification)} onShowMissing={onShowIds} />
              <ReadinessRow label="Contained in a storey" have={total - s.noStorey.length} total={total} missingIds={s.noStorey} onShowMissing={onShowIds} />
              <ReadinessRow label="Unique GlobalId" note="the stable identity every record links to" have={total - s.duplicateGlobalIds.length - s.missingGlobalIds.length} total={total} missingIds={[...s.duplicateGlobalIds, ...s.missingGlobalIds]} onShowMissing={onShowIds} />
            </ul>
          </section>
          <section className="card">
            <h2>Project</h2>
            <dl className="facts">
              <div><dt>Last saved</dt><dd>{saveInfo}</dd></div>
              <div><dt>Created</dt><dd>{formatWhen(project.createdAt)}</dd></div>
              <div><dt>Source model</dt><dd className="mono">{src ? src.fileName : model.fileName}</dd></div>
              <div><dt>SHA-256</dt><dd className="mono" title={src ? src.sha256 : ''}>{src && src.sha256 ? `${src.sha256.slice(0, 16)}…` : 'Computed on first save'}</dd></div>
              <div><dt>Project format</dt><dd className="mono">{project.format} v{project.version}</dd></div>
              <div><dt>Floor plans</dt><dd>{spatial ? `${spatial.levels.filter(l => l.floorY != null).length} levels, ${spatial.spaces.size} rooms` : 'Indexing…'}</dd></div>
            </dl>
          </section>
          <section className="card">
            <h2>Most frequent IFC classes</h2>
            <table className="dtbl compact">
              <thead><tr><th>Class</th><th className="num">Elements</th></tr></thead>
              <tbody>
                {s.classes.slice(0, 8).map(([cls, n]) => (
                  <tr key={cls} onClick={() => onShowIds(model.byClass.get(cls) || [])} title="Show in the IFC Viewer">
                    <td><span className="class-chip"><span className="swatch" style={{ background: CLASS_COLOR(cls) }} /><span>{friendlyClass(cls)}</span> <span className="mono muted">{cls}</span></span></td>
                    <td className="num mono">{n.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>

      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
/**
 * Visitor counter of the site owner (Flag Counter). It is a picture on a server of flagcounter.com, and
 * every request for it counts one visit, so the app asks for it once when the page opens, whichever link
 * led there. Copies on this computer are not counted. No model or project data is sent.
 */
const VISITOR_COUNTER = {
  page: 'https://info.flagcounter.com/9lhY',
  image: 'https://s05.flagcounter.com/count2/9lhY/bg_FFFFFF/txt_000000/border_CCCCCC/columns_8/maxflags_250/viewers_0/labels_1/pageviews_0/flags_0/percent_0/',
};
function countVisit(host) {
  if (!host || /^(localhost|127\.|\[::1\])/.test(host)) return false;
  new Image().src = VISITOR_COUNTER.image;
  return true;
}

function VisitorCard() {
  const [failed, setFailed] = useState(false);
  return (
    <section className="card settings-card">
      <h2>Visitors</h2>
      <p className="muted">Countries of the people who opened this site. Flag Counter counts them by IP address; your models are not sent.</p>
      <a className="visitor-counter" href={VISITOR_COUNTER.page} target="_blank" rel="noopener noreferrer">
        {failed ? 'Open the visitor statistics' : <img src={VISITOR_COUNTER.image} alt="Flag Counter: visitors by country" onError={() => setFailed(true)} />}
      </a>
      {failed && <p className="muted">The counter did not load. An ad blocker may be stopping it.</p>}
    </section>
  );
}

function SettingsPage({ prefs, setPrefs, themePref, setThemePref, onClearProjects, onResetLayout, toast }) {
  const [usage, setUsage] = useState(null);
  const [estimate, setEstimate] = useState(null);
  const refresh = useCallback(() => {
    ProjectStore.usage().then(setUsage).catch(err => setUsage({ error: err.message }));
    if (navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then(setEstimate).catch(() => setEstimate(null));
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  const set = (k, v) => setPrefs(p => ({ ...p, [k]: v }));
  return (
    <div className="page">
      <div className="page-inner page-narrow">
        <header className="page-head">
          <span className="page-icon"><Icons.Settings size={22} /></span>
          <div><h1>Settings</h1><p className="page-sub">Stored in this browser only.</p></div>
        </header>

        <section className="card settings-card">
          <h2>Appearance</h2>
          <div className="setting">
            <div><div className="setting-k">Theme</div><div className="setting-sub">System follows your operating system.</div></div>
            <div className="seg" role="group" aria-label="Theme">
              {[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => <button key={v} type="button" aria-pressed={themePref === v} onClick={() => setThemePref(v)}>{l}</button>)}
            </div>
          </div>
        </section>

        <section className="card settings-card">
          <h2>Projects</h2>
          <label className="setting">
            <div><div className="setting-k">Autosave</div><div className="setting-sub">Save the project to this browser a few seconds after each change.</div></div>
            <input type="checkbox" className="switch" checked={prefs.autosave} onChange={e => set('autosave', e.target.checked)} />
          </label>
          <label className="setting">
            <div><div className="setting-k">Autosave delay</div><div className="setting-sub">Seconds to wait after the last change.</div></div>
            <select value={prefs.autosaveDelay} disabled={!prefs.autosave} onChange={e => set('autosaveDelay', Number(e.target.value))}>
              {[2, 5, 10, 30].map(n => <option key={n} value={n}>{n} s</option>)}
            </select>
          </label>
        </section>

        <section className="card settings-card">
          <h2>IFC Viewer</h2>
          <label className="setting">
            <div><div className="setting-k">Show axes</div></div>
            <input type="checkbox" className="switch" checked={prefs.showAxes} onChange={e => set('showAxes', e.target.checked)} />
          </label>
          <label className="setting">
            <div><div className="setting-k">Edge lines</div><div className="setting-sub">Outlines every element; slower on large models.</div></div>
            <input type="checkbox" className="switch" checked={prefs.showEdges} onChange={e => set('showEdges', e.target.checked)} />
          </label>
          <div className="setting">
            <div><div className="setting-k">Panel layout</div><div className="setting-sub">Panel widths, the bottom panel and the navigation width.</div></div>
            <button type="button" className="btn btn-sm" onClick={onResetLayout}><Icons.Reset size={14} /> Reset layout</button>
          </div>
        </section>

        <section className="card settings-card">
          <h2>Local storage</h2>
          <div className="setting">
            <div>
              <div className="setting-k">Saved projects</div>
              <div className="setting-sub">
                {!usage ? 'Reading…' : usage.error ? usage.error : `${plural(usage.projects, 'project')}, ${plural(usage.files, 'stored file')} (${formatBytes(usage.fileBytes)})`}
                {estimate && estimate.quota ? ` · browser storage used ${formatBytes(estimate.usage)} of ${formatBytes(estimate.quota)}` : ''}
              </div>
            </div>
            <button type="button" className="btn btn-sm btn-danger" disabled={!usage || usage.error || usage.projects === 0} onClick={async () => { if (await onClearProjects()) refresh(); }}><Icons.Trash size={14} /> Delete all</button>
          </div>
        </section>

        <VisitorCard />

        <section className="card settings-card">
          <h2>About</h2>
          <p>{APP_INFO.name} {APP_INFO.version} · project format v{PROJECT_VERSION} · web-ifc 0.0.35 · Three.js 0.160 · React 18.3</p>
          <p className="muted">Open source under the MIT licence. All processing runs in this browser; there is no server.</p>
        </section>
      </div>
    </div>
  );
}

Object.assign(window, { MODULES, SETTINGS_MODULE, moduleById, ModuleNav, StartPage, ProjectDashboard, SettingsPage, countVisit, WorkflowStrip, formatBytes, formatWhen, projectSourceText });
