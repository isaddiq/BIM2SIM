(() => {
  const PLAY_MODES = { trade: "Trade", activity: "Activity", critical: "Critical path", variance: "Planned and actual", cost: "Cost" };
  const VARIANCE_COLORS = { ahead: "#1f5fbf", ontime: "#16804a", late: "#d78a26", overdue: "#b23f3f", none: "#8e9b96" };
  const ACTIVITY_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2"];
  const COST_RAMP = ["#cfe0f7", "#8fb8ec", "#4e8cdb", "#1f5fbf", "#0f3470"];
  const CRITICAL_COLOR = "#b23f3f";
  const WET_CONCRETE = "#7f878d";
  const TEX_W = 1024;
  const DROP = 7;
  const PLAY_VERTEX = `
  vec4 pState = texelFetch(uDyn, ivec2(int(mod(eid * 2.0 + 1.0, ${TEX_W}.0)), int((eid * 2.0 + 1.0) / ${TEX_W}.0)), 0);
  vec4 pLo = texelFetch(uBox, ivec2(int(mod(eid * 2.0, ${TEX_W}.0)), int((eid * 2.0) / ${TEX_W}.0)), 0);
  vec4 pHi = texelFetch(uBox, ivec2(int(mod(eid * 2.0 + 1.0, ${TEX_W}.0)), int((eid * 2.0 + 1.0) / ${TEX_W}.0)), 0);
  if (pState.y < 0.5) transformed.y = min(transformed.y, mix(pLo.y, pHi.y, pState.x));
  else if (pState.y < 1.5) {
    if (pLo.w < 0.5) transformed.x = pHi.w > 0.0 ? min(transformed.x, mix(pLo.x, pHi.x, pState.x)) : max(transformed.x, mix(pHi.x, pLo.x, pState.x));
    else transformed.z = pHi.w > 0.0 ? min(transformed.z, mix(pLo.z, pHi.z, pState.x)) : max(transformed.z, mix(pHi.z, pLo.z, pState.x));
  } else if (pState.y < 2.5) transformed.y += pState.z;
`;
  class Playback {
    constructor(viewer) {
      this.viewer = viewer;
      this.time = null;
      this.dirty = true;
      this.items = [];
      this.index = /* @__PURE__ */ new Map();
      this.options = { mode: "trade", ghost: false, curing: 0, tolerance: 1 };
      this.activities = [];
      this.actual = null;
      this._build();
      viewer.meshes.forEach((m) => m.layers.set(1));
      viewer.raycaster.layers.enable(1);
      viewer.edgesGroup.visible = false;
      viewer.outlineGroup.visible = false;
      viewer.playback = this;
      this.setClipping(viewer._clipPlanes);
      viewer.invalidate();
    }
    _build() {
      let nv = 0, ni = 0;
      this.viewer.meshes.forEach((m) => {
        if (m.userData.isOpening || m.userData.isSpace) return;
        const g = m.geometry;
        this.index.set(m.userData.expressId, this.items.length);
        this.items.push({ id: m.userData.expressId, mesh: m, base: m.userData.baseColor, opacity: m.userData.baseOpacity, rec: null, trade: null, active: null });
        nv += g.attributes.position.count;
        ni += g.index.count;
      });
      const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), eid = new Float32Array(nv), idx = new Uint32Array(ni);
      let v = 0, k = 0;
      this.items.forEach((it, i) => {
        const g = it.mesh.geometry, n = g.attributes.position.count, id = g.index.array;
        pos.set(g.attributes.position.array.subarray(0, n * 3), v * 3);
        nor.set(g.attributes.normal.array.subarray(0, n * 3), v * 3);
        eid.fill(i, v, v + n);
        for (let j = 0; j < id.length; j++) idx[k + j] = id[j] + v;
        v += n;
        k += id.length;
      });
      const rows = Math.max(1, Math.ceil(this.items.length * 2 / TEX_W));
      this.state = new Float32Array(TEX_W * rows * 4);
      this.box = new Float32Array(TEX_W * rows * 4);
      const tex = (data) => {
        const t = new THREE.DataTexture(data, TEX_W, rows, THREE.RGBAFormat, THREE.FloatType);
        t.needsUpdate = true;
        return t;
      };
      this.stateTex = tex(this.state);
      this.boxTex = tex(this.box);
      this.items.forEach((it, i) => {
        const b = it.mesh.geometry.boundingBox;
        const wide = b.max.x - b.min.x >= b.max.z - b.min.z;
        this.box.set([b.min.x, b.min.y, b.min.z, wide ? 0 : 1, b.max.x, b.max.y, b.max.z, 1], i * 8);
      });
      this.geometry = new THREE.BufferGeometry();
      this.geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      this.geometry.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
      this.geometry.setAttribute("eid", new THREE.BufferAttribute(eid, 1));
      this.geometry.setIndex(new THREE.BufferAttribute(idx, 1));
      const patch = (pass, depth) => (shader) => {
        Object.assign(shader.uniforms, { uDyn: { value: this.stateTex }, uBox: { value: this.boxTex }, uPass: { value: pass } });
        shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute float eid;\nuniform highp sampler2D uDyn;\nuniform highp sampler2D uBox;\nuniform float uPass;\nvarying vec4 vPlay;").replace("#include <begin_vertex>", `#include <begin_vertex>
vPlay = texelFetch(uDyn, ivec2(int(mod(eid * 2.0, ${TEX_W}.0)), int((eid * 2.0) / ${TEX_W}.0)), 0);
${PLAY_VERTEX}`).replace("#include <project_vertex>", "#include <project_vertex>\nbool pSolid = vPlay.a >= 0.99;\nif (vPlay.a < 0.004 || (uPass < 0.5) != pSolid) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);");
        if (!depth) shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec4 vPlay;").replace("vec4 diffuseColor = vec4( diffuse, opacity );", "vec4 diffuseColor = vPlay;");
      };
      const make = (pass, over) => {
        const m = new THREE.MeshLambertMaterial(over);
        m.onBeforeCompile = patch(pass, false);
        m.customProgramCacheKey = () => "bim2sim-playback";
        return m;
      };
      this.solid = new THREE.Mesh(this.geometry, make(0, {}));
      this.clear = new THREE.Mesh(this.geometry, make(1, { transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      this.clear.renderOrder = 2;
      this.depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      this.depth.onBeforeCompile = patch(0, true);
      this.depth.customProgramCacheKey = () => "bim2sim-playback-depth";
      this.solid.customDepthMaterial = this.depth;
      this.group = new THREE.Group();
      this.group.name = "Playback";
      [this.solid, this.clear].forEach((m) => {
        m.frustumCulled = false;
        m.matrixAutoUpdate = false;
        this.group.add(m);
      });
      this.viewer.modelRoot.add(this.group);
    }
    /** The schedule to play: records of elementTimeline, the schedule, its plan, and optionally actual dates and costs. */
    setSchedule({ timeline, schedule, plan, actual, costs, from }) {
      this.schedule = schedule;
      this.plan = plan;
      this.actual = actual && actual.any ? actual : null;
      const color = (hex) => new THREE.Color(hex);
      const max = costs ? Math.max(1, ...[...costs.byId.values()].map((c) => c.value || 0)) : 1;
      this.activities = schedule.activities.map((a, i) => {
        const c = costs && costs.byId.get(a.id);
        const x = c && c.value != null ? c.value / max * (COST_RAMP.length - 1) : null;
        return {
          row: plan.rows.get(a.id),
          rec: this.actual ? this.actual.byId.get(a.id) || null : null,
          state: "none",
          trade: color(tradeById(schedule.settings, a.trade).color),
          own: color(ACTIVITY_COLORS[i % ACTIVITY_COLORS.length]),
          critical: plan.rows.get(a.id).critical,
          cost: x == null ? null : color(COST_RAMP[Math.floor(x)]).lerp(color(COST_RAMP[Math.min(COST_RAMP.length - 1, Math.floor(x) + 1)]), x % 1)
        };
      });
      this.loose = { row: { es: 0, ef: plan.total, days: Math.max(1e-6, plan.total) }, rec: null, state: "none", trade: color("#8e9b96"), own: color("#8e9b96"), critical: false, cost: null, loose: true };
      this.items.forEach((it) => {
        it.rec = null;
      });
      timeline.forEach((e) => {
        const i = this.index.get(e.id);
        if (i != null) this.items[i].rec = e;
      });
      this.items.forEach((it, i) => {
        const o = i * 8, b = this.box, axis = b[o + 3];
        const mid = axis ? (b[o + 2] + b[o + 6]) / 2 : (b[o] + b[o + 4]) / 2;
        b[o + 7] = (from ? from[axis] : -1e9) <= mid ? 1 : -1;
      });
      this.boxTex.needsUpdate = true;
      this.dirty = true;
    }
    setOptions(o) {
      Object.assign(this.options, o);
      this.dirty = true;
    }
    /** Selection, visibility or view mode changed in the viewer. */
    touch() {
      this.dirty = true;
      this.viewer.invalidate();
    }
    setClipping(planes) {
      [this.solid.material, this.clear.material].forEach((m) => {
        m.clippingPlanes = planes;
      });
    }
    /** Can the element be picked at the current time? */
    shown(id) {
      const i = this.index.get(id);
      return i != null && this.state[i * 8 + 3] > 0.05;
    }
    /** Write the state of every element at time t. Returns false when nothing changed. */
    update(t) {
      if (t === this.time && !this.dirty) return false;
      this.time = t;
      this.dirty = false;
      const { mode, ghost, curing, tolerance } = this.options;
      const S = this.state, v = this.viewer, sel = v.selectedIds, xray = v.viewMode === "xray";
      const accent = this._accent || (this._accent = new THREE.Color());
      accent.setHex(v.colors.accent);
      const red = this._red || (this._red = new THREE.Color(CRITICAL_COLOR)), wet = this._wet || (this._wet = new THREE.Color(WET_CONCRETE)), grey = this._grey || (this._grey = new THREE.Color("#9aa3a0"));
      const c = this._c || (this._c = new THREE.Color());
      const variance = mode === "variance" && this.actual;
      const now = variance ? Math.min(t, this.actual.status) : t;
      if (variance) {
        if (!this._var) this._var = Object.fromEntries(Object.entries(VARIANCE_COLORS).map(([k, x]) => [k, new THREE.Color(x)]));
        this.activities.forEach((a) => {
          a.state = varianceState(a.rec, a.row, t, this.actual.status, tolerance);
        });
      }
      let clear = false;
      this.items.forEach((it, i) => {
        var _a;
        const o = i * 8, e = it.rec;
        let alpha = it.opacity, p = 1, effect = 3, dy = 0;
        c.copy(it.base);
        if (!it.mesh.visible) alpha = 0;
        else if (e) {
          const a = this.activities[e.activity] || this.loose;
          let start = e.start, end = e.end, done = e.done;
          if (variance && !a.loose) {
            const r = a.row, k0 = (e.start - r.es) / Math.max(1e-6, r.days), k1 = (e.end - r.es) / Math.max(1e-6, r.days);
            if (a.rec) {
              const f = (_a = a.rec.finish) != null ? _a : a.rec.progress > 0 ? a.rec.start + (this.actual.status - a.rec.start) / a.rec.progress : a.rec.start + r.days;
              start = a.rec.start + k0 * (f - a.rec.start);
              end = a.rec.start + k1 * (f - a.rec.start);
              done = f;
            } else {
              start = Infinity;
              end = Infinity;
              done = Infinity;
            }
          }
          const raw = end <= now ? 1 : start >= now ? 0 : (now - start) / Math.max(1e-6, end - start);
          if (raw <= 0) {
            if (variance && a.state === "overdue") {
              c.copy(this._var.overdue);
              alpha = 0.28;
            } else if (ghost) {
              c.copy(grey);
              alpha = 0.09;
            } else alpha = 0;
          } else {
            p = easeInOut(raw);
            effect = EFFECTS[e.effect];
            if (raw < 1) {
              if (effect === 2) {
                dy = (1 - p) * DROP;
                alpha *= Math.min(1, raw * 6);
              } else if (effect === 3) alpha *= p;
              else p = Math.max(0.015, p);
            }
            const settled = now >= done ? Math.min(1, (now - done) / 0.6 + (now >= this.plan.total - 1e-6 ? 1 : 0)) : 0;
            if (variance) c.copy(this._var[a.state]).lerp(it.base, a.state === "none" ? 1 : 0.12);
            else if (mode === "cost") c.copy(a.cost || grey);
            else if (mode === "critical") {
              c.copy(a.critical ? red : grey);
            } else {
              c.copy(mode === "activity" ? a.own : a.trade).lerp(it.base, settled);
              if (e.cast && curing > 0 && settled > 0) {
                const k = (now - end) / curing;
                if (k < 1) c.lerp(wet, Math.min(1, (1 - k) * 4));
              }
            }
            if (raw < 1) alpha = Math.max(ghost ? 0.09 : 0, Math.min(0.7, alpha));
          }
        }
        if (xray) alpha *= 0.2;
        if (alpha > 0 && sel.has(it.id)) {
          c.lerp(accent, 0.6);
          if (alpha < 0.35) alpha = 0.35;
        }
        if (alpha > 4e-3 && alpha < 0.99) clear = true;
        S[o] = c.r;
        S[o + 1] = c.g;
        S[o + 2] = c.b;
        S[o + 3] = alpha;
        S[o + 4] = p;
        S[o + 5] = effect;
        S[o + 6] = dy;
      });
      this.clear.visible = clear;
      this.solid.material.wireframe = this.clear.material.wireframe = v.viewMode === "wireframe";
      this.stateTex.needsUpdate = true;
      return true;
    }
    setShadows(on) {
      this.solid.castShadow = on;
      this.solid.receiveShadow = on;
      [this.solid, this.clear].forEach((m) => {
        m.material.needsUpdate = true;
      });
    }
    dispose() {
      const v = this.viewer;
      v.modelRoot.remove(this.group);
      this.geometry.dispose();
      [this.solid.material, this.clear.material, this.depth].forEach((m) => m.dispose());
      this.stateTex.dispose();
      this.boxTex.dispose();
      v.meshes.forEach((m) => m.layers.set(0));
      v.edgesGroup.visible = true;
      v.outlineGroup.visible = true;
      if (v.playback === this) v.playback = null;
      v.invalidate();
    }
  }
  function createClock() {
    const subs = /* @__PURE__ */ new Set();
    const c = {
      t: 0,
      end: 0,
      playing: false,
      speed: 5,
      loop: false,
      tell() {
        subs.forEach((f) => f(c.t, c.playing));
      },
      on(f) {
        subs.add(f);
        f(c.t, c.playing);
        return () => subs.delete(f);
      },
      set(t) {
        const x = Math.max(0, Math.min(c.end, t));
        if (x !== c.t) {
          c.t = x;
          c.tell();
        }
      },
      play() {
        if (!(c.end > 0)) return;
        if (c.t >= c.end - 1e-6) c.t = 0;
        c.playing = true;
        c.tell();
      },
      pause() {
        if (c.playing) {
          c.playing = false;
          c.tell();
        }
      },
      toggle() {
        if (c.playing) c.pause();
        else c.play();
      },
      advance(dt) {
        if (!c.playing) return;
        let t = c.t + dt * c.speed;
        if (t >= c.end) {
          if (c.loop) t %= c.end;
          else {
            t = c.end;
            c.playing = false;
          }
        }
        c.t = t;
        c.tell();
      },
      /** Follow the pointer from a press until its release. */
      scrub(e, timeAt) {
        if (e.button !== 0) return;
        c.pause();
        c.set(timeAt(e));
        const move = (ev) => c.set(timeAt(ev));
        const up = () => {
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
      }
    };
    return c;
  }
  Object.assign(window, { Playback, createClock, PLAY_MODES, VARIANCE_COLORS, ACTIVITY_COLORS, COST_RAMP, CRITICAL_COLOR });
})();
