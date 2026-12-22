(() => {
  const OUTPUTS = { mp4: "Video, MP4 (H.264)", webm: "Video, WebM (VP9)", png: "Every frame as PNG (.zip)", months: "Pictures: one per month", milestones: "Pictures: at the milestones", moment: "Picture: this moment" };
  const OVERLAYS = { date: "Date and day", percent: "Progress", active: "Running activities", legend: "Legend", title: "Title", cost: "Cost to date", quantities: "Installed quantities" };
  const isPicture = (o) => o === "months" || o === "milestones" || o === "moment";
  const duration = (s) => s < 90 ? `${Math.max(0, Math.round(s))} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
  function VideoDialog({ parts, schedule, plan, costs, takeoff, actual, mode, legend, timeline, scene, credit, clock, project, fileName, sha256, place, saved, onSave, views, pictures, setPictures, toast, onClose }) {
    const [v, setV] = useState(() => ({ ...DEFAULT_VIDEO, theme: scene ? scene.dark ? "dark" : "light" : "light", title: project, ...saved, overlay: { ...DEFAULT_VIDEO.overlay, cost: !!costs, ...saved && saved.overlay } }));
    const [from, setFrom] = useState(0), [to, setTo] = useState(plan.total);
    const [logo, setLogo] = useState(null);
    const [at, setAt] = useState(0.5);
    const [codec, setCodec] = useState(void 0);
    const [run, setRun] = useState(null);
    const [result, setResult] = useState(null);
    const host = useRef(null), painter = useRef(null), signal = useRef({}), busy = useRef(false);
    const speeds = useMemo(() => speedOptions(schedule), [schedule]);
    const [W, H] = VIDEO_SIZES[v.size];
    const video = !isPicture(v.output);
    const patch = (p) => {
      setV((s) => ({ ...s, ...p }));
      setResult(null);
    };
    const settings = { ...v, camera: v.camera === "views" && !views.length ? "fixed" : v.camera, curve: v.curve === "cost" && !costs ? "work" : v.curve };
    const frames = useMemo(() => videoFrames({ from, to, fps: v.fps, seconds: v.seconds }), [from, to, v.fps, v.seconds]);
    const moments = useMemo(() => v.output === "moment" ? [{ t: clock.t, label: plan.cal.startDate(Math.min(clock.t, Math.max(0, plan.total - 1e-3))) }] : video ? [] : pictureMoments(v.output, schedule, plan), [v.output, schedule, plan]);
    useEffect(() => {
      clock.pause();
      const p = new FramePainter({ ...parts, schedule, plan, costs, takeoff, actual, mode, legend, timeline, scene, credit, views });
      p.begin();
      painter.current = p;
      p.canvas.setAttribute("role", "img");
      p.canvas.setAttribute("aria-label", "Preview of the export");
      host.current.appendChild(p.canvas);
      return () => {
        signal.current.cancelled = true;
        p.end();
        painter.current = null;
      };
    }, []);
    useEffect(() => {
      if (busy.current || !painter.current) return void 0;
      let gone = false;
      document.fonts.load(`600 16px "IBM Plex Sans"`).catch(() => {
      }).then(() => {
        if (gone || busy.current || !painter.current) return;
        const p = painter.current;
        p.configure(settings, 1280, 720, { logo, from, to });
        if (video) {
          const i = Math.round(at * (frames.total - 1));
          p.draw(frames.at(i), frames.part(i));
        } else {
          const k = Math.min(moments.length - 1, Math.round(at * (moments.length - 1)));
          if (k >= 0) p.draw(moments[k].t, moments.length > 1 ? k / (moments.length - 1) : 0);
        }
      });
      return () => {
        gone = true;
      };
    }, [v, logo, at, frames, moments, run]);
    useEffect(() => {
      let gone = false;
      setCodec(void 0);
      if (v.output === "mp4" || v.output === "webm") findCodec(v.output, W, H, v.fps).then((c) => {
        if (!gone) setCodec(c);
      });
      return () => {
        gone = true;
      };
    }, [v.output, v.size, v.fps]);
    useEffect(() => () => {
      if (result && result.url) URL.revokeObjectURL(result.url);
    }, [result]);
    const details = (label, n) => JSON.stringify(videoDetails({ project, sha256, fileName, schedule, plan, settings, from, to, frames: n, width: W, height: H, codec: label, mode, place, costs, created: (/* @__PURE__ */ new Date()).toISOString() }), null, 2);
    const start = async (forReport = false) => {
      const p = painter.current, t0 = performance.now(), total = video ? frames.total : moments.length;
      busy.current = true;
      signal.current = { cancelled: false };
      setResult(null);
      setRun({ done: 0, total });
      onSave(v);
      let shown = 0;
      const progress = (done) => {
        const now = performance.now();
        if (now - shown < 200 && done < total) return;
        shown = now;
        setRun({ done, total, left: done > 3 ? (now - t0) / done * (total - done) / 1e3 : null });
      };
      try {
        p.configure(settings, forReport ? 1280 : W, forReport ? 720 : H, { logo, from, to });
        const took = () => (performance.now() - t0) / 1e3;
        if (forReport) {
          const list = [];
          for (let i = 0; i < moments.length; i++) {
            const c = p.draw(moments[i].t, moments.length > 1 ? i / (moments.length - 1) : 0);
            list.push({ label: moments[i].label, date: plan.cal.startDate(Math.min(moments[i].t, Math.max(0, plan.total - 1e-3))), url: c.toDataURL("image/jpeg", 0.85) });
            progress(i + 1);
            await new Promise((r) => setTimeout(r));
          }
          setPictures(list);
          setResult({ text: `${plural(list.length, "picture")} in the report` });
        } else if (v.output === "moment") {
          const name = videoName(project, plan, moments[0].t, moments[0].t, v.size, "png").replace(/-to-[\d-]+-/, "-");
          const blob = await canvasPng(p.draw(moments[0].t, 0));
          download(blob, name, "image/png");
          setResult({ blob, name, text: `${W} \xD7 ${H} pixels` });
        } else if (!video || v.output === "png") {
          const day = (t) => plan.cal.startDate(Math.min(t, Math.max(0, plan.total - 1e-3)));
          const list = video ? Array.from({ length: frames.total }, (_, i) => ({ t: frames.at(i), part: frames.part(i), name: `frame-${String(i + 1).padStart(5, "0")}.png` })) : moments.map((m, i) => ({ t: m.t, part: moments.length > 1 ? i / (moments.length - 1) : 0, name: `${String(i + 1).padStart(2, "0")}-${day(m.t)}${m.label && !/^\d{4}-/.test(m.label) ? `-${safeFileName(m.label).slice(0, 60)}` : ""}.png` }));
          const blob = await exportPictures({ painter: p, list, signal: signal.current, progress, details: details("PNG", video ? frames : { total: list.length, seconds: null }) });
          const name = videoName(project, plan, from, to, v.size, "zip");
          download(blob, name, "application/zip");
          setResult({ blob, name, text: `${plural(list.length, "picture")} in ${duration(took())}` });
        } else {
          const out = await exportVideo({ kind: v.output, painter: p, frames, signal: signal.current, progress });
          const name = videoName(project, plan, from, to, v.size, out.container);
          download(out.blob, name, out.blob.type);
          setResult({ blob: out.blob, name, url: URL.createObjectURL(out.blob), details: details(out.label, frames), seconds: took(), text: `${out.label}, ${frames.total.toLocaleString()} frames, made in ${duration(took())}`, recorded: out.recorded });
        }
      } catch (e) {
        if (e.name === "Cancelled") toast({ kind: "info", msg: "Export cancelled" });
        else {
          console.warn(e);
          toast({ kind: "error", msg: "The export failed", sub: e.message });
        }
      } finally {
        busy.current = false;
        if (painter.current) setRun(null);
      }
    };
    const close = () => {
      if (busy.current) return;
      onSave(v);
      onClose();
    };
    const span = Math.max(0.01, to - from);
    const codecNote = v.output !== "mp4" && v.output !== "webm" ? null : codec === void 0 ? "Checking what this browser can encode\u2026" : codec === null ? "This browser cannot encode video frame by frame. The video is recorded while it plays, in real time, and frames can be missing. For an exact result export the frames as PNG." : v.output === "mp4" && codec.container === "webm" ? `This browser cannot encode H.264 at this size. The file will be WebM (${codec.label}).` : `Encoded on this device as ${codec.label}.`;
    const pick = (label, value, options, onChange, extra = {}) => /* @__PURE__ */ React.createElement("label", { className: "field" }, /* @__PURE__ */ React.createElement("span", null, label), /* @__PURE__ */ React.createElement("select", { className: "text-input", "aria-label": label, value, onChange: (e) => onChange(e.target.value), ...extra }, Object.entries(options).map(([id, l]) => /* @__PURE__ */ React.createElement("option", { key: id, value: id }, l))));
    const last = plan.cal.finishDate(plan.total);
    return /* @__PURE__ */ React.createElement(Modal, { title: "Export video and pictures", subtitle: `${VIDEO_LAYOUTS[v.layout]}, ${W} \xD7 ${H}`, onClose: close, wide: true, className: "video-modal" }, /* @__PURE__ */ React.createElement("div", { className: "video-grid" }, /* @__PURE__ */ React.createElement("div", { className: "video-left" }, /* @__PURE__ */ React.createElement("div", { className: "video-stage", ref: host, "data-busy": !!run }), !run && /* @__PURE__ */ React.createElement("label", { className: "video-scrub" }, /* @__PURE__ */ React.createElement("span", { className: "mono" }, video ? `${(at * frames.seconds).toFixed(1)} s` : moments.length ? moments[Math.round(at * (moments.length - 1))].label : "\u2014"), /* @__PURE__ */ React.createElement("input", { type: "range", min: 0, max: 1, step: 1e-3, value: at, "aria-label": "Preview position", onChange: (e) => setAt(Number(e.target.value)) })), run && /* @__PURE__ */ React.createElement("div", { className: "video-run", role: "status" }, /* @__PURE__ */ React.createElement("progress", { max: run.total, value: run.done }), /* @__PURE__ */ React.createElement("span", null, run.done.toLocaleString(), " of ", run.total.toLocaleString(), run.left != null ? `, about ${duration(run.left)} left` : ""), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm", onClick: () => {
      signal.current.cancelled = true;
    } }, "Cancel")), result && /* @__PURE__ */ React.createElement("div", { className: "video-result", role: "status" }, /* @__PURE__ */ React.createElement("p", null, /* @__PURE__ */ React.createElement(Icons.Check, { size: 15 }), " ", /* @__PURE__ */ React.createElement("b", null, result.name || "Added"), result.blob ? `, ${fmtNum(result.blob.size / 1e6, 1)} MB` : "", /* @__PURE__ */ React.createElement("br", null), /* @__PURE__ */ React.createElement("span", { className: "muted" }, result.text)), result.url && /* @__PURE__ */ React.createElement("video", { controls: true, src: result.url }), /* @__PURE__ */ React.createElement("div", { className: "modal-row" }, result.blob && /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm", onClick: () => download(result.blob, result.name, result.blob.type) }, /* @__PURE__ */ React.createElement(Icons.Download, { size: 14 }), " Save again"), result.details && /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-sm", onClick: () => download(result.details, result.name.replace(/\.\w+$/, ".json"), "application/json") }, /* @__PURE__ */ React.createElement(Icons.Code, { size: 14 }), " Details (JSON)"))), /* @__PURE__ */ React.createElement("p", { className: "pane-note" }, "Everything is drawn and encoded on this device. Nothing is uploaded.")), /* @__PURE__ */ React.createElement("fieldset", { className: "video-options", disabled: !!run }, pick("Output", v.output, OUTPUTS, (output) => patch({ output })), codecNote && /* @__PURE__ */ React.createElement("p", { className: codec === null ? "prov-warn" : "pane-note" }, codecNote), v.output === "milestones" && !moments.length && /* @__PURE__ */ React.createElement("p", { className: "prov-warn" }, "The schedule has no milestones."), /* @__PURE__ */ React.createElement("div", { className: "video-row" }, pick("Size", v.size, { "720p": "1280 \xD7 720", "1080p": "1920 \xD7 1080", "4k": "3840 \xD7 2160 (4K)" }, (size) => patch({ size })), video && pick("Frames per second", v.fps, { 24: "24", 30: "30", 60: "60" }, (fps) => patch({ fps: Number(fps) }))), v.size === "4k" && /* @__PURE__ */ React.createElement("p", { className: "pane-note" }, "4K has four times the pixels of 1080p. It needs more time and memory, and not every device can play it."), video && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { className: "video-row" }, /* @__PURE__ */ React.createElement("label", { className: "field" }, /* @__PURE__ */ React.createElement("span", null, "From"), /* @__PURE__ */ React.createElement("input", { type: "date", className: "text-input", "aria-label": "From", min: plan.start, max: last, value: plan.cal.startDate(from), onChange: (e) => {
      if (e.target.value) {
        const t = Math.max(0, Math.min(plan.total - 0.5, plan.cal.offsetOf(e.target.value)));
        setFrom(t);
        if (t >= to) setTo(plan.total);
        setResult(null);
      }
    } })), /* @__PURE__ */ React.createElement("label", { className: "field" }, /* @__PURE__ */ React.createElement("span", null, "To"), /* @__PURE__ */ React.createElement("input", { type: "date", className: "text-input", "aria-label": "To", min: plan.start, max: last, value: plan.cal.finishDate(to), onChange: (e) => {
      if (e.target.value) {
        const t = Math.min(plan.total, plan.cal.endOffsetOf(e.target.value));
        if (t > from) setTo(t);
        setResult(null);
      }
    } }))), /* @__PURE__ */ React.createElement("div", { className: "video-row" }, /* @__PURE__ */ React.createElement("label", { className: "field" }, /* @__PURE__ */ React.createElement("span", null, "Length (seconds)"), /* @__PURE__ */ React.createElement(CommitInput, { number: true, label: "Length", value: v.seconds, min: 1, max: 600, onCommit: (s) => {
      if (s != null) patch({ seconds: s });
    } })), /* @__PURE__ */ React.createElement("label", { className: "field" }, /* @__PURE__ */ React.createElement("span", null, "or speed"), /* @__PURE__ */ React.createElement("select", { className: "text-input", "aria-label": "Speed of the video", value: (speeds.find((s) => Math.abs(secondsForSpeed(from, to, s.days) - v.seconds) < 0.06) || { id: "" }).id, onChange: (e) => {
      const s = speeds.find((x) => x.id === e.target.value);
      if (s) patch({ seconds: Math.min(600, secondsForSpeed(from, to, s.days)) });
    } }, /* @__PURE__ */ React.createElement("option", { value: "" }, fmtNum(span / Math.max(0.5, v.seconds - Math.min(1, v.seconds * 0.1)), 1), " days per second"), speeds.map((s) => /* @__PURE__ */ React.createElement("option", { key: s.id, value: s.id }, s.label))))), /* @__PURE__ */ React.createElement("p", { className: "pane-note" }, frames.total.toLocaleString(), " frames. The finish is held for a moment.", v.seconds > 180 ? " Long videos need a lot of memory." : "")), pick("Picture shows", v.layout, VIDEO_LAYOUTS, (layout) => patch({ layout })), v.layout === "curve" && pick("Curve", settings.curve, { work: "Progress by duration", count: "Progress by elements", ...costs ? { cost: "Planned cost" } : {} }, (curve) => patch({ curve })), pick("Camera", settings.camera, views.length ? VIDEO_CAMERAS : Object.fromEntries(Object.entries(VIDEO_CAMERAS).filter(([id]) => id !== "views")), (camera) => patch({ camera })), settings.camera === "orbit" && /* @__PURE__ */ React.createElement("label", { className: "field" }, /* @__PURE__ */ React.createElement("span", null, "Turn (degrees)"), /* @__PURE__ */ React.createElement(CommitInput, { number: true, label: "Turn", value: v.turn, min: -1080, max: 1080, onCommit: (turn) => {
      if (turn != null) patch({ turn });
    } })), !views.length && /* @__PURE__ */ React.createElement("p", { className: "pane-note" }, "Save views in the IFC Viewer to move the camera along them."), pick("Colours of the picture", v.theme, { light: "Light", dark: "Dark" }, (theme) => patch({ theme })), /* @__PURE__ */ React.createElement("fieldset", { className: "video-checks" }, /* @__PURE__ */ React.createElement("legend", null, "On the picture"), Object.entries(OVERLAYS).map(([id, l]) => /* @__PURE__ */ React.createElement("label", { key: id, className: "check-field" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: !!v.overlay[id] && (id !== "cost" || !!costs), disabled: id === "cost" && !costs, onChange: (e) => patch({ overlay: { ...v.overlay, [id]: e.target.checked } }) }), " ", l))), v.overlay.title && /* @__PURE__ */ React.createElement("label", { className: "field" }, /* @__PURE__ */ React.createElement("span", null, "Title"), /* @__PURE__ */ React.createElement(CommitInput, { label: "Title", value: v.title, onCommit: (title) => patch({ title: title || "" }) })), /* @__PURE__ */ React.createElement("label", { className: "field" }, /* @__PURE__ */ React.createElement("span", null, "Logo (stays on this device, not saved)"), /* @__PURE__ */ React.createElement("input", { type: "file", accept: "image/*", "aria-label": "Logo", onChange: async (e) => {
      const f = e.target.files[0];
      setLogo(f ? await createImageBitmap(f).catch(() => {
        toast({ kind: "error", msg: "This picture cannot be read" });
        return null;
      }) : null);
    } })), /* @__PURE__ */ React.createElement("div", { className: "modal-row" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-primary", disabled: !!run || !video && !moments.length, onClick: () => start(false) }, /* @__PURE__ */ React.createElement(Icons.Download, { size: 15 }), " ", video ? v.output === "png" ? "Export frames" : "Export video" : "Export"), !video && /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn", disabled: !!run || !moments.length, onClick: () => start(true) }, pictures.length ? "Replace in the report" : "Add to the report")))));
  }
  Object.assign(window, { VideoDialog });
})();
