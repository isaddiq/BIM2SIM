// The committed compiled files match the sources, index.html loads them in the build order,
// and nothing of the modules removed from BIM2REUSE remains in what the site serves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ROOT } from './_load.mjs';
import { SOURCES, LAZY, compile } from '../../scripts/build.mjs';

test('index.html loads every compiled module in build order', () => {
  const html = readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const listed = [...html.matchAll(/'assets\/js\/compiled\/([^']+)\.js'/g)].map(m => m[1] + '.jsx');
  assert.deepEqual(listed, SOURCES);
});

test('committed compiled output is up to date with the sources', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'bim2sim-build-'));
  try {
    await compile({ outdir: dir });
    for (const src of [...SOURCES, ...LAZY]) {
      const rel = src.replace(/\.jsx$/, '.js');
      const fresh = readFileSync(path.join(dir, rel), 'utf8').replace(/\r\n/g, '\n');
      const committed = readFileSync(path.join(ROOT, 'assets/js/compiled', rel), 'utf8').replace(/\r\n/g, '\n');
      assert.equal(committed, fresh, `${rel} is stale; run npm run build`);
    }
    const compiled = [];
    const walk = (d) => readdirSync(d).forEach(f => { const p = path.join(d, f); statSync(p).isDirectory() ? walk(p) : compiled.push(path.relative(path.join(ROOT, 'assets/js/compiled'), p).replace(/\\/g, '/')); });
    walk(path.join(ROOT, 'assets/js/compiled'));
    assert.deepEqual(compiled.sort(), [...SOURCES, ...LAZY].map(s => s.replace(/\.jsx$/, '.js')).sort(), 'no orphaned compiled files');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('no removed module, branding or tracker in the served application', () => {
  const files = ['index.html', 'site.webmanifest', 'sitemap.xml', 'assets/css/main.css', 'assets/ifc/ResearchCentre.ifc', ...readdirSync(path.join(ROOT, 'assets/logos')).filter(f => f.endsWith('.svg')).map(f => `assets/logos/${f}`), ...[...SOURCES, ...LAZY].map(s => `assets/js/${s}`)];
  const banned = /bim2reuse|circular (construction|workflow|data|modules)|passport|survey|deconstruct|carbon|material bank|reuse (assess|match|screen)|HiGHS|flagcounter|\brobotic|BIM2Bot/i;
  for (const f of files) {
    const lines = readFileSync(path.join(ROOT, f), 'utf8').split('\n')
      // project.jsx names BIM2REUSE to refuse its projects and to keep the browser stores apart.
      .map(l => (f.endsWith('core/project.jsx') ? l.replace(/bim2reuse(-project)?/ig, '') : l));
    const line = lines.findIndex(l => banned.test(l));
    assert.equal(line, -1, `${f}:${line + 1} mentions ${(lines[line] || '').match(banned)?.[0]}`);
  }
});
