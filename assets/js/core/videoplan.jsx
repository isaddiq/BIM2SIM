/**
 * What a video or a set of pictures shows, as pure functions: which moment of the schedule each
 * frame has, where the camera is, how the frame is divided, which codecs to try, and the file name
 * and description that go with it. viewer/videoexport.jsx draws and encodes from this.
 *
 * The same settings always give the same frames: nothing here depends on the clock, on how fast
 * the computer is or on earlier frames. No DOM or Three.js here.
 */

const VIDEO_SIZES = { '720p': [1280, 720], '1080p': [1920, 1080], '4k': [3840, 2160] };
const VIDEO_LAYOUTS = { view: '3D view', gantt: '3D view and Gantt', curve: '3D view, Gantt and progress curve' };
const VIDEO_CAMERAS = { fixed: 'As it is now', orbit: 'Turn around the building', storeys: 'Follow the work upwards', views: 'Along the saved views' };
const DEFAULT_VIDEO = {
  output: 'mp4', size: '1080p', fps: 30, seconds: 30, layout: 'gantt', camera: 'fixed', turn: 180, theme: 'light', title: '', curve: 'work',
  overlay: { date: true, percent: true, active: true, legend: true, title: true, cost: false, quantities: false },
};

/** Length of an export for a speed in working days per second, with the end held for a moment. */
const holdSeconds = (seconds) => Math.min(1, seconds * 0.1);
const secondsForSpeed = (from, to, daysPerSecond) => { const s = Math.max(0.5, (to - from) / daysPerSecond); return Math.max(1, Math.round((s + Math.min(1, s / 9)) * 10) / 10); };

/** Frames of a video: { total, seconds, at(i) → working-day offset, part(i) → 0…1 for the camera }. */
function videoFrames({ from, to, fps, seconds }) {
  const total = Math.max(1, Math.round(fps * seconds));
  const moving = Math.max(1, total - Math.round(fps * holdSeconds(seconds)));
  const offsets = frameOffsets({ from, to, fps, seconds: moving / fps });
  return { total, moving, seconds: total / fps, at: (i) => offsets[Math.min(i, offsets.length - 1)], part: (i) => (total > 1 ? i / (total - 1) : 0) };
}

/** Moments for single pictures: 'months' (the first working day of each month, and the finish) or 'milestones'. */
function pictureMoments(kind, schedule, plan) {
  if (kind === 'milestones') {
    const seen = new Map();
    schedule.activities.filter(a => a.milestone).forEach(a => { const t = plan.rows.get(a.id).es; if (t != null) seen.set(t, seen.has(t) ? `${seen.get(t)}, ${a.name}` : a.name); });
    return [...seen].sort((a, b) => a[0] - b[0]).map(([t, label]) => ({ t, label }));
  }
  const out = [];
  let last = plan.cal.startDate(0).slice(0, 7);
  for (let k = 1; k < plan.total; k++) { const m = plan.cal.startDate(k).slice(0, 7); if (m !== last) { out.push({ t: k, label: plan.cal.startDate(k) }); last = m; } }
  out.push({ t: plan.total, label: 'Finish' });
  return out;
}

const mix = (a, b, f) => a + (b - a) * f;
/** Values per day, smoothed and read at a fraction of a day. */
function smoothSeries(list, window) {
  const n = list.length, w = Math.max(1, Math.round(window));
  const sum = [0];
  list.forEach((v, i) => sum.push(sum[i] + v));
  const avg = list.map((_, i) => { const a = Math.max(0, i - w), b = Math.min(n, i + w + 1); return (sum[b] - sum[a]) / (b - a); });
  return (t) => { const x = Math.max(0, Math.min(n - 1, t)), i = Math.floor(x); return mix(avg[i], avg[Math.min(n - 1, i + 1)], x - i); };
}

/** Mean height of the elements being built, per working day (model coordinates). */
function workHeight(timeline, total) {
  const days = Math.max(1, Math.ceil(total));
  const sum = new Float64Array(days + 1), count = new Float64Array(days + 1);
  timeline.forEach(e => { if (e.activity < 0) return; const y = (e.bbox.min[1] + e.bbox.max[1]) / 2; for (let k = Math.max(0, Math.floor(e.start)); k <= Math.min(days, Math.floor(e.end)); k++) { sum[k] += y; count[k]++; } });
  let last = null;
  const list = Array.from(sum, (s, k) => (last = count[k] ? s / count[k] : last));
  const first = list.find(v => v != null) ?? 0;
  return smoothSeries(list.map(v => v ?? first), days * 0.05);
}

/**
 * Camera of a frame: { target, radius, theta, phi }. `start` is the camera when the export begins, `views`
 * the saved cameras, `height(t)` from workHeight in world coordinates.
 */
function cameraAt(kind, { start, turn = 180, views = [], height = null }, part, t) {
  if (kind === 'orbit') return { ...start, theta: start.theta + (part * turn * Math.PI) / 180 };
  if (kind === 'storeys' && height) return { ...start, target: [start.target[0], height(t), start.target[2]], radius: start.radius * 0.8 };
  if (kind === 'views' && views.length) {
    if (views.length === 1) return views[0];
    const x = part * (views.length - 1), i = Math.min(views.length - 2, Math.floor(x)), f = easeInOut(x - i);
    const a = views[i], b = views[i + 1];
    let d = b.theta - a.theta;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return { target: a.target.map((v, k) => mix(v, b.target[k], f)), radius: a.radius * (b.radius / a.radius) ** f, theta: a.theta + d * f, phi: mix(a.phi, b.phi, f) };
  }
  return start;
}

/** Parts of the frame in pixels: { view, gantt, curve }. */
function videoRects(layout, W, H) {
  if (layout === 'view') return { view: [0, 0, W, H], gantt: null, curve: null };
  const top = 2 * Math.round(H * 0.34), rest = H - top;
  if (layout === 'gantt') return { view: [0, 0, W, top], gantt: [0, top, W, rest], curve: null };
  const left = Math.round(W * 0.66);
  return { view: [0, 0, W, top], gantt: [0, top, left, rest], curve: [left, top, W - left, rest] };
}

/** Bits per second that keep thin lines and text clean. */
const videoBitrate = (W, H, fps) => Math.round(Math.max(3e6, W * H * fps * 0.09 * (fps > 30 ? 0.75 : 1)));

/** Codecs to try, best first. The browser decides which it can encode (VideoEncoder.isConfigSupported). */
function codecCandidates(kind, W, H, fps) {
  const load = (W * H * fps) / 1e6;
  const level = load <= 63 ? ['28', '2a', '33'] : load <= 134 ? ['2a', '33'] : load <= 250 ? ['33', '34'] : ['34'];
  const vp9 = load <= 63 ? '40' : load <= 125 ? '41' : load <= 250 ? '51' : '52';
  const webm = [{ container: 'webm', codec: `vp09.00.${vp9}.08`, label: 'VP9', mux: 'V_VP9' }, { container: 'webm', codec: 'vp8', label: 'VP8', mux: 'V_VP8' }];
  if (kind === 'webm') return webm;
  return ['6400', '4d00', '42e0'].flatMap(p => level.map(l => ({ container: 'mp4', codec: `avc1.${p}${l}`, label: 'H.264', mux: 'avc' }))).concat(webm);
}

/** "House-4d-2026-03-02-to-2026-09-25-1080p.mp4" */
const videoName = (project, plan, from, to, size, ext) => `${safeFileName(project) || 'project'}-4d-${plan.cal.startDate(from)}-to-${plan.cal.finishDate(Math.max(to, 1e-3))}-${size}.${ext}`;

/** Description saved next to a video, so that it can be traced to its file, schedule and settings. */
function videoDetails({ project, sha256, fileName, schedule, plan, settings, from, to, frames, width, height, codec, mode, place, costs, created }) {
  return {
    format: 'bim2sim-video', app: { ...APP_INFO }, created, project,
    model: { fileName, sha256: sha256 || null },
    schedule: { name: schedule.name, source: schedule.source, start: plan.start, finish: plan.finish, workingDays: plan.total, activities: schedule.activities.length, links: schedule.links.filter(l => l.status !== 'rejected').length, unreviewedLinks: schedule.links.filter(l => l.status === 'auto').length },
    video: { width, height, fps: settings.fps, frames: frames.total, seconds: frames.seconds, codec, from: plan.cal.startDate(from), to: plan.cal.finishDate(Math.max(to, 1e-3)), fromOffset: from, toOffset: to, colours: mode, layout: settings.layout, camera: settings.camera, theme: settings.theme, overlay: settings.overlay },
    notes: ['A planning aid. It does not replace a planner or a structural engineer.', 'The order of elements inside an activity, the site and the crane are illustrations.', ...(settings.overlay.cost && costs ? [COST_CAVEAT] : []), ...(place ? [placeCredit(place)] : [])],
  };
}

Object.assign(window, { VIDEO_SIZES, VIDEO_LAYOUTS, VIDEO_CAMERAS, DEFAULT_VIDEO, secondsForSpeed, videoFrames, pictureMoments, smoothSeries, workHeight, cameraAt, videoRects, videoBitrate, codecCandidates, videoName, videoDetails });
