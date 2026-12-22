// Video plan, Gantt pages, package manifest, report sections and the zip writer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, parseSample } from './_load.mjs';

const W = loadCore();
const model = await parseSample('ResearchCentre.ifc');
await W.expandForInventory(model);
const takeoff = W.takeoffModel(model);
const schedule = W.generateSchedule(model, { start: '2026-03-02' });
const plan = W.computePlan(schedule, takeoff);
const project = W.createProject('Test & Co <1>');
const ctx = { project, model, sha256: 'a'.repeat(64), summary: null, inventory: null, takeoff, schedule, plan, costs: null, simulation: { pictures: [], site: {} } };

test('every frame has its own moment: first the start, last the finish, evenly spaced between', () => {
  for (const [fps, seconds] of [[24, 7.5], [30, 20], [60, 3]]) {
    const f = W.videoFrames({ from: 0, to: plan.total, fps, seconds });
    assert.equal(f.total, Math.round(fps * seconds));
    assert.equal(f.seconds, seconds);
    assert.equal(f.at(0), 0);
    assert.equal(f.at(f.total - 1), plan.total);
    const step = f.at(1) - f.at(0);
    for (let i = 1; i < f.moving; i++) assert.ok(Math.abs(f.at(i) - f.at(i - 1) - step) < 1e-9);
    assert.equal(f.at(f.moving - 1), plan.total, 'the finish is held at the end');
    assert.deepEqual([f.part(0), f.part(f.total - 1)], [0, 1]);
  }
  // The date of a frame, and a part of the schedule.
  const g = W.videoFrames({ from: 10, to: 20, fps: 10, seconds: 12 });
  assert.equal(plan.cal.startDate(g.at(0)), plan.cal.startDate(10));
  assert.ok(Math.abs(g.at(55) - 15) < 0.06);
});

test('a speed gives a length that plays at that speed', () => {
  for (const days of [1, 5, 21.7]) { const s = W.secondsForSpeed(0, 150, days), f = W.videoFrames({ from: 0, to: 150, fps: 30, seconds: s }); assert.ok(Math.abs((f.at(1) - f.at(0)) * 30 - days) / days < 0.03, `${days}: ${(f.at(1) - f.at(0)) * 30}`); }
});

test('cameras are functions of the frame only', () => {
  const start = { target: [0, 5, 0], radius: 50, theta: 1, phi: 1 };
  assert.deepEqual(W.cameraAt('fixed', { start }, 0.7, 3), start);
  assert.ok(Math.abs(W.cameraAt('orbit', { start, turn: 360 }, 1, 0).theta - 1 - 2 * Math.PI) < 1e-9);
  const views = [start, { target: [10, 0, 0], radius: 200, theta: 1 + 2 * Math.PI - 0.5, phi: 0.5 }];
  assert.deepEqual(W.cameraAt('views', { start, views }, 0, 0), start);
  assert.ok(Math.abs(W.cameraAt('views', { start, views }, 1, 0).theta - 0.5) < 1e-9, 'the short way round');
  assert.ok(Math.abs(W.cameraAt('views', { start, views }, 0.5, 0).radius - 100) < 1e-6);
  const timeline = W.elementTimeline(model, schedule, plan);
  const h = W.workHeight(timeline, plan.total);
  assert.ok(h(plan.total * 0.5) > h(0), 'the camera rises with the work');
  let jump = 0;
  for (let t = 0.05; t < plan.total; t += 0.05) jump = Math.max(jump, Math.abs(h(t) - h(t - 0.05)));
  assert.ok(jump < 0.3, `largest step ${jump}`);
});

test('layout, codecs and bitrate', () => {
  for (const [w, h] of Object.values(W.VIDEO_SIZES)) for (const l of Object.keys(W.VIDEO_LAYOUTS)) {
    const r = W.videoRects(l, w, h);
    assert.equal(Object.values(r).filter(Boolean).reduce((n, x) => n + x[2] * x[3], 0), w * h, 'the parts fill the frame');
  }
  assert.equal(W.codecCandidates('mp4', 1920, 1080, 30)[0].codec, 'avc1.640028');
  assert.equal(W.codecCandidates('mp4', 1920, 1080, 60)[0].codec, 'avc1.64002a');
  assert.equal(W.codecCandidates('mp4', 3840, 2160, 30)[0].codec, 'avc1.640033');
  assert.ok(W.codecCandidates('webm', 1280, 720, 30).every(c => c.container === 'webm'));
  assert.equal(W.videoName('Haus/1: A', plan, 0, plan.total, '1080p', 'mp4').includes('/'), false);
  assert.match(W.videoName('House', plan, 0, plan.total, '1080p', 'mp4'), /^House-4d-2026-03-02-to-\d{4}-\d\d-\d\d-1080p\.mp4$/);
});

test('pictures per month and at milestones', () => {
  const m = W.pictureMoments('months', schedule, plan);
  assert.equal(m[m.length - 1].t, plan.total);
  const months = m.slice(0, -1).map(x => plan.cal.startDate(x.t).slice(0, 7));
  assert.equal(new Set(months).size, months.length);
  assert.deepEqual(W.pictureMoments('milestones', schedule, plan).length, new Set(schedule.activities.filter(a => a.milestone).map(a => plan.rows.get(a.id).es)).size);
});

test('the description of a video names the file, version, range and settings', () => {
  const settings = { ...W.DEFAULT_VIDEO, overlay: { ...W.DEFAULT_VIDEO.overlay, cost: true } };
  const d = W.videoDetails({ project: 'P', sha256: 'abc', fileName: 'x.ifc', schedule, plan, settings, from: 0, to: plan.total, frames: { total: 900, seconds: 30 }, width: 1920, height: 1080, codec: 'H.264', mode: 'trade', place: { credit: 'Map' }, costs: {}, created: '2026-01-01' });
  assert.deepEqual([d.model.sha256, d.app.version, d.video.from, d.video.frames], ['abc', W.APP_INFO.version, '2026-03-02', 900]);
  assert.ok(d.notes.includes('Map') && d.notes.includes(W.COST_CAVEAT));
});

test('Gantt pages: every row once, time axis and title block on each page', () => {
  for (const paper of ['a4', 'a3']) {
    const html = W.ganttPrintHtml(schedule, plan, { paper, project: project.name, fileName: 'x.ifc', links: false });
    const pages = html.split('<section>').slice(1);
    assert.ok(pages.length > (paper === 'a4' ? 1 : 0));
    pages.forEach((p, i) => { assert.ok(p.includes(`${i + 1} of ${pages.length}`)); assert.ok(p.includes('>Activity</text>') && p.includes('Critical')); });
    assert.match(html, new RegExp(`size:${paper.toUpperCase()} landscape`));
    assert.ok(html.includes('Test &amp; Co &lt;1&gt;') && !html.includes('<1>'));
    const bars = (html.match(/height="13" rx="2"/g) || []).length;
    assert.equal(bars, schedule.activities.filter(a => plan.rows.get(a.id).days > 0).length, 'one bar per activity');
  }
  const all = W.ganttSvg(schedule, plan), groups = W.ganttSvg(schedule, plan, { collapsed: W.summaryGroups(schedule, plan) });
  assert.ok(groups.length < all.length / 3 && !groups.includes('height="13" rx="2"'));
});

test('the manifest holds versions, hashes and the inputs', () => {
  const m = W.scheduleManifest({ project: { ...project, models: [{ fileName: 'x.ifc', sha256: 'abc' }] }, schedule, plan, files: [{ name: 'a', sha256: 'b', bytes: 1 }] });
  assert.equal(m.models[0].sha256, 'abc');
  assert.equal(m.schedule.activities, schedule.activities.length);
  assert.equal(Object.values(m.schedule.linksByStatus).reduce((a, b) => a + b, 0), schedule.links.length);
  assert.deepEqual(m.inputs.calendar, schedule.calendar);
  assert.ok(m.assumptions.length > 0);
  JSON.stringify(m);
});

test('the report offers only sections with results, and escapes names', () => {
  const ids = (c) => W.reportSections(c).map(s => s.id);
  assert.deepEqual(ids({ ...ctx, schedule: null, plan: null }), ['project', 'limitations']);
  assert.ok(!ids(ctx).includes('cost') && !ids(ctx).includes('pictures') && !ids(ctx).includes('site'));
  const html = W.combinedReportHtml(ctx, W.REPORT_SECTIONS.map(s => s.id), '2026-01-01T00:00:00Z');
  ids(ctx).forEach(id => assert.ok(html.includes(`<section id="${id}">`), id));
  assert.ok(html.includes('Test &amp; Co') && !html.includes('undefined') && !html.includes('NaN'), (/.{60}(undefined|NaN).{20}/.exec(html) || [''])[0]);
  const costSettings = { ...W.defaultCostSettings(), rates: W.exampleCostRates() };
  const costs = W.computeCosts(schedule, takeoff, costSettings, null);
  const full = { ...ctx, costs, costSettings, costData: null, simulation: { pictures: [{ url: 'data:image/jpeg;base64,xx', date: '2026-04-01', label: 'Finish' }], site: { place: { label: 'Museumplein 6', lat: 52.3, lon: 4.8, source: 'user', date: '2026-01-01', credit: 'Map credit' } } } };
  const more = W.combinedReportHtml(full, W.REPORT_SECTIONS.map(s => s.id));
  assert.ok(more.includes(W.COST_CAVEAT) && more.includes('Map credit') && more.includes('data:image/jpeg') && !more.includes('undefined'));
  assert.equal(W.workflowStats(full).simulation.state, 'done');
  assert.equal(W.workflowStats({ ...ctx, schedule: null, plan: null }).activities.state, 'empty');
});

test('the zip writer gives an archive that reads back', async () => {
  const zip = W.zipWriter();
  zip.add('a.txt', 'hello'); zip.add('ü/b.bin', new Uint8Array([1, 2, 3]));
  const files = await W.readZip(new Uint8Array(await new Blob(zip.end()).arrayBuffer()));
  assert.deepEqual(files.map(f => f.name), ['a.txt', 'ü/b.bin']);
  assert.deepEqual([...files[1].data], [1, 2, 3]);
});
