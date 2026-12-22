/**
 * Indicative cost: quantity × unit rate × country factor × price escalation × exchange rate.
 * Every part keeps its source and date, and a class without a rate has no cost.
 *
 *   unit rate        yours (typed or CSV), or the example table when you load it
 *   country factor   construction price level of the project country ÷ that of the rate's country
 *                    (World Bank ICP 2021, already in one currency, so no exchange rate is hidden in it)
 *   escalation       construction price index, price year ÷ rate year (Eurostat, US BLS), or your factor
 *   exchange rate    European Central Bank reference rate, rate currency → your currency
 *
 * The indices come from dated snapshots in assets/data (scripts/refresh_cost_data.mjs).
 *
 * What it cannot do: the country factor is an economy-wide level for all construction. It knows
 * nothing about your site, tender, taxes, overheads or profit. No DOM here.
 */

const COST_CAVEAT = 'Indicative estimate. Country factors are economy-wide construction price levels, not project quotations.';
const EURO_COUNTRIES = ['AUT', 'BEL', 'BGR', 'HRV', 'CYP', 'EST', 'FIN', 'FRA', 'DEU', 'GRC', 'IRL', 'ITA', 'LVA', 'LTU', 'LUX', 'MLT', 'NLD', 'PRT', 'SVK', 'SVN', 'ESP', 'MNE'];
const COUNTRY_CURRENCY = { AUS: 'AUD', BRA: 'BRL', CAN: 'CAD', CHE: 'CHF', CHN: 'CNY', CZE: 'CZK', DNK: 'DKK', GBR: 'GBP', HKG: 'HKD', HUN: 'HUF', IDN: 'IDR', ISR: 'ILS', IND: 'INR', ISL: 'ISK', JPN: 'JPY', KOR: 'KRW', MEX: 'MXN', MYS: 'MYR', NOR: 'NOK', NZL: 'NZD', PHL: 'PHP', POL: 'PLN', ROU: 'RON', SWE: 'SEK', SGP: 'SGD', THA: 'THB', TUR: 'TRY', USA: 'USD', ZAF: 'ZAR', ...Object.fromEntries(EURO_COUNTRIES.map(c => [c, 'EUR'])) };

/** Example unit rates, EUR, Germany, 2024. Invented orders of magnitude for trying the module. */
const EXAMPLE_COST_RATES = {
  IfcPile: ['volume', 400], IfcFooting: ['volume', 350], IfcColumn: ['volume', 700], IfcBeam: ['length', 120], IfcMember: ['length', 90], IfcPlate: ['area', 110], IfcSlab: ['area', 140], IfcWall: ['area', 150], IfcCurtainWall: ['area', 750], IfcRoof: ['area', 180],
  IfcCovering: ['area', 65], IfcWindow: ['count', 900], IfcDoor: ['count', 650], IfcStair: ['count', 6000], IfcStairFlight: ['count', 4000], IfcRamp: ['count', 5000], IfcRailing: ['length', 180], IfcShadingDevice: ['count', 500], IfcPipeSegment: ['length', 45],
  IfcDuctSegment: ['length', 95], IfcCableCarrierSegment: ['length', 40], IfcCableSegment: ['length', 12], IfcFlowSegment: ['length', 60], IfcFlowTerminal: ['count', 250], IfcSanitaryTerminal: ['count', 700], IfcLightFixture: ['count', 180], IfcAirTerminal: ['count', 150],
  IfcUnitaryEquipment: ['count', 15000], IfcTransportElement: ['count', 45000], IfcSolarDevice: ['count', 350], IfcFurniture: ['count', 300], IfcFurnishingElement: ['count', 300],
};
const exampleCostRates = () => Object.fromEntries(Object.entries(EXAMPLE_COST_RATES).map(([c, [measure, value]]) => [c, { measure, value, currency: 'EUR', country: 'DEU', year: 2024, source: 'auto-default', note: RATE_NOTE }]));

function defaultCostSettings() {
  return { country: null, countrySource: null, currency: 'EUR', year: null, escalate: true, userFactor: null, rates: {} };
}

/** Rate, country factor, escalation and exchange rate for one rate row, each with its source. */
function costFactors(rate, settings, data) {
  const parts = [];
  const missing = [];
  const src = data ? data.sources : {};
  const name = (c) => (data && data.countries[c] ? data.countries[c].name : c);
  const country = settings.country || rate.country;
  let factor = 1;
  if (country && rate.country && country !== rate.country) {
    const a = data && data.countries[country], b = data && data.countries[rate.country];
    if (a && b) { factor = a.level / b.level; parts.push({ id: 'country', label: `Country factor ${name(rate.country)} → ${name(country)}`, value: factor, detail: `${a.level} ÷ ${b.level}`, source: src.icp.name, date: String(src.icp.year), provenance: 'dataset' }); }
    else missing.push(`No construction price level for ${!a ? name(country) : name(rate.country)}; the country factor is 1.`);
  }
  let escalation = 1;
  const year = settings.year;
  if (settings.userFactor > 0) { escalation = settings.userFactor; parts.push({ id: 'escalation', label: 'Your price factor', value: escalation, detail: 'Entered by you', source: 'You', date: null, provenance: 'user' }); }
  else if (settings.escalate && year && rate.year && year !== rate.year) {
    const idx = data && (data.escalation[country] ? [country, data.escalation[country]] : data.escalation[rate.country] ? [rate.country, data.escalation[rate.country]] : null);
    const v0 = idx && idx[1].values[rate.year], v1 = idx && idx[1].values[year];
    if (v0 && v1) { escalation = v1 / v0; parts.push({ id: 'escalation', label: `Construction prices ${rate.year} → ${year}, ${name(idx[0])}`, value: escalation, detail: `${v1} ÷ ${v0}`, source: src[idx[1].source].name, date: src[idx[1].source].updated, provenance: 'dataset' }); }
    else missing.push(`No construction price index for ${name(country)} from ${rate.year} to ${year}; prices are not escalated. You can enter your own factor.`);
  }
  let fx = 1;
  if (rate.currency !== settings.currency) {
    const a = data && data.fx.rates[settings.currency], b = data && data.fx.rates[rate.currency];
    if (a && b) { fx = a / b; parts.push({ id: 'fx', label: `Exchange rate ${rate.currency} → ${settings.currency}`, value: fx, detail: `${a} ÷ ${b} per EUR`, source: src.fx.name, date: data.fx.date, provenance: 'dataset' }); }
    else return { total: null, parts, missing: [...missing, `No exchange rate from ${rate.currency} to ${settings.currency}.`] };
  }
  return { total: factor * escalation * fx, parts, missing };
}

/** Cost of one activity: its elements per class × the adjusted rate of the class. */
function activityCost(activity, takeoff, settings, data) {
  const byClass = new Map();
  activity.elements.forEach(g => { const it = takeoff.byGid.get(g); if (it) { const c = baseClass(it.ifcClass); if (!byClass.has(c)) byClass.set(c, []); byClass.get(c).push(it); } });
  const lines = [];
  const missing = [];
  let total = 0, priced = 0;
  byClass.forEach((items, cls) => {
    const rate = settings.rates[cls];
    if (!rate) { missing.push(`${classLabel(cls)}: no rate`); return; }
    const use = rate.measure === 'count' ? items : items.filter(i => i.measure === rate.measure);
    const qty = rate.measure === 'count' ? items.length : use.reduce((n, i) => n + i.value, 0);
    if (!use.length) { missing.push(`${classLabel(cls)}: no ${MEASURES[rate.measure].label.toLowerCase()} for the rate`); return; }
    if (use.length < items.length) missing.push(`${classLabel(cls)}: ${items.length - use.length} of ${items.length} elements without ${MEASURES[rate.measure].label.toLowerCase()}`);
    const f = costFactors(rate, settings, data);
    missing.push(...f.missing);
    if (f.total == null) return;
    const value = qty * rate.value * f.total;
    lines.push({ ifcClass: cls, quantity: qty, unit: MEASURES[rate.measure].unit, rate, unitCost: rate.value * f.total, factors: f.parts, value });
    total += value;
    priced += use.length;
  });
  return { value: lines.length ? total : null, lines, missing: [...new Set(missing)], priced, of: activity.elements.length };
}

function computeCosts(schedule, takeoff, settings, data) {
  const byId = new Map();
  const missing = new Set();
  let total = 0, priced = 0, example = false;
  schedule.activities.forEach(a => {
    const c = activityCost(a, takeoff, settings, data);
    byId.set(a.id, c);
    c.missing.forEach(m => missing.add(m));
    if (c.lines.some(l => l.rate.source === 'auto-default')) example = true;
    if (c.value != null) { total += c.value; priced++; }
  });
  return { byId, total, priced, of: schedule.activities.filter(a => a.elements.length).length, currency: settings.currency, missing: [...missing], example, any: priced > 0 };
}

function formatMoney(v, currency) {
  if (v == null || Number.isNaN(v)) return '—';
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency, maximumFractionDigits: Math.abs(v) < 100 ? 2 : 0 }).format(v);
}

const MEASURE_WORDS = { m3: 'volume', 'm³': 'volume', volume: 'volume', m2: 'area', 'm²': 'area', area: 'area', m: 'length', length: 'length', pcs: 'count', pc: 'count', each: 'count', st: 'count', count: 'count' };
/** Unit rates from CSV: ifc_class, unit, rate [, currency, country, year, source]. */
function readRatesCsv(text, defaults = {}) {
  const { headers, records } = csvObjects(text);
  const errors = [], warnings = [], rates = {};
  if (!headers.includes('ifc_class') || !headers.includes('rate')) return { rates, warnings, errors: ['The file needs the columns ifc_class, unit and rate. Optional: currency, country, year, source.'] };
  records.forEach(({ line, data }) => {
    const cls = baseClass(data.ifc_class);
    const value = Number(String(data.rate).replace(',', '.'));
    const measure = MEASURE_WORDS[(data.unit || 'pcs').toLowerCase()];
    const country = (data.country || defaults.country || '').toUpperCase() || null;
    if (!/^Ifc[A-Z]/.test(cls)) { errors.push(`Line ${line}: “${data.ifc_class}” is not an IFC class.`); return; }
    if (!(value > 0)) { errors.push(`Line ${line}: “${data.rate}” is not a positive rate.`); return; }
    if (!measure) { errors.push(`Line ${line}: unknown unit “${data.unit}”. Use m3, m2, m or pcs.`); return; }
    if (country && !/^[A-Z]{3}$/.test(country)) warnings.push(`Line ${line}: country “${data.country}” is not a three-letter code; no country factor applies.`);
    rates[cls] = { measure, value, currency: (data.currency || defaults.currency || 'EUR').toUpperCase(), country: country && /^[A-Z]{3}$/.test(country) ? country : null, year: Number(data.year) || defaults.year || null, source: 'csv', note: data.source || null };
  });
  return { rates, warnings, errors };
}
function ratesCsv(rates) {
  return ['ifc_class,unit,rate,currency,country,year,source', ...Object.entries(rates).sort().map(([c, r]) => [c, { volume: 'm3', area: 'm2', length: 'm', count: 'pcs' }[r.measure], r.value, r.currency, r.country, r.year, r.note || PROVENANCE_LABEL[r.source]].map(csvCellPlain).join(','))].join('\n');
}

/** Coordinates and address country of IfcSite, read from the file text. */
function siteLocation(text) {
  const s = stepReader(text);
  const id = s.ids('IFCSITE')[0];
  if (id == null) return null;
  const a = s.args(id);
  const deg = (v) => (Array.isArray(v) && v.length >= 2 && v.every(x => typeof x === 'number') ? v[0] + v[1] / 60 + (v[2] || 0) / 3600 + (v[3] || 0) / 3.6e9 : null);
  const addresses = [a[13], ...s.ids('IFCBUILDING').map(b => s.args(b)[11])].map(stepRef).filter(x => x != null).map(x => s.args(x));
  const country = addresses.map(x => x && stepValue(x[9])).find(Boolean) || null;
  const lat = deg(a[9]), lon = deg(a[10]);
  return { lat, lon: lon, country };
}

/** Country of a point from coarse outlines, on this device. Returns { code, near } or null. */
function countryAt(lat, lon, outlines) {
  const inside = (ring) => { let c = false; for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) { if ((ring[i + 1] > lat) !== (ring[j + 1] > lat) && lon < ((ring[j] - ring[i]) * (lat - ring[i + 1])) / (ring[j + 1] - ring[i + 1]) + ring[i]) c = !c; } return c; };
  let best = null;
  for (const code of Object.keys(outlines)) for (const ring of outlines[code]) {
    if (inside(ring)) return { code, near: false };
    for (let i = 0; i < ring.length; i += 2) { const d = Math.hypot((ring[i] - lon) * Math.cos(lat * Math.PI / 180), ring[i + 1] - lat); if (d < 0.8 && (!best || d < best.d)) best = { code, d }; }
  }
  return best ? { code: best.code, near: true } : null;
}

Object.assign(window, { COST_CAVEAT, COUNTRY_CURRENCY, exampleCostRates, defaultCostSettings, costFactors, activityCost, computeCosts, formatMoney, readRatesCsv, ratesCsv, siteLocation, countryAt });
