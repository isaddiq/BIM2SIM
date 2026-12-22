// Measure load time, script size and frame rate, for the before/after table in docs/PERF.md.
// Uses the installed Chrome with the real GPU (not the software renderer of the smoke test).
// Usage: node scripts/measure-perf.mjs [--seconds 4]   (CHROME_PATH overrides the browser)
//
// Frame rate is uncapped (no vsync) in a 1600×1000 window; the 3D canvas between the side panels
// is smaller, and its size is in the output. Two scenes:
//   orbit      the camera turns every frame, colours stay as they are
//   restyle    as orbit, and every element gets a new colour and opacity every frame, which is
//              what 4D playback costs when it goes through setColorOverrides/setOpacityOverrides
// It cannot tell how other hardware behaves; the GPU it ran on is part of the output.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { chromePath } from '../tests/browser/chrome.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = process.argv.indexOf('--seconds');
const SECONDS = arg > 0 ? Number(process.argv[arg + 1]) : 4;
const LOADS = 5;
const MODELS = ['assets/ifc/ResearchCentre.ifc', 'tests/fixtures/LargeBuilding.ifc'];
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm' };
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

function jsSize(dir) {
  let raw = 0, gzip = 0;
  const walk = (d) => readdirSync(d).forEach(f => {
    const p = path.join(d, f);
    if (statSync(p).isDirectory()) { walk(p); return; }
    // Size with LF line endings, so a Windows checkout gives the same number.
    const b = Buffer.from(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'));
    raw += b.length; gzip += gzipSync(b, { level: 9 }).length;
  });
  walk(dir);
  return { raw, gzip };
}

const server = http.createServer(async (req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.join(root, url === '/' ? 'index.html' : url);
  if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
  try { const b = await readFile(file); res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' }).end(b); } catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await puppeteer.launch({
  executablePath: chromePath(), headless: 'new',
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--disable-gpu-vsync', '--disable-frame-rate-limit', '--window-size=1600,1000'],
});
const out = { compiled: jsSize(path.join(root, 'assets/js/compiled')), load: null, gpu: null, models: {} };
try {
  // First load: a fresh context each time, so nothing is cached.
  const loads = [];
  for (let i = 0; i < LOADS; i++) {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    await page.goto(base, { waitUntil: 'commit' }).catch(() => page.goto(base, { waitUntil: 'domcontentloaded' }));
    await page.waitForSelector('.start-page', { timeout: 30000 });
    loads.push(await page.evaluate(() => performance.now()));
    await ctx.close();
  }
  out.load = { medianMs: Math.round(median(loads)), runsMs: loads.map(Math.round) };

  for (const file of MODELS) {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    await page.setViewport({ width: 1600, height: 1000 });
    await page.goto(base + '#viewer', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.start-page, .viewer-canvas', { timeout: 30000 });
    const input = await page.waitForSelector('input[type=file][accept*="ifc"]', { timeout: 10000 });
    const t0 = Date.now();
    await input.uploadFile(path.join(root, file));
    await page.waitForFunction(() => window.__viewer && window.__viewer.meshes.size > 0, { timeout: 60000 });
    const openMs = Date.now() - t0;
    await page.evaluate(() => { location.hash = '#viewer'; });
    await new Promise(r => setTimeout(r, 2500));
    const run = (restyle) => page.evaluate((restyle, seconds) => new Promise(resolve => {
      const v = window.__viewer;
      const ids = [...v.meshes.keys()];
      const start = performance.now();
      const times = [];
      let last = start, n = 0;
      const step = () => {
        const now = performance.now();
        if (n++) times.push(now - last);
        last = now;
        if (now - start > seconds * 1000) {
          times.sort((a, b) => a - b);
          v.setColorOverrides(new Map()); v.setOpacityOverrides(new Map());
          resolve({ fps: Math.round(times.length / ((now - start) / 1000)), p95ms: +times[Math.floor(times.length * 0.95)].toFixed(2) });
          return;
        }
        if (restyle) {
          v.setColorOverrides(new Map(ids.map((id, i) => [id, (i + n) % 2 ? '#257de0' : '#f47230'])));
          v.setOpacityOverrides(new Map(ids.map((id, i) => [id, (i + n) % 3 ? 1 : 0.5])));
        }
        v.orbitBy(0.01, 0);
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }), restyle, SECONDS);
    await run(false); // warm up shaders
    const info = await page.evaluate(() => {
      const v = window.__viewer, gl = v.renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info');
      const r = v.renderer.domElement;
      return { gpu: e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), meshes: v.meshes.size, canvas: `${r.width}×${r.height}` };
    });
    out.gpu = info.gpu;
    const orbit = [], restyle = [];
    for (let i = 0; i < 2; i++) { orbit.push(await run(false)); restyle.push(await run(true)); }
    // Let the reset colours render first: half-transparent elements are drawn twice and would inflate the counts.
    await page.evaluate(() => new Promise(r => { window.__viewer.orbitBy(0.01, 0); setTimeout(r, 300); }));
    const stats = await page.evaluate(() => { const s = window.__viewer.getStats(); return { calls: s.calls, triangles: s.triangles }; });
    out.models[path.basename(file)] = { meshes: info.meshes, ...stats, canvas: info.canvas, openMs, orbit, restyle };
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(out, null, 2));
