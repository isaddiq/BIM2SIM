// Calendar, activities, durations, levelling, generation, editing and regeneration.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, parseSample, sampleBytes } from './_load.mjs';

const W = loadCore();
const ready = async (name) => { const model = await parseSample(name); await W.expandForInventory(model); return { model, takeoff: W.takeoffModel(model) }; };
const START = '2026-03-02';
const active = (s) => s.links.filter(l => l.status !== 'rejected');

test('calendar: weekends and holidays, forward and back', () => {
  const c = W.workCalendar({ ...W.defaultCalendar('2026-04-01'), holidays: ['2026-04-03', '2026-04-06'] }); // Wednesday; Good Friday and Easter Monday off
  assert.deepEqual([0, 1, 2, 3].map(c.startDate), ['2026-04-01', '2026-04-02', '2026-04-07', '2026-04-08']);
  assert.equal(c.finishDate(2), '2026-04-02', 'two days of work end on the second working day');
  assert.equal(c.startDate(2), '2026-04-07', 'the next activity starts after the holidays');
  assert.equal(c.offsetOf('2026-04-04'), 2);
  assert.equal(c.offsetOf('2026-03-31'), -1);
  assert.equal(c.startDate(-1), '2026-03-31');
  assert.equal(c.endOffsetOf('2026-04-02'), 2);
  assert.equal(c.isWorking('2026-04-06'), false);
  assert.equal(c.toCalendar(2, true), 2);
  assert.equal(c.toCalendar(2), 6);
  assert.equal(c.fromCalendar(6.5), 2.5);
  assert.equal(c.fromCalendar(3.5), 2, 'a day off counts as the next working morning');
  assert.equal(c.startTime(2.5), '2026-04-07T12:00:00');
  assert.equal(c.finishTime(2), '2026-04-02T16:00:00');
  assert.equal(W.nextMonday('2026-12-23'), '2026-12-28');
  assert.equal(W.nextMonday('2026-12-28'), '2026-12-28');
  for (let k = 0; k < 40; k++) assert.equal(c.offsetOf(c.startDate(k)), k);
});

test('levelling: one crew does parallel work one after another; the cause is named', () => {
  const t = (id, days, trade = 'x', rank = 0) => ({ id, days, trade, crews: 1, rank });
  const l = (from, to) => ({ from, to, type: 'FS', lag: 0, status: 'auto' });
  const tasks = [t('a', 2, 'y', 0), t('p', 3, 'x', 1), t('q', 4, 'x', 2), t('z', 1, 'y', 3)];
  const links = [l('a', 'p'), l('a', 'q'), l('p', 'z'), l('q', 'z')];
  const one = W.levelPlan(tasks, links, { x: 1, y: 1 }, null);
  assert.deepEqual([one.base.cpm.total, one.total], [7, 10]);
  assert.equal(one.plan.cpm.es.get('q'), 2, 'the activity with the smaller latest start goes first');
  assert.equal(one.plan.cpm.es.get('p'), 6);
  assert.deepEqual(one.causes, [{ trade: 'x', days: 4 }]);
  assert.equal(W.levelPlan(tasks, links, { x: 2, y: 1 }, null).total, 7);
});

for (const name of ['Sample4D.ifc', 'ResearchCentre.ifc', 'LargeBuilding.ifc']) {
  test(`${name}: generation is deterministic, complete, free of loops and within the crews`, async () => {
    const { model, takeoff } = await ready(name);
    const t0 = performance.now();
    const s = W.generateSchedule(model, { start: START });
    const p = W.computePlan(s, takeoff);
    const ms = performance.now() - t0;
    assert.deepEqual(W.generateSchedule(model, { start: START }), s);
    assert.deepEqual(JSON.parse(JSON.stringify(s)), s, 'plain JSON');
    const all = s.activities.flatMap(a => a.elements);
    assert.equal(new Set(all).size, all.length, 'no element twice');
    const left = model.elements.filter(e => W.isPhysicalElement(e) && e.geometry && !all.includes(e.globalId));
    assert.equal(left.length, 0, 'every element with geometry is in an activity');
    assert.equal(p.cycles.length, 0);
    assert.ok(active(s).every(l => l.status === 'auto' && W.RULE_BY_ID[l.rule]));
    s.activities.forEach(a => { const r = p.rows.get(a.id); assert.ok(r.start && r.finish >= r.start && r.duration.source && r.duration.detail, a.name); });
    active(s).forEach(l => assert.ok(p.rows.get(l.to).es >= p.rows.get(l.from).ef + l.lag - 1e-6, l.id));
    // Never more crews at work than the trade has.
    s.settings.trades.forEach(t => {
      const mine = s.activities.filter(a => a.trade === t.id).map(a => p.rows.get(a.id));
      mine.forEach(r => assert.ok(mine.filter(q => q.es < r.es + 1e-6 && q.ef > r.es + 1e-6).length <= t.crews, t.label));
    });
    assert.ok(p.level.total >= p.level.base - 1e-9);
    console.log(`  ${name}: ${s.activities.length} activities, ${active(s).length} links, ${p.level.base} → ${p.total} days, ${p.critical.length} critical, ${ms.toFixed(0)} ms; ${p.level.causes.map(c => `${c.trade} ${c.days}`).join(', ')}`);
    s.notes.concat(p.checks).forEach(n => console.log(`    ${n.level}: ${n.text}`));
  });
}

test('Sample4D: the structure rises storey by storey and hosts come before what fills them', async () => {
  const { model, takeoff } = await ready('Sample4D.ifc');
  const s = W.generateSchedule(model, { start: START });
  const p = W.computePlan(s, takeoff);
  const at = (n) => { const a = s.activities.find(x => x.name === n); assert.ok(a, n); return p.rows.get(a.id); };
  const chain = ['Footings, Foundation', 'Slabs, Foundation', 'Columns, Ground floor', 'Beams, Ground floor', 'Slabs, Ground floor', 'Columns, First floor', 'Beams, First floor', 'Slabs, First floor'];
  for (let i = 1; i < chain.length; i++) assert.ok(at(chain[i]).es >= at(chain[i - 1]).ef - 1e-6, `${chain[i - 1]} before ${chain[i]}`);
  assert.ok(at('Windows, Ground floor').es >= at('Walls (envelope), Ground floor').ef - 1e-6);
  const link = s.links.find(l => l.rule === 'hosts');
  assert.ok(link.count > 0 && link.pairs[0].length === 2, 'a link keeps the element pairs behind it');
});

test('duration precedence: you, the file, the rate, the default', async () => {
  const { model, takeoff } = await ready('Sample4D.ifc');
  const s = W.generateSchedule(model, { start: START });
  const foot = s.activities.find(a => a.ifcClass === 'IfcFooting');
  const d = (a, st = s.settings) => W.activityDuration(a, takeoff, st);
  assert.deepEqual([d(foot).days, d(foot).source, d(foot).rateSource], [1, 'rule', 'auto-default']); // 14.1 m³ ÷ 15
  const mine = { ...s.settings, rates: { IfcFooting: { measure: 'volume', value: 5 } } };
  assert.deepEqual([d(foot, mine).days, d(foot, mine).rateSource], [3, 'user']); // 14.1 ÷ 5 = 2.8 → 3
  assert.equal(d({ ...foot, crews: 2 }, mine).days, 1.5);
  assert.deepEqual([d({ ...foot, duration: { value: 7, source: 'ifc-file' } }).days, d({ ...foot, duration: { value: 7, source: 'ifc-file' } }).source], [7, 'ifc-file']);
  assert.equal(d(W.setActivityField(s, foot.id, 'duration', 4).activities.find(a => a.id === foot.id)).source, 'user');
  assert.deepEqual([d({ ...foot, ifcClass: 'IfcBuildingElementProxy' }).days, d({ ...foot, ifcClass: 'IfcBuildingElementProxy' }).source], [5, 'auto-default']);
});

test('the schedule in the file: same dates, links and calendar; actual dates kept', async () => {
  const { model, takeoff } = await ready('Sample4D.ifc');
  const imported = W.matchSchedule(W.readIfcSchedule(W.stepText(sampleBytes('Sample4D.ifc'))), model);
  const s = W.scheduleFromImport(imported, model);
  const p = W.computePlan(s, takeoff);
  assert.equal(s.activities.length, 21);
  assert.equal(s.links.length, 21);
  assert.equal(p.start, '2026-03-02');
  imported.tasks.filter(t => !t.summary && !t.milestone).forEach(t => {
    const r = p.rows.get(t.key);
    assert.deepEqual([t.code, r.start, r.finish], [t.code, t.start.slice(0, 10), t.finish.slice(0, 10)]);
  });
  assert.equal(p.checks.some(c => c.id === 'held'), false);
  const foot = s.activities[0];
  assert.deepEqual([foot.actualFinish, foot.duration.source, foot.trade, foot.wbs], [{ value: '2026-03-09', source: 'ifc-file' }, 'ifc-file', 'substructure', ['Substructure']]);
});

test('editing: links, loops, predecessors, merge, split, assign', async () => {
  const { model, takeoff } = await ready('Sample4D.ifc');
  const s = W.generateSchedule(model, { start: START });
  const id = (n) => s.activities.find(a => a.name === n).id;
  const foot = id('Footings, Foundation'), slab = id('Slabs, Foundation'), col = id('Columns, Ground floor');
  const loop = W.addLink(s, col, foot);
  assert.equal(loop.error, 'loop');
  assert.deepEqual([loop.loop[0], loop.loop.at(-1)], [foot, col]);
  const txt = W.predecessorText(s, col);
  const code = (x) => s.activities.find(a => a.id === x).code;
  const r = W.setPredecessors(s, col, `${code(slab)}FS+3d, ${code(foot)}SS`);
  assert.ok(r.schedule);
  assert.equal(W.predecessorText(r.schedule, col).split(', ').sort().join(), [`${code(slab)}FS+3d`, `${code(foot)}SS`].sort().join());
  assert.notEqual(txt, W.predecessorText(r.schedule, col));
  assert.equal(W.setPredecessors(s, col, '999').error, 'unknown');
  assert.equal(W.setPredecessors(s, foot, code(col)).error, 'loop');
  const before = W.computePlan(s, takeoff).rows.get(col).es, after = W.computePlan(r.schedule, takeoff).rows.get(col).es;
  assert.equal(after, before + 3);
  const auto = active(s).find(l => l.to === col);
  const gone = W.removeLink(s, auto.id);
  assert.equal(gone.links.find(l => l.id === auto.id).status, 'rejected');
  const merged = W.mergeActivities(s, [foot, slab]);
  assert.equal(merged.activities.length, s.activities.length - 1);
  assert.equal(merged.activities.find(a => a.id === foot).elements.length, 13);
  assert.ok(merged.links.every(l => l.from !== slab && l.to !== slab && l.from !== l.to));
  const a = s.activities.find(x => x.id === foot);
  const split = W.splitActivity(s, foot, a.elements.slice(0, 4));
  assert.equal(split.schedule.activities.find(x => x.id === split.id).elements.length, 4);
  assert.equal(split.schedule.activities.find(x => x.id === foot).elements.length, 8);
  assert.equal(W.splitActivity(s, foot, a.elements), null);
  const moved = W.assignElements(s, slab, a.elements.slice(0, 1));
  assert.equal(moved.activities.find(x => x.id === foot).elements.length, 11);
  const refuse = W.setLinksStatus({ ...s, links: [...s.links, { id: 'back', from: col, to: foot, type: 'FS', lag: 0, rule: 'trades', status: 'rejected', source: 'rule', count: 0, pairs: [], also: [] }] }, ['back'], 'confirmed');
  assert.deepEqual(refuse.refused, ['back']);
});

test('regeneration keeps your values and links, and reports the difference', async () => {
  const { model, takeoff } = await ready('Sample4D.ifc');
  let s = W.generateSchedule(model, { start: START });
  const id = (n) => s.activities.find(a => a.name === n).id;
  const foot = id('Footings, Foundation'), slab = id('Slabs, Foundation'), doors = id('Doors, First floor');
  s = W.setActivityField(s, foot, 'duration', 9);
  s = W.setActivityField(s, foot, 'name', 'Pad foundations');
  const rejected = active(s).find(l => l.to === slab).id;
  s = W.setLinksStatus(s, [rejected], 'rejected').schedule;
  s = W.addLink(s, foot, slab, 'FS', 5).schedule;
  s = W.removeActivities(s, [doors]);
  const split = W.splitActivity(s, slab, []) || { schedule: s };
  s = { ...split.schedule, settings: { ...s.settings, rates: { IfcSlab: { measure: 'area', value: 20 } } } };
  const next = W.regenerateSchedule(model, s);
  const get = (x) => next.activities.find(a => a.id === x);
  assert.deepEqual([get(foot).name, get(foot).duration.value], ['Pad foundations', 9]);
  assert.equal(get(doors), undefined, 'a deleted activity stays deleted');
  assert.equal(next.links.find(l => l.from === foot && l.to === slab && l.source === 'user').lag, 5);
  assert.deepEqual(W.regenerateSchedule(model, s), next, 'deterministic');
  const plan = W.computePlan(next, takeoff);
  assert.equal(plan.cycles.length, 0);
  const fresh = W.generateSchedule(model, { base: s });
  const diff = W.diffSchedules(next, plan, fresh, W.computePlan(fresh, takeoff));
  assert.deepEqual(diff.added, ['Doors, First floor']);
  assert.ok(diff.changed.some(c => c.name === 'Footings, Foundation' && c.what.includes('9 → 1 days')));
});
