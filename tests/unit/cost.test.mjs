// Cost: factors with sources, currencies, escalation, missing rates, CSV, and the country lookup.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { loadCore, parseSample, sampleBytes, ROOT } from './_load.mjs';

const W = loadCore();
const read = (f) => JSON.parse(readFileSync(path.join(ROOT, 'assets/data', f), 'utf8'));
const DATA = read('cost-indices.json');
const near = (a, b, t = 1e-9) => assert.ok(Math.abs(a - b) <= t * Math.max(1, Math.abs(b)), `${a} ≠ ${b}`);

test('the snapshot names source, date and licence for every part', () => {
  assert.match(DATA.retrieved, /^\d{4}-\d\d-\d\d$/);
  for (const s of Object.values(DATA.sources)) assert.ok(s.name && s.url && s.licence && s.updated);
  assert.ok(Object.keys(DATA.countries).length > 150);
  near(DATA.countries.DEU.level, 211.8, 1e-3);
});

test('cost = quantity × rate × country × escalation × exchange rate, each part shown', async () => {
  const model = await parseSample('Sample4D.ifc');
  await W.expandForInventory(model);
  const takeoff = W.takeoffModel(model);
  const s = W.generateSchedule(model, { start: '2026-03-02' });
  const foot = s.activities.find(a => a.ifcClass === 'IfcFooting');
  const settings = { ...W.defaultCostSettings(), country: 'USA', currency: 'USD', year: 2025, rates: { IfcFooting: { measure: 'volume', value: 300, currency: 'EUR', country: 'DEU', year: 2022, source: 'user' } } };
  const c = W.activityCost(foot, takeoff, settings, DATA);
  const usa = DATA.escalation.USA.values;
  near(c.value, 12 * 1.4 * 1.4 * 0.6 * 300 * (DATA.countries.USA.level / DATA.countries.DEU.level) * (usa[2025] / usa[2022]) * DATA.fx.rates.USD, 1e-6);
  assert.deepEqual(c.lines[0].factors.map(p => p.id), ['country', 'escalation', 'fx']);
  assert.ok(c.lines[0].factors.every(p => p.source && p.date && p.provenance === 'dataset'));
  const all = W.computeCosts(s, takeoff, settings, DATA);
  assert.equal(all.priced, 1);
  assert.ok(all.missing.some(m => /Slabs: no rate/.test(m)));
  assert.equal(W.activityCost(s.activities.find(a => a.ifcClass === 'IfcSlab'), takeoff, settings, DATA).value, null, 'no rate, no cost');
  // Same country, currency and year: the plain rate.
  near(W.activityCost(foot, takeoff, { ...settings, country: 'DEU', currency: 'EUR', year: 2022 }, DATA).value, 14.112 * 300, 1e-6);
  // Without an index the price is not escalated, and this is said.
  const gb = W.costFactors(settings.rates.IfcFooting, { ...settings, country: 'IND' }, { ...DATA, escalation: {} });
  assert.equal(gb.parts.some(p => p.id === 'escalation'), false);
  assert.match(gb.missing[0], /not escalated/);
  assert.equal(W.costFactors(settings.rates.IfcFooting, { ...settings, userFactor: 1.1 }, DATA).parts.find(p => p.id === 'escalation').provenance, 'user');
  const example = W.computeCosts(s, takeoff, { ...W.defaultCostSettings(), rates: W.exampleCostRates() }, DATA);
  assert.equal(example.example, true, 'example rates are marked');
});

test('rates CSV: round trip and errors', () => {
  const { rates, errors } = W.readRatesCsv('ifc_class,unit,rate,currency,country,year,source\nIfcWall,m2,120.5,eur,deu,2023,"Tender, lot 4"\nWall,m2,1\nIfcDoor,kg,3\nIfcSlab,m2,-1');
  assert.deepEqual(rates.IfcWall, { measure: 'area', value: 120.5, currency: 'EUR', country: 'DEU', year: 2023, source: 'csv', note: 'Tender, lot 4' });
  assert.equal(errors.length, 3);
  assert.deepEqual(W.readRatesCsv(W.ratesCsv(rates)).rates, rates);
});

test('the country comes from the site coordinates, on this device', () => {
  const { outlines } = read('countries.json');
  const at = W.siteLocation(W.stepText(sampleBytes('Sample4D.ifc')));
  assert.deepEqual([at.lat, at.lon], [51, 10]);
  assert.deepEqual(W.countryAt(at.lat, at.lon, outlines), { code: 'DEU', near: false });
  for (const [lat, lon, code] of [[48.85, 2.35, 'FRA'], [40.7, -74, 'USA'], [28.6, 77.2, 'IND'], [-33.87, 151.2, 'AUS'], [31.5, 74.3, 'PAK']]) assert.equal(W.countryAt(lat, lon, outlines).code, code);
  assert.equal(W.countryAt(0, -30, outlines), null);
});
