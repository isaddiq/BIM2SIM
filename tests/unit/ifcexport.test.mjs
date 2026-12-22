// Writing the schedule into a copy of the IFC file, and reading it back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, parseSample, sampleBytes, ifcRuntime } from './_load.mjs';

const W = loadCore();
const make = async (name) => {
  const model = await parseSample(name);
  await W.expandForInventory(model);
  const takeoff = W.takeoffModel(model);
  let schedule = W.generateSchedule(model, { start: '2026-03-02' });
  schedule = { ...schedule, calendar: { ...schedule.calendar, holidays: ['2026-04-03'], hoursPerDay: 7.5 } };
  const [a, b] = schedule.activities.filter(x => x.elements.length);
  a.name = 'Slabs “Süd” – O\'Neill'; // needs escaping
  a.actualStart = { value: '2026-03-03', source: 'user' };
  a.progress = { value: 40, source: 'user' };
  b.duration = { value: 2.5, source: 'user' };
  schedule.links[0].type = 'SS';
  schedule.links[0].lag = 1.5;
  return { model, takeoff, schedule, plan: W.computePlan(schedule, takeoff), a };
};

test('GlobalIds are stable, valid and different', () => {
  const g = Array.from({ length: 2000 }, (_, i) => W.stableGuid(`x${i}`));
  assert.equal(new Set(g).size, 2000);
  assert.ok(g.every(x => /^[0-3][0-9A-Za-z_$]{21}$/.test(x)));
  assert.equal(W.stableGuid('x1'), g[1]);
});

for (const name of ['ResearchCentre.ifc', 'LargeBuilding.ifc']) {
  test(`round trip: ${name}`, async () => {
    const { model, takeoff, schedule, plan, a } = await make(name);
    const source = new Uint8Array(sampleBytes(name));
    const out = W.writeIfcSchedule(source, model, schedule, plan, { created: '2026-01-05T09:00:00.000Z' });
    // The original is unchanged around the inserted block.
    const cut = out.bytes.length - source.length;
    let head = 0;
    while (source[head] === out.bytes[head] && head < source.length) head++;
    const tail = source.length - head;
    assert.ok(Buffer.from(source.subarray(head)).equals(Buffer.from(out.bytes.subarray(head + cut))), 'the end is the original end');
    assert.ok(tail < 200 && /^ENDSEC/.test(new TextDecoder().decode(source.subarray(head)).trimStart()));
    assert.deepEqual(W.checkIfcSchedule(out.bytes, schedule, plan), []);
    assert.deepEqual(out.bytes, W.writeIfcSchedule(source, model, schedule, plan, { created: '2026-01-05T09:00:00.000Z' }).bytes, 'the same input gives the same file');

    // As a new visitor would open it: same activities, dates, links, elements, trades.
    const imported = W.matchSchedule(W.readIfcSchedule(W.stepText(out.bytes)), model);
    const again = W.scheduleFromImport(imported, model, { start: '2026-01-01' });
    const p2 = W.computePlan(again, takeoff);
    assert.equal(again.activities.length, schedule.activities.length);
    const byCode = new Map(again.activities.map(x => [x.code, x]));
    schedule.activities.forEach(x => {
      const y = byCode.get(x.code), r = plan.rows.get(x.id), q = p2.rows.get(y.id);
      assert.equal(y.name, x.name);
      assert.equal(y.trade, x.trade);
      assert.deepEqual(y.elements, [...x.elements].sort());
      assert.deepEqual([q.start, q.finish, Number(q.days.toFixed(3))], [r.start, r.finish, Number(r.days.toFixed(3))], x.name);
    });
    assert.equal(again.links.length, schedule.links.filter(l => l.status !== 'rejected').length);
    const real = byCode.get(a.code);
    assert.equal(real.actualStart.value, '2026-03-03');
    assert.equal(Math.round(real.progress.value), 40);
    assert.deepEqual(again.calendar.holidays, ['2026-04-03']);
    assert.equal(again.calendar.hoursPerDay, 7.5);

    // The geometry engine opens the copy and sees the tasks and every old line.
    const { api } = await ifcRuntime();
    const before = api.OpenModel(source), after = api.OpenModel(out.bytes);
    assert.equal(api.GetAllLines(after).size() - api.GetAllLines(before).size(), out.added);
    api.CloseModel(before); api.CloseModel(after);
  });
}

test('a file that has a schedule keeps it, and this is said', async () => {
  const { model, schedule, plan } = await make('Sample4D.ifc');
  const out = W.writeIfcSchedule(new Uint8Array(sampleBytes('Sample4D.ifc')), model, schedule, plan);
  assert.match(out.warnings.join(' '), /already has a schedule/);
  assert.deepEqual(W.checkIfcSchedule(out.bytes, schedule, plan), []);
});
