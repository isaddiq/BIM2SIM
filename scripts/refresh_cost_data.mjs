// Refresh the dated cost snapshots the site ships with, from free public sources without a key:
//
//   assets/data/cost-indices.json   construction price levels, price indices and exchange rates
//   assets/data/countries.json      coarse country outlines, to suggest the country from IfcSite
//
//   node scripts/refresh_cost_data.mjs            refresh the indices
//   node scripts/refresh_cost_data.mjs --outlines refresh the outlines too (they rarely change)
//
// The site reads only these files; it asks a service for nothing by itself. Requests carry a
// generic client name and nothing about the user.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'data');
const today = new Date().toISOString().slice(0, 10);
const URLS = {
  icp: 'https://api.worldbank.org/v2/sources/90/country/all/series/1501200/classification/PX.WL/time/YR2021?format=json&per_page=400',
  eurostat: 'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/sts_copi_a?format=JSON&lang=en&sinceTimePeriod=2015&unit=I21',
  bls: `https://api.bls.gov/publicAPI/v2/timeseries/data/PCU236221236221?startyear=${new Date().getFullYear() - 9}&endyear=${new Date().getFullYear()}`,
  fx: 'https://api.frankfurter.dev/v1/latest?base=EUR',
  outlines: 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson',
};
const ISO2 = { AT: 'AUT', BE: 'BEL', BG: 'BGR', CH: 'CHE', CY: 'CYP', CZ: 'CZE', DE: 'DEU', DK: 'DNK', EE: 'EST', EL: 'GRC', ES: 'ESP', FI: 'FIN', FR: 'FRA', HR: 'HRV', HU: 'HUN', IE: 'IRL', IS: 'ISL', IT: 'ITA', LT: 'LTU', LU: 'LUX', LV: 'LVA', ME: 'MNE', MK: 'MKD', MT: 'MLT', NL: 'NLD', NO: 'NOR', PL: 'POL', PT: 'PRT', RO: 'ROU', RS: 'SRB', SE: 'SWE', SI: 'SVN', SK: 'SVK', TR: 'TUR', UK: 'GBR', AL: 'ALB', BA: 'BIH' };

async function json(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; data-refresh)' }, signal: AbortSignal.timeout(110000) });
  if (!res.ok) throw new Error(`${url} returned HTTP ${res.status}`);
  return res.json();
}
const round = (v, d) => Number(v.toFixed(d));

async function indices() {
  const [icp, euro, bls, fx] = await Promise.all([json(URLS.icp), json(URLS.eurostat), json(URLS.bls), json(URLS.fx)]);
  const countries = {};
  icp.source.data.forEach(row => {
    const c = row.variable.find(v => v.concept === 'Country');
    if (row.value != null && /^[A-Z]{3}$/.test(c.id)) countries[c.id] = { name: c.value.trim(), level: round(row.value, 2) };
  });
  // Eurostat JSON-stat: a flat list indexed by the dimensions in `id` order.
  const pos = (dim) => euro.dimension[dim].category.index;
  const stride = {};
  euro.id.reduceRight((n, d, i) => { stride[d] = n; return n * euro.size[i]; }, 1);
  const fixed = euro.id.filter(d => d !== 'geo' && d !== 'time');
  const escalation = {};
  const pick = Object.fromEntries(fixed.map(d => [d, Object.entries(pos(d)).sort((a, b) => a[1] - b[1])[0][0]]));
  Object.entries(pos('geo')).forEach(([geo, g]) => {
    if (!ISO2[geo]) return;
    const values = {};
    Object.entries(pos('time')).forEach(([year, t]) => { const v = euro.value[fixed.reduce((n, d) => n + pos(d)[pick[d]] * stride[d], g * stride.geo + t * stride.time)]; if (v != null) values[year] = v; });
    if (Object.keys(values).length > 1) escalation[ISO2[geo]] = { source: 'eurostat', values };
  });
  const byYear = {};
  bls.Results.series[0].data.filter(d => /^M(0\d|1[0-2])$/.test(d.period) && Number(d.value) > 0).forEach(d => { (byYear[d.year] = byYear[d.year] || []).push(Number(d.value)); });
  escalation.USA = { source: 'bls', values: Object.fromEntries(Object.entries(byYear).filter(([, v]) => v.length >= 6).map(([y, v]) => [y, round(v.reduce((a, b) => a + b, 0) / v.length, 2)])) };
  const data = {
    retrieved: today,
    sources: {
      icp: { name: 'World Bank, International Comparison Program 2021, construction price level index (World = 100)', year: 2021, url: URLS.icp, licence: 'CC BY 4.0', updated: icp.lastupdated },
      eurostat: { name: `Eurostat sts_copi_a, ${euro.label} (${Object.entries(pick).map(([d, k]) => `${d} ${k}`).join(', ')})`, url: URLS.eurostat, licence: 'Reuse with acknowledgement (Commission Decision 2011/833/EU)', updated: String(euro.updated).slice(0, 10) },
      bls: { name: 'US Bureau of Labor Statistics, producer price index PCU236221236221, new office building construction, yearly mean of the months published', url: URLS.bls, licence: 'Public domain (US government work)', updated: today },
      fx: { name: 'European Central Bank reference rates, through frankfurter.dev', url: URLS.fx, licence: 'Free reuse with acknowledgement of the ECB', updated: fx.date },
    },
    countries, escalation, fx: { base: 'EUR', date: fx.date, rates: { EUR: 1, ...fx.rates } },
  };
  await writeFile(path.join(OUT, 'cost-indices.json'), JSON.stringify(data));
  console.log(`cost-indices.json: ${Object.keys(countries).length} countries, ${Object.keys(escalation).length} price indices, ${Object.keys(data.fx.rates).length} currencies (${fx.date}); Eurostat ${JSON.stringify(pick)}`);
}

async function outlines() {
  const geo = await json(URLS.outlines);
  const out = {};
  geo.features.forEach(f => {
    const p = f.properties;
    const id = [p.ISO_A3_EH, p.ISO_A3, p.ADM0_A3].find(x => /^[A-Z]{3}$/.test(x || ''));
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    out[id] = polys.map(q => q[0].flatMap(([x, y]) => [round(x, 1), round(y, 1)]));
  });
  await writeFile(path.join(OUT, 'countries.json'), JSON.stringify({ source: { name: 'Natural Earth 1:110m admin 0 countries', url: URLS.outlines, licence: 'Public domain', retrieved: today }, outlines: out }));
  console.log(`countries.json: ${Object.keys(out).length} outlines`);
}

await mkdir(OUT, { recursive: true });
await Promise.all([indices(), process.argv.includes('--outlines') ? outlines() : null]);
