// Makes the pictures and the animation of the README from the running app.
//
//   node scripts/readme-media.mjs        needs Chrome, ffmpeg on the PATH and an internet connection
//
// Nothing is drawn by hand: the model is the Research centre sample, the schedule comes from "Auto-generate
// 4D", the cost from the example rates, the streets from the address search (a public square), and the
// animation is a video the app exported. Prints how long the exports took.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { ROOT, sleep, runBrowserTest } from '../tests/browser/harness.mjs';

const MEDIA = path.join(ROOT, 'assets/images/readme');
const ffmpeg = (...args) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args]); if (r.status) throw new Error(`ffmpeg: ${r.stderr || r.error}`); };

runBrowserTest('readme', async (t) => {
  const { page, button, nav, settle, check } = t;
  const tab = (i) => page.evaluate(k => document.querySelectorAll('.sim-tabs button')[k].click(), i);
  const time = (f) => page.evaluate(x => { const r = document.querySelector('.sim-scrub input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, r.max * x); r.dispatchEvent(new Event('input', { bubbles: true })); }, f);
  const set = (label, value) => page.evaluate((l, v) => { const i = document.querySelector(`.video-options [aria-label="${l}"]`); if (i.tagName === 'SELECT') { i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); return; } i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })); i.blur(); }, label, String(value));
  const camera = (c) => page.evaluate(x => { const v = window.__viewer, s = v.getCameraState(); v.setCameraState({ ...s, theta: s.theta + x.turn, phi: x.phi, radius: s.radius * x.zoom }, false); }, c);
  const shot = async (name) => { await settle(); await sleep(400); await t.shot(`readme-${name}`, `${name}.webp`); };
  const exported = async (size, seconds, re) => {
    await set('Size', size); await set('Length', seconds); await settle();
    const t0 = Date.now();
    await button('Export video', '.video-options');
    await page.waitForSelector('.video-result', { timeout: 180000 });
    const took = (Date.now() - t0) / 1000;
    check(`${size}, ${seconds} s, 30 frames per second`, true, `${took.toFixed(1)} s; ${(await page.$eval('.video-result', e => e.innerText)).split('\n').slice(0, 2).join('; ')}`);
    return t.download(re);
  };

  await t.open();
  await t.loadFile('assets/ifc/ResearchCentre.ifc');
  await nav('IFC Viewer');
  await shot('viewer');
  await button('Auto-generate 4D');
  await page.waitForSelector('.sum-kpis', { timeout: 60000 });
  await shot('generated');
  await page.keyboard.press('Escape');
  await nav('Gantt');
  await shot('gantt');
  await nav('Sequencing');
  await shot('sequencing');
  await nav('4D Simulation');
  await page.waitForSelector('.sim-date');
  await tab(0);
  await button('Set up cost', '.right-side');
  await page.waitForSelector('.modal');
  await sleep(400);
  await page.evaluate(() => { const b = [...document.querySelectorAll('.modal button')].find(x => /example/i.test(x.textContent)); if (b) b.click(); });
  await sleep(400);
  await page.keyboard.press('Escape');
  await tab(2);
  await button('Set the address');
  await page.waitForSelector('.place-search');
  await page.type('.place-search input', 'Museumplein 6 Amsterdam');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.place-results button', { timeout: 30000 });
  await page.click('.place-results button');
  await page.waitForSelector('.pm-model', { timeout: 60000 });
  // Onto the open square next to the address.
  await page.evaluate(() => document.querySelector('.pm-model').focus());
  for (let i = 0; i < 62; i++) await page.keyboard.press('ArrowRight');
  for (let i = 0; i < 18; i++) await page.keyboard.press('ArrowUp');
  await shot('address');
  await button('Place the building');
  await sleep(1200);
  await button('Full', '.right-side');
  await sleep(1200);
  await time(0.44);
  await camera({ turn: 0.35, phi: 1.12, zoom: 1.12 });
  await tab(0);
  await shot('simulation');
  await button('Export video', '.sim-bar');
  await page.waitForSelector('.video-stage canvas', { timeout: 30000 });
  await sleep(800);
  await set('Picture shows', 'curve');
  await set('Camera', 'orbit');
  await set('Turn', 70);
  await settle();
  await shot('video');
  const small = await exported('720p', 12, /720p\.mp4$/);
  await exported('1080p', 30, /1080p\.mp4$/);
  ffmpeg('-i', small, '-vf', 'setpts=0.75*PTS,fps=8,scale=680:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', path.join(MEDIA, 'simulation.gif'));
}, { gpu: true });
