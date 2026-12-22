// Shared by the browser tests: a local static server, Chrome, page helpers and the check list.
//
//   await runBrowserTest('name', async (t) => { await t.open(); await t.loadSample('Sample4D.ifc'); t.check('…', ok); });
//
// Every test file runs on its own port and browser, so files can run at the same time.
// Any console error, page error or failed request fails the test.
import http from 'node:http';
import { readFile, mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { chromePath } from './chrome.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const OUT = path.join(ROOT, 'tests/browser/output');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.wasm': 'application/wasm', '.ifc': 'application/octet-stream', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.xml': 'application/xml' };
export const sleep = (ms) => new Promise(r => setTimeout(r, ms));

export function serve() {
  const server = http.createServer(async (req, res) => {
    const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(ROOT, url === '/' ? 'index.html' : url);
    if (!file.startsWith(ROOT) || file.includes(`${path.sep}node_modules${path.sep}`)) { res.writeHead(403).end(); return; }
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404).end('Not found');
    }
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// Software rendering works on every machine; GPU=1 uses the graphics card and is much faster.
export async function runBrowserTest(name, fn, { gpu = !!process.env.GPU } = {}) {
  const downloads = path.join(OUT, `downloads-${name}`);
  await rm(downloads, { recursive: true, force: true });
  await mkdir(downloads, { recursive: true });
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}/`;
  const args = gpu ? ['--window-size=1600,1000'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1600,1000'];
  const browser = await puppeteer.launch({ executablePath: chromePath(), headless: 'new', args });
  const results = [];
  const errors = [];
  const hosts = new Set();
  const check = (label, ok, detail = '') => {
    results.push({ label, ok: !!ok });
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail !== '' ? ` — ${detail}` : ''}`);
  };
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1600, height: 1000 });
    page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
    // Tests must not count as visitors, so the counter is blocked.
    const counter = /flagcounter\.com/;
    page.on('console', m => { if (m.type() === 'error' && !counter.test(m.location().url || '')) errors.push(`console: ${m.text()}`); });
    page.on('requestfailed', r => { if (!/fonts\.g|^blob:/.test(r.url()) && !counter.test(r.url())) errors.push(`request failed: ${r.url()}`); });
    page.on('request', r => { const u = new URL(r.url()); if (/^http/.test(u.protocol) && u.host !== new URL(base).host) hosts.add(u.host); });
    const cdp = await page.createCDPSession();
    await cdp.send('Network.enable');
    await cdp.send('Network.setBlockedURLs', { urls: ['*flagcounter.com*'] });
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
    const t = {
      page, browser, base, check, errors, hosts, downloads,
      open: () => page.goto(base, { waitUntil: 'networkidle0', timeout: 90000 }),
      // Transient toasts are left out so the picture shows the page itself.
      shot: async (file, readmeName) => {
        await page.evaluate(() => { const x = document.querySelector('.toasts'); if (x) x.style.visibility = 'hidden'; });
        await page.screenshot({ path: path.join(OUT, `${file}.png`) });
        if (readmeName) await page.screenshot({ path: path.join(ROOT, 'assets/images/readme', readmeName), type: 'webp', quality: 86 });
        await page.evaluate(() => { const x = document.querySelector('.toasts'); if (x) x.style.visibility = ''; });
      },
      text: () => page.evaluate(() => document.body.innerText),
      nav: (label) => page.evaluate((l) => [...document.querySelectorAll('.modnav-item')].find(b => b.textContent.trim().startsWith(l)).click(), label),
      button: (label, scope = 'body') => page.evaluate((l, s) => {
        const b = [...document.querySelector(s).querySelectorAll('button')].find(x => (x.textContent.trim().startsWith(l) || x.getAttribute('aria-label') === l) && !x.disabled);
        if (!b) throw new Error(`No button "${l}" in ${s}`);
        b.click();
      }, label, scope),
      modelReady: () => page.waitForFunction(() => document.querySelector('.proc-chip')?.textContent.includes('Model ready'), { timeout: 180000 }),
      // Until the page has drawn what was changed; software rendering under load can be slow.
      settle: async () => { await sleep(60); await page.evaluate(() => new Promise(r => { let n = 4; const f = () => (--n ? requestAnimationFrame(f) : r()); requestAnimationFrame(f); })); },
      waitFor: (f, ...a) => page.waitForFunction(f, { timeout: 60000 }, ...a),
      // The first file whose name matches, once the download has finished.
      download: async (re, ms = 20000) => {
        for (let i = 0; i * 200 < ms; i++) {
          const f = (await readdir(downloads)).find(x => re.test(x) && !x.endsWith('.crdownload'));
          if (f) return path.join(downloads, f);
          await sleep(200);
        }
        return null;
      },
      // A sample from assets/ifc or tests/fixtures through the file input, like a visitor's own file.
      loadFile: async (rel) => {
        const input = await page.$('input[type=file][accept=".ifc"]');
        await input.uploadFile(path.join(ROOT, rel));
        await sleep(100);
        await t.modelReady();
      },
    };
    await fn(t);
    check('no console errors or failed requests', errors.length === 0, errors.slice(0, 5).join(' | '));
  } catch (err) {
    console.error(err);
    if (errors.length) console.error(errors.slice(0, 5).join('\n'));
    results.push({ label: `${name} ran to the end`, ok: false });
  } finally {
    await browser.close();
    server.close();
  }
  const failed = results.filter(r => !r.ok);
  console.log(`\n${name}: ${results.length - failed.length}/${results.length} checks passed.`);
  if (failed.length) process.exitCode = 1;
}
