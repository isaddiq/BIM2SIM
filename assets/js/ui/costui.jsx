/**
 * Cost settings: unit rates per IFC class, the project country with its price factor, price year,
 * currency, and the breakdown that shows every factor with its source and date.
 * It never invents a rate: a class without one has no cost, and the example rates say so.
 */

/** Costs of the current schedule; loads the dated indices once there is something to price. */
function useCosts({ schedule, takeoff, project, setProject }) {
  const settings = (project.modules && project.modules.cost) || null;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const wanted = !!settings;
  useEffect(() => { if (wanted && !data) siteData('cost-indices.json').then(d => { setData(d); setError(null); }, err => setError(err.message)); }, [wanted, data]);
  const setSettings = useCallback((f) => setProject(p => { const cur = (p.modules && p.modules.cost) || defaultCostSettings(); return { ...p, modules: { ...p.modules, cost: typeof f === 'function' ? f(cur) : f } }; }), [setProject]);
  const costs = useMemo(() => (schedule && takeoff && settings && Object.keys(settings.rates).length ? computeCosts(schedule, takeoff, settings, data) : null), [schedule, takeoff, settings, data]);
  return { settings: settings || defaultCostSettings(), setSettings, data, error, costs: costs && costs.any ? costs : null, all: costs };
}

function CostBreakdown({ cost, currency }) {
  return (
    <div className="cost-break">
      <div className="prov-head"><span className="prov-k">Indicative cost</span><span className="prov-v mono">{formatMoney(cost.value, currency)}</span></div>
      {cost.lines.map(l => (
        <div key={l.ifcClass} className="prov">
          <div className="prov-meta"><span>{classLabel(l.ifcClass)}: {fmtNum(l.quantity, 1)} {l.unit} × {formatMoney(l.rate.value, l.rate.currency)}</span> <Prov source={l.rate.source} detail={l.rate.note} /></div>
          {l.factors.map(f => <div key={f.id} className="cost-factor"><span className="mono">× {f.value.toFixed(3)}</span> <span>{f.label}</span><span className="muted">{f.source}{f.date ? `, ${f.date}` : ''}</span></div>)}
        </div>
      ))}
      {cost.missing.map((m, i) => <div key={i} className="prov-warn"><Icons.Alert size={12} /> {m}</div>)}
      <p className="pane-note">{COST_CAVEAT}</p>
    </div>
  );
}

function CostDialog({ cost, schedule, takeoff, bytes, onClose, toast }) {
  const { settings, setSettings, data, all } = cost;
  const [guess, setGuess] = useState(null);
  const [report, setReport] = useState(null);
  const fileRef = useRef(null);
  useEffect(() => {
    setSettings(s => s); // creates the settings, which loads the indices
    if (settings.country || !bytes) return;
    const at = siteLocation(stepText(bytes));
    if (!at || at.lat == null || (at.lat === 0 && at.lon === 0)) { setGuess({ none: true, address: at && at.country }); return; }
    siteData('countries.json').then(d => { const c = countryAt(at.lat, at.lon, d.outlines); setGuess(c ? { ...c, at } : { none: true, address: at.country }); }, () => setGuess({ none: true }));
  }, []);
  const countries = data ? Object.entries(data.countries).sort((a, b) => a[1].name.localeCompare(b[1].name)) : [];
  const years = data ? [...new Set(Object.values(data.escalation).flatMap(e => Object.keys(e.values)))].sort().reverse() : [];
  const classes = [...new Set(takeoff.items.map(i => baseClass(i.ifcClass)))].sort();
  const choose = (code, source) => setSettings(s => ({ ...s, country: code || null, countrySource: code ? source : null, currency: s.countrySource ? s.currency : COUNTRY_CURRENCY[code] || s.currency }));
  const base = Object.values(settings.rates)[0];
  const setRate = (cls, patch) => setSettings(s => {
    const cur = s.rates[cls] || { measure: DEFAULT_MEASURES[cls] || 'count', value: 0, currency: s.currency, country: s.country, year: new Date().getFullYear(), note: null };
    return { ...s, rates: { ...s.rates, [cls]: { ...cur, ...patch, source: 'user', note: patch.note !== undefined ? patch.note : cur.note === RATE_NOTE ? null : cur.note } } };
  });
  const clear = (cls) => setSettings(s => { const rates = { ...s.rates }; delete rates[cls]; return { ...s, rates }; });
  const sample = settings.country || base ? costFactors(base || { currency: settings.currency, country: settings.country, year: null }, settings, data) : null;
  const importCsv = async (file) => {
    const r = readRatesCsv(await readTextFile(file), { currency: settings.currency, country: settings.country, year: new Date().getFullYear() });
    setSettings(s => ({ ...s, rates: { ...s.rates, ...r.rates } }));
    if (r.errors.length || r.warnings.length) setReport({ title: 'Rates imported', subtitle: plural(Object.keys(r.rates).length, 'rate'), errors: r.errors, warnings: r.warnings });
    else toast({ kind: 'ok', msg: `${plural(Object.keys(r.rates).length, 'rate')} imported` });
  };
  return (
    <Modal title="Cost" subtitle="Quantity × your unit rate × country factor × price escalation × exchange rate" onClose={onClose} wide>
      <p className="cost-caveat"><Icons.Info size={14} /> {COST_CAVEAT}</p>
      <div className="cost-grid">
        <label><span className="field-label">Project country {settings.countrySource && <Prov source={settings.countrySource} />}</span>
          <select className="text-input" value={settings.country || ''} onChange={e => choose(e.target.value, 'user')}><option value="">Not chosen</option>{countries.map(([c, v]) => <option key={c} value={c}>{v.name}</option>)}</select>
        </label>
        <label><span className="field-label">Currency</span><select className="text-input" value={settings.currency} onChange={e => setSettings(s => ({ ...s, currency: e.target.value }))}>{(data ? Object.keys(data.fx.rates).sort() : [settings.currency]).map(c => <option key={c}>{c}</option>)}</select></label>
        <label><span className="field-label">Price year</span><select className="text-input" value={settings.year || ''} onChange={e => setSettings(s => ({ ...s, year: Number(e.target.value) || null }))}><option value="">Year of each rate</option>{years.map(y => <option key={y}>{y}</option>)}</select></label>
        <label><span className="field-label">Your price factor</span><CommitInput label="Your price factor" value={settings.userFactor || ''} number min={0.01} max={100} placeholder="none" onCommit={v => setSettings(s => ({ ...s, userFactor: v }))} /></label>
      </div>
      {!settings.country && guess && (guess.none
        ? <p className="pane-note">The site in the file has no usable coordinates{guess.address ? ` (its address says “${guess.address}”)` : ''}. Choose the country above.</p>
        : <p className="pane-note">The site coordinates in the file ({guess.at.lat.toFixed(2)}, {guess.at.lon.toFixed(2)}) are {guess.near ? 'close to' : 'in'} {data && data.countries[guess.code] ? data.countries[guess.code].name : guess.code}. <button type="button" className="link-btn" onClick={() => choose(guess.code, 'ifc-file')}>Use it</button> The lookup ran on this device.</p>)}
      {cost.error && <p className="prov-warn"><Icons.Alert size={13} /> The price indices could not be loaded ({cost.error}).</p>}
      {sample && (sample.parts.length > 0 || sample.missing.length > 0) && (
        <table className="dtbl compact plain"><thead><tr><th>Factor</th><th className="num">Value</th><th>Calculation</th><th>Source and date</th></tr></thead>
          <tbody>{sample.parts.map(p => <tr key={p.id}><td>{p.label}</td><td className="num mono">{p.value.toFixed(3)}</td><td className="mono">{p.detail}</td><td className="wrap">{p.source}{p.date ? `, ${p.date}` : ''}</td></tr>)}{sample.missing.map((m, i) => <tr key={`m${i}`}><td colSpan={4} className="wrap"><span className="prov-warn"><Icons.Alert size={12} /> {m}</span></td></tr>)}</tbody></table>
      )}
      <div className="cost-tools">
        <h3 className="report-h">Unit rates</h3>
        <span className="bp-spacer" />
        <button type="button" className="btn btn-sm" onClick={() => setSettings(s => ({ ...s, rates: { ...exampleCostRates(), ...Object.fromEntries(Object.entries(s.rates).filter(([, r]) => r.source !== 'auto-default')) } }))}>Load example rates</button>
        <button type="button" className="btn btn-sm" onClick={() => fileRef.current.click()}><Icons.Upload size={14} /> Import CSV</button>
        <button type="button" className="btn btn-sm" disabled={!Object.keys(settings.rates).length} onClick={() => download(ratesCsv(settings.rates), 'bim2sim-rates.csv', 'text/csv')}><Icons.Download size={14} /> Export CSV</button>
        <input ref={fileRef} type="file" accept=".csv" hidden onChange={e => { const f = e.target.files[0]; e.target.value = ''; if (f) importCsv(f); }} />
      </div>
      {all && all.example && <p className="prov-warn"><Icons.Alert size={13} /> Some costs use example rates. They are invented; replace them with project data.</p>}
      <table className="dtbl compact plain">
        <thead><tr><th>IFC class</th><th>Rate</th><th>Per</th><th>Currency</th><th>Country</th><th>Year</th><th>Reference</th><th>Source</th><th /></tr></thead>
        <tbody>{classes.map(c => {
          const r = settings.rates[c];
          return (
            <tr key={c}><td className="mono">{c}</td>
              <td><CommitInput label={`Unit rate of ${c}`} value={r ? r.value : ''} number min={0.0001} placeholder="no rate" onCommit={v => (v == null ? clear(c) : setRate(c, { value: v }))} /></td>
              <td>{r ? <select className="text-input" aria-label={`Unit of ${c}`} value={r.measure} onChange={e => setRate(c, { measure: e.target.value })}>{Object.values(MEASURES).map(m => <option key={m.id} value={m.id}>{m.unit}</option>)}</select> : <span className="muted">{MEASURES[DEFAULT_MEASURES[c] || 'count'].unit}</span>}</td>
              <td>{r ? <select className="text-input" aria-label={`Currency of ${c}`} value={r.currency} onChange={e => setRate(c, { currency: e.target.value })}>{(data ? Object.keys(data.fx.rates).sort() : [r.currency]).map(x => <option key={x}>{x}</option>)}</select> : null}</td>
              <td>{r ? <select className="text-input" aria-label={`Country of ${c}`} value={r.country || ''} onChange={e => setRate(c, { country: e.target.value || null })}><option value="">as project</option>{countries.map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}</select> : null}</td>
              <td>{r ? <CommitInput label={`Year of ${c}`} value={r.year || ''} number integer min={1990} max={2100} onCommit={v => setRate(c, { year: v })} /> : null}</td>
              <td>{r ? <CommitInput label={`Reference of ${c}`} value={r.source === 'auto-default' ? '' : r.note || ''} placeholder={r.note || 'Where it comes from'} onCommit={v => setRate(c, { note: v })} /> : null}</td>
              <td>{r ? <Prov source={r.source} detail={r.note} /> : <span className="muted">no rate</span>}</td>
              <td>{r && <IconButton icon={Icons.X} label={`Remove the rate of ${c}`} size={12} className="sm" onClick={() => clear(c)} />}</td></tr>
          );
        })}</tbody>
      </table>
      <p className="cost-total">{all && all.any ? <>Total <strong className="mono">{formatMoney(all.total, all.currency)}</strong> for {all.priced} of {plural(all.of, 'activity', 'activities')} with elements</> : 'No cost yet: enter, import or load rates.'}</p>
      {all && all.missing.length > 0 && <details><summary>{plural(all.missing.length, 'gap')} in the estimate</summary><ul className="report-list">{all.missing.slice(0, 60).map((m, i) => <li key={i}>{m}</li>)}</ul></details>}
      {data && <p className="pane-note">Index snapshot of {data.retrieved}. {Object.values(data.sources).map(s => `${s.name} (${s.licence})`).join('. ')}.</p>}
      <div className="modal-actions"><button type="button" className="btn btn-primary" onClick={onClose}>Done</button></div>
      {report && <ImportReportDialog report={report} onClose={() => setReport(null)} />}
    </Modal>
  );
}

Object.assign(window, { useCosts, CostBreakdown, CostDialog });
