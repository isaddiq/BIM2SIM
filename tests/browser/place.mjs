// Browser test of the address: search, map, moving and turning the building, the real surroundings
// in 3D, reload, and what happens when services are down. Every service is replaced by a stored answer; nothing is requested
// from them during the test.
//
//   node tests/browser/place.mjs
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, sleep, runBrowserTest } from './harness.mjs';
import { mapTile } from '../fixtures/mvt.mjs';

const MAP = readFileSync(path.join(ROOT, 'tests/fixtures/place.json'), 'utf8');
const FOUND = JSON.stringify([{ display_name: '6, Museumplein, Amsterdam, Nederland', lat: '52.3579248', lon: '4.8813227' }]);

runBrowserTest('place', async (t) => {
  const { page, check, button, nav, text } = t;
  const asked = [];
  let down = () => false; // host → true: that service is overloaded
  const FOUND2 = JSON.stringify({ features: [{ properties: { name: 'Museumplein', housenumber: '6', street: 'Museumplein', city: 'Amsterdam', country: 'Nederland' }, geometry: { coordinates: [4.8813227, 52.3579248] } }] });
  const kind = (h) => (/nominatim|photon/.test(h) ? 'search' : /overpass|openfreemap|versatiles/.test(h) ? 'map' : null);
  await page.setRequestInterception(true);
  page.on('request', r => {
    const u = new URL(r.url()), what = kind(u.host), headers = { 'Access-Control-Allow-Origin': '*' };
    if (!what) { r.continue(); return; }
    asked.push({ to: what, host: u.host, data: u.search + u.pathname + (r.postData() || '') });
    const send = (body, contentType = 'application/json') => r.respond({ status: 200, headers, contentType, body });
    if (down(u.host)) send('<!DOCTYPE html><html>busy</html>', 'text/html'); // status 200, as the real servers do
    else if (/nominatim/.test(u.host)) send(/nowhere/.test(u.search) ? '[]' : FOUND);
    else if (/photon/.test(u.host)) send(/nowhere/.test(u.search) ? '{"features":[]}' : FOUND2);
    else if (/overpass/.test(u.host)) send(MAP);
    else if (u.pathname === '/planet') send(JSON.stringify({ tiles: ['https://tiles.openfreemap.org/planet/test/{z}/{x}/{y}.pbf'] }));
    else { const [x, y] = u.pathname.replace('.pbf', '').split('/').slice(-2).map(Number); r.respond({ status: 200, headers, contentType: 'application/x-protobuf', body: Buffer.from(mapTile(JSON.parse(MAP), x, y)) }); }
  });
  const tab = (i) => page.evaluate(k => document.querySelectorAll('.sim-tabs button')[k].click(), i);
  const outline = () => page.$eval('.pm-model', e => e.getAttribute('d'));

  await t.open();
  await t.loadFile('assets/ifc/ResearchCentre.ifc');
  await button('Auto-generate 4D');
  await page.waitForSelector('.sum-kpis', { timeout: 60000 });
  await page.keyboard.press('Escape');
  await nav('4D Simulation');
  await page.waitForSelector('.sim-date');
  await tab(2);
  await sleep(300);
  check('no request leaves before the visitor searches', asked.length === 0);
  await button('Set the address');
  await page.waitForSelector('.place-search');
  check('the dialog says what is sent', /Your model is not sent/.test(await text()));
  await page.type('.place-search input', 'nowhere at all');
  await page.keyboard.press('Enter');
  await sleep(500);
  check('an unknown address is said to be unknown, after asking both searches', /No address found/.test(await text()) && new Set(asked.map(a => a.host)).size === 2);

  const search = async (q) => { await page.evaluate(() => { const i = document.querySelector('.place-search input'); i.focus(); i.select(); }); await page.type('.place-search input', q); await page.keyboard.press('Enter'); await sleep(300); };
  const maps = () => [...new Set(asked.filter(a => a.to === 'map').map(a => a.host))];
  down = h => kind(h) === 'map' || /nominatim/.test(h);
  await search('Museumplein 6 Amsterdam');
  await page.waitForSelector('.place-results button', { timeout: 10000 });
  check('when the first address search is down, the second answers', /Museumplein 6, Amsterdam/.test(await page.$eval('.place-results', e => e.innerText)));
  await page.click('.place-results button');
  await page.waitForSelector('.modal [role="alert"]', { timeout: 15000 });
  check('every map service is down: four are tried, then a clear message', /None of the free map services/.test(await text()) && maps().length === 4, maps().join(', '));
  asked.length = 0;
  down = h => !/overpass-api/.test(h);
  await button('Try again', '.modal');
  await page.waitForSelector('.pm-model');
  check('“Try again” works, with only the last services up', maps().includes('overpass-api.de') && (await page.$$('.pm-road')).length > 20);
  asked.length = 0;
  down = () => false;
  await search('Museumplein 6 Amsterdam');
  await page.waitForSelector('.place-results button', { timeout: 10000 });
  await page.click('.place-results button');
  await page.waitForFunction(() => /OpenFreeMap/.test((document.querySelector('.place-map .place-credit') || {}).textContent || ''), { timeout: 10000 });
  check('normally one map service is asked, and it is credited', maps().join() === 'tiles.openfreemap.org');
  check('the map shows roads and buildings around the address', (await page.$$('.pm-building')).length > 10 && (await page.$$('.pm-road')).length > 20);
  check('only the address and its coordinates were sent', asked.every(a => a.data.length < 900 && !/IFC|ResearchCentre/i.test(decodeURIComponent(a.data))));
  await t.shot('30-place');

  const o0 = await outline();
  const b = await page.$eval('.pm-model', e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.move(b.x, b.y); await page.mouse.down(); await page.mouse.move(b.x + 40, b.y + 25, { steps: 5 }); await page.mouse.up();
  await sleep(150);
  const o1 = await outline();
  check('the building can be dragged on the map', o0 !== o1);
  await page.evaluate(() => { const i = document.querySelector('[aria-label="Rotation in degrees"]'); i.focus(); i.select(); });
  await page.keyboard.type('12'); await page.keyboard.press('Enter');
  await sleep(150);
  check('and turned', (await outline()) !== o1);
  await button('Back to the address');
  await t.settle();
  await button('Align with the street');
  await sleep(150);
  check('and put back parallel to the street at the address', (await outline()) === o0);
  await button('Place the building');
  await page.waitForFunction(() => window.__viewer.getOverlay('site'), { timeout: 10000 });
  await sleep(500);
  const scene = () => page.evaluate(() => { let tris = 0; window.__viewer.getOverlay('site').traverse(m => { if (m.isMesh && !m.isInstancedMesh) tris += m.geometry.index ? m.geometry.index.count / 3 : 0; }); return Math.round(tris); });
  const full = await scene();
  check('the real surroundings stand around the model', full > 500, `${full} triangles`);
  check('the source of the map is credited on the 3D view', /OpenStreetMap contributors/.test(await page.$eval('.sim-hud', e => e.innerText)));
  check('the panel names the street and what is replaced', /Access from \w+/.test(await text()) && /replaced by the model/.test(await text()));
  await t.shot('31-place-3d');
  await page.evaluate(() => [...document.querySelectorAll('.switch-row')].find(r => /Neighbouring/.test(r.textContent)).querySelector('input').click());
  await sleep(500);
  check('the neighbours can be switched off', (await scene()) < full);

  // Saved with the project: no new request after a reload.
  await page.keyboard.down('Control'); await page.keyboard.press('s'); await page.keyboard.up('Control');
  await t.waitFor(() => /Saved|Autosaved/.test(document.querySelector('.topbar').innerText));
  const n = asked.length;
  await t.open();
  await page.evaluate(() => { location.hash = '#overview'; });
  await page.waitForSelector('.recent button, .recent-list button, [data-role="recent"] button', { timeout: 10000 }).catch(() => {});
  await page.evaluate(() => { const b = [...document.querySelectorAll('.page-host button')].find(x => /Untitled|Research/i.test(x.textContent) && !/Delete/.test(x.getAttribute('aria-label') || '')); b.click(); });
  await t.modelReady();
  await nav('4D Simulation');
  await page.waitForFunction(() => window.__viewer.getOverlay('site'), { timeout: 20000 });
  check('after a reload the place is still there, without a request', /OpenStreetMap/.test(await page.$eval('.sim-hud', e => e.innerText)) && asked.length === n);
  await tab(2);
  await button('Move, turn or change');
  await sleep(300);
  await button('Remove the address');
  await sleep(700);
  check('the address can be removed', !/OpenStreetMap/.test(await page.$eval('.sim-hud', e => e.innerText)));
});
