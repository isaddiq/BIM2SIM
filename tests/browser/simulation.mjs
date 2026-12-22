// Browser test of the 4D simulation: playback, stepping, colour modes, the element order, picking,
// charts, cost, the site context, and that leaving the module restores the viewer.
//
//   node tests/browser/simulation.mjs
import { sleep, runBrowserTest } from './harness.mjs';

runBrowserTest('simulation', async (t) => {
  const { page, check, button, nav, text, settle } = t;
  const click = (sel, i = 0) => page.evaluate((s, k) => document.querySelectorAll(s)[k].click(), sel, i);
  const setTime = async (v) => { await page.evaluate(x => { const r = document.querySelector('.sim-scrub input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, x); r.dispatchEvent(new Event('input', { bubbles: true })); }, v); await settle(); };
  const time = () => page.$eval('.sim-scrub input', r => Number(r.value));
  const label = (l) => page.evaluate(x => document.querySelector(`.sim-bar [aria-label="${x}"]`).click(), l);
  const date = () => page.$eval('.sim-day strong', e => e.textContent);
  // What is drawn: elements with some opacity, and a fingerprint of all states.
  const drawn = () => page.evaluate(() => { const p = window.__viewer.playback; let n = 0, h = 0; p.items.forEach((it, i) => { if (p.state[i * 8 + 3] > 0.004) n++; for (let k = 0; k < 7; k++) h = (h * 31 + Math.round(p.state[i * 8 + k] * 1e4)) | 0; }); return { n, h, of: p.items.length }; });

  await t.open();
  await t.loadFile('assets/ifc/ResearchCentre.ifc');
  await nav('4D Simulation');
  await settle();
  check('without a schedule the module offers to generate one', (await text()).includes('No schedule yet'));
  await button('Auto-generate 4D', '.no-schedule');
  await page.waitForSelector('.sum-kpis', { timeout: 60000 });
  await button('Play 4D', '.modal');
  await page.waitForSelector('.sim-date', { timeout: 15000 });
  await sleep(2500);
  const t1 = await time();
  check('“Play 4D” opens the module and plays from the start', t1 > 0.3, `day ${t1.toFixed(1)} after about 2 s`);
  await label('Pause');
  await settle();
  const still = await time();
  await settle();
  check('pause holds the time', (await time()) === still);

  const total = await page.$eval('.sim-scrub input', r => Number(r.max));
  await setTime(0);
  const none = await drawn();
  await setTime(total / 2);
  const half = await drawn();
  await setTime(total);
  const full = await drawn();
  check('nothing stands at the start, part at half time, everything at the end', none.n === 0 && half.n > 0 && half.n < full.n && full.n === full.of, `${none.n} / ${half.n} / ${full.n} of ${full.of}`);
  await setTime(total / 2);
  check('the same time gives exactly the same picture', (await drawn()).h === half.h);
  const floating = await page.evaluate(() => { const v = window.__viewer, p = v.playback; return p.items.some((it, i) => { const e = v.model.byId.get(it.id); return /overrun/i.test(e.name || '') && p.state[i * 8 + 3] > 0; }); });
  check('roof structures without a trade wait for the roof', !floating);
  await t.shot('20-simulation');

  // Steps, milestones, keyboard.
  const d0 = await date();
  const changed = (from) => page.waitForFunction(d => document.querySelector('.sim-day strong').textContent !== d, { timeout: 5000 }, from).catch(() => {});
  await label('Forward one day');
  await changed(d0);
  const d1 = await date();
  await label('Forward one week');
  await changed(d1);
  check('stepping moves by a day and by a week', d0 !== d1 && d1 !== (await date()), `${d0} → ${d1} → ${await date()}`);
  await label('Next milestone, or the finish');
  check('the last step reaches the finish', Math.abs((await time()) - total) < 0.05);
  await setTime(10);
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Space');
  await sleep(500);
  const moving = await time();
  await page.keyboard.press('Space');
  check('the space bar plays and pauses', moving > 10 && !!(await page.$('.play-btn[aria-label="Play"]')));

  // The Gantt strip follows and scrubs.
  const cursor = () => page.$eval('.g-cursor', e => new DOMMatrix(getComputedStyle(e).transform).m41);
  await setTime(5); const c0 = await cursor(); await setTime(15); const c1 = await cursor();
  check('the cursor in the Gantt strip follows', c1 > c0, `${c0.toFixed(0)} → ${c1.toFixed(0)} px`);
  const head = await page.$eval('.sim-panel .g-time', e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top }; });
  await page.mouse.click(head.x + 300, head.y + 10);
  await settle();
  check('pressing the time axis of the strip moves the simulation', Math.abs((await time()) - 15) > 1, `day ${(await time()).toFixed(1)}`);

  // Picking, and the card that explains an element.
  await setTime(total * 0.6);
  const hidden = await page.evaluate(() => { const v = window.__viewer, p = v.playback, i = p.items.findIndex((_, k) => p.state[k * 8 + 3] === 0); return !p.shown(p.items[i].id); });
  check('elements that do not stand yet cannot be picked', hidden);
  const c = await page.$eval('.viewer-canvas', e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.click(c.x, c.y);
  await settle();
  const card = await page.$eval('.sim-element', e => e.innerText).catch(() => '');
  check('a click shows the activity, dates and origin of the element', /Activity/.test(card) && /Rule/i.test(card), card.replace(/\s+/g, ' ').slice(0, 150));
  await page.keyboard.press('Escape');

  // Colours, order and appearance.
  await click('.sim-tabs button', 1);
  await settle();
  await settle();
  const trade = await drawn();
  await click('[name="sim-mode"]', 2);
  await settle();
  check('critical path colours and legend', (await drawn()).h !== trade.h && /Critical path[\s\S]*Has slack/.test(await page.$eval('.sim-legend', e => e.innerText)));
  check('modes without data are disabled and say why', await page.$$eval('[name="sim-mode"]', r => r[3].disabled && r[4].disabled) && /Needs actual dates/.test(await text()) && /Needs unit rates/.test(await text()));
  await click('[name="sim-mode"]', 0);
  await setTime(total * 0.35);
  const a = await drawn();
  await page.select('select[aria-label="Start point"]', 'maxmax');
  await settle();
  check('the start point changes the order inside activities', (await drawn()).h !== a.h);
  await page.evaluate(() => [...document.querySelectorAll('.switch-row')].find(r => /not started/.test(r.textContent)).querySelector('input').click());
  await settle();
  check('elements that are not started can be shown as ghosts', (await drawn()).n === full.of);
  await page.evaluate(() => [...document.querySelectorAll('.switch-row')].find(r => /not started/.test(r.textContent)).querySelector('input').click());

  // Cost, from the example rates.
  await button('Set up cost', '.radio-list');
  await page.waitForSelector('.modal');
  await sleep(500);
  await page.evaluate(() => { const b = [...document.querySelectorAll('.modal button')].find(x => /example/i.test(x.textContent)); if (b) b.click(); });
  await sleep(500);
  await page.keyboard.press('Escape');
  await settle();
  await click('.sim-tabs button', 0);
  await settle();
  check('cost to date, budget and cost per month', (await page.$$('.c-bar')).length > 2 && /To date/.test(await text()) && /Budget/.test(await text()), `${(await page.$$('.c-bar')).length} months`);
  check('the indicative cost is on the 3D view', /[£€$]/.test(await page.$eval('.sim-date', e => e.innerText)));
  check('the curve has a table view', /Finish\s+100%/.test(await page.evaluate(() => { document.querySelector('.chart-table').open = true; return document.querySelector('.chart-table').innerText; })));
  await t.shot('21-simulation-cost');

  // Site context.
  const site = () => page.evaluate(() => { const o = window.__viewer.getOverlay('site'); if (!o) return null; let n = 0; o.traverse(m => { if (m.isMesh) n++; }); return n; });
  await click('.sim-tabs button', 2);
  await settle();
  await button('Full', '.right-side');
  await sleep(900);
  const rich = await site();
  await button('Basic', '.right-side');
  await sleep(500);
  const basic = await site();
  check('site detail: full has more than basic', rich > basic && basic > 0, `${rich} and ${basic} meshes`);
  await button('Construction', '.right-side');
  await sleep(600);
  const x0 = await page.$eval('[aria-label="Crane X"]', e => e.value);
  await page.focus('.crane-handle');
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
  await sleep(500);
  check('the crane moves with its handle', Number(await page.$eval('[aria-label="Crane X"]', e => e.value)) === Number(x0) + 1);
  check('the crane is labelled as an illustration', /not a lift plan/.test(await text()));
  await button('Place automatically', '.right-side');
  await settle();
  check('and returns to its automatic place', (await page.$eval('[aria-label="Crane X"]', e => e.value)) === x0);
  await button('Off', '.right-side');
  await settle();
  check('the site can be switched off', (await site()) === null);

  // The storey filter works together with the time.
  await setTime(total);
  await page.select('.quick-select select', await page.$eval('.quick-select select option:nth-child(3)', o => o.value));
  await sleep(500);
  const one = await drawn();
  check('the storey filter works during the simulation', one.n > 0 && one.n < full.n, `${one.n} elements`);
  await page.select('.quick-select select', 'all');

  await nav('IFC Viewer');
  await sleep(500);
  check('leaving the module brings the normal viewer back', await page.evaluate(() => { const v = window.__viewer; return !v.playback && v.grid.visible && !v.getOverlay('site') && [...v.meshes.values()].every(m => m.layers.mask === 1); }));
});
