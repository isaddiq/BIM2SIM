// Browser integration test: serves the site, drives installed Chrome through the main
// BIM2SIM flows and fails on any broken step or console error.
//
//   node tests/browser/smoke.mjs            run the checks; screenshots go to tests/browser/output/
//   node tests/browser/smoke.mjs --readme   also refresh the README screenshots in assets/images/readme/
//
// Flow: start page → sample import → Overview → IFC Viewer (select, category colours, plan) →
// module switch keeps the same viewer and selection → views, sets, save → package export →
// reload → reopen from the local store with data restored → every module page → dark theme.
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { ROOT, sleep, runBrowserTest } from './harness.mjs';
import { loadCore } from '../unit/_load.mjs';

const README = process.argv.includes('--readme');
const BANNED = /\b(BIM2REUSE|circular|passports?|survey|deconstruction|carbon|material bank|reuse|robots?|undefined|NaN)\b/i;
// The left navigation in order.
const MODULES = ['Overview', 'IFC Viewer', 'Quantities', 'Activities', 'Sequencing', 'Gantt', '4D Simulation', 'Export & Reports', 'Settings'];

runBrowserTest('smoke', async (t) => {
  if (README) await mkdir(path.join(ROOT, 'assets/images/readme'), { recursive: true });
  const { page, base, check, errors, hosts, text, modelReady } = t;
  const shot = (name, readmeName) => t.shot(name, README ? readmeName : null);
  const clickNav = t.nav, clickButton = t.button;

  // 1. Start page
  await page.goto(base, { waitUntil: 'networkidle0', timeout: 90000 });
  await page.waitForSelector('.hero h1');
  check('start page shows the BIM2SIM hero', (await page.$eval('.hero h1', e => e.textContent)) === 'From IFC model to construction schedule and 4D simulation');
  check('page title is BIM2SIM', (await page.title()).startsWith('BIM2SIM'));
  check('no wording of removed modules on the start page', !BANNED.test(await text()));
  await shot('01-start', 'start.webp');

  const nav = await page.$$eval('.modnav-item', b => b.map(x => ({ label: x.querySelector('.modnav-label').textContent })));
  check('the navigation holds exactly the BIM2SIM modules', nav.slice(0, -1).map(n => n.label).join() === MODULES.join(), nav.map(n => n.label).join(', '));
  check('nothing is presented as planned or in development', !/planned until|being built|in development/i.test(await page.evaluate(() => document.body.innerText)));

  // 2. Import a sample
  const t0 = Date.now();
  await clickButton('Try a sample model');
  await modelReady();
  await sleep(800);
  check('sample model parsed and indexed', true, `${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const kpi = await page.$eval('.kpi-v', e => Number(e.textContent.replace(/\D/g, '')));
  check('Overview dashboard counts physical elements', kpi > 100, `${kpi}`);
  check('readiness rows computed', (await page.$$('.ready-row[data-level]')).length === 5);
  await shot('02-overview');

  // 3. IFC Viewer: same parse, selection, colour mode, plan view
  await clickNav('IFC Viewer');
  await sleep(900);
  const meshes = await page.evaluate(() => { window.__viewerMark = window.__viewer; return window.__viewer.meshes.size; });
  check('3D viewer shows the model', meshes > 100, `${meshes} meshes`);
  const target = await page.evaluate(() => {
    const v = window.__viewer;
    const r = v.renderer.domElement.getBoundingClientRect();
    for (const [id, m] of v.meshes) {
      if (!/^IfcWall/.test(m.userData.ifcClass) || !m.visible) continue;
      m.geometry.computeBoundingBox();
      const c = m.geometry.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(m.matrixWorld);
      const s = v.worldToScreen(c);
      if (!s.behind && s.x > 40 && s.y > 80 && s.x < r.width - 40 && s.y < r.height - 120) return { x: r.left + s.x, y: r.top + s.y };
    }
    return null;
  });
  if (target) await page.mouse.click(target.x, target.y);
  await page.waitForSelector('.insp-name', { timeout: 5000 }).catch(() => {});
  const selected = await page.evaluate(() => ({ n: window.__viewer.selectedIds.size, cls: document.querySelector('.insp-class .mono')?.textContent }));
  check('clicking the model selects an element and fills the inspector', selected.n === 1 && !!selected.cls, selected.cls || 'none');
  check('inspector has no navigation section', !(await text()).includes('Navigation semantics'));

  await clickButton('Category', '.viewbar');
  await sleep(500);
  const coloured = await page.evaluate(() => window.__viewer.colorOverrides.size);
  const legend = await page.$$eval('.mode-legend li', l => l.map(x => x.innerText.replace(/\s+/g, ' ')));
  check('category colour mode recolours elements', coloured > 100, `${coloured} coloured`);
  check('category legend lists names and counts', legend.length >= 3 && legend.every(l => /\d/.test(l)), legend.join(' | '));
  await shot('03-viewer-category', 'viewer.webp');
  await clickButton('Normal', '.viewbar');

  await clickButton('3D + 2D', '.viewbar');
  await page.waitForSelector('.plan-canvas', { timeout: 15000 }).catch(() => {});
  check('floor plan renders beside the 3D view', !!(await page.$('.plan-canvas')));
  await sleep(600);
  await shot('04-viewer-plan');
  await clickButton('3D', '.viewbar');

  // 4. Switching modules keeps the viewer, model and selection
  await clickNav('Export & Reports');
  await page.waitForSelector('.report-preview iframe', { timeout: 10000 }).catch(() => {});
  check('Export & Reports previews the report', !!(await page.$('.report-preview iframe')) && (await text()).includes('Print or save as PDF'));
  await clickNav('IFC Viewer');
  await sleep(500);
  const kept = await page.evaluate(() => ({ same: window.__viewer === window.__viewerMark, meshes: window.__viewer.meshes.size, sel: window.__viewer.selectedIds.size }));
  check('module switch keeps the same ThreeViewer instance', kept.same);
  check('module switch keeps the loaded meshes and the selection', kept.meshes === meshes && kept.sel === 1, `${kept.meshes} meshes, ${kept.sel} selected`);

  // 4b. Quantities
  await clickNav('Quantities');
  await page.waitForSelector('.dt-row', { timeout: 60000 }).catch(() => {});
  check('the take-off fills by itself with a source for every element', await page.evaluate(() => document.querySelectorAll('.dt-row').length > 10 && [...document.querySelectorAll('.dt-row')].every(r => r.querySelector('.src-badge'))));
  const invRows = await page.$$eval('.dt-row', r => r.length);
  check('quantities list rows', invRows > 10, `${invRows} rows rendered (virtualised)`);
  const modeOn = await page.evaluate(() => [...document.querySelectorAll('.mode-seg button')].find(b => b.getAttribute('aria-pressed') === 'true')?.textContent);
  check('Quantities opens in the Material colour mode', modeOn === 'Material', modeOn);
  const rowPick = await page.evaluate(() => {
    const row = [...document.querySelectorAll('.dt-row')].find(r => r.textContent.includes('Wall'));
    row.click();
    return row.querySelector('.dt-td span[title]')?.getAttribute('title');
  });
  await sleep(400);
  const picked = await page.evaluate(() => [...window.__viewer.selectedIds].map(id => window.__viewer.model.byId.get(id).globalId));
  check('clicking a quantity row selects that element in 3D', picked.length === 1 && picked[0] === rowPick, picked[0]);
  check('provenance inspector explains the volume', (await text()).includes('Quantities and provenance'));
  const mass = await page.evaluate(() => document.querySelector('.mini-kpis div:nth-child(4) .v').textContent);
  check('masses come from the IFC materials (MassDensity), with no dataset applied', mass !== '—', `${mass} t known`);
  await shot('04b-quantities', 'quantities.webp');
  await clickButton('CSV', '.inv-tools');
  check('the take-off CSV downloads', !!(await t.download(/takeoff\.csv$/)));
  await clickButton('Materials', '.inv-tools');
  await clickButton('CSV', '.inv-tools');
  const csvFile = await t.download(/quantities\.csv$/);
  if (csvFile) {
    const csv = (await readFile(csvFile, 'utf8')).split('\n');
    check('quantity CSV has provenance columns and one line per row', csv[0].includes('VolumeSource') && csv[0].includes('DensityReference') && csv.length > 10, `${csv.length - 1} rows`);
  } else check('quantity CSV has provenance columns and one line per row', false, 'no download');
  await clickNav('IFC Viewer');
  await sleep(300);

  // 4c. The report and the Overview cards
  await clickNav('Export & Reports');
  await page.waitForSelector('.report-preview iframe', { timeout: 10000 }).catch(() => {});
  await sleep(300);
  const report = await page.evaluate(() => { const i = document.querySelector('.report-preview iframe'); const d = i.contentDocument || new DOMParser().parseFromString(i.getAttribute('srcdoc') || '', 'text/html'); return d.body.innerText || d.body.textContent; });
  check('the report has the source model, the quantities and the planning-aid statement', /SHA-256/.test(report) && /IfcElementQuantity/.test(report) && /planning aids/.test(report) && !BANNED.test(report), (report.match(BANNED) || [''])[0]);
  await shot('05-reports', 'reports.webp');
  await clickNav('Overview');
  await page.waitForSelector('.module-card', { timeout: 5000 }).catch(() => {});
  check('the Overview shows a card per module, with results only where there are any', (await page.$$eval('.module-card', c => c.map(x => `${x.querySelector('.mc-title').textContent} ${x.dataset.state}`))).join() === 'Quantities done,Activities empty,Sequencing empty,Gantt empty,4D Simulation empty');
  await clickNav('IFC Viewer');
  await sleep(300);

  // 5. User data: a saved view and a selection set, then save
  await page.evaluate(() => [...document.querySelectorAll('.rail-tab')].find(b => b.textContent.includes('Views')).click());
  await clickButton('Save view', '.left-side');
  await page.evaluate(() => [...document.querySelectorAll('.rail-tab')].find(b => b.textContent.includes('Sets')).click());
  await clickButton('Save selection', '.left-side');
  await sleep(200);
  await page.keyboard.down('Control'); await page.keyboard.press('s'); await page.keyboard.up('Control');
  await page.waitForFunction(() => /^Saved/.test(document.querySelector('.save-status')?.textContent || ''), { timeout: 15000 }).catch(() => {});
  check('Ctrl+S saves the project locally', /^Saved/.test(await page.$eval('.save-status', e => e.textContent)), await page.$eval('.save-status', e => e.textContent));

  // 6. Project package export
  await page.evaluate(() => [...document.querySelectorAll('.topbar button')].find(b => b.textContent.includes('Export')).click());
  await sleep(200);
  await clickButton('Project package');
  const zip = await t.download(/\.bim2sim\.zip$/);
  if (zip) {
    const W = loadCore();
    const pkg = await W.unpackProject(new Uint8Array(await readFile(zip)));
    check('exported package opens and carries the model and user data', pkg.missingModels.length === 0 && pkg.project.viewer.selectionSets.length === 1 && pkg.project.viewer.savedViews.length === 1, path.basename(zip));
    check('package uses the BIM2SIM format', pkg.project.format === 'bim2sim-project' && pkg.project.version === W.PROJECT_VERSION);
  } else check('exported package opens and carries the model and user data', false, 'no download');

  // 7. Reload and reopen from the local store
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('.viewer-empty', { timeout: 15000 }).catch(() => {});
  check('reload on #viewer offers to reopen a project', (await text()).includes('Open project'));
  await clickNav('Overview');
  await page.waitForSelector('.recent-open', { timeout: 15000 }).catch(() => {});
  check('reloaded start page lists the saved project', !!(await page.$('.recent-open')));
  await page.click('.recent-open');
  await modelReady();
  await sleep(500);
  check('reopened project is marked saved', /^Saved/.test(await page.$eval('.save-status', e => e.textContent)));
  await clickNav('IFC Viewer');
  await page.evaluate(() => [...document.querySelectorAll('.rail-tab')].find(b => b.textContent.includes('Sets')).click());
  const sets = await page.$$eval('.list-pane .list-row', r => r.length);
  await page.evaluate(() => [...document.querySelectorAll('.rail-tab')].find(b => b.textContent.includes('Views')).click());
  const views = await page.$$eval('.list-pane .list-row', r => r.length);
  check('selection set and saved view are restored by GlobalId', sets === 1 && views === 1, `${sets} set, ${views} view`);

  const stores = await page.evaluate(async () => ({ dbs: (await indexedDB.databases()).map(d => d.name), keys: Object.keys(localStorage) }));
  check('browser storage uses only BIM2SIM names', stores.dbs.join() === 'bim2sim' && stores.keys.length > 0 && stores.keys.every(k => k.startsWith('bim2sim-')), JSON.stringify(stores));

  // 8. Visitor counter: every visit to the public site, none to a local copy
  const before = [...hosts].some(h => /flagcounter/.test(h));
  const local = await page.evaluate(() => countVisit(location.hostname)), site = await page.evaluate(() => countVisit('isaddiq.github.io'));
  await sleep(300);
  check('a visit is counted on the public site and not on this computer', !before && !local && site && [...hosts].some(h => /flagcounter/.test(h)));

  // 9. Every module page
  const banned = [];
  for (const m of MODULES) {
    await clickNav(m);
    await sleep(150);
    const t = await text();
    if (BANNED.test(t)) banned.push(`${m}: ${t.match(BANNED)[0]}`);
  }
  check('no wording of removed modules in any module', !banned.length, banned.join(', '));
  await shot('06-settings');
  check('Settings links to the visitor counter, also when it is blocked', await page.$eval('.visitor-counter', a => a.href === 'https://info.flagcounter.com/9lhY' && /visitor statistics/.test(a.textContent)));

  // 10. Dark theme
  await clickButton('Dark', '.settings-card');
  await clickNav('Overview');
  await sleep(400);
  check('dark theme applies', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark');
  await shot('07-overview-dark', 'overview-dark.webp');
  await clickNav('IFC Viewer');
  await sleep(600);
  await shot('08-viewer-dark');
  await clickNav('Settings');
  await clickButton('Light', '.settings-card');

  check('nothing is loaded from hosts other than React, the fonts and the visitor counter', [...hosts].every(h => ['s05.flagcounter.com', 'unpkg.com', 'fonts.googleapis.com', 'fonts.gstatic.com'].includes(h)), [...hosts].join(', '));
});
