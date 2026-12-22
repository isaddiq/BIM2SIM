// Browser test of planning: auto-generate, the Gantt chart (drag, resize, link, undo, cells),
// reviewing links, regenerating with edits, the file's own schedule, imports and cost.
//
//   node tests/browser/schedule.mjs
import { readFile } from 'node:fs/promises';
import { ROOT, sleep, runBrowserTest } from './harness.mjs';

runBrowserTest('schedule', async (t) => {
  const { page, check, button, nav, text, waitFor } = t;
  // The stored schedule and its dates, read back from the chart.
  const row = (code) => page.evaluate(c => {
    const r = [...document.querySelectorAll('.g-row[data-id]')].find(x => x.querySelector('.g-td').textContent === c);
    if (!r) return null;
    const td = [...r.querySelectorAll('.g-td')].map(x => x.textContent);
    return { id: r.dataset.id, name: td[1], days: Number(td[2]), start: td[3], pred: td[4] };
  }, code);
  const box = (sel) => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; }, sel);
  const drag = async (from, to) => { await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 }); await page.mouse.move(to.x, to.y, { steps: 4 }); await page.mouse.up(); await sleep(250); };
  const kpis = () => page.$$eval('.sum-kpis .v', v => v.map(x => x.textContent));
  const auto = () => page.evaluate(() => [...document.querySelectorAll('.topbar button')].find(b => b.textContent.includes('Auto-generate')).click());

  await t.open();
  await t.loadFile('assets/ifc/ResearchCentre.ifc');
  await nav('Gantt');
  await sleep(300);
  check('the Gantt module says that there is no schedule yet', (await text()).includes('No schedule yet'));
  // A save that is still running must not undo what happens in the meantime.
  await page.evaluate(() => { const save = ProjectStore.save; window.__held = false; ProjectStore.save = async function (...a) { const r = await save.apply(this, a); window.__held = true; await new Promise(go => { window.__release = go; }); ProjectStore.save = save; return r; }; });
  await button('Save', '.topbar');
  await page.waitForFunction(() => window.__held, { timeout: 30000 });
  const t0 = Date.now();
  await auto();
  await page.waitForSelector('.sum-kpis', { timeout: 60000 });
  check('one click generates the schedule', true, `${((Date.now() - t0) / 1000).toFixed(1)} s with quantities, ${(await kpis()).join(' / ')}`);
  await page.evaluate(() => window.__release());
  await t.settle();
  await sleep(200);
  check('a save that finishes later keeps the new schedule', (await kpis()).length === 4);
  const sum = await text();
  check('the summary lists the assumptions', /example production rates/i.test(sum) && /Crews per trade are defaults/.test(sum) && /planning aid/i.test(sum));
  await t.shot('10-summary');
  await button('Open the Gantt chart', '.modal');
  await sleep(400);
  const bars = await page.$$eval('.g-bar', b => b.length);
  check('the Gantt chart draws bars, links and the critical path', bars > 8 && (await page.$$('.g-link')).length > 5 && (await page.$$('.g-act[data-critical="true"]')).length > 0, `${bars} bars in view`);
  await t.shot('11-gantt');

  // Editing on the chart. The first activities of the lowest storey are in view.
  const list = await page.$$eval('.g-row[data-id]', r => r.map(x => x.querySelector('.g-td').textContent));
  const code = list[2], a0 = await row(code);
  const bar = await box(`.g-act[data-id="${a0.id}"] .g-bar`);
  await drag({ x: bar.x + 3, y: bar.cy }, { x: bar.x + 3 + 8 * 7, y: bar.cy });
  const a1 = await row(code);
  check('dragging a bar sets a later start', a1.start > a0.start, `${a0.name}: ${a0.start} → ${a1.start}`);
  check('the editor shows the date as entered by the user', await page.evaluate(() => { const i = document.querySelector('.right-side input[aria-label="Not before"]'); return !!i && !!i.value && /user|you/i.test(i.closest('.val-row').textContent); }));
  await button('Undo', '.gantt-panel');
  await sleep(200);
  check('undo restores the start', (await row(code)).start === a0.start);
  await page.keyboard.down('Control'); await page.keyboard.press('y'); await page.keyboard.up('Control');
  await sleep(200);
  check('Ctrl+Y applies it again', (await row(code)).start === a1.start);
  await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
  await sleep(200);
  const grip = await box(`.g-act[data-id="${a0.id}"] .g-grip`);
  await drag({ x: grip.cx, y: grip.cy }, { x: grip.cx + 8 * 7 * 2, y: grip.cy });
  const a2 = await row(code);
  check('dragging the end of a bar changes its duration', a2.days > a0.days, `${a0.days} → ${a2.days} days`);
  check('the duration is marked as entered by the user', await page.$eval(`.g-row[data-id="${a0.id}"] [data-src]`, e => e.dataset.src) === 'user');

  // Link by dragging, refuse a loop, delete the arrow.
  const other = await row(list[0]);
  const linksOf = () => page.evaluate(() => document.querySelectorAll('.g-link').length);
  const count0 = await linksOf();
  const dot = await box(`.g-act[data-id="${a0.id}"] circle.g-dot`);
  const to = await box(`.g-act[data-id="${other.id}"] .g-bar`);
  await drag({ x: dot.cx, y: dot.cy }, { x: to.x + 2, y: to.cy });
  check('dropping a link on another bar asks for its type', !!(await page.$('.link-pop select')));
  await button('Add link', '.link-pop');
  await sleep(300);
  const msg = await text();
  const refused = /close a loop/.test(msg);
  check('the link is added, or refused with the loop named', refused ? /→/.test(msg) : (await linksOf()) === count0 + 1, refused ? 'loop named' : 'added');
  if (refused) { await page.keyboard.press('Escape'); await sleep(200); }

  // A predecessor typed into the table.
  const far = list[list.length - 1];
  const lastRow = await row(far);
  await page.evaluate(c => { const r = [...document.querySelectorAll('.g-row[data-id]')].find(x => x.querySelector('.g-td').textContent === c); r.querySelectorAll('.g-cell')[3].click(); }, far);
  await page.waitForSelector('.g-row input');
  await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
  await page.keyboard.type(`${list[0]}FS+3d`);
  await page.keyboard.press('Enter');
  await sleep(300);
  check('a predecessor with a lag can be typed', (await row(far)).pred === `${list[0]}FS+3d`, `${lastRow.name}: ${(await row(far)).pred}`);
  await button('Undo', '.gantt-panel');
  await sleep(200);
  check('undo brings the earlier predecessors back', (await row(far)).pred === lastRow.pred);
  // The chart follows the selection, so go back to the first rows.
  await page.$eval('.gantt', e => { e.scrollTop = 0; });
  await sleep(200);

  // Bar and element are linked both ways.
  await page.waitForSelector(`.g-row[data-id="${a0.id}"]`);
  await page.evaluate(id => document.querySelector(`.g-row[data-id="${id}"]`).click(), a0.id);
  await sleep(300);
  const inView = await page.evaluate(() => window.__viewer.selectedIds.size);
  check('selecting a bar selects its elements in 3D', inView > 0, `${inView} elements`);
  await t.shot('12-gantt-edited');

  // Review links.
  await nav('Sequencing');
  await page.waitForSelector('.dt-row');
  const review0 = await page.$eval('.mod-note', e => parseInt(e.textContent, 10));
  await page.evaluate(() => document.querySelectorAll('.dt-row')[0].click());
  await sleep(300);
  check('a link names its rule and the elements behind it', await page.evaluate(() => /element pair|before/i.test(document.querySelector('.right-side').textContent)));
  await t.shot('13-sequencing');
  await page.evaluate(() => [...document.querySelectorAll('.dt-row input')].slice(0, 5).forEach(i => i.click()));
  await button('Confirm 5', '.bottom-panel');
  await sleep(300);
  check('confirming links lowers the review counter', (await page.$eval('.mod-note', e => parseInt(e.textContent, 10))) === review0 - 5, `${review0} → ${review0 - 5}`);

  // Regenerate: edits survive and the differences are shown first.
  await auto();
  await page.waitForSelector('.choice');
  await button('Keep my edits', '.modal');
  await waitFor(() => /What will change/.test(document.querySelector('.modal')?.textContent || ''));
  check('regenerating shows the differences first', true, await page.$eval('.modal .sub', e => e.textContent));
  await button('Apply', '.modal');
  await page.waitForSelector('.sum-kpis');
  await button('Open the Gantt chart', '.modal');
  await sleep(300);
  check('my duration survived the regeneration', (await row(code)).days === a2.days);

  // Save, reload, reopen.
  await page.keyboard.down('Control'); await page.keyboard.press('s'); await page.keyboard.up('Control');
  await waitFor(() => /^Saved/.test(document.querySelector('.save-status')?.textContent || ''));
  await page.reload({ waitUntil: 'networkidle0' });
  await nav('Overview');
  await page.waitForSelector('.recent-open');
  await page.click('.recent-open');
  await t.modelReady();
  await nav('Gantt');
  await page.waitForSelector('.g-bar', { timeout: 60000 });
  check('the edited schedule survives a reload', (await row(code)).days === a2.days);

  // Activities, rates and cost.
  await nav('Activities');
  await page.waitForSelector('.dt-row');
  check('the activity table shows where each duration comes from', await page.$$eval('.dt-row', r => r.every(x => x.querySelector('.src-badge'))));
  await t.shot('14-activities');
  await page.evaluate(() => [...document.querySelectorAll('.set-list li')].find(l => l.textContent.startsWith('Cost')).querySelector('button').click());
  await waitFor(() => document.querySelectorAll('.cost-grid select')[0]?.options.length > 100);
  await button('Load example rates', '.modal');
  await page.select('.cost-grid label:nth-child(1) select', 'POL');
  await page.select('.cost-grid label:nth-child(2) select', 'USD');
  await page.select('.cost-grid label:nth-child(3) select', '2025');
  await sleep(400);
  const cost = await text();
  check('cost shows each factor with its source and date', /Country factor Germany → Poland/.test(cost) && /Exchange rate EUR → USD/.test(cost) && /World Bank/i.test(cost) && /not project quotations/.test(cost));
  check('example rates are flagged', /Some costs use example rates/.test(cost));
  check('the total is shown in the chosen currency', /Total US\$[\d,]+/.test(cost), (cost.match(/Total US\$[\d,]+/) || [''])[0]);
  await t.shot('15-cost');
  await button('Done', '.modal');

  // Exports and reading them again.
  await button('Export', '.bottom-panel');
  await button('Microsoft Project XML', '.modal');
  const xml = await t.download(/schedule\.xml$/);
  await button('Table (CSV)', '.modal');
  const csv = await t.download(/schedule\.csv$/);
  await button('BIM2SIM schedule', '.modal');
  const json = await t.download(/schedule\.json$/);
  await button('Close', '.modal');
  const n = JSON.parse(await readFile(json, 'utf8')).schedule.activities.length;
  const input = async (f) => { const i = await page.$('input[data-role="schedule-import"]'); await i.uploadFile(f); await sleep(700); const info = await text(); if (await page.$('.modal')) await button('Close', '.modal'); return info; };
  const finish = () => page.$eval('.gantt-panel .bp-head', e => e.textContent.match(/(\d{4}-\d\d-\d\d) to (\d{4}-\d\d-\d\d)/).slice(1).join(' '));
  await nav('Gantt'); await sleep(200);
  const dates = await finish();
  for (const [name, file] of [['XML', xml], ['CSV', csv], ['JSON', json]]) {
    await input(file);
    const back = await finish();
    const rows = await page.evaluate(() => [...document.querySelectorAll('.g-group .muted')].length);
    check(`the exported ${name} file imports with the same dates`, back === dates && rows > 0, `${n} activities, ${back}`);
  }

  // A file that brings its own schedule.
  const input2 = await page.$('input[type=file][accept=".ifc"]');
  await input2.uploadFile(`${ROOT}/assets/ifc/Sample4D.ifc`);
  await page.waitForSelector('.modal');
  await button('Replace model', '.modal');
  await sleep(300);
  await t.modelReady();
  await auto();
  await waitFor(() => document.querySelectorAll('.choice').length > 0);
  check('a schedule in the file is offered first', (await page.$eval('.choice', c => c.textContent)).startsWith('Use the schedule in the file'));
  await page.click('.choice');
  await waitFor(() => /What will change/.test(document.querySelector('.modal')?.textContent || '') || document.querySelector('.sum-kpis'));
  if (!(await page.$('.sum-kpis'))) await page.evaluate(() => [...document.querySelectorAll('.modal-actions button')].pop().click());
  await page.waitForSelector('.sum-kpis');
  await button('Open the Gantt chart', '.modal');
  await sleep(300);
  check('the file’s schedule opens with its actual dates', (await page.$$('.g-real')).length >= 3 && (await text()).includes('2026-03-02 to'));
  await t.shot('16-gantt-file');
});
