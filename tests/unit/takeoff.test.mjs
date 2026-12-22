// Quantity take-off: known dimensions, the source order, units and the difference flag.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, parseSample } from './_load.mjs';

const W = loadCore();
const near = (a, b, tol = 1e-3) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} ≠ ${b}`);
const sample = async () => { const m = await parseSample('Sample4D.ifc'); await W.expandForInventory(m); return m; };
const find = (m, name) => m.elements.find(e => e.name === name);

test('the file quantity wins, and equals the known dimensions', async () => {
  const m = await sample();
  const t = W.takeoffModel(m);
  const q = (name) => t.byGid.get(find(m, name).globalId);
  near(q('Footing 1A').value, 1.4 * 1.4 * 0.6);
  assert.equal(q('Footing 1A').unit, 'm³');
  near(q('Floor slab 1').value, 19 * 13);
  near(q('Exterior wall south 1-G').value, 5.7 * 2.6 - 2.4 * 1.4);
  near(q('Beam A1-G').value, 6);
  assert.equal(q('Beam A1-G').source, 'ifc-file');
  assert.deepEqual([q('Entrance door-G').value, q('Entrance door-G').unit, q('Entrance door-G').source], [1, 'pcs', 'count']);
  assert.equal(t.items.length, 115);
  assert.equal(t.flagged.length, 0, 'file and geometry agree');
});

test('geometry replaces a missing file quantity, with the same values', async () => {
  const m = await sample();
  for (const [name, value] of [['Footing 1A', 1.4 * 1.4 * 0.6], ['Floor slab 1', 19 * 13], ['Exterior wall south 1-G', 5.7 * 2.6 - 2.4 * 1.4], ['Beam A1-G', 6]]) {
    const r = W.takeoffElement({ ...find(m, name), quantitySets: [] });
    near(r.value, value, 2e-3);
    assert.equal(r.source, 'ifc-geometry', name);
  }
  // The main axis is found for a rotated box too.
  const beam = find(m, 'Beam A1-G').geometry;
  const c = Math.cos(0.7), s = Math.sin(0.7);
  const positions = Float32Array.from(beam.positions);
  for (let i = 0; i < positions.length; i += 3) { const x = positions[i], z = positions[i + 2]; positions[i] = c * x - s * z; positions[i + 2] = s * x + c * z; }
  near(W.meshLength({ ...beam, positions }), Math.hypot(6, 0), 0.01);
});

test('an element without quantity or geometry is counted, never estimated', async () => {
  const m = await sample();
  const r = W.takeoffElement({ ...find(m, 'Beam A1-G'), quantitySets: [], geometry: null });
  assert.deepEqual([r.value, r.unit, r.source, r.wanted], [1, 'pcs', 'count', 'length']);
  assert.match(r.note, /No length/);
});

test('a difference above the tolerance is flagged; impossible values are not used', async () => {
  const m = await sample();
  const el = find(m, 'Beam A1-G');
  const withLength = (value) => ({ ...el, quantitySets: [{ name: 'Qto', properties: [{ name: 'Length', kind: 'length', value }] }] });
  assert.equal(W.takeoffElement(withLength(5.8)).check.flagged, false);
  assert.equal(W.takeoffElement(withLength(5)).check.flagged, true);
  assert.equal(W.takeoffElement(withLength(5), { tolerance: 25 }).check.flagged, false);
  const mm = W.takeoffElement(withLength(6000));
  assert.equal(mm.source, 'ifc-geometry');
  assert.match(mm.note, /wrong unit/);
});

test('the measure of a class can be changed; units are never added together', async () => {
  const m = await sample();
  const t = W.takeoffModel(m, { measures: { IfcBeam: 'volume' } });
  const beams = t.items.filter(i => i.ifcClass === 'IfcBeam');
  near(beams[0].value, 6 * 0.3 * 0.4);
  assert.deepEqual(W.measureOf('IfcBeam', { measures: { IfcBeam: 'volume' } }), { measure: 'volume', source: 'user' });
  const sums = W.sumTakeoff([...beams, ...t.items.filter(i => i.ifcClass === 'IfcSlab')]);
  assert.deepEqual(sums.map(s => s.unit).sort(), ['m²', 'm³']);
});

test('both other samples give a quantity with a source for every physical element', async () => {
  for (const name of ['ResearchCentre.ifc', 'LargeBuilding.ifc']) {
    const m = await parseSample(name);
    await W.expandForInventory(m);
    const t = W.takeoffModel(m);
    assert.equal(t.items.length, W.summarizeModel(m).physicalCount);
    assert.ok(t.items.every(i => i.value > 0 && W.PROVENANCE_LABEL[i.source] && i.method));
    assert.equal(W.takeoffCsv(t.items).split('\n').length, t.items.length + 1);
  }
});
