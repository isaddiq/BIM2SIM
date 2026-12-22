// The vendored libraries the site serves are the unchanged npm builds, with their licences.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './_load.mjs';

test('vendored three.js matches the pinned npm package byte for byte', () => {
  const read = (p) => readFileSync(path.join(ROOT, p));
  const pinned = JSON.parse(read('package.json')).devDependencies.three;
  const pkg = JSON.parse(read('node_modules/three/package.json'));
  assert.match(pinned, /^\d+\.\d+\.\d+$/, 'an exact version is pinned');
  assert.equal(pkg.version, pinned);
  assert.equal(pkg.license, 'MIT');
  for (const [vendored, source] of [['three.module.min.js', 'build/three.module.min.js'], ['LICENSE', 'LICENSE']]) {
    assert.ok(read(`assets/vendor/three/${vendored}`).equals(read(`node_modules/three/${source}`)), `${vendored} differs from the package`);
  }
  assert.ok(read('index.html').toString().includes("from './assets/vendor/three/three.module.min.js'"));
});

test('every script loaded from another host is pinned with an integrity hash', () => {
  const html = readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const remote = [...html.matchAll(/<script\b[^>]*src="https?:[^>]*>/g)].map(m => m[0]);
  assert.ok(remote.length > 0);
  for (const tag of remote) assert.match(tag, /integrity="sha384-[^"]+"/, tag);
  assert.ok(!/from 'https?:/.test(html), 'module imports cannot carry an integrity hash');
});

const read = (p) => readFileSync(path.join(ROOT, p));

test('the video muxers are the unchanged npm builds, with their MIT licences', () => {
  for (const name of ['mp4-muxer', 'webm-muxer']) {
    assert.ok(read(`assets/vendor/muxers/${name}.js`).equals(read(`node_modules/${name}/build/${name}.js`)), `${name} differs from the package`);
    assert.match(read(`assets/vendor/muxers/LICENSE-${name}`).toString(), /MIT License/);
  }
});
