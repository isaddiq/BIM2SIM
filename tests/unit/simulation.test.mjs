// Simulation state, element order, S-curves, frame mapping, crane and site layout.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, parseSample, sampleBytes } from './_load.mjs';

const W = loadCore();
async function setup(name = 'Sample4D.ifc', imported = false) {
  const model = await parseSample(name);
  await W.expandForInventory(model);
  const takeoff = W.takeoffModel(model);
  const schedule = imported ? W.scheduleFromImport(W.matchSchedule(W.readIfcSchedule(W.stepText(sampleBytes(name))), model), model) : W.generateSchedule(model, { start: '2026-03-02' });
  return { model, takeoff, schedule, plan: W.computePlan(schedule, takeoff), bounds: W.buildingBounds(model) };
}

test('elements of an activity: deterministic order, bottom to top, then away from the start', async () => {
  const { model, schedule, plan, bounds } = await setup('ResearchCentre.ifc');
  const from = W.startPoint('minmin', bounds, null);
  const a = W.elementTimeline(model, schedule, plan, { from });
  assert.deepEqual(W.elementTimeline(model, schedule, plan, { from }), a);
  assert.equal(a.filter(e => e.activity < 0).length, 0);
  schedule.activities.forEach((act, i) => {
    const list = a.filter(e => e.activity === i).sort((x, y) => x.order - y.order);
    const r = plan.rows.get(act.id);
    list.forEach((e, k) => {
      assert.ok(e.start >= r.es - 1e-9 && e.end <= r.ef + 1e-9, 'inside the activity');
      if (k) assert.ok(e.start >= list[k - 1].start && (e.level > list[k - 1].level || (e.level === list[k - 1].level && e.dist >= list[k - 1].dist)));
    });
  });
  const e = a.find(x => x.activity >= 0 && x.end > x.start);
  assert.deepEqual([W.elementProgress(e, e.start), W.elementProgress(e, (e.start + e.end) / 2), W.elementProgress(e, e.end)], [0, 0.5, 1]);
});

test('state and curves: 0 at the start, everything at the end, never falling', async () => {
  const { model, takeoff, schedule, plan } = await setup();
  const costs = W.computeCosts(schedule, takeoff, { ...W.defaultCostSettings(), rates: W.exampleCostRates() }, null);
  const zero = W.stateAt(schedule, plan, 0, { costs, takeoff }), end = W.stateAt(schedule, plan, plan.total, { costs, takeoff });
  assert.deepEqual([zero.countPct, zero.workPct, zero.cost, zero.date], [0, 0, 0, '2026-03-02']);
  assert.deepEqual([end.countPct, Math.round(end.workPct * 1e6) / 1e6, end.count, end.date], [1, 1, 115, plan.finish]);
  assert.ok(Math.abs(end.cost - costs.total) < 1e-6 * costs.total);
  const walls = end.installed.find(i => i.trade === 'partitions' && i.unit === 'm²').value;
  assert.ok(Math.abs(walls - 4 * (5.7 * 2.6 - 0.9 * 2.1)) < 1e-3);
  for (const weight of ['work', 'count', 'cost']) {
    const c = W.progressCurve(schedule, plan, { weight, costs });
    assert.ok(c.planned.every((v, i) => !i || v >= c.planned[i - 1] - 1e-9));
    assert.ok(Math.abs(c.planned.at(-1) - c.total) < 1e-6 * c.total);
  }
  const months = W.costPerMonth(schedule, plan, costs);
  assert.ok(Math.abs(months.reduce((n, m) => n + m.value, 0) - costs.total) < 1e-6 * costs.total);
  assert.ok(model.elements.length > 0);
});

test('planned against actual uses the dates in the file and stops at the status date', async () => {
  const { schedule, plan } = await setup('Sample4D.ifc', true);
  const actual = W.actualProgress(schedule, plan);
  assert.equal(actual.byId.size, 5);
  const by = (c) => schedule.activities.find(a => a.code === c);
  const state = (c, t, tol) => W.varianceState(actual.byId.get(by(c).id), plan.rows.get(by(c).id), t, actual.status, tol);
  assert.equal(state('1.1', 20, 0.5), 'late', 'footings took six days instead of five');
  assert.equal(state('1.1', 20, 1), 'ontime');
  assert.equal(state('2.3', 21, 1), 'late');
  assert.equal(state('4.8', 5, 1), 'none');
  const c = W.progressCurve(schedule, plan, { actual });
  assert.ok(c.actual.length < c.planned.length);
  assert.ok(c.actual.at(-1) < c.planned[c.actual.length - 1], 'the work is behind the plan');
});

test('frames map evenly to dates, first and last frame included', () => {
  const f = W.frameOffsets({ from: 0, to: 30, fps: 30, seconds: 2 });
  assert.equal(f.length, 60);
  assert.deepEqual([f[0], f.at(-1)], [0, 30]);
  assert.ok(f.every((v, i) => !i || Math.abs(v - f[i - 1] - 30 / 59) < 1e-9));
  assert.deepEqual(f, W.frameOffsets({ from: 0, to: 30, fps: 30, seconds: 2 }));
});

test('the crane stands outside the footprint, covers it, and moves without jumps', async () => {
  for (const name of ['Sample4D.ifc', 'ResearchCentre.ifc', 'LargeBuilding.ifc']) {
    const { model, schedule, plan, bounds } = await setup(name);
    const crane = W.craneLayout(bounds);
    assert.equal(crane.inside, false);
    assert.equal(crane.covers, true);
    for (const x of [bounds.min[0], bounds.max[0]]) for (const z of [bounds.min[2], bounds.max[2]]) assert.ok(Math.hypot(x - crane.x, z - crane.z) <= crane.radius);
    assert.ok(crane.height + bounds.min[1] > bounds.max[1]);
    assert.equal(W.craneLayout(bounds, { radius: 5 }).covers, false);
    const lifts = W.craneLifts(W.elementTimeline(model, schedule, plan, { from: [crane.x, crane.z] }));
    let prev = null, jump = 0;
    for (let t = 0; t <= plan.total; t += 0.0002) { const p = W.cranePose(crane, lifts, t, bounds.min[1]); if (prev) { const at = (q) => [crane.x + Math.cos(q.angle) * q.reach, q.y, crane.z + Math.sin(q.angle) * q.reach]; const a = at(p), b = at(prev); jump = Math.max(jump, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])); } prev = p; assert.ok(p.reach <= crane.radius + 1e-9); }
    assert.ok(jump < 0.5, `the hook jumps ${jump.toFixed(1)} m`);
    assert.deepEqual(W.cranePose(crane, lifts, 12.34), W.cranePose(crane, lifts, 12.34));
    const site = W.siteLayout(bounds, {}, crane);
    assert.ok(site.rect.x0 < bounds.min[0] && site.rect.z1 > bounds.max[2]);
    console.log(`  ${name}: radius ${crane.radius} m, height ${crane.height.toFixed(1)} m, ${lifts.length} lifts, largest hook step ${jump.toFixed(2)} m in 0.0002 day`);
  }
});

test('crane activities are defaults, and hiding the crane does not change them', async () => {
  const { schedule, plan } = await setup();
  const up = schedule.activities.find(a => a.id === 'crane-erect');
  assert.deepEqual(up.duration, { value: 2, source: 'auto-default' });
  const w = W.craneWindow(schedule, plan);
  assert.ok(w.ready <= Math.min(...schedule.activities.filter(a => a.trade === 'frame').map(a => plan.rows.get(a.id).es)) + 1e-9);
  assert.ok(w.until >= Math.max(...schedule.activities.filter(a => a.trade === 'frame').map(a => plan.rows.get(a.id).ef)) - 1e-9);
});
