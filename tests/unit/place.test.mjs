// The building at an address: reading map data, placing, margins, access road; and the rule that
// unknown elements come last. The map is a stored answer for Museumplein, Amsterdam.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadCore, parseSample } from './_load.mjs';

const W = loadCore();
const json = JSON.parse(readFileSync(new URL('../fixtures/place.json', import.meta.url), 'utf8'));
const AT = { lat: 52.3579248, lon: 4.8813227 };
const map = W.readPlace(json, AT);
const bounds = { min: [0, 0, -20], max: [30, 12, 0] };
const at = (over) => ({ ...map, ...AT, east: 0, north: 0, rotation: 0, ...over });
const near = (a, b, tol = 1e-6) => assert.ok(a.every((x, i) => Math.abs(x - b[i]) <= tol), `${a} is not ${b}`);

test('coordinates typed instead of an address', () => {
  assert.deepEqual(W.readCoordinates('52.36, 4.88'), { lat: 52.36, lon: 4.88 });
  assert.deepEqual(W.readCoordinates('-33.8 151.2'), { lat: -33.8, lon: 151.2 });
  for (const no of ['Main street 5', '5', '99, 10', '1071 DJ 6', '']) assert.equal(W.readCoordinates(no), null, no);
});

test('map data becomes metres around the address', () => {
  const one = W.readPlace({ elements: [
    { type: 'way', tags: { highway: 'residential', name: 'North', lanes: '2' }, geometry: [{ lat: AT.lat + 0.0001, lon: AT.lon }, { lat: AT.lat + 0.01, lon: AT.lon }] },
    { type: 'way', tags: { highway: 'primary', tunnel: 'yes' }, geometry: [{ lat: AT.lat, lon: AT.lon }, { lat: AT.lat, lon: AT.lon + 0.001 }] },
  ] }, AT);
  assert.equal(one.roads.length, 1, 'a tunnel is not drawn');
  const [a, b] = one.roads[0].pts;
  near(a, [0, 11.1], 0.06);
  near(b, [0, 220], 0.06);
  assert.equal(one.roads[0].width, 6);
  assert.equal(one.roads[0].source, 'lanes');
  assert.throws(() => W.readPlace({ remark: 'error' }, AT), /no map data/);
  const sources = new Set(map.buildings.map(b => b.source));
  assert.ok(sources.has('levels') || sources.has('height'));
  assert.ok(map.buildings.length > 10 && map.roads.length > 20 && map.areas.length > 3);
  assert.ok(map.roads.every(r => r.pts.every(p => Math.hypot(...p) < 221)), 'nothing lies outside the circle');
});

test('model and map coordinates: there and back, turned clockwise', () => {
  const f = W.placeFrame({ east: 10, north: 5, rotation: 0 }, bounds);
  near(f.toMap([15, -10]), [10, 5]);
  near(f.toMap([15, -20]), [10, 15]); // z decreases to the north
  const g = W.placeFrame({ east: 0, north: 0, rotation: 90 }, bounds);
  near(g.toMap([15, -20]), [10, 0]); // the model's north side looks east
  const h = W.placeFrame({ east: 3, north: -7, rotation: 33 }, bounds);
  near(h.toModel(h.toMap([4, -3])), [4, -3]);
});

test('true north of the file', () => {
  const file = (x, y) => `DATA;\n#1=IFCDIRECTION((${x},${y}));\n#2=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,$,#1);\nENDSEC;`;
  assert.equal(W.fileRotation(file('0.', '1.')), 0);
  assert.equal(W.fileRotation(file('1.', '0.')), -90, 'north along the model X axis: the Y axis looks west');
  assert.equal(W.fileRotation("DATA;\n#2=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,$,$);\nENDSEC;"), null);
});

test('the building is put parallel to its street with the smallest turn', () => {
  const street = { name: 'S', kind: 'residential', width: 6, pts: [[-50, -40], [50, -20]] }; // bearing 78.7°
  const place = at({ roads: [street, { name: null, kind: 'footway', width: 2, pts: [[0, 5], [5, 5]] }] });
  assert.equal(W.alignToRoad(place, 0).rotation, -11.3);
  assert.equal(W.alignToRoad(place, 0).road, 'S', 'paths are no streets');
  assert.equal(W.alignToRoad(place, 80).rotation, 78.7);
  assert.equal(W.alignToRoad(at({ roads: [] })), null);
});

test('existing buildings under the new one are replaced; the fence keeps off roads and neighbours', () => {
  const sq = (x, y, s) => ({ pts: [[x, y], [x + s, y], [x + s, y + s], [x, y + s]], height: 9, source: 'default' });
  const place = at({ areas: [], buildings: [sq(-5, -5, 10), sq(22, -5, 10)], roads: [{ name: 'S', kind: 'residential', width: 6, pts: [[-200, -18], [200, -18]] }] });
  const s = W.surroundings(place, bounds);
  assert.equal(s.replaced, 1);
  assert.equal(s.buildings.length, 1);
  const m = W.siteMargins(bounds, 12, s);
  assert.equal(m.minX, 12);
  assert.ok(Math.abs(m.maxX - 6.4) < 1e-6, `neighbour 7 m away: ${m.maxX}`);
  assert.ok(Math.abs(m.maxZ - 4.2) < 1e-6, `road axis 8 m away: ${m.maxZ}`);
  assert.equal(m.crossed, false);
  const l = W.siteLayout(bounds, { margin: 12 }, W.craneLayout(bounds, {}, m), s, m);
  assert.equal(l.side, 'maxZ', 'the gate faces the street');
  assert.equal(l.route.name, 'S');
  assert.ok(l.route.pts.every(p => Math.abs(p[1] - 8) < 1e-6), 'the truck stays on the street');
  assert.ok(l.route.stop >= 90 && l.route.through);
  assert.equal(W.siteMargins(bounds, 12, W.surroundings({ ...place, north: -18 }, bounds)).crossed, true, 'a road through the building is reported');
});

test('the truck goes on into the road that turns the least', () => {
  const r = (name, pts) => ({ name, kind: 'residential', width: 6, pts });
  const roads = [r('a', [[0, 0], [20, 0]]), r('straight', [[20, 0], [120, 5]]), r('turn', [[20, 0], [20, 100]])];
  const route = W.truckRoute(roads, W.nearestOnRoads(roads, [10, 3]));
  near(route.pts[route.pts.length - 1], [120, 5]);
  assert.equal(route.stop, 10);
});

test('the real map: a stable layout around the sample building', async () => {
  const model = await parseSample('ResearchCentre.ifc');
  const b = W.buildingBounds(model);
  const place = at();
  place.rotation = W.alignToRoad(place).rotation;
  const run = () => { const s = W.surroundings(place, b), m = W.siteMargins(b, 12, s); return W.siteLayout(b, { margin: 12 }, W.craneLayout(b, {}, m), s, m); };
  assert.deepEqual(run(), run());
  assert.ok(run().real && run().route.pts.length > 1);
});

test('unknown elements come last, never before the building stands', async () => {
  const model = await parseSample('ResearchCentre.ifc');
  await W.expandForInventory(model);
  const s = W.generateSchedule(model, { start: '2026-03-02' });
  const plan = W.computePlan(s, W.takeoffModel(model));
  const unknown = s.activities.filter(a => a.trade === 'unassigned'), rest = s.activities.filter(a => a.trade !== 'unassigned' && a.elements.length);
  assert.ok(unknown.length > 0);
  const first = Math.min(...unknown.map(a => plan.rows.get(a.id).es)), last = Math.max(...rest.map(a => plan.rows.get(a.id).ef));
  assert.ok(first >= last - 1e-6, `${first} is not after ${last}`);
  // Elements in no activity at all also arrive at the end.
  const gone = s.activities.find(a => a.elements.length > 3);
  const cut = { ...s, activities: s.activities.map(a => (a === gone ? { ...a, elements: a.elements.slice(1) } : a)) };
  const line = W.elementTimeline(model, cut, plan);
  const loose = line.filter(e => e.activity < 0);
  assert.equal(loose.length, 1);
  assert.ok(loose[0].end === plan.total && loose[0].start >= plan.total - 3);
  assert.ok(line.every(e => e.start >= 0), 'nothing stands before the start');
});
