// Browser test of the exports: a real video that a browser can play, frames and pictures as PNG, cancel,
// Gantt image and print pages, the IFC file with the schedule, the package, the report.
//
//   node tests/browser/export.mjs
import { readFileSync } from 'node:fs';
import { sleep, runBrowserTest } from './harness.mjs';
import { loadCore } from '../unit/_load.mjs';

const W = loadCore();

runBrowserTest('export', async (t) => {
  const { page, check, button, nav, text, settle } = t;
  const set = (label, value) => page.evaluate((l, v) => { const i = document.querySelector(`.video-options [aria-label="${l}"]`); if (i.tagName === 'SELECT') { i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); return; } i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })); i.blur(); }, label, String(value));
  const stage = () => page.evaluate(() => { const c = document.querySelector('.video-stage canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 0; const colors = new Set(); for (let i = 0; i < d.length; i += 404) { h = (h * 31 + d[i] * 3 + d[i + 1] * 5 + d[i + 2]) | 0; colors.add(d[i] << 16 | d[i + 1] << 8 | d[i + 2]); } return { h, colors: colors.size, w: c.width }; });
  const shown = async () => { await settle(); await sleep(250); return stage(); };
  const position = (v) => page.evaluate(x => { const r = document.querySelector('[aria-label="Preview position"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, x); r.dispatchEvent(new Event('input', { bubbles: true })); }, v);
  const done = () => page.waitForSelector('.video-result', { timeout: 120000 });

  await t.open();
  await t.loadFile('assets/ifc/ResearchCentre.ifc');
  await nav('Export & Reports');
  await settle();
  check('without a schedule the page offers to generate one', /There is no schedule yet/.test(await text()));
  await button('Auto-generate 4D', '.export-host');
  await page.waitForSelector('.sum-kpis', { timeout: 60000 });
  await page.keyboard.press('Escape');
  await nav('Export & Reports');
  await page.waitForSelector('.export-panel');

  // Gantt.
  await button('SVG', '.export-card');
  const svg = readFileSync(await t.download(/gantt\.svg$/), 'utf8');
  check('Gantt chart as SVG', /^<svg/.test(svg) && svg.includes('Critical'), `${Math.round(svg.length / 1024)} KB`);
  await button('PNG', '.export-card');
  const png = readFileSync(await t.download(/gantt\.png$/));
  const svgW = Number(/width="(\d+)"/.exec(svg)[1]);
  check('Gantt chart as PNG at twice the size', png.readUInt32BE(16) === 2 * svgW, `${png.readUInt32BE(16)} × ${png.readUInt32BE(20)}`);
  const popup = new Promise(r => page.once('popup', r));
  await button('Print or PDF', '.export-card');
  const print = await popup;
  await sleep(600);
  const pages = await print.$$eval('section', s => s.map(x => { const c = x.querySelector('svg').getBoundingClientRect(), b = x.querySelector('table').getBoundingClientRect(); return c.bottom <= b.top + 1; }));
  check('print pages: the chart does not run into the title block', pages.length > 1 && pages.every(Boolean), `${pages.length} pages`);
  await print.close();

  // IFC with the schedule, read again independently of the page.
  await button('IFC file with tasks', '.export-panel');
  const ifc = new Uint8Array(readFileSync(await t.download(/-4d\.ifc$/, 30000)));
  const original = new Uint8Array(readFileSync('assets/ifc/ResearchCentre.ifc'));
  const back = W.readIfcSchedule(W.stepText(ifc));
  check('IFC file with tasks, links and calendar', back.tasks.length > 40 && back.links.length > 100 && back.calendar.hoursPerDay === 8, `${back.tasks.length} tasks, ${back.links.length} links`);
  check('the original content of the file is unchanged', Buffer.from(ifc.subarray(0, original.length - 400)).equals(Buffer.from(original.subarray(0, original.length - 400))));

  // Package.
  await button('Project package', '.export-panel');
  const zip = await W.readZip(new Uint8Array(readFileSync(await t.download(/bim2sim\.zip$/, 30000))));
  const names = zip.map(f => f.name), manifest = JSON.parse(new TextDecoder().decode(zip.find(f => f.name === 'manifest.json').data));
  check('the package holds project, model, schedule files and manifest', ['project.json', 'schedule/schedule.json', 'schedule/schedule.csv', 'schedule/schedule.xml', 'schedule/gantt.svg'].every(n => names.includes(n)) && names.some(n => /^models\//.test(n)));
  check('the hashes in the manifest are right', await Promise.all(manifest.files.map(async f => (await W.sha256Hex(zip.find(z => z.name === f.name).data)) === f.sha256)).then(a => a.length === 4 && a.every(Boolean)) && manifest.models[0].sha256 === (await W.sha256Hex(original)));

  // Video.
  await button('Video, frames or pictures', '.export-panel');
  await page.waitForSelector('.video-stage canvas', { timeout: 30000 });
  const p0 = await shown();
  check('the preview is a real frame', p0.w === 1280 && p0.colors > 40, `${p0.colors} colours`);
  await position('0.1');
  const p1 = await shown();
  await position('0.5');
  const p2 = await shown();
  check('the preview follows the position, and the same position gives the same picture', p1.h !== p0.h && p2.h === p0.h);
  await set('Picture shows', 'curve');
  await set('Camera', 'orbit');
  const p3 = await shown();
  check('layout and camera change the picture', p3.h !== p2.h);
  await t.shot('40-video');
  await set('Size', '720p');
  await set('Length', 2);
  await settle();
  await button('Export video', '.video-options');
  await done();
  const info = await page.$eval('.video-result', e => e.innerText);
  const meta = await page.evaluate(async () => { const v = document.querySelector('.video-result video'); if (v.readyState < 1) await new Promise(r => { v.onloadedmetadata = r; }); const frame = new Promise(r => v.requestVideoFrameCallback(r)); v.scrollIntoView(); v.currentTime = 1; await frame; const c = document.createElement('canvas'); c.width = 128; c.height = 72; const x = c.getContext('2d'); x.drawImage(v, 0, 0, 128, 72); const d = x.getImageData(0, 0, 128, 72).data; const s = new Set(); for (let i = 0; i < d.length; i += 4) s.add(d[i] >> 3 << 10 | d[i + 1] >> 3 << 5 | d[i + 2] >> 3); return { seconds: v.duration, w: v.videoWidth, h: v.videoHeight, colors: s.size }; });
  const file = readFileSync(await t.download(/-4d-.*720p\.(mp4|webm)$/));
  check('a video of 2 seconds in 720p that plays', Math.abs(meta.seconds - 2) < 0.1 && meta.w === 1280 && meta.h === 720 && file.length > 50000, `${meta.seconds} s, ${Math.round(file.length / 1024)} KB, ${info.split('\n')[1]}`);
  check('and shows the simulation', meta.colors > 60, `${meta.colors} colours`);
  await button('Details (JSON)', '.video-result');
  const details = JSON.parse(readFileSync(await t.download(/720p\.json$/), 'utf8'));
  check('the description names file, frames and version', details.model.sha256 === (await W.sha256Hex(original)) && details.video.frames === 60 && details.app.version === W.APP_INFO.version);

  // WebM, PNG frames, cancel.
  await set('Output', 'webm');
  await set('Length', 1);
  await settle();
  await button('Export video', '.video-options');
  await done();
  const webm = readFileSync(await t.download(/720p\.webm$/));
  check('WebM as well', webm.readUInt32BE(0) === 0x1a45dfa3, `${Math.round(webm.length / 1024)} KB`);
  await set('Output', 'png');
  await set('Frames per second', 24);
  await settle();
  await button('Export frames', '.video-options');
  await done();
  const frames = await W.readZip(new Uint8Array(readFileSync(await t.download(/720p\.zip$/))));
  check('every frame as PNG', frames.length === 25 && frames[0].data[1] === 0x50 && !Buffer.from(frames[2].data).equals(Buffer.from(frames[12].data)), `${frames.length - 1} frames`);
  await set('Output', 'mp4');
  await set('Length', 60);
  await settle();
  await button('Export video', '.video-options');
  await page.waitForSelector('.video-run');
  await sleep(400);
  check('progress is shown while the page stays usable', /\d+ of 1,440/.test(await page.$eval('.video-run', e => e.innerText)));
  await button('Cancel', '.video-run');
  await page.waitForFunction(() => !document.querySelector('.video-run'), { timeout: 10000 });
  check('an export can be cancelled', !(await page.$('.video-result')) && /cancelled/.test(await text()));

  // Pictures for the report.
  await set('Output', 'months');
  await settle();
  await button('Add to the report', '.video-options');
  await done();
  await page.keyboard.press('Escape');
  await settle();
  check('the 3D view is as before after the dialog', await page.evaluate(() => { const v = window.__viewer, c = v.renderer.domElement, r = v.host.getBoundingClientRect(); return !v.suspended && Math.abs(c.width - r.width * v.renderer.getPixelRatio()) < 2; }));
  await nav('Export & Reports');
  await page.waitForSelector('.report-preview iframe');
  const doc = await page.$eval('.report-preview iframe', f => f.srcdoc);
  check('the report has the sections with results, and the pictures', ['schedule', 'critical', 'levelling', 'chart', 'pictures', 'assumptions', 'provenance'].every(id => doc.includes(`<section id="${id}">`)) && (doc.match(/<figure>/g) || []).length > 4 && !doc.includes('id="cost"'));
  await t.shot('41-reports');
});
