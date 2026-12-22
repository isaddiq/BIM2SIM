// Measures the 4D simulation on this computer: cost of one frame with and without the site context,
// against changing every element's own mesh, and the time of one-click generation.
//
//   node tests/browser/bench.mjs [ResearchCentre|LargeBuilding|Sample4D|Generated]
//
// "Generated" is a plain frame building with several thousand elements, written here and not shipped.
// A frame is timed until the graphics card has finished it, so display refresh does not limit it.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { OUT, sleep, runBrowserTest } from './harness.mjs';

/** A frame building of identical bays: columns, beams, slabs and walls. */
export function generatedIfc({ storeys = 12, nx = 14, ny = 9 } = {}) {
  const L = [];
  let id = 0;
  const add = (s) => { L.push(`#${++id}=${s};`); return `#${id}`; };
  const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';
  let n = 0;
  const gid = () => { let v = ++n, s = ''; for (let i = 0; i < 21; i++) { s = alphabet[v % 64] + s; v = Math.floor(v / 64); } return `'0${s}'`; };
  const f = (v) => { const s = String(Math.round(v * 1000) / 1000); return s.includes('.') ? s : `${s}.`; };
  const pt = (...p) => add(`IFCCARTESIANPOINT((${p.map(f).join(',')}))`);
  const origin = pt(0, 0, 0), axis = add(`IFCAXIS2PLACEMENT3D(${origin},$,$)`), up = add('IFCDIRECTION((0.,0.,1.))'), flat = add(`IFCAXIS2PLACEMENT2D(${pt(0, 0)},$)`);
  const ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${axis},$)`);
  const units = add(`IFCUNITASSIGNMENT((${add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)')}))`);
  const project = add(`IFCPROJECT(${gid()},$,'Generated',$,$,$,$,(${ctx}),${units})`);
  const place = (rel, x, y, z) => add(`IFCLOCALPLACEMENT(${rel},${add(`IFCAXIS2PLACEMENT3D(${pt(x, y, z)},$,$)`)})`);
  const base = place('$', 0, 0, 0);
  const building = add(`IFCBUILDING(${gid()},$,'Frame',$,$,${base},$,$,.ELEMENT.,$,$,$)`);
  add(`IFCRELAGGREGATES(${gid()},$,$,$,${project},(${building}))`);
  const shapes = new Map();
  const shape = (a, b, h) => {
    const k = `${a}|${b}|${h}`;
    if (!shapes.has(k)) shapes.set(k, add(`IFCSHAPEREPRESENTATION(${ctx},'Body','SweptSolid',(${add(`IFCEXTRUDEDAREASOLID(${add(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${flat},${f(a)},${f(b)})`)},${axis},${up},${f(h)})`)}))`));
    return add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${shapes.get(k)}))`);
  };
  const levels = [];
  for (let s = 0; s < storeys; s++) {
    const z = s * 3.5, els = [];
    const level = add(`IFCBUILDINGSTOREY(${gid()},$,'Level ${s}',$,$,${place(base, 0, 0, z)},$,$,.ELEMENT.,${f(z)})`);
    const put = (cls, name, x, y, dz, a, b, h, tail = '$') => els.push(add(`${cls}(${gid()},$,'${name}',$,$,${place(base, x, y, z + dz)},${shape(a, b, h)},$,${tail})`));
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) put('IFCCOLUMN', 'Column', i * 6, j * 6, 0, 0.4, 0.4, 2.8);
    for (let i = 0; i < nx; i++) for (let j = 0; j <= ny; j++) put('IFCBEAM', 'Beam X', i * 6 + 3, j * 6, 2.8, 5.6, 0.3, 0.4);
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) put('IFCSLAB', 'Slab', i * 6 + 3, j * 6 + 3, 3.2, 5.98, 5.98, 0.3, '.FLOOR.');
    for (let i = 0; i < nx; i++) for (const y of [-0.3, ny * 6 + 0.3]) put('IFCWALL', 'External wall', i * 6 + 3, y, 0, 5.9, 0.2, 3.4);
    levels.push(level);
    add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${gid()},$,$,$,(${els.join(',')}),${level})`);
  }
  add(`IFCRELAGGREGATES(${gid()},$,$,$,${building},(${levels.join(',')}))`);
  return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('','',(''),(''),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n${L.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}

const MODEL = process.argv[2] || 'ResearchCentre';
const FILES = { ResearchCentre: 'assets/ifc/ResearchCentre.ifc', Sample4D: 'assets/ifc/Sample4D.ifc', LargeBuilding: 'tests/fixtures/LargeBuilding.ifc', Generated: 'tests/browser/output/Generated.ifc' };

runBrowserTest(`bench-${MODEL}`, async (t) => {
  const { page, check, button, nav } = t;
  if (MODEL === 'Generated') await writeFile(path.join(OUT, 'Generated.ifc'), generatedIfc());
  await t.open();
  await t.loadFile(FILES[MODEL]);
  await sleep(1000);
  const t0 = Date.now();
  await button('Auto-generate 4D');
  await sleep(300);
  // A file with its own schedule asks first.
  await page.evaluate(() => { if (!document.querySelector('.sum-kpis')) { const b = [...document.querySelectorAll('.modal button')].find(x => /Use the schedule|Generate/.test(x.textContent)); if (b) b.click(); } });
  await page.waitForSelector('.sum-kpis', { timeout: 25000 }).catch(async err => { console.log(await page.evaluate(() => document.querySelector('.modal')?.innerText)); throw err; });
  const made = Date.now() - t0;
  const kpi = await page.$$eval('.sum-kpis .v', v => v.map(x => x.textContent).join(' / '));
  await page.keyboard.press('Escape');
  await nav('4D Simulation');
  await page.waitForFunction(() => window.__viewer.playback && window.__viewer.getOverlay('site'), { timeout: 30000 });
  await sleep(500);
  const measure = (site) => page.evaluate(async (site) => {
    const v = window.__viewer, p = v.playback, gl = v.renderer.getContext(), px = new Uint8Array(4), o = v.getOverlay('site');
    if (o) o.visible = site;
    const total = p.plan.total, N = 120;
    const run = (prepare) => {
      const ms = [];
      for (let i = 0; i < N + 20; i++) { const a = performance.now(); prepare((total * i) / N); v.renderer.render(v.scene, v.camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); if (i >= 20) ms.push(performance.now() - a); }
      ms.sort((a, b) => a - b);
      return { mid: ms[N >> 1], p95: ms[Math.floor(N * 0.95)] };
    };
    const shader = run(x => p.update(x));
    const calls = v.renderer.info.render.calls;
    let meshes = null;
    if (!site) {
      // The same picture with one mesh and material per element.
      p.group.visible = false; v.meshes.forEach(m => m.layers.set(0));
      const items = p.items;
      meshes = run(x => { items.forEach(it => { it.mesh.visible = true; }); p.update(x); items.forEach((it, i) => { const m = it.mesh, k = i * 8, S = p.state; m.visible = S[k + 3] > 0.004; m.material.color.setRGB(S[k], S[k + 1], S[k + 2]); m.material.opacity = S[k + 3]; const tr = S[k + 3] < 0.99; if (m.material.transparent !== tr) { m.material.transparent = tr; m.material.needsUpdate = true; } }); });
      meshes.calls = v.renderer.info.render.calls;
      items.forEach(it => { it.mesh.visible = true; }); v.meshes.forEach(m => m.layers.set(1)); p.group.visible = true;
    }
    if (o) o.visible = true;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    return { elements: p.items.length, tris: Math.round(p.geometry.index.count / 3), shader, calls, meshes, gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '', size: `${v.renderer.domElement.width}×${v.renderer.domElement.height}` };
  }, site);
  const off = await measure(false);
  await page.evaluate(() => document.querySelectorAll('.sim-tabs button')[2].click());
  await sleep(200);
  const f = (x) => `${x.mid.toFixed(2)} ms (95%: ${x.p95.toFixed(2)})`;
  const std = await measure(true);
  await button('Full', '.right-side');
  await sleep(1200);
  const full = await measure(true);
  check('model', true, `${MODEL}: ${off.elements} elements, ${off.tris} triangles, ${off.size}, ${off.gpu}`);
  check('one-click generation', true, `${(made / 1000).toFixed(1)} s: ${kpi}`);
  check('frame, own meshes', true, `${f(off.meshes)}, ${off.meshes.calls} calls`);
  check('frame, playback shader', true, `${f(off.shader)}, ${off.calls} calls`);
  check('frame, with construction site', std.shader.mid < 16, `${f(std.shader)}, ${std.calls} calls`);
  check('frame, with full site and shadows', full.shader.mid < 16, `${f(full.shader)}, ${full.calls} calls`);
}, { gpu: true });
