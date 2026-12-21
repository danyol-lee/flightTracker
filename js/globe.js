// Low-fidelity 3D block globe with animated flight tracks.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { feature } from "topojson-client";

const R = 10;
const D2R = Math.PI / 180;
// Bundled copy first (hosts that block cross-site fetches), then the CDN.
const LAND_URLS = ["data/land-110m.json", "https://cdn.jsdelivr.net/npm/world-atlas@2/land-110m.json"];
const V3 = THREE.Vector3;

// Hybrid stepped animation: the camera moves smoothly every frame, while
// everything in the world (trail, plane, beacons, clouds, terrain intro)
// only updates on a fixed 12 Hz tick, so blocks snap rather than glide.
const TICK_HZ = 12;
// How long the plane takes to fly any route, start to finish.
const FLIGHT_SECONDS = 30;
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

// Pop-in with a small overshoot: 0 → ~1.25 → 1 over 0.25 s (3 ticks).
function pop(age) {
  if (age <= 0) return 0;
  if (reduceMotion.matches) return 1;
  const x = Math.min(1, age / 0.25), c = 2.2;
  return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2;
}

// Shrink away over 0.2 s once age passes 0.
const shrink = (age) => (age <= 0 ? 1 : Math.max(0, 1 - age / 0.2));

function disposeTree(obj) {
  obj.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
}

export function toVec(lat, lon, r = 1) {
  const la = lat * D2R, lo = lon * D2R;
  return new V3(Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo)).multiplyScalar(r);
}

function slerp(a, b, t, ang) {
  if (ang < 1e-6) return a.clone();
  const s = Math.sin(ang);
  return a.clone().multiplyScalar(Math.sin((1 - t) * ang) / s).add(b.clone().multiplyScalar(Math.sin(t * ang) / s));
}

// Matrix for a box standing on the globe at lat/lon, aligned to east/north.
const _e = new V3(), _z = new V3(), _s = new V3();
function boxMatrix(lat, lon, base, w, h, d, out = new THREE.Matrix4()) {
  const n = toVec(lat, lon);
  const lo = lon * D2R;
  _e.set(-Math.sin(lo), 0, -Math.cos(lo));
  _z.crossVectors(_e, n);
  out.makeBasis(_e, n, _z);
  out.scale(_s.set(w, h, d));
  out.setPosition(n.multiplyScalar(base + h / 2));
  return out;
}

function hash(a, b) {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function terrainNoise(v) {
  return (
    Math.sin(v.x * 2.1 + v.y * 1.3) * Math.cos(v.z * 1.7 - v.x * 0.9) +
    Math.sin(v.y * 3.7 + v.z * 2.9) * 0.5 +
    Math.sin(v.x * 6.3 - v.z * 5.1 + v.y * 2.2) * 0.3
  ) / 1.8;
}

async function buildLandMask() {
  const W = 1024, H = 512;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  try {
    let topo = null;
    for (const url of LAND_URLS) {
      try {
        const r = await fetch(url);
        if (r.ok) { topo = await r.json(); break; }
      } catch { /* try the next source */ }
    }
    if (!topo) throw new Error("no land data source reachable");
    const land = feature(topo, topo.objects.land);
    const feats = land.type === "FeatureCollection" ? land.features : [land];
    ctx.fillStyle = "#fff";
    for (const f of feats) {
      const g = f.geometry;
      const polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
      for (const poly of polys) {
        ctx.beginPath();
        for (const ring of poly) {
          ring.forEach(([lon, lat], i) => {
            const x = ((lon + 180) / 360) * W, y = ((90 - lat) / 180) * H;
            i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          });
          ctx.closePath();
        }
        ctx.fill("evenodd");
      }
    }
    // Antarctic interior (its polygon wraps the pole, which a flat fill can miss).
    ctx.fillRect(0, ((90 + 80) / 180) * H, W, H);
  } catch (e) {
    console.warn("Land outline unavailable, drawing an ocean world:", e);
    return () => false;
  }
  const data = ctx.getImageData(0, 0, W, H).data;
  return (lat, lon) => {
    lon = ((((lon + 180) % 360) + 360) % 360) - 180;
    const x = Math.min(W - 1, Math.max(0, Math.floor(((lon + 180) / 360) * W)));
    const y = Math.min(H - 1, Math.max(0, Math.floor(((90 - lat) / 180) * H)));
    return data[(y * W + x) * 4] > 127;
  };
}

const C = (hex) => new THREE.Color(hex);
const PAL = {
  deep: C("#1f4f8f"), water: C("#2b67b0"), shallow: C("#3b86c9"), ice: C("#d7e9f2"),
  sand: C("#e2c27a"), grass: [C("#6dbb4f"), C("#56a443"), C("#438a37")], rock: C("#8b8f86"),
  snow: C("#f3f7fa"), desert: C("#d9a95e"),
};

function makePlane() {
  const g = new THREE.Group();
  const white = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const accent = new THREE.MeshLambertMaterial({ color: 0xff5d8f });
  const box = (w, h, d, x, y, z, m) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, y, z);
    g.add(b);
  };
  box(0.16, 0.16, 0.8, 0, 0, 0, white);      // fuselage (nose toward +z)
  box(0.9, 0.04, 0.22, 0, 0, 0.04, white);    // wings
  box(0.34, 0.04, 0.12, 0, 0.03, -0.33, white); // tailplane
  box(0.04, 0.22, 0.16, 0, 0.15, -0.32, accent); // fin
  box(0.1, 0.08, 0.08, 0.26, -0.07, 0.08, accent); // engines
  box(0.1, 0.08, 0.08, -0.26, -0.07, 0.08, accent);
  return g;
}

function arcPoints(a, b) {
  const va = toVec(a.lat, a.lon), vb = toVec(b.lat, b.lon);
  const ang = va.angleTo(vb);
  const steps = Math.max(10, Math.ceil((ang * R) / 0.18));
  const lift = 0.35 + ang * 2.6;
  const pts = [];
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    const v = slerp(va, vb, t, ang).normalize();
    pts.push(v.multiplyScalar(R + 1.0 + Math.sin(Math.PI * t) * lift));
  }
  return { pts, ang };
}

export class Globe {
  constructor(container, labelLayer) {
    this.el = container;
    this.labelLayer = labelLayer;
    this.pixelScale = 2;
    // alpha: while a flight plays, the page's sky shows through behind the globe.
    this.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true });
    this.renderer.setClearColor(0x070b18, 1);
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 1000);
    this.camera.position.copy(toVec(25, -100, 38));
    this.scene.add(this.camera);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    Object.assign(this.controls, {
      enableDamping: true, dampingFactor: 0.08, enablePan: false,
      minDistance: R + 3, maxDistance: 80, autoRotate: true, autoRotateSpeed: 0.35,
    });
    this.controls.addEventListener("start", () => { this.tween = null; this.controls.autoRotate = false; });

    this.scene.add(new THREE.AmbientLight(0xbfd4ff, 1.3));
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
    sun.position.set(6, 10, 8);
    this.camera.add(sun);

    this.world = new THREE.Group();
    this.scene.add(this.world);
    // Low-poly core under the blocks so gaps don't show the sky.
    this.world.add(new THREE.Mesh(
      new THREE.IcosahedronGeometry(R - 0.02, 3),
      new THREE.MeshLambertMaterial({ color: 0x163a6b, flatShading: true }),
    ));

    this.addStars();
    this.addClouds();

    this.routes = new THREE.Group();
    this.world.add(this.routes);
    this.selection = new THREE.Group();
    this.world.add(this.selection);
    this.plane = makePlane();
    this.plane.visible = false;
    this.world.add(this.plane);

    this.labels = ["from", "to"].map((k) => {
      const d = document.createElement("div");
      d.className = `map-label ${k}`;
      d.hidden = true;
      labelLayer.appendChild(d);
      return d;
    });

    this.clock = new THREE.Clock();
    this.wt = 0;        // world time, seconds
    this.lastTick = -1;
    this.dying = [];    // routes crumbling away after a selection change
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  async init() {
    this.isLand = await buildLandMask();
    this.buildTerrain(this.isLand);
  }

  buildTerrain(isLand) {
    const rows = 90;
    const cellH = (Math.PI * R) / rows;
    const cells = [];
    for (let i = 0; i < rows; i++) {
      const lat = 90 - ((i + 0.5) * 180) / rows;
      const circ = 2 * Math.PI * R * Math.cos(lat * D2R);
      const n = Math.max(4, Math.round(circ / cellH));
      const offset = (i % 2) * 0.5;
      for (let j = 0; j < n; j++) {
        let lon = -180 + ((j + 0.5 + offset) * 360) / n;
        if (lon > 180) lon -= 360;
        cells.push({ lat, lon, w: circ / n });
      }
    }
    const mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshLambertMaterial({ flatShading: true }),
      cells.length,
    );
    const m = new THREE.Matrix4();
    const col = new THREE.Color();
    const step = 180 / rows;
    // Intro on first build: blocks rise out of the sea in a wave spreading
    // from the point facing the camera.
    const intro = !this.terrain && !reduceMotion.matches;
    const camDir = this.camera.position.clone().normalize();
    cells.forEach((c, i) => {
      const v = toVec(c.lat, c.lon);
      const nz = terrainNoise(v);
      const jitter = hash(c.lat, c.lon);
      const alat = Math.abs(c.lat);
      let h;
      if (isLand(c.lat, c.lon)) {
        const coast = [[step, 0], [-step, 0], [0, step * 1.5], [0, -step * 1.5]]
          .some(([a, b]) => !isLand(c.lat + a, c.lon + b));
        const level = Math.max(0, Math.min(3, Math.floor((nz * 0.5 + 0.5) * 4 + (jitter - 0.5) * 0.6)));
        h = 0.32 + level * 0.16;
        if (alat > 62 + nz * 6 || (level === 3 && alat > 38)) col.copy(PAL.snow);
        else if (level === 3) col.copy(PAL.rock);
        else if (coast && level === 0) { col.copy(PAL.sand); h = 0.26; }
        else if (alat > 14 && alat < 34 && nz < 0.15) col.copy(PAL.desert);
        else col.copy(PAL.grass[Math.min(2, level)]);
      } else if (alat > 74 + nz * 4) {
        h = 0.24;
        col.copy(PAL.ice);
      } else {
        h = 0.16;
        col.copy(nz > 0.3 ? PAL.shallow : nz < -0.3 ? PAL.deep : PAL.water);
      }
      col.offsetHSL(0, 0, (jitter - 0.5) * 0.05);
      Object.assign(c, { w: c.w * 0.93, d: cellH * 0.93, h, delay: v.angleTo(camDir) * 0.55 + jitter * 0.12 });
      mesh.setMatrixAt(i, boxMatrix(c.lat, c.lon, R, c.w, intro ? 0.001 : h, c.d, m));
      mesh.setColorAt(i, col);
    });
    if (this.terrain) { this.world.remove(this.terrain); this.terrain.geometry.dispose(); }
    this.terrain = mesh;
    this.world.add(mesh);
    this.intro = intro ? { cells, start: this.wt + 0.1, end: Math.max(...cells.map((c) => c.delay)) + 0.35 } : null;
  }

  stepIntro(q) {
    const it = this.intro, t = q - it.start, m = new THREE.Matrix4();
    if (t < 0) return;
    const done = t >= it.end;
    it.cells.forEach((c, i) => {
      const k = done ? 1 : pop(t - c.delay);
      this.terrain.setMatrixAt(i, boxMatrix(c.lat, c.lon, R, c.w, Math.max(0.001, c.h * k), c.d, m));
    });
    this.terrain.instanceMatrix.needsUpdate = true;
    if (done) this.intro = null;
  }

  addStars() {
    const n = 1400, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const v = new V3().randomDirection().multiplyScalar(220 + Math.random() * 80);
      pos.set([v.x, v.y, v.z], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xc8d4ff, size: 2, sizeAttenuation: false, transparent: true }));
    this.scene.add(this.stars);
  }

  // Space behind the globe (false), or a transparent background so the sky
  // drawn behind the canvas shows through (true).
  setBackdrop(sky) {
    this.renderer.setClearColor(0x070b18, sky ? 0 : 1);
    if (!sky) this.setStars(1);
  }

  setStars(alpha) {
    this.stars.material.opacity = alpha;
    this.stars.visible = alpha > 0.02;
  }

  // Jump the plane to progress p (0..1). hold keeps it there (while the
  // scrubber is dragged); otherwise the flight carries on from p.
  seek(p, hold) {
    const r = this.active;
    if (!r) return;
    const q = this.q ?? 0;
    r.start = q - p * r.dur;
    this.hold = hold ? p : null;
    this.drawRoute(r, q);
    this.placePlane(r, q);
    if (r.wx) this.stepWeather(r, q);
  }

  // Playback speed: 1 = FLIGHT_SECONDS per flight. Keeps the plane where it is.
  setSpeed(s) {
    this.speed = s;
    const r = this.active;
    if (!r) return;
    const p = this.flightProgress();
    r.dur = FLIGHT_SECONDS / s;
    r.start = (this.q ?? 0) - p * r.dur;
  }

  // How far the plane is along the selected route, 0..1, on the world tick.
  flightProgress() {
    const r = this.active;
    if (!r) return null;
    return Math.max(0, Math.min(1, ((this.q ?? 0) - r.start) / r.dur));
  }

  // Weather around the ends of the selected route. Each site:
  // { lat, lon, cover 0..1, kind: clear|cloudy|fog|drizzle|rain|snow|storm, intensity 0..1 }
  setWeather(sites) {
    const r = this.active;
    if (!r) return;
    if (r.wx) { r.group.remove(r.wx.group); disposeTree(r.wx.group); }
    const group = new THREE.Group(), m = new THREE.Matrix4(), box = new THREE.BoxGeometry(1, 1, 1);
    const wet = (k) => ["drizzle", "rain", "snow", "storm"].includes(k);
    const built = sites.map((w, si) => {
      let seed = Math.abs(Math.round(w.lat * 1000 + w.lon * 37)) + 1;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const spread = (k) => [w.lat + (rnd() - 0.5) * 7 * k, w.lon + ((rnd() - 0.5) * 9 * k) / Math.max(0.3, Math.cos(w.lat * D2R))];
      const site = { kind: w.kind, drops: null, clouds: null, seed: si * 7.3 };

      // Cloud deck over the airport: more blocks for more cover, greyer when wet.
      const groups = w.kind === "fog" ? 0 : Math.round(w.cover * 9 + (wet(w.kind) ? 3 : 0));
      if (groups) {
        const parts = [];
        for (let g = 0; g < groups; g++) {
          const [la, lo] = spread(1);
          for (let k = 0; k < 4; k++) parts.push([la + (rnd() - 0.5) * 1.6, lo + (rnd() - 0.5) * 2.4, 0.5 + rnd() * 0.7]);
        }
        const dark = wet(w.kind) || w.cover > 0.85;
        const mat = new THREE.MeshLambertMaterial({
          color: w.kind === "storm" ? 0x6f7891 : dark ? 0xa7afc0 : 0xffffff,
          emissive: 0xffffff, emissiveIntensity: 0, transparent: true, opacity: 0.93,
        });
        const mesh = new THREE.InstancedMesh(box, mat, parts.length);
        parts.forEach(([la, lo, sz], i) => mesh.setMatrixAt(i, boxMatrix(la, lo, R + 1.55, sz, 0.26, sz * 0.8, m)));
        group.add(mesh);
        site.clouds = mesh;
      }

      // Fog: low, flat, see-through slabs hugging the ground.
      if (w.kind === "fog") {
        const mesh = new THREE.InstancedMesh(box, new THREE.MeshLambertMaterial({ color: 0xdfe5ee, transparent: true, opacity: 0.55 }), 18);
        for (let i = 0; i < 18; i++) {
          const [la, lo] = spread(0.6);
          mesh.setMatrixAt(i, boxMatrix(la, lo, R + 0.45, 0.9 + rnd(), 0.12, 0.7 + rnd() * 0.6, m));
        }
        group.add(mesh);
      }

      // Rain or snow falling from the deck to the ground.
      if (wet(w.kind)) {
        const snow = w.kind === "snow";
        const n = Math.round(30 + 70 * w.intensity);
        const mesh = new THREE.InstancedMesh(
          box, new THREE.MeshBasicMaterial({ color: snow ? 0xffffff : 0x9cc8ff, transparent: true, opacity: snow ? 0.95 : 0.8 }), n);
        site.drops = { mesh, snow, list: Array.from({ length: n }, () => [...spread(0.85), rnd()]) };
        group.add(mesh);
      }
      return site;
    });
    r.wx = { group, sites: built };
    r.group.add(group);
    this.stepWeather(r, this.q ?? 0);
  }

  stepWeather(r, q) {
    const m = new THREE.Matrix4();
    this.flash = false;
    for (const s of r.wx.sites) {
      if (s.drops) {
        const { mesh, snow, list } = s.drops;
        const speed = snow ? 0.28 : 1.1, top = R + 1.45, floor = R + 0.35;
        list.forEach(([la, lo, off], i) => {
          const f = (q * speed + off) % 1;
          const h = top - f * (top - floor);
          mesh.setMatrixAt(i, snow
            ? boxMatrix(la + Math.sin((q + off * 9) * 2) * 0.15, lo, h, 0.07, 0.07, 0.07, m)
            : boxMatrix(la, lo, h, 0.025, 0.22, 0.025, m));
        });
        mesh.instanceMatrix.needsUpdate = true;
      }
      if (s.kind === "storm" && s.clouds) {
        const on = !reduceMotion.matches && hash(Math.floor(q * TICK_HZ), s.seed) > 0.94;
        s.clouds.material.emissiveIntensity = on ? 0.9 : 0;
        if (on) this.flash = true;
      }
    }
  }

  addClouds() {
    const boxes = [];
    for (let k = 0; k < 46; k++) {
      const lat = (Math.random() * 2 - 1) * 65, lon = Math.random() * 360 - 180;
      const parts = 3 + Math.floor(Math.random() * 5);
      for (let p = 0; p < parts; p++) {
        boxes.push([lat + (Math.random() - 0.5) * 3, lon + (Math.random() - 0.5) * 5, 0.4 + Math.random() * 0.7]);
      }
    }
    const mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.82 }),
      boxes.length,
    );
    const m = new THREE.Matrix4();
    boxes.forEach(([lat, lon, s], i) => mesh.setMatrixAt(i, boxMatrix(lat, lon, R + 2.6, s, 0.22, s * 0.8, m)));
    this.clouds = mesh;
    this.scene.add(mesh);
  }

  setFlights(flights) {
    this.flights = flights.filter((f) => f.located);
    for (const c of [...this.routes.children]) { this.routes.remove(c); c.geometry.dispose(); }

    // All routes, as faint dotted block trails.
    const trails = this.flights.map((f) => arcPoints(f.from, f.to).pts);
    const count = trails.reduce((s, p) => s + Math.ceil(p.length / 2), 0);
    const dots = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.08, 0.08, 0.08),
      new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.55 }),
      Math.max(1, count),
    );
    const m = new THREE.Matrix4();
    let i = 0;
    for (const pts of trails) for (let k = 0; k < pts.length; k += 2) {
      m.makeTranslation(pts[k].x, pts[k].y, pts[k].z);
      dots.setMatrixAt(i++, m);
    }
    dots.count = i;
    this.routeDots = dots;
    this.routes.add(dots);

    // Every airport visited: a small white block tower.
    const airports = new Map();
    for (const f of this.flights) { airports.set(f.from.code, f.from); airports.set(f.to.code, f.to); }
    const towers = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshLambertMaterial({ color: 0xe9ecf5 }),
      Math.max(1, airports.size),
    );
    [...airports.values()].forEach((a, j) => towers.setMatrixAt(j, boxMatrix(a.lat, a.lon, R, 0.22, 0.9, 0.22, m)));
    towers.count = airports.size;
    this.routes.add(towers);
  }

  select(flight) {
    // The old route crumbles away instead of vanishing.
    const prev = this.active;
    if (prev) {
      prev.diedAt = this.q ?? 0;
      prev.scaleAtDeath = prev.scale.slice();
      this.dying.push(prev);
    }
    this.active = null;
    this.hold = null;
    this.plane.visible = false;
    this.labels.forEach((l) => (l.hidden = true));
    if (this.routeDots) this.routeDots.material.opacity = flight ? 0.22 : 0.55;

    if (!flight || !flight.located) { this.overview(); return; }

    const { pts, ang } = arcPoints(flight.from, flight.to);
    const group = new THREE.Group();
    const trail = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.15, 0.15, 0.15),
      new THREE.MeshBasicMaterial(),
      pts.length,
    );
    const m = new THREE.Matrix4(), col = new THREE.Color();
    const a = C("#ffb347"), b = C("#ff5d8f");
    const quats = pts.map((p, k) => {
      const next = pts[Math.min(k + 1, pts.length - 1)];
      m.lookAt(p, k < pts.length - 1 ? next : pts[k - 1], p.clone().normalize());
      trail.setColorAt(k, col.copy(a).lerp(b, k / (pts.length - 1)));
      return new THREE.Quaternion().setFromRotationMatrix(m);
    });
    group.add(trail);

    // Taller beacon towers at both ends; they stack up one layer per tick
    // and the coloured top blinks.
    const layers = [];
    const end = (ap, color) => {
      const top = new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.15 });
      const white = new THREE.MeshLambertMaterial({ color: 0xffffff });
      [[0.42, 0.35, white], [0.3, 0.35, white], [0.36, 0.3, top]].reduce((base, [w, h, mat], i) => {
        const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
        box.matrixAutoUpdate = false;
        group.add(box);
        layers.push({ box, ap, base, w, h, i, top: mat === top ? top : null });
        return base + h;
      }, R);
    };
    end(flight.from, 0xffb347);
    end(flight.to, 0xff5d8f);
    this.selection.add(group);

    this.labels[0].textContent = flight.from.code;
    this.labels[1].textContent = flight.to.code;
    this.labelPos = [toVec(flight.from.lat, flight.from.lon, R + 1.6), toVec(flight.to.lat, flight.to.lon, R + 1.6)];

    // Give a crumbling route a moment before the new one starts building.
    const born = (this.q ?? 0) + (prev ? 0.25 : 0);
    this.active = {
      group, trail, pts, quats, layers, born, start: born,
      scale: new Array(pts.length).fill(0), dur: FLIGHT_SECONDS / (this.speed ?? 1), diedAt: null,
    };
    this.drawRoute(this.active, this.q ?? 0);

    const mid = slerp(toVec(flight.from.lat, flight.from.lon), toVec(flight.to.lat, flight.to.lon), 0.5, ang).normalize();
    // Tilt the view toward the equator so the arc's height is visible.
    const south = new V3(0, -1, 0).addScaledVector(mid, mid.y);
    if (south.lengthSq() > 1e-4) mid.addScaledVector(south.normalize(), 0.3).normalize();
    this.focus(mid, Math.min(64, R + 16 + ang * 12));
    this.controls.autoRotate = false;
  }

  // Sets trail and beacon block sizes for world time q.
  drawRoute(r, q) {
    const n = r.pts.length - 1, m = new THREE.Matrix4(), s = new V3();
    const dying = r.diedAt !== null, sinceDeath = q - r.diedAt;
    r.pts.forEach((p, k) => {
      let sc;
      if (dying) {
        // Crumble from both ends toward the middle.
        const order = Math.min(k, n - k) / (n / 2);
        sc = r.scaleAtDeath[k] * shrink(sinceDeath - order * 0.6);
      } else {
        sc = pop(q - r.start - (k / n) * r.dur);
      }
      r.scale[k] = sc;
      r.trail.setMatrixAt(k, m.compose(p, r.quats[k], s.setScalar(Math.max(1e-4, sc))));
    });
    r.trail.instanceMatrix.needsUpdate = true;

    const blinkOn = Math.floor(q * 2) % 2 === 1;
    for (const L of r.layers) {
      const k = dying ? shrink(sinceDeath - (2 - L.i) * 0.1) : pop(q - r.born - L.i * 0.18);
      L.box.matrix.copy(boxMatrix(L.ap.lat, L.ap.lon, L.base, L.w, Math.max(1e-4, L.h * k), L.w));
      if (L.top) L.top.emissiveIntensity = blinkOn && !reduceMotion.matches ? 0.9 : 0.15;
    }
  }

  // Plane hops from trail block to trail block, bobbing one notch every other beat.
  placePlane(r, q) {
    const n = r.pts.length - 1, t = q - r.start;
    this.plane.visible = t >= 0;
    if (t < 0) return;
    const k = Math.min(n, Math.round(Math.min(1, t / r.dur) * n));
    const pos = r.pts[k].clone();
    const heading = k < n ? r.pts[k + 1].clone().sub(r.pts[k]) : r.pts[n].clone().sub(r.pts[n - 1]);
    if (!reduceMotion.matches && Math.floor(q * 4) % 2) pos.addScaledVector(pos.clone().normalize(), 0.08);
    this.plane.position.copy(pos);
    this.plane.up.copy(pos).normalize();
    this.plane.lookAt(heading.add(pos));
  }

  // Everything in the world advances here, once per 12 Hz tick.
  stepWorld(q) {
    if (this.intro) this.stepIntro(q);

    if (this.clouds) {
      this.clouds.rotation.y = q * 0.012;
      const flicker = !reduceMotion.matches && hash(Math.floor(q * 3), 1) > 0.5;
      this.clouds.material.opacity = flicker ? 0.74 : 0.82;
    }

    const act = this.active;
    if (act) {
      // Replay the flight after a short hold: the trail rebuilds, beacons stay.
      if (this.hold != null) act.start = q - this.hold * act.dur; // paused by the scrubber
      else if (q - act.start > act.dur + 1.2) act.start = q;
      this.drawRoute(act, q);
      this.placePlane(act, q);
      if (act.wx) this.stepWeather(act, q);
    } else this.flash = false;

    this.dying = this.dying.filter((r) => {
      const gone = reduceMotion.matches || q - r.diedAt > 1.0;
      if (gone) { this.selection.remove(r.group); disposeTree(r.group); }
      else this.drawRoute(r, q);
      return !gone;
    });
  }
  overview() {
    const dir = new V3();
    for (const f of this.flights || []) dir.add(toVec(f.from.lat, f.from.lon)).add(toVec(f.to.lat, f.to.lon));
    this.focus(dir.lengthSq() > 0.01 ? dir.normalize() : this.camera.position.clone().normalize(), 40);
    this.controls.autoRotate = true;
  }

  focus(dir, dist) {
    const from = this.camera.position.clone();
    this.tween = { fromDir: from.clone().normalize(), fromDist: from.length(), toDir: dir.clone(), toDist: dist, t: 0 };
  }

  setPixelScale(k) {
    this.pixelScale = k;
    this.resize();
  }

  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) / this.pixelScale);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  frame() {
    const dt = Math.min(0.05, this.clock.getDelta());

    // Camera: smooth, every frame.
    if (this.tween) {
      const tw = this.tween;
      tw.t = Math.min(1, tw.t + dt / 1.4);
      const e = tw.t < 0.5 ? 2 * tw.t * tw.t : 1 - (-2 * tw.t + 2) ** 2 / 2;
      const d = slerp(tw.fromDir, tw.toDir, e, tw.fromDir.angleTo(tw.toDir)).normalize();
      this.camera.position.copy(d.multiplyScalar(tw.fromDist + (tw.toDist - tw.fromDist) * e));
      if (tw.t >= 1) this.tween = null;
    }
    this.controls.update();

    // World: stepped, on the 12 Hz tick.
    this.wt += dt;
    const tick = Math.floor(this.wt * TICK_HZ);
    if (tick !== this.lastTick) {
      this.lastTick = tick;
      this.q = tick / TICK_HZ;
      this.stepWorld(this.q);
    }

    const act = this.active;
    if (this.labelPos && act) {
      const camDir = this.camera.position.clone().normalize();
      const w = this.el.clientWidth, h = this.el.clientHeight;
      this.labelPos.forEach((p, i) => {
        const el = this.labels[i];
        const visible = p.clone().normalize().dot(camDir) > 0.12;
        el.hidden = !visible;
        if (!visible) return;
        const s = p.clone().project(this.camera);
        el.style.transform = `translate(${((s.x + 1) / 2) * w}px, ${((1 - s.y) / 2) * h}px) translate(-50%, -100%)`;
      });
    }

    this.onFrame?.();
    this.renderer.render(this.scene, this.camera);
  }

  // Screen position of the plane, or null when it is hidden or behind the globe.
  planeOnScreen() {
    if (!this.active || !this.plane.visible) return null;
    const p = this.plane.position;
    if (p.clone().normalize().dot(this.camera.position.clone().normalize()) < 0.15) return null;
    const s = p.clone().project(this.camera);
    return { x: ((s.x + 1) / 2) * this.el.clientWidth, y: ((1 - s.y) / 2) * this.el.clientHeight };
  }
}
