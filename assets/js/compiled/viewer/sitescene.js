(() => {
  function boxes(list) {
    const parts = list.map(([x, y, z, sx, sy, sz, rz]) => {
      const g = new THREE.BoxGeometry(sx, sy, sz);
      if (rz) g.rotateZ(rz);
      g.translate(x, y, z);
      return g;
    });
    const n = parts.reduce((s, g) => s + g.attributes.position.count, 0), m = parts.reduce((s, g) => s + g.index.count, 0);
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), idx = new Uint16Array(m);
    let v = 0, k = 0;
    parts.forEach((g) => {
      pos.set(g.attributes.position.array, v * 3);
      nor.set(g.attributes.normal.array, v * 3);
      g.index.array.forEach((x, j) => {
        idx[k + j] = x + v;
      });
      v += g.attributes.position.count;
      k += g.index.count;
      g.dispose();
    });
    const out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    out.setIndex(new THREE.BufferAttribute(idx, 1));
    return out;
  }
  function measured(pts) {
    const at2 = [0];
    for (let i = 1; i < pts.length; i++) at2.push(at2[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const length = at2[at2.length - 1];
    const point = (s) => {
      const x = Math.max(0, Math.min(length, s));
      let i = 1;
      while (i < at2.length - 1 && at2[i] < x) i++;
      const f = (x - at2[i - 1]) / (at2[i] - at2[i - 1] || 1), [a, b] = [pts[i - 1], pts[i]];
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    };
    return { length, at: (s) => {
      const p = point(s), a = point(s - 2.5), b = point(s + 2.5), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return { x: p[0], z: p[1], dx: (b[0] - a[0]) / l, dz: (b[1] - a[1]) / l };
    } };
  }
  function groundTexture(base, spots, repeat, draw) {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const x = c.getContext("2d");
    x.fillStyle = base;
    x.fillRect(0, 0, 256, 256);
    let seed = 7;
    const rnd = () => {
      seed = seed * 16807 % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < 2600; i++) {
      x.fillStyle = spots[Math.floor(rnd() * spots.length)];
      const r = 0.6 + rnd() * 2.2;
      x.globalAlpha = 0.25 + rnd() * 0.3;
      x.fillRect(rnd() * 256, rnd() * 256, r, r);
    }
    x.globalAlpha = 1;
    if (draw) draw(x);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
    t.anisotropy = 4;
    return t;
  }
  function instanced(geometry, material, matrices) {
    const m = new THREE.InstancedMesh(geometry, material, matrices.length);
    matrices.forEach((x, i) => m.setMatrixAt(i, x));
    m.instanceMatrix.needsUpdate = true;
    m.frustumCulled = false;
    return m;
  }
  const at = (x, y, z, ry = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(sx, sy, sz));
  function faceUp(pos, idx, first = 0) {
    for (let i = first; i < idx.length; i += 3) {
      const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3];
      if ((pos[b + 2] - pos[a + 2]) * (pos[c] - pos[a]) < (pos[b] - pos[a]) * (pos[c + 2] - pos[a + 2])) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    }
  }
  function flatShape(rings, y) {
    const pos = [], idx = [];
    rings.forEach((r) => {
      const v = pos.length / 3;
      r.forEach((p) => pos.push(p[0], y, p[1]));
      THREE.ShapeUtils.triangulateShape(r.map((p) => new THREE.Vector2(p[0], p[1])), []).forEach((t) => idx.push(v + t[0], v + t[1], v + t[2]));
    });
    faceUp(pos, idx);
    return solidOf(pos, idx, () => [0, 1, 0]);
  }
  function solidOf(pos, idx, normal) {
    const g = new THREE.BufferGeometry(), n = new Float32Array(pos.length);
    for (let i = 0; i < pos.length; i += 3) n.set(normal(i / 3), i);
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(n, 3));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
    return g;
  }
  function ribbons(lines, y, extra = 0) {
    const pos = [], idx = [];
    lines.forEach(({ pts, width }) => {
      const w = width / 2 + extra, p = pts.filter((q, i) => !i || Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) > 0.02);
      if (p.length < 2) return;
      const dir = (i) => {
        const a = p[i], b = p[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      };
      p.forEach((q, i) => {
        const a = dir(Math.max(0, i - 1)), b = dir(Math.min(p.length - 2, i));
        let nx = -(a[1] + b[1]), nz = a[0] + b[0];
        const l = Math.hypot(nx, nz) || 1;
        nx /= l;
        nz /= l;
        const k = w / Math.max(0.5, nx * -b[1] + nz * b[0]);
        const v = pos.length / 3;
        pos.push(q[0] + nx * k, y, q[1] + nz * k, q[0] - nx * k, y, q[1] - nz * k);
        if (i) idx.push(v - 2, v, v - 1, v - 1, v, v + 1);
      });
    });
    faceUp(pos, idx);
    return solidOf(pos, idx, () => [0, 1, 0]);
  }
  function blocks(list, y) {
    const pos = [], idx = [], nor = [];
    list.forEach(({ pts, height }) => {
      const top = y + height;
      let area = 0;
      pts.forEach((p, i) => {
        const q = pts[(i + 1) % pts.length];
        area += p[0] * q[1] - q[0] * p[1];
      });
      const r = area > 0 ? [...pts].reverse() : pts;
      r.forEach((p, i) => {
        const q = r[(i + 1) % r.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, n = [-(q[1] - p[1]) / l, 0, (q[0] - p[0]) / l], v2 = pos.length / 3;
        pos.push(p[0], y, p[1], q[0], y, q[1], q[0], top, q[1], p[0], top, p[1]);
        nor.push(n, n, n, n);
        idx.push(v2, v2 + 1, v2 + 2, v2, v2 + 2, v2 + 3);
      });
      const v = pos.length / 3, roof = idx.length;
      r.forEach((p) => {
        pos.push(p[0], top, p[1]);
        nor.push([0, 1, 0]);
      });
      THREE.ShapeUtils.triangulateShape(r.map((p) => new THREE.Vector2(p[0], -p[1])), []).forEach((t) => idx.push(v + t[0], v + t[1], v + t[2]));
      faceUp(pos, idx, roof);
    });
    return solidOf(pos, idx, (i) => nor[i]);
  }
  class SiteScene {
    /** Options: site settings, bounds, crane and layout (core/site.jsx), lifts, crane window, truck days and scaffold bays. */
    constructor(o) {
      this.o = o;
      this.group = new THREE.Group();
      this.group.userData.noClip = true;
      const { layout, settings } = o;
      this.mats = {
        crane: new THREE.MeshLambertMaterial({ color: "#e0a100" }),
        dark: new THREE.MeshLambertMaterial({ color: "#4a5157" }),
        light: new THREE.MeshLambertMaterial({ color: "#d9dde0" }),
        blue: new THREE.MeshLambertMaterial({ color: "#2f6db5" }),
        steel: new THREE.MeshLambertMaterial({ color: "#9aa2a8" }),
        wood: new THREE.MeshLambertMaterial({ color: "#b98d5a" }),
        net: new THREE.MeshLambertMaterial({ color: "#7f9fb8", transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }),
        fence: new THREE.MeshLambertMaterial({ color: "#8fa1ad", transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false })
      };
      this.flat = (over) => {
        const m = new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false, ...over });
        if (o.dark) m.color.multiplyScalar(0.5);
        return m;
      };
      if (o.map) this.surroundings(o.map, layout, settings);
      else this.ground(layout);
      if (settings.road && !o.map) this.road(layout);
      if (settings.fence) this.fence(layout);
      if (settings.level !== "basic" && Math.min(...layout.laydown.size) > 2) this.laydown(layout);
      if (settings.crane && o.crane) this.crane(o.crane, layout.ground);
      if (settings.truck && settings.road) this.truck(layout);
      if (settings.scaffold && o.scaffold) this.scaffold(o.scaffold);
    }
    add(obj, receive = true) {
      obj.traverse((m) => {
        if (m.isMesh) {
          m.receiveShadow = receive;
        }
      });
      this.group.add(obj);
      return obj;
    }
    /** The real place: ground, green areas, streets, paths and the neighbours. */
    surroundings(map, { rect, ground }, settings) {
      const y = ground - 0.05, r = map.radius * 1.12;
      this.disc({ x: map.center[0], z: map.center[1], r, y, base: "#c4bfb4", spots: ["#b8b2a6", "#cfcabf", "#aaa498"], size: 9 });
      const paint = (geometry, color, order) => {
        if (!geometry.index.count) return;
        const m = new THREE.Mesh(geometry, this.flat({ color }));
        m.renderOrder = order;
        this.add(m);
      };
      const areas = (kind) => flatShape(map.areas.filter((a) => a.kind === kind).map((a) => a.pts), y);
      paint(areas("green"), "#9fb183", -9);
      paint(areas("forest"), "#7f9a6b", -9);
      paint(areas("paved"), "#c9c4b9", -8);
      paint(areas("water"), "#7fa3bd", -8);
      if (settings.road) {
        const of = (...kinds) => map.roads.filter((x) => kinds.includes(x.kind));
        const walk = of("footway", "path", "steps", "pedestrian"), cycle = of("cycleway"), drive = map.roads.filter((x) => !walk.includes(x) && !cycle.includes(x));
        paint(ribbons(walk, y), "#d8d3c8", -7);
        paint(ribbons(cycle, y), "#b98a78", -6);
        paint(ribbons(drive, y, 0.9), "#d0cbc0", -5);
        paint(ribbons(drive, y), "#62686d", -4);
      }
      const soil = new THREE.Mesh(new THREE.PlaneGeometry(rect.x1 - rect.x0, rect.z1 - rect.z0), this.flat({ map: groundTexture("#b7ab97", ["#a89a84", "#c6bba8", "#978a75"], [(rect.x1 - rect.x0) / 14, (rect.z1 - rect.z0) / 14]) }));
      soil.rotation.x = -Math.PI / 2;
      soil.position.set((rect.x0 + rect.x1) / 2, y, (rect.z0 + rect.z1) / 2);
      soil.renderOrder = -3;
      this.add(soil);
      if (settings.neighbours && map.buildings.length) {
        const m = new THREE.Mesh(blocks(map.buildings, y), new THREE.MeshLambertMaterial({ color: this.o.dark ? "#6d7073" : "#d9d7d2" }));
        m.castShadow = true;
        this.add(m);
      }
    }
    ground({ rect, ground }) {
      this.disc({ x: (rect.x0 + rect.x1) / 2, z: (rect.z0 + rect.z1) / 2, r: Math.max(rect.x1 - rect.x0, rect.z1 - rect.z0) + 70, y: ground - 0.06, base: "#b7ab97", spots: ["#a89a84", "#c6bba8", "#978a75"], size: 14 });
    }
    /** Ground that fades out, so the site has no hard edge. */
    disc({ x: cx, z: cz, r, y, base, spots, size }) {
      const c = document.createElement("canvas");
      c.width = c.height = 128;
      const x = c.getContext("2d"), g = x.createRadialGradient(64, 64, 30, 64, 64, 64);
      g.addColorStop(0, "#fff");
      g.addColorStop(1, "#000");
      x.fillStyle = g;
      x.fillRect(0, 0, 128, 128);
      this.fade = new THREE.CanvasTexture(c);
      const mat = this.flat({ map: groundTexture(base, spots, [2 * r / size, 2 * r / size]), alphaMap: this.fade });
      const m = new THREE.Mesh(new THREE.CircleGeometry(r, 64), mat);
      m.renderOrder = -10;
      m.rotation.x = -Math.PI / 2;
      m.position.set(cx, y, cz);
      this.add(m);
    }
    road({ gate, out, along, road, ground, gateWidth }) {
      const tex = groundTexture("#5b6064", ["#6a7075", "#50555a", "#777d82"], [1, road.length / 6], (x) => {
        x.fillStyle = "#d9d9d2";
        x.fillRect(124, 40, 8, 120);
      });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(road.width, road.length), this.flat({ map: tex }));
      m.renderOrder = -2;
      m.rotation.set(-Math.PI / 2, 0, 0);
      const turn = new THREE.Group();
      turn.add(m);
      turn.rotation.y = out[0] ? Math.PI / 2 : 0;
      turn.position.set(gate[0] + out[0] * (road.length / 2 - 4), ground - 0.03, gate[1] + out[1] * (road.length / 2 - 4));
      this.add(turn);
      const posts = new THREE.Mesh(boxes([[-gateWidth / 2, 1.1, 0, 0.18, 2.2, 0.18], [gateWidth / 2, 1.1, 0, 0.18, 2.2, 0.18]]), this.mats.dark);
      posts.position.set(gate[0], ground, gate[1]);
      posts.rotation.y = along[0] ? 0 : Math.PI / 2;
      this.add(posts);
    }
    fence({ rect, gate, along, ground, gateWidth }) {
      const step = 3.5, posts = [], panels = [];
      const side = (x0, z0, x1, z1) => {
        const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / step)), ry = Math.abs(x1 - x0) > 0.01 ? 0 : Math.PI / 2;
        for (let i = 0; i <= n; i++) {
          const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n;
          const near = (px, pz) => Math.abs((px - gate[0]) * along[0] + (pz - gate[1]) * along[1]) < gateWidth / 2 && Math.abs((px - gate[0]) * along[1] + (pz - gate[1]) * along[0]) < 0.6;
          if (!near(x, z)) posts.push(at(x, ground + 1, z));
          const mx = x + (x1 - x0) / n / 2, mz = z + (z1 - z0) / n / 2;
          if (i < n && !near(mx, mz)) panels.push(at(mx, ground + 1.05, mz, ry, len / n));
        }
      };
      side(rect.x0, rect.z0, rect.x1, rect.z0);
      side(rect.x0, rect.z1, rect.x1, rect.z1);
      side(rect.x0, rect.z0, rect.x0, rect.z1);
      side(rect.x1, rect.z0, rect.x1, rect.z1);
      this.add(instanced(new THREE.BoxGeometry(0.07, 2, 0.07), this.mats.steel, posts));
      const p = instanced(new THREE.PlaneGeometry(1, 1.8), this.mats.fence, panels);
      p.renderOrder = 1;
      this.add(p, false);
    }
    laydown({ laydown, ground }) {
      const [x, z] = laydown.center, [w, d] = laydown.size;
      const pad = new THREE.Mesh(new THREE.PlaneGeometry(w, d), this.flat({ color: "#a39c8f" }));
      pad.renderOrder = -1;
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(x, ground - 0.02, z);
      this.add(pad);
      const wood = [], steel = [];
      for (let i = 0; i < 6; i++) wood.push(at(x - w / 2 + 1.2 + i % 3 * 1.1, ground + 0.15 + Math.floor(i / 3) * 0.32, z - d / 4, 0, 0.95, 0.28, Math.min(2.4, d / 2)));
      for (let i = 0; i < 5; i++) steel.push(at(x + w / 6 + i * 0.32, ground + 0.14, z + d / 8, 0, 0.18, 0.22, Math.min(4, d * 0.6)));
      const unit = new THREE.BoxGeometry(1, 1, 1);
      this.add(instanced(unit, this.mats.wood, wood));
      this.add(instanced(unit, this.mats.steel, steel));
    }
    crane(crane, ground) {
      const seg = 2, w = 1.6;
      const section = boxes([
        [-w / 2, seg / 2, -w / 2, 0.16, seg, 0.16],
        [w / 2, seg / 2, -w / 2, 0.16, seg, 0.16],
        [-w / 2, seg / 2, w / 2, 0.16, seg, 0.16],
        [w / 2, seg / 2, w / 2, 0.16, seg, 0.16],
        [0, seg / 2, w / 2, 0.08, Math.hypot(w, seg), 0.08, Math.atan2(w, seg)],
        [0, seg / 2, -w / 2, 0.08, Math.hypot(w, seg), 0.08, -Math.atan2(w, seg)],
        [0, seg, w / 2, w, 0.08, 0.08],
        [0, seg, -w / 2, w, 0.08, 0.08],
        [-w / 2, seg, 0, 0.08, 0.08, w],
        [w / 2, seg, 0, 0.08, 0.08, w]
      ]);
      const mastTop = crane.height - 2.2, n = Math.max(2, Math.round(mastTop / seg));
      const root = new THREE.Group();
      root.position.set(crane.x, ground, crane.z);
      this.mast = instanced(section, this.mats.crane, Array.from({ length: n }, (_, i) => at(0, i * mastTop / n, 0, i % 2 ? Math.PI / 2 : 0, 1, mastTop / n / seg, 1)));
      root.add(this.mast, new THREE.Mesh(boxes([[0, 0.25, 0, 4.4, 0.5, 4.4]]), this.mats.light));
      const slew = new THREE.Group();
      slew.position.y = mastTop;
      const js = 2.4, jn = Math.ceil((crane.radius + 1.5) / js), h = 1.3;
      const jib = boxes([[js / 2, 0, -0.55, js, 0.12, 0.12], [js / 2, 0, 0.55, js, 0.12, 0.12], [js / 2, h, 0, js, 0.14, 0.14], [js / 4, h / 2, 0.28, 0.07, Math.hypot(js / 2, h), 0.07, -Math.atan2(js / 2, h)], [3 * js / 4, h / 2, -0.28, 0.07, Math.hypot(js / 2, h), 0.07, Math.atan2(js / 2, h)], [0, 0, 0, 0.08, 0.08, 1.1]]);
      slew.add(instanced(jib, this.mats.crane, Array.from({ length: jn }, (_, i) => at(0.8 + i * js, 0.6, 0))));
      const back = Math.max(8, crane.radius * 0.32);
      slew.add(new THREE.Mesh(boxes([[-back / 2, 0.6, 0, back, 0.2, 1.3], [0, 0.4, 0, 1.9, 0.8, 1.9], [0, 2.9, 0, 0.5, 4.6, 0.5], [-back / 2, 3.1, 0, Math.hypot(back, 4), 0.07, 0.07, Math.atan2(4, back)], [crane.radius * 0.3, 3.4, 0, Math.hypot(crane.radius * 0.6, 3.2), 0.07, 0.07, -Math.atan2(3.2, crane.radius * 0.6)]]), this.mats.crane));
      slew.add(new THREE.Mesh(boxes([[-back + 1, -0.3, 0, 1.8, 2, 1.3]]), this.mats.dark), new THREE.Mesh(boxes([[1.4, -0.7, 1.35, 1.5, 1.8, 1.2]]), this.mats.light));
      this.trolley = new THREE.Mesh(boxes([[0, 0.35, 0, 1.2, 0.35, 1.4]]), this.mats.dark);
      this.cable = new THREE.Mesh(boxes([[0, -0.5, 0.18, 0.05, 1, 0.05], [0, -0.5, -0.18, 0.05, 1, 0.05]]), this.mats.dark);
      this.hook = new THREE.Mesh(boxes([[0, 0.3, 0, 0.45, 0.6, 0.55], [0, -0.1, 0, 0.14, 0.4, 0.14]]), this.mats.crane);
      slew.add(this.trolley, this.cable, this.hook);
      root.add(slew);
      root.traverse((m) => {
        if (m.isMesh) m.castShadow = true;
      });
      const ring = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 96 }, (_, i) => new THREE.Vector3(Math.cos(i / 96 * 2 * Math.PI) * crane.radius, 0.08, Math.sin(i / 96 * 2 * Math.PI) * crane.radius))), new THREE.LineBasicMaterial({ color: "#d78a26" }));
      ring.visible = false;
      root.add(ring);
      Object.assign(this, { craneRoot: root, slew, ring, mastTop, sections: n, craneGround: ground });
      this.add(root);
    }
    truck({ ground }) {
      const g = new THREE.Group();
      g.add(
        new THREE.Mesh(boxes([[-1, 1.15, 0, 5.6, 0.3, 2.3], [-1, 1.7, 1.1, 5.6, 0.8, 0.08], [-1, 1.7, -1.1, 5.6, 0.8, 0.08], [-3.75, 1.7, 0, 0.08, 0.8, 2.3]]), this.mats.steel),
        new THREE.Mesh(boxes([[2.9, 1.75, 0, 1.8, 2, 2.3]]), this.mats.blue),
        new THREE.Mesh(boxes([[3.6, 2.2, 0, 0.5, 0.8, 2], ...[-3, -1.8, 2.8].flatMap((x) => [[x, 0.5, 1, 1, 1, 0.35], [x, 0.5, -1, 1, 1, 0.35]])]), this.mats.dark)
      );
      this.load = new THREE.Mesh(boxes([[-1, 1.75, 0, 4.6, 0.9, 1.7]]), this.mats.wood);
      g.add(this.load);
      g.traverse((m) => {
        if (m.isMesh) m.castShadow = true;
      });
      g.position.y = ground;
      g.visible = false;
      this.truckMesh = g;
      this.add(g);
    }
    scaffold(bays) {
      this.lifts = bays.map((b) => {
        const poles = [], decks = [], g = new THREE.Group();
        const h = b.y1 - b.y0 + 1;
        const run = (x0, z0, x1, z1, nx, nz) => {
          const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 3)), ry = nx ? Math.PI / 2 : 0;
          for (let i = 0; i <= n; i++) {
            const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n;
            [0.3, 1.2].forEach((o) => poles.push(at(x + nx * o, b.y0 + h / 2, z + nz * o, 0, 1, h, 1)));
          }
          for (let y = b.y0 + 0.1; y < b.y0 + h - 0.6; y += 2) decks.push(at((x0 + x1) / 2 + nx * 0.75, y, (z0 + z1) / 2 + nz * 0.75, ry, len, 1, 1));
        };
        run(b.x0, b.z0, b.x1, b.z0, 0, -1);
        run(b.x0, b.z1, b.x1, b.z1, 0, 1);
        run(b.x0, b.z0, b.x0, b.z1, -1, 0);
        run(b.x1, b.z0, b.x1, b.z1, 1, 0);
        g.add(instanced(new THREE.BoxGeometry(0.06, 1, 0.06), this.mats.steel, poles), instanced(new THREE.BoxGeometry(1, 0.05, 0.9), this.mats.net, decks));
        g.visible = false;
        this.group.add(g);
        return { ...b, g };
      });
    }
    showReach(on) {
      if (this.ring) this.ring.visible = on;
    }
    /** Everything that moves, as a function of the time only. */
    update(t) {
      const { crane, lifts, window: w, trucks, layout } = this.o;
      if (this.craneRoot) {
        const up = w.ready > w.from ? clamp01((t - w.from) / (w.ready - w.from)) : t >= w.from ? 1 : 0;
        const down = w.to > w.until ? clamp01((t - w.until) / (w.to - w.until)) : t >= w.until ? 1 : 0;
        const k = Math.min(up, 1 - down);
        this.craneRoot.visible = k > 1e-3 || !(w.ready > w.from);
        this.mast.count = Math.max(1, Math.ceil(this.sections * Math.min(1, k * 1.4)));
        this.slew.visible = k > 0.72;
        const pose = cranePose(crane, lifts, t, this.craneGround);
        this.slew.rotation.y = -pose.angle;
        this.trolley.position.x = this.cable.position.x = this.hook.position.x = pose.reach;
        const drop = Math.max(0.5, this.craneGround + this.mastTop + 0.2 - (pose.y + 0.6));
        this.cable.position.y = 0.2;
        this.cable.scale.y = drop;
        this.hook.position.y = 0.2 - drop - 0.5;
      }
      if (this.truckMesh) {
        const { pts, stop, through } = layout.route;
        const day = trucks.filter((d) => d <= t).pop();
        const f = day == null ? 2 : t - day;
        this.truckMesh.visible = f < 0.95;
        if (f < 0.95) {
          const all = this.route || (this.route = measured(pts));
          const s = f < 0.2 ? stop * easeOut(f / 0.2) : f < 0.7 ? stop : through ? stop + (all.length - stop) * easeInOut((f - 0.7) / 0.25) : stop * (1 - easeInOut((f - 0.7) / 0.25));
          const at2 = all.at(s);
          this.truckMesh.position.x = at2.x;
          this.truckMesh.position.z = at2.z;
          this.truckMesh.rotation.y = Math.atan2(-at2.dz, at2.dx);
          this.load.visible = f < 0.45;
        }
      }
      if (this.lifts) this.lifts.forEach((l) => {
        l.g.visible = t >= l.from - 0.5 && t < l.to;
      });
    }
    /** What the viewer does not free when it removes the overlay. */
    dispose() {
      this.fade.dispose();
      this.group.traverse((o) => {
        if (o.isInstancedMesh) o.dispose();
      });
    }
  }
  Object.assign(window, { SiteScene });
})();
