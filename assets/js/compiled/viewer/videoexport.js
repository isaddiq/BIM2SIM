(() => {
  const MUXER = { mp4: "assets/vendor/muxers/mp4-muxer.js", webm: "assets/vendor/muxers/webm-muxer.js" };
  const PALETTE = {
    light: { paper: "#ffffff", card: "rgba(255,255,255,0.92)", ink: "#1b1b1b", muted: "#5f5f5f", line: "#e3e3e3", track: "#e1e1e1", accent: "#1f5fbf", s1: "#257de0", s2: "#f47230" },
    dark: { paper: "#1b1b1b", card: "rgba(27,27,27,0.9)", ink: "#f2f2f2", muted: "#adadad", line: "#363636", track: "#3d3d3d", accent: "#7db0ff", s1: "#338ced", s2: "#e76624" }
  };
  const FONT = '"IBM Plex Sans", "Segoe UI", system-ui, sans-serif';
  const breathe = () => new Promise((resolve) => {
    const c = new MessageChannel();
    c.port1.onmessage = () => {
      c.port1.close();
      resolve();
    };
    c.port2.postMessage(0);
  });
  class Cancelled extends Error {
    constructor() {
      super("Cancelled");
      this.name = "Cancelled";
    }
  }
  class FramePainter {
    /** o: { viewer, playback, site (or null), schedule, plan, costs, takeoff, actual, mode, legend, timeline, scene, views, credit } */
    constructor(o) {
      this.o = o;
      this.canvas = document.createElement("canvas");
      this.ctx = this.canvas.getContext("2d", { alpha: false });
      this.rows = null;
    }
    begin() {
      const { viewer, site } = this.o;
      viewer.suspend();
      this.theme = viewer.theme;
      this.start = viewer.getCameraState();
      if (site) site.showReach(false);
    }
    /** The site has its own light and dark colours: a video in the other theme gets its own copy. */
    siteFor(theme) {
      const { viewer, site, scene } = this.o;
      if (!site) return null;
      const own = (scene.dark ? "dark" : "light") === theme;
      if (!own && !this.other) {
        this.other = new SiteScene({ ...scene, dark: theme === "dark" });
        viewer.setOverlay("site-export", this.other.group);
      }
      if (this.other) this.other.group.visible = !own;
      site.group.visible = own;
      return own ? site : this.other;
    }
    end() {
      const { viewer, site } = this.o;
      if (viewer.theme !== this.theme) viewer.setTheme(this.theme);
      if (site) site.group.visible = true;
      if (this.other) {
        viewer.removeOverlay("site-export");
        this.other.dispose();
        this.other = null;
      }
      this.o.playback.touch();
      viewer.resume();
    }
    configure(settings, W, H, { logo = null, from, to }) {
      const { viewer, schedule, plan, timeline, costs, actual } = this.o;
      Object.assign(this, { settings, W, H, logo, from, to });
      if (this.canvas.width !== W || this.canvas.height !== H) {
        this.canvas.width = W;
        this.canvas.height = H;
      }
      this.u = H / 720;
      this.c = PALETTE[settings.theme];
      if (viewer.theme !== settings.theme) viewer.setTheme(settings.theme);
      this.site = this.siteFor(settings.theme);
      this.rects = videoRects(settings.layout, W, H);
      if (!this.height) {
        const h = workHeight(timeline, plan.total), y = viewer.modelRoot.position.y;
        this.height = (t) => h(t) + y;
      }
      if (!this.rows) {
        this.rows = schedule.activities.map((a, i) => ({ a, i, r: plan.rows.get(a.id) })).filter((x) => x.r.es != null).sort((x, y) => x.r.es - y.r.es || x.r.ef - y.r.ef || x.i - y.i);
        const days = Math.ceil(plan.total) + 1;
        let k = 0;
        const started = Array.from({ length: days }, (_, d) => {
          while (k < this.rows.length && this.rows[k].r.es <= d) k++;
          return k;
        });
        this.focus = smoothSeries(started, days * 0.03);
      }
      const kind = settings.curve === "cost" && !costs ? "work" : settings.curve;
      if (this.curveKind !== kind) {
        this.curveKind = kind;
        this.curve = progressCurve(schedule, plan, { weight: kind, costs, actual });
      }
    }
    /** The frame at working-day offset t; part (0…1) is the place in the video, for the camera. */
    draw(t, part) {
      const { viewer, playback } = this.o;
      const { ctx, c, rects, settings, site } = this;
      playback.update(t);
      if (site) site.update(t);
      const [vx, vy, vw, vh] = rects.view;
      const camera = cameraAt(settings.camera, { start: this.start, turn: settings.turn, views: this.o.views, height: this.height }, part, t);
      ctx.fillStyle = c.paper;
      ctx.fillRect(0, 0, this.W, this.H);
      ctx.drawImage(viewer.renderFrame(vw, vh, camera), vx, vy, vw, vh);
      this.overlay(t);
      if (rects.gantt) this.gantt(t, rects.gantt);
      if (rects.curve) this.progress(t, rects.curve);
      return this.canvas;
    }
    text(s, x, y, size, { bold = false, color = this.c.ink, align = "left", max = 0 } = {}) {
      const { ctx } = this;
      ctx.font = `${bold ? 600 : 400} ${size * this.u}px ${FONT}`;
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.textBaseline = "alphabetic";
      let out = String(s);
      if (max && ctx.measureText(out).width > max) {
        while (out.length > 1 && ctx.measureText(`${out}\u2026`).width > max) out = out.slice(0, -1);
        out = `${out.trimEnd()}\u2026`;
      }
      ctx.fillText(out, x, y);
      return ctx.measureText(out).width;
    }
    card(x, y, w, h) {
      const { ctx, u, c } = this;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 8 * u);
      ctx.fillStyle = c.card;
      ctx.fill();
      ctx.strokeStyle = c.line;
      ctx.lineWidth = Math.max(1, u);
      ctx.stroke();
    }
    overlay(t) {
      const { o, u, c, ctx, settings, logo } = this;
      const { schedule, plan, costs, takeoff, mode, legend, credit } = o;
      const on = settings.overlay, m = 14 * u, [, , vw, vh] = this.rects.view;
      const s = stateAt(schedule, plan, t, { costs, takeoff: on.quantities ? takeoff : null });
      const pc = (x) => `${Math.round(x * 100)}%`;
      const lines = [];
      if (on.date) lines.push([30, (y) => {
        this.text((/* @__PURE__ */ new Date(`${s.date}T00:00:00Z`)).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }), m * 2, y + 20 * u, 19, { bold: true });
      }], [17, (y) => this.text(`Day ${s.day} of ${Math.ceil(plan.total)}`, m * 2, y + 11 * u, 12, { color: c.muted })]);
      const W = 252 * u, inner = W - 2 * m;
      if (on.percent) {
        lines.push([14, (y) => {
          ctx.fillStyle = c.track;
          ctx.fillRect(m * 2, y + 4 * u, inner, 5 * u);
          ctx.fillStyle = c.accent;
          ctx.fillRect(m * 2, y + 4 * u, inner * s.workPct, 5 * u);
        }]);
        lines.push([18, (y) => this.text(`${pc(s.workPct)} by duration, ${pc(s.countPct)} of elements`, m * 2, y + 12 * u, 12)]);
      }
      if (on.cost && costs) lines.push([18, (y) => {
        const w = this.text(formatMoney(s.cost, costs.currency), m * 2, y + 12 * u, 12, { bold: true });
        this.text(` of ${formatMoney(costs.total, costs.currency)} (${pc(costs.total ? s.cost / costs.total : 0)})`, m * 2 + w, y + 12 * u, 12);
      }], [14, (y) => this.text("Indicative estimate, not a quotation", m * 2, y + 8 * u, 10, { color: c.muted })]);
      if (on.active) {
        const list = s.active.slice(0, 4);
        if (lines.length) lines.push([5, () => {
        }]);
        list.forEach((a) => {
          const i = schedule.activities.findIndex((x) => x.id === a.id), act = schedule.activities[i];
          lines.push([17, (y) => {
            ctx.fillStyle = modeColor(mode, act, i, plan, schedule.settings);
            ctx.fillRect(m * 2, y + 3 * u, 9 * u, 9 * u);
            this.text(a.name, m * 2 + 15 * u, y + 11.5 * u, 11.5, { max: inner - 52 * u });
            this.text(pc(a.f), m * 2 + inner, y + 11.5 * u, 11.5, { color: c.muted, align: "right" });
          }]);
        });
        if (s.active.length > 4) lines.push([16, (y) => this.text(`and ${s.active.length - 4} more`, m * 2 + 15 * u, y + 11 * u, 11.5, { color: c.muted })]);
        if (!list.length) lines.push([16, (y) => this.text(t >= plan.total - 1e-6 ? "Construction finished" : "No activity is running", m * 2, y + 11 * u, 11.5, { color: c.muted })]);
      }
      if (on.quantities && s.installed.length) {
        lines.push([19, (y) => this.text("Installed", m * 2, y + 14 * u, 11, { color: c.muted })]);
        s.installed.slice(0, 6).forEach((q) => lines.push([16, (y) => {
          this.text(tradeById(schedule.settings, q.trade).label, m * 2, y + 11 * u, 11.5, { max: inner * 0.6 });
          this.text(`${q.value.toLocaleString("en-GB", { maximumFractionDigits: 1 })} ${q.unit}`, m * 2 + inner, y + 11 * u, 11.5, { align: "right" });
        }]));
      }
      if (lines.length) {
        const h = lines.reduce((n, l) => n + l[0], 0) * u + 18 * u;
        this.card(m, m, W, h);
        let y = m + 8 * u;
        lines.forEach(([dy, draw]) => {
          draw(y);
          y += dy * u;
        });
      }
      if (on.title && settings.title) {
        ctx.font = `600 ${20 * u}px ${FONT}`;
        const w = Math.min(ctx.measureText(settings.title).width, vw - 2 * (W + 4 * m)) + 2 * m;
        this.card((vw - w) / 2, m, w, 36 * u);
        this.text(settings.title, vw / 2, m + 25 * u, 20, { bold: true, align: "center", max: w - 2 * m + 1 });
      }
      let top = m;
      if (logo) {
        const k = Math.min(130 * u / logo.width, 44 * u / logo.height), w = logo.width * k, h = logo.height * k;
        this.card(vw - m - w - 12 * u, top, w + 12 * u, h + 12 * u);
        ctx.drawImage(logo, vw - m - w - 6 * u, top + 6 * u, w, h);
        top += h + 12 * u + 8 * u;
      }
      if (on.legend && legend.items.length) {
        ctx.font = `400 ${11.5 * u}px ${FONT}`;
        const w = Math.min(230 * u, Math.max(...legend.items.map((i) => ctx.measureText(i.label).width), ctx.measureText(legend.title).width * 1.1) + 44 * u);
        this.card(vw - m - w, top, w, (28 + legend.items.length * 17) * u);
        this.text(legend.title, vw - m - w + 12 * u, top + 17 * u, 11.5, { bold: true });
        legend.items.forEach((i, k) => {
          const y = top + (27 + k * 17) * u;
          ctx.fillStyle = i.color;
          ctx.fillRect(vw - m - w + 12 * u, y, 10 * u, 10 * u);
          this.text(i.label, vw - m - w + 28 * u, y + 9 * u, 11.5, { max: w - 40 * u });
        });
      }
      if (credit) {
        ctx.font = `400 ${9.5 * u}px ${FONT}`;
        const w = ctx.measureText(credit).width + 10 * u;
        ctx.fillStyle = c.card;
        ctx.fillRect(vw - w, vh - 16 * u, w, 16 * u);
        this.text(credit, vw - 5 * u, vh - 5 * u, 9.5, { align: "right" });
      }
    }
    months(x, y, y1, left, right) {
      const { ctx, u, c, o } = this;
      const { plan } = o;
      const N = Math.ceil(plan.total), marks = [];
      let last = null;
      for (let k = 0; k <= N; k++) {
        const m = plan.cal.startDate(k).slice(0, 7);
        if (m !== last) {
          marks.push([k, m]);
          last = m;
        }
      }
      let free = marks.length > 1 && x(marks[1][0]) - x(0) < 44 * u ? x(marks[1][0]) : -Infinity, first = true;
      marks.forEach(([k, m]) => {
        const px = x(k);
        ctx.fillStyle = c.line;
        if (y1 > y) ctx.fillRect(px, y, Math.max(1, u * 0.8), y1 - y);
        if (px < free - 0.5 || px > right - 24 * u) return;
        free = px + 46 * u;
        this.text((/* @__PURE__ */ new Date(`${m}-01T00:00:00Z`)).toLocaleDateString("en-GB", { month: "short", ...first || m.endsWith("-01") ? { year: "2-digit" } : {}, timeZone: "UTC" }), px + 4 * u, y - 5 * u, 10.5, { color: c.muted });
        first = false;
      });
    }
    gantt(t, [X, Y, W, H]) {
      const { ctx, u, c, o } = this;
      const { schedule, plan, mode } = o;
      const names = Math.min(250 * u, W * 0.3), head = 22 * u, row = 16.5 * u, left = X + names, right = X + W - 12 * u;
      const x = (d) => left + (right - left) * d / Math.max(1e-6, plan.total);
      ctx.save();
      ctx.beginPath();
      ctx.rect(X, Y, W, H);
      ctx.clip();
      ctx.fillStyle = c.paper;
      ctx.fillRect(X, Y, W, H);
      this.months(x, Y + head, Y + H, left, right);
      const fit = (H - head) / row;
      const scroll = Math.max(0, Math.min(this.rows.length - fit, this.focus(t) - fit * 0.7));
      ctx.beginPath();
      ctx.rect(X, Y + head, W, H - head);
      ctx.clip();
      for (let k = Math.floor(scroll); k < Math.min(this.rows.length, scroll + fit + 1); k++) {
        const { a, i, r } = this.rows[k], y = Y + head + (k - scroll) * row;
        const now = t > r.es && t < r.ef, color = modeColor(mode, a, i, plan, schedule.settings);
        this.text(a.name, X + 14 * u, y + 12 * u, 11, { bold: now, color: t < r.es ? c.muted : c.ink, max: names - 24 * u });
        if (!(r.days > 0)) {
          const px = x(r.es), py = y + row / 2, q = 5 * u;
          ctx.beginPath();
          ctx.moveTo(px, py - q);
          ctx.lineTo(px + q, py);
          ctx.lineTo(px, py + q);
          ctx.lineTo(px - q, py);
          ctx.closePath();
          ctx.fillStyle = c.ink;
          ctx.globalAlpha = t >= r.es ? 1 : 0.4;
          ctx.fill();
          ctx.globalAlpha = 1;
          continue;
        }
        const w = Math.max(1, x(r.ef) - x(r.es)), h = 9.5 * u, by = y + (row - h) / 2;
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.32;
        ctx.fillRect(x(r.es), by, w, h);
        ctx.globalAlpha = 1;
        ctx.fillRect(x(r.es), by, w * plannedFraction(r, t), h);
        if (now) {
          ctx.strokeStyle = c.ink;
          ctx.lineWidth = 1.2 * u;
          ctx.strokeRect(x(r.es), by, w, h);
        }
      }
      ctx.restore();
      ctx.fillStyle = c.line;
      ctx.fillRect(X, Y, W, Math.max(1, u));
      ctx.fillStyle = c.accent;
      ctx.fillRect(x(t) - u, Y + head, 2 * u, H - head);
    }
    progress(t, [X, Y, W, H]) {
      const { ctx, u, c, o, curve } = this;
      const cost = this.curveKind === "cost";
      const left = X + 50 * u, right = X + W - 18 * u, top = Y + 48 * u, bottom = Y + H - 24 * u;
      const x = (d) => left + (right - left) * d / Math.max(1, curve.days), y = (v2) => bottom - (bottom - top) * (curve.total ? v2 / curve.total : 0);
      ctx.fillStyle = c.line;
      ctx.fillRect(X, Y, W, Math.max(1, u));
      ctx.fillRect(X, Y, Math.max(1, u), H);
      const at = (list, d) => {
        const i = Math.min(list.length - 1, Math.floor(d)), j = Math.min(list.length - 1, i + 1);
        return list[i] + (list[j] - list[i]) * (d - Math.floor(d));
      };
      const v = at(curve.planned, Math.min(t, curve.days)), share = curve.total ? v / curve.total : 0;
      this.text(cost ? "Planned cost to date" : this.curveKind === "count" ? "Planned progress by elements" : "Planned progress by duration", X + 16 * u, Y + 19 * u, 12, { color: c.muted });
      this.text(cost ? `${formatMoney(v, o.costs.currency)} (${Math.round(share * 100)}%)` : `${Math.round(share * 100)}%`, X + 16 * u, Y + 37 * u, 15, { bold: true });
      [0, 0.5, 1].forEach((f) => {
        const py = y(f * curve.total);
        ctx.fillStyle = c.line;
        ctx.fillRect(left, py, right - left, Math.max(1, u * 0.8));
        this.text(`${f * 100}%`, left - 7 * u, py + 4 * u, 10.5, { color: c.muted, align: "right" });
      });
      this.months(x, bottom + 19 * u, bottom, left, right);
      const line = (list, until, color, width, alpha = 1) => {
        if (!list.length) return;
        ctx.beginPath();
        ctx.moveTo(x(0), y(list[0]));
        for (let k = 1; k <= Math.min(until, list.length - 1); k++) ctx.lineTo(x(k), y(list[k]));
        if (until < list.length - 1) ctx.lineTo(x(until), y(at(list, until)));
        ctx.strokeStyle = color;
        ctx.lineWidth = width * u;
        ctx.lineJoin = "round";
        ctx.globalAlpha = alpha;
        ctx.stroke();
        ctx.globalAlpha = 1;
      };
      line(curve.planned, curve.days, c.s1, 1.5, 0.35);
      line(curve.planned, t, c.s1, 2.2);
      if (curve.actual.length) {
        line(curve.actual, t, c.s2, 2.2);
        const key = (px, color, label) => {
          ctx.fillStyle = color;
          ctx.fillRect(px, Y + 13 * u, 12 * u, 3 * u);
          this.text(label, px + 16 * u, Y + 19 * u, 11);
        };
        key(right - 118 * u, c.s1, "Planned");
        key(right - 50 * u, c.s2, "Actual");
      }
      ctx.beginPath();
      ctx.arc(x(Math.min(t, curve.days)), y(v), 4.5 * u, 0, 7);
      ctx.fillStyle = c.s1;
      ctx.fill();
      ctx.strokeStyle = c.paper;
      ctx.lineWidth = 2 * u;
      ctx.stroke();
    }
  }
  async function findCodec(kind, W, H, fps, skip = /* @__PURE__ */ new Set()) {
    if (typeof VideoEncoder === "undefined") return null;
    for (const c of codecCandidates(kind, W, H, fps)) {
      if (skip.has(c.codec)) continue;
      const config = { codec: c.codec, width: W, height: H, bitrate: videoBitrate(W, H, fps), framerate: fps, latencyMode: "quality", ...c.container === "mp4" ? { avc: { format: "avc" } } : {} };
      const ok = await VideoEncoder.isConfigSupported(config).then((r) => r.supported, () => false);
      if (ok) return { ...c, config };
    }
    return null;
  }
  let _muxers = {};
  const loadMuxer = (kind) => _muxers[kind] || (_muxers[kind] = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = MUXER[kind];
    s.onload = () => resolve(kind === "mp4" ? window.Mp4Muxer : window.WebMMuxer);
    s.onerror = () => {
      delete _muxers[kind];
      reject(new Error("The video writer could not be loaded."));
    };
    document.head.appendChild(s);
  }));
  async function encodeWith(found, { W, H, fps, total, draw, progress, signal }) {
    const lib = await loadMuxer(found.container);
    const target = new lib.ArrayBufferTarget();
    const muxer = new lib.Muxer({ target, video: { codec: found.mux, width: W, height: H, frameRate: fps }, firstTimestampBehavior: "offset", ...found.container === "mp4" ? { fastStart: "in-memory" } : {} });
    let failure = null;
    const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => {
      failure = e;
    } });
    try {
      encoder.configure(found.config);
      const every = Math.max(1, Math.round(fps * 2));
      for (let i = 0; i < total; i++) {
        if (signal.cancelled) throw new Cancelled();
        if (failure) throw failure;
        const frame = new VideoFrame(draw(i), { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
        encoder.encode(frame, { keyFrame: i % every === 0 });
        frame.close();
        progress(i + 1);
        do
          await breathe();
        while (encoder.encodeQueueSize > 4 && !failure && !signal.cancelled);
      }
      await encoder.flush();
      if (failure) throw failure;
      muxer.finalize();
      return new Blob([target.buffer], { type: `video/${found.container}` });
    } finally {
      if (encoder.state !== "closed") encoder.close();
    }
  }
  async function recordVideo({ canvas, fps, total, draw, progress, signal, bitrate }) {
    const mime = ["video/mp4;codecs=avc1", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m));
    if (!mime || !canvas.captureStream) throw new Error("This browser can neither encode nor record video. Export the frames as PNG instead.");
    draw(0);
    const stream = canvas.captureStream(fps), chunks = [];
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bitrate });
    rec.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    const stopped = new Promise((resolve, reject) => {
      rec.onstop = resolve;
      rec.onerror = (e) => reject(e.error || new Error("Recording failed."));
    });
    rec.start(500);
    const t0 = performance.now();
    try {
      for (; ; ) {
        if (signal.cancelled) throw new Cancelled();
        const i = Math.floor((performance.now() - t0) / 1e3 * fps);
        if (i >= total) break;
        draw(i);
        progress(i + 1);
        await new Promise((r) => setTimeout(r, 1e3 / fps / 2));
      }
    } finally {
      rec.stop();
      await stopped;
      stream.getTracks().forEach((x) => x.stop());
    }
    progress(total);
    const container = /mp4/.test(mime) ? "mp4" : "webm";
    return { blob: new Blob(chunks, { type: `video/${container}` }), container, label: `${container === "mp4" ? "H.264" : "WebM"}, recorded in real time` };
  }
  async function exportVideo({ kind, painter, frames, signal, progress }) {
    const { W, H, settings } = painter;
    const draw = (i) => painter.draw(frames.at(i), frames.part(i));
    const job = { W, H, fps: settings.fps, total: frames.total, draw, progress, signal };
    const failed = /* @__PURE__ */ new Set();
    for (; ; ) {
      const found = await findCodec(kind, W, H, settings.fps, failed);
      if (!found) break;
      try {
        return { blob: await encodeWith(found, job), container: found.container, label: `${found.label} (${found.codec})`, recorded: false };
      } catch (e) {
        if (e instanceof Cancelled) throw e;
        failed.add(found.codec);
        if (failed.size > 5) throw e;
      }
    }
    return { ...await recordVideo({ ...job, canvas: painter.canvas, bitrate: videoBitrate(W, H, settings.fps) }), recorded: true };
  }
  const canvasPng = (canvas, type = "image/png", quality) => new Promise((resolve, reject) => canvas.toBlob((b) => b ? resolve(b) : reject(new Error("The picture could not be written.")), type, quality));
  async function exportPictures({ painter, list, signal, progress, details }) {
    const zip = zipWriter();
    for (let i = 0; i < list.length; i++) {
      if (signal.cancelled) throw new Cancelled();
      const blob = await canvasPng(painter.draw(list[i].t, list[i].part));
      zip.add(list[i].name, new Uint8Array(await blob.arrayBuffer()), blob);
      progress(i + 1);
      await breathe();
    }
    zip.add("details.json", details);
    return new Blob(zip.end(), { type: "application/zip" });
  }
  Object.assign(window, { FramePainter, findCodec, exportVideo, exportPictures, canvasPng });
})();
