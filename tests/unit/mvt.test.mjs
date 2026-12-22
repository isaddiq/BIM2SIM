// Map tiles: decoding, and that a tile gives the same surroundings as the Overpass answer it was made from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadCore } from './_load.mjs';
import { encodeTile, mapTile } from '../fixtures/mvt.mjs';

const W = loadCore();
const JSON_MAP = JSON.parse(readFileSync(new URL('../fixtures/place.json', import.meta.url), 'utf8'));
const AT = { lat: 52.3579248, lon: 4.8813227 };

test('a tile keeps types, text, numbers and geometry; other layers are skipped', () => {
  const f = [{ type: 2, tags: { name: 'Straße', layer: -2, h: 12.5, n: 300, on: true }, parts: [[[0, 0], [100, -50], [4095, 4096]], [[7, 7], [9, 9]]] }, { type: 3, tags: { name: 'Straße' }, parts: [[[0, 0], [10, 0], [10, 10], [0, 0]]] }];
  const layers = W.readTile(encodeTile({ roads: f, other: f }), new Set(['roads']));
  assert.deepEqual([...layers.keys()], ['roads']);
  assert.deepEqual(layers.get('roads').features, f);
});

test('a damaged tile is an error, not an endless loop or a wrong map', () => {
  const bytes = encodeTile({ building: [{ type: 3, tags: { a: 1 }, parts: [[[0, 0], [10, 0], [10, 10], [0, 0]]] }] });
  assert.throws(() => W.tileElements([{ x: 1, y: 1, bytes: bytes.subarray(0, bytes.length - 9) }], 'openmaptiles'));
  assert.throws(() => W.readTile(new TextEncoder().encode('<!DOCTYPE html><html>busy</html>'), new Set(['building'])));
});

test('tiles around a point: one inside, more at a corner, across the date line', () => {
  assert.deepEqual(W.tilesAround(AT.lat, AT.lon, 220), [{ x: 8414, y: 5385 }]);
  const lon = (8415 / 2 ** 14) * 360 - 180;
  assert.deepEqual(W.tilesAround(AT.lat, lon, 220).map(t => t.x), [8414, 8415]);
  assert.deepEqual(W.tilesAround(0, 180, 200).map(t => t.x), [16383, 0, 16383, 0]);
});

test('the tile gives the same roads, names and buildings as the Overpass answer', () => {
  const a = W.readPlace({ elements: JSON_MAP.elements.filter(e => e.type === 'way') }, AT);
  const b = W.readPlace(W.tileElements([{ x: 8414, y: 5385, bytes: mapTile(JSON_MAP, 8414, 5385) }], 'openmaptiles'), AT);
  assert.equal(b.buildings.length, a.buildings.length);
  assert.deepEqual(b.buildings.map(x => x.source === 'default'), a.buildings.map(x => x.source === 'default'));
  const names = (p) => [...new Set(p.roads.filter(r => r.name).map(r => r.name))].sort();
  assert.deepEqual(names(b), names(a));
  const near = (p, q) => p.pts.length === q.pts.length && p.pts.every((v, i) => Math.hypot(v[0] - q.pts[i][0], v[1] - q.pts[i][1]) < 0.6);
  const found = a.roads.filter(r => b.roads.some(q => near(r, q))).length;
  assert.ok(found / a.roads.length > 0.9, `${found} of ${a.roads.length} roads within 0.6 m`);
});
