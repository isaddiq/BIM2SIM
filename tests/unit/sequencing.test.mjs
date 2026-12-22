// Sequencing: stages, cycles and the critical path with all link types on known graphs; the
// element rules on real models; rejected links do not count. Also the project report.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, parseSample } from './_load.mjs';

const W = loadCore();
const dep = (from, to, status = 'confirmed', type = 'FS', lag = 0) => ({ id: `${from}${to}`, from, to, rule: 'manual', status, type, lag });

test('stages are longest-path layers; automatic links count, rejected ones do not', () => {
  const a = W.analysePlan(['a', 'b', 'c', 'd'], [dep('a', 'b'), dep('b', 'c'), dep('a', 'c'), dep('d', 'a', 'auto'), dep('c', 'd', 'rejected')]);
  assert.deepEqual(['a', 'b', 'c', 'd'].map(x => a.stage.get(x)), [2, 3, 4, 1]);
  assert.equal(a.stages, 4);
  assert.equal(a.edges, 4);
  assert.equal(a.cycles.length, 0);
  assert.deepEqual([...W.transitive(a, 'c', 'pred')].sort(), ['a', 'b', 'd']);
  assert.deepEqual([...W.transitive(a, 'a', 'succ')].sort(), ['b', 'c']);
});

test('cycles are found; tasks after a cycle are blocked but not reported as in it', () => {
  const a = W.analysePlan(['x', 'e', 'f', 'g'], [dep('x', 'e'), dep('e', 'f'), dep('f', 'e'), dep('f', 'g')]);
  assert.equal(a.cycles.length, 1);
  assert.deepEqual(a.cycles[0].sort(), ['e', 'f']);
  assert.deepEqual(a.blocked.sort(), ['e', 'f', 'g']);
  assert.equal(a.inCycle.has('g'), false);
  assert.equal(a.stage.get('x'), 1);
  assert.equal(a.stage.get('g'), undefined);
  assert.equal(a.cpm, null);
});

test('critical path: earliest starts, slack and total with every duration known', () => {
  const ids = ['a', 'b', 'c', 'd'];
  const deps = [dep('a', 'b'), dep('b', 'c'), dep('a', 'c')];
  assert.equal(W.analysePlan(ids, deps, { a: 2, b: 3, c: 1 }).cpm, null, 'one duration missing, no critical path');
  const a = W.analysePlan(ids, deps, { a: 2, b: 3, c: 1, d: 4 });
  assert.equal(a.cpm.total, 6);
  assert.deepEqual(ids.map(x => a.cpm.es.get(x)), [0, 2, 5, 0]);
  assert.deepEqual([...a.cpm.critical].sort(), ['a', 'b', 'c']);
  assert.equal(a.cpm.slack.get('d'), 2);
});

test('critical path with all four link types and lags, worked by hand', () => {
  // A 4, B 6, C 3, D 5, E 2, F 4 days. Forward: A 0–4, B 4–10, C 2–5, D 6–11, E 10–12, F 12–16.
  // Backward: F 12–16, E 10–12, D 8–13, C 2–5, B 6–12, A 0–4.
  const ids = ['A', 'B', 'C', 'D', 'E', 'F'];
  const deps = [dep('A', 'B'), dep('A', 'C', 'auto', 'SS', 2), dep('B', 'D', 'auto', 'FF', 1), dep('C', 'D', 'auto', 'FS', 1), dep('C', 'E', 'auto', 'SF', 10), dep('D', 'F', 'auto', 'FS', -1), dep('E', 'F')];
  const { cpm } = W.analysePlan(ids, deps, { A: 4, B: 6, C: 3, D: 5, E: 2, F: 4 });
  const row = (m) => ids.map(x => cpm[m].get(x));
  assert.equal(cpm.total, 16);
  assert.deepEqual(row('es'), [0, 4, 2, 6, 10, 12]);
  assert.deepEqual(row('ef'), [4, 10, 5, 11, 12, 16]);
  assert.deepEqual(row('ls'), [0, 6, 2, 8, 10, 12]);
  assert.deepEqual(row('lf'), [4, 12, 5, 13, 12, 16]);
  assert.deepEqual(row('slack'), [0, 2, 0, 2, 0, 0]);
  assert.deepEqual([...cpm.critical].sort(), ['A', 'C', 'E', 'F']);
  assert.equal(cpm.drivenBy.get('D').type, 'FF');
});

test('"not before" constraints move the start and what follows', () => {
  const { cpm } = W.analysePlan(['a', 'b'], [dep('a', 'b')], { a: 2, b: 3 }, { notBefore: new Map([['a', 5], ['b', 1]]) });
  assert.deepEqual([cpm.es.get('a'), cpm.es.get('b'), cpm.total], [5, 7, 10]);
});

test('a loop is named by its path', () => {
  assert.deepEqual(W.findPath([dep('a', 'b'), dep('b', 'c'), dep('a', 'c', 'rejected')], 'a', 'c'), ['a', 'b', 'c']);
  assert.equal(W.findPath([dep('a', 'b')], 'b', 'a'), null);
});

test('element rules on LargeBuilding: hosts before fillers, supports before what rests on them', async () => {
  const model = await parseSample('LargeBuilding.ifc');
  const byGid = new Map(model.elements.map(e => [e.globalId, e]));
  const hosts = W.hostLinks(model);
  assert.ok(hosts.length > 10, `${hosts.length} host links`);
  for (const l of hosts) {
    assert.match(byGid.get(l.from).ifcClass, /^Ifc(Wall|Slab|Roof|Covering|Curtain)/);
    assert.match(byGid.get(l.to).ifcClass, /^Ifc(Door|Window)/);
  }
  const supports = W.supportLinks(model);
  assert.ok(supports.length > 0, 'some elements rest on others');
  for (const l of supports) {
    const below = byGid.get(l.from), above = byGid.get(l.to);
    assert.ok(Math.abs(above.bbox.min[1] - below.bbox.max[1]) <= 0.05 + 1e-9, 'the second starts where the first ends');
    assert.notEqual(l.from, l.to);
  }
  assert.ok(W.supportLinks(model, { minOverlap: 5 }).length < supports.length, 'the overlap parameter counts');
  const ids = W.sequencedElements(model).map(e => e.globalId);
  assert.equal(W.analysePlan(ids, hosts).stages, 2, 'walls first, then their doors and windows');
});

test('the report without a schedule: no undefined values, and module states', async () => {
  const model = await parseSample('LargeBuilding.ifc');
  await W.expandForInventory(model);
  const project = W.createProject('Report test');
  project.models = [{ fileName: model.fileName, sha256: 'abc' }];
  const ctx = { project, model, summary: W.summarizeModel(model), inventory: W.buildInventory(model, {}) };
  const html = W.combinedReportHtml(ctx, W.REPORT_SECTIONS.map(s => s.id));
  for (const s of W.reportSections(ctx)) assert.ok(html.includes(`id="${s.id}"`), s.id);
  assert.ok(!/undefined|NaN/.test(html), html.match(/.{60}(undefined|NaN).{20}/)?.[0]);
  assert.match(html, /planning aids/);
  assert.equal(W.workflowStats(ctx).quantities.state, 'done');
  assert.equal(W.workflowStats({ ...ctx, inventory: null }).quantities.state, 'empty');
});
