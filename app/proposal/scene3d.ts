// 3D view of the Proposal: the site (ground, roads, green, water, existing buildings) and the proposed
// masses in one three.js scene, turned freely with the mouse (left drag orbit, right drag pan, wheel zoom).
// World axes: x = site east, y = up, z = −site north (metres). Existing buildings are one merged mesh; buildings hidden by
// the boundary leave its index buffer (no rebuild). Masses are rebuilt on each edit (a few prisms). Drawn on demand only.
// Edits from the 3D view go through the 2D editor (ext* methods), so both views share one set of tools and one document.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { hiddenIds, massRing } from "../core/proposal.ts";
import { Chip, ringCentroid, type Editor } from "./editor.ts";

type Pt = [number, number];
export const polysOf = (g: any): Pt[][][] => (g?.type === "Polygon" ? [g.coordinates] : g?.type === "MultiPolygon" ? g.coordinates : []);
export const open = (r: Pt[]) => (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r);
const area2 = (r: Pt[]) => { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return s; };
const rad = Math.PI / 180;

export const PAL = {
  paper: { bg: "#d6d2cb", ground: "#f1eee8", road: "#ffffff", green: "#cfe0bf", water: "#bcd5e6", bld: "#d9d4ca", hid: "#8d877c", ring: "#a8a196", acc: "#e4572e", edge: "#8f2f12", sel: "#1c1b19", hemi: 0xb9b2a4, hemiI: 1.5, sunI: 2.2 },
  dark: { bg: "#141416", ground: "#232427", road: "#34353a", green: "#2c3d32", water: "#24364a", bld: "#6b6c70", hid: "#9a978f", ring: "#55565a", acc: "#e4572e", edge: "#ffb79c", sel: "#f4f2ee", hemi: 0x30302c, hemiI: 1.0, sunI: 1.6 },
};
type Pal = typeof PAL.paper;

/** Prism (walls + roof) appended to flat arrays: positions, normals, indices. */
export function prism(rings: Pt[][], h: number, base: number, P: number[], N: number[], I: number[]) {
  if (h <= 0 || !rings.length) return;
  for (const r0 of rings) {
    const r = open(r0), ccw = area2(r) > 0;
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length];
      let nx = b[1] - a[1], ny = -(b[0] - a[0]);
      if (!ccw) (nx = -nx), (ny = -ny);
      const L = Math.hypot(nx, ny) || 1, v = P.length / 3;
      P.push(a[0], base, -a[1], b[0], base, -b[1], b[0], base + h, -b[1], a[0], base + h, -a[1]);
      for (let k = 0; k < 4; k++) N.push(nx / L, 0, -ny / L);
      // outward wall faces the viewer: winding CCW seen from outside
      if (ccw) I.push(v, v + 1, v + 2, v, v + 2, v + 3); else I.push(v, v + 2, v + 1, v, v + 3, v + 2);
    }
  }
  const outer = open(rings[0]), holes = rings.slice(1).map(open);
  const tri = THREE.ShapeUtils.triangulateShape(outer.map(([x, y]) => new THREE.Vector2(x, y)), holes.map((r) => r.map(([x, y]) => new THREE.Vector2(x, y))));
  const pts = [...outer, ...holes.flat()], v0 = P.length / 3;
  for (const [x, y] of pts) P.push(x, base + h, -y), N.push(0, 1, 0);
  for (const [a, b, c] of tri) {
    // roof seen from above: CCW in (x, −y) means CW in site axes
    const A = pts[a], B = pts[b], C = pts[c], s = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]);
    if (s > 0) I.push(v0 + a, v0 + b, v0 + c); else I.push(v0 + a, v0 + c, v0 + b);
  }
}
export function geomOf(P: number[], N: number[], I: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3));
  g.setIndex(I);
  return g;
}
function flat(rings: Pt[][][], y: number): THREE.BufferGeometry {
  const shapes = rings.map((poly) => {
    const s = new THREE.Shape(open(poly[0]).map(([x, yy]) => new THREE.Vector2(x, yy)));
    s.holes = poly.slice(1).map((h) => new THREE.Path(open(h).map(([x, yy]) => new THREE.Vector2(x, yy))));
    return s;
  });
  const g = new THREE.ShapeGeometry(shapes);
  g.rotateX(-Math.PI / 2); g.translate(0, y, 0);
  return g;
}

export class Scene3D {
  r: THREE.WebGLRenderer; cam: THREE.PerspectiveCamera; ctl: OrbitControls;
  /** CPU time of the last frames, ms (orbit check) */
  frames: number[] = []; lastMs = 0; updMs = 0;
  az = 35; el = 36;
  private sc = new THREE.Scene(); private pal: Pal;
  private mats: Record<string, THREE.Material> = {};
  private bld!: THREE.Mesh; private bldIdx!: Uint32Array; private ranges: [number, number][] = []; private ids: string[] = []; private hidKey = "\u0000";
  /** drawn index buffer → building: [first index, count, building #] in draw order (hidden buildings left out) */
  private cur: [number, number, number][] = [];
  /** roof under the pointer (Phác, Select / Height tool): "m:<mass id>" | "b:<building #>"; its light roof sits in hl */
  private hov: string | null = null; private hovAt: { c: THREE.Vector3; txt: [string, string] } | null = null;
  private hl = new THREE.Group(); private chip: Chip; hoverMs = 0;
  private hid = new THREE.Group(); private masses = new THREE.Group(); private over = new THREE.Group();
  private hemi: THREE.HemisphereLight; private sun: THREE.DirectionalLight;
  private raf = 0; private ro: ResizeObserver; private ray = new THREE.Raycaster();
  private drag: null | { x: number; y: number; moved: boolean; took: boolean } = null;
  private locked = false;
  /** pad(): room kept by floating panels [left, top, right, bottom] px — the view centres in the rest */
  constructor(private host: HTMLElement, private site: any, private ed: Editor, dark: boolean, private pad: () => [number, number, number, number] = () => [0, 0, 0, 0]) {
    this.pal = dark ? PAL.dark : PAL.paper;
    this.r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.r.domElement.className = "pe-3d";
    host.append(this.r.domElement);
    this.cam = new THREE.PerspectiveCamera(34, 1, 1, 8000);
    this.ctl = new OrbitControls(this.cam, this.r.domElement);
    this.ctl.maxPolarAngle = 88 * rad; this.ctl.minDistance = 30; this.ctl.maxDistance = 3000;
    // orbit / pan / zoom hides the roof chip (it comes back on the next move)
    this.ctl.addEventListener("change", () => { if (this.hov) this.setHover(null, false); this.req(); });
    this.hemi = new THREE.HemisphereLight(0xffffff, this.pal.hemi, this.pal.hemiI);
    this.sun = new THREE.DirectionalLight(0xfff4e0, this.pal.sunI);
    const R = (site.frame?.radius_m ?? 400) + 60;
    Object.assign(this.sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 10, far: 4000 });
    this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0005; this.sun.shadow.camera.updateProjectionMatrix();
    this.sc.add(this.hemi, this.sun, this.sun.target, this.hid, this.masses, this.over, this.hl);
    this.chip = new Chip(host);
    this.build();
    this.setSun(null);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize(); this.home();
    // edits in 3D: decided before OrbitControls sees the pointer (capture on the host)
    host.addEventListener("pointerdown", (e) => this.down(e), true);
    host.addEventListener("pointermove", (e) => this.move(e), true);
    host.addEventListener("pointerup", (e) => this.up(e), true);
    host.addEventListener("pointerleave", () => this.setHover(null));
    host.addEventListener("dblclick", (e) => { if (this.ed.draftLen >= 3) (e.preventDefault(), this.ed.finishDraft()); });
  }
  dispose() {
    cancelAnimationFrame(this.raf); this.ro.disconnect(); this.ctl.dispose(); this.chip.remove();
    this.sc.traverse((o: any) => o.geometry?.dispose?.());
    Object.values(this.mats).forEach((m) => m.dispose());
    this.r.dispose(); this.r.forceContextLoss?.(); this.r.domElement.remove();
  }
  private mat(k: string, f: () => THREE.Material) { return (this.mats[k] ??= f()); }

  // ---------- static site ----------
  private build() {
    const s = this.site, P = this.pal;
    const R = (s.frame?.radius_m ?? 400) + (s.frame?.buffer_m ?? 0);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(R, 96).rotateX(-Math.PI / 2), this.mat("ground", () => new THREE.MeshLambertMaterial({ color: P.ground })));
    ground.receiveShadow = true; ground.name = "ground";
    const lay = (rings: Pt[][][], y: number, k: string, c: string) => { if (!rings.length) return; const m = new THREE.Mesh(flat(rings, y), this.mat(k, () => new THREE.MeshLambertMaterial({ color: c }))); m.receiveShadow = true; this.sc.add(m); };
    this.sc.add(ground);
    lay(polysOf(s.road_area?.geometry), 0.05, "road", P.road);
    lay((s.green ?? []).flatMap((g: any) => polysOf(g.geometry)), 0.08, "green", P.green);
    lay((s.water ?? []).flatMap((g: any) => polysOf(g.geometry)), 0.09, "water", P.water);
    const fr = s.frame?.radius_m ?? 400;
    const circ = new THREE.BufferGeometry().setFromPoints([...Array(181)].map((_, i) => new THREE.Vector3(Math.cos((i / 90) * Math.PI) * fr, 0.3, Math.sin((i / 90) * Math.PI) * fr)));
    this.sc.add(new THREE.Line(circ, this.mat("ring", () => new THREE.LineBasicMaterial({ color: P.ring }))));
    // existing buildings: one mesh, one index range per building
    const Pp: number[] = [], N: number[] = [], I: number[] = [];
    for (const b of s.buildings) {
      if (!(b.height_m > 0)) continue;
      const i0 = I.length;
      for (const poly of polysOf(b.footprint)) prism(poly, b.height_m, 0, Pp, N, I);
      this.ranges.push([i0, I.length - i0]); this.ids.push(b.id);
    }
    this.cur = this.ranges.map(([a, c], i) => [a, c, i]);
    const g = geomOf(Pp, N, I);
    this.bldIdx = Uint32Array.from(I);
    this.bld = new THREE.Mesh(g, this.mat("bld", () => new THREE.MeshLambertMaterial({ color: P.bld })));
    this.bld.castShadow = this.bld.receiveShadow = true;
    this.sc.add(this.bld);
    this.sc.background = new THREE.Color(P.bg);
  }
  setDark(dark: boolean) {
    const P = (this.pal = dark ? PAL.dark : PAL.paper);
    const set = (k: string, c: string) => (this.mats[k] as any)?.color.set(c);
    set("ground", P.ground); set("road", P.road); set("green", P.green); set("water", P.water); set("bld", P.bld); set("ring", P.ring); set("hid", P.hid);
    set("acc", P.acc); set("edge", P.edge); set("sel", P.sel); set("draft", P.acc); set("ranh", P.acc);
    this.sc.background = new THREE.Color(P.bg);
    this.hemi.groundColor.set(P.hemi);
    this.setSun(this.sunVec);
  }
  /** Locked views: light from the real sun (shadow vec per metre of height, as core sunAt), shadows on. Sketch: fixed light, no shadows. */
  private sunVec: Pt | null = null;
  setSun(vec: Pt | null) {
    this.sunVec = vec;
    const T = this.ctl.target;
    let d: THREE.Vector3;
    if (vec) {
      // shadow falls along vec (per metre of height): the sun is opposite, at altitude atan(1/|vec|)
      const L = Math.hypot(vec[0], vec[1]) || 1e-6;
      d = new THREE.Vector3(-vec[0], 1, vec[1]).normalize(); void L;
    } else d = new THREE.Vector3(-0.55, 0.75, -0.45).normalize();
    this.sun.position.set(T.x + d.x * 1500, d.y * 1500, T.z + d.z * 1500);
    this.sun.target.position.set(T.x, 0, T.z);
    this.locked = !!vec;
    // locked: less sky, more sun — at the sketch balance the cast shadows on the pale ground were ~5 % darker (unreadable)
    this.sun.intensity = this.pal.sunI * (this.locked ? 1.4 : 1);
    this.hemi.intensity = this.pal.hemiI * (this.locked ? 0.55 : 1);
    this.r.shadowMap.enabled = this.locked;
    this.sun.castShadow = this.locked;
    this.r.shadowMap.needsUpdate = true;
    for (const m of Object.values(this.mats)) m.needsUpdate = true;
    this.req();
  }

  // ---------- proposal ----------
  /** Masses, boundary, hidden buildings, draft line: after any edit (C1 counts this). */
  update() {
    const t0 = performance.now(), P = this.pal, p = this.ed.p, fh = p.floor_height_m;
    this.setHover(null, false);
    const hid = new Set(hiddenIds(this.site, p)), key = [...hid].join(",");
    if (key !== this.hidKey) {
      this.hidKey = key;
      const out = new Uint32Array(this.bldIdx.length);
      let n = 0;
      const lines: number[] = [];
      this.cur = [];
      for (let i = 0; i < this.ranges.length; i++) {
        const [a, c] = this.ranges[i];
        if (hid.has(this.ids[i])) continue;
        out.set(this.bldIdx.subarray(a, a + c), n); this.cur.push([n, c, i]); n += c;
      }
      for (const b of this.site.buildings) if (hid.has(b.id)) for (const poly of polysOf(b.footprint)) for (const r of poly) { const q = open(r); for (let i = 0; i < q.length; i++) { const a = q[i], c = q[(i + 1) % q.length]; lines.push(a[0], 0.25, -a[1], c[0], 0.25, -c[1]); } }
      this.bld.geometry.setIndex(new THREE.BufferAttribute(out.subarray(0, n), 1));
      this.clear(this.hid);
      if (lines.length) { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(lines, 3)); this.hid.add(new THREE.LineSegments(g, this.mat("hid", () => new THREE.LineBasicMaterial({ color: P.hid })))); }
    }
    this.clear(this.masses); this.clear(this.over);
    const acc = this.mat("acc", () => new THREE.MeshLambertMaterial({ color: P.acc }));
    for (const m of p.masses) {
      const Pp: number[] = [], N: number[] = [], I: number[] = [];
      prism([massRing(m)], m.height_m ?? m.floors * fh, 0, Pp, N, I);
      const mesh = new THREE.Mesh(geomOf(Pp, N, I), acc);
      mesh.castShadow = mesh.receiveShadow = true; mesh.userData.id = m.id;
      this.masses.add(mesh);
      const on = m.id === this.ed.sel;
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 20), this.mat(on ? "sel" : "edge", () => new THREE.LineBasicMaterial({ color: on ? P.sel : P.edge })));
      this.over.add(e);
    }
    const ring = (pts: Pt[], k: string, close: boolean, y = 0.4) => {
      if (pts.length < 2) return;
      const g = new THREE.BufferGeometry().setFromPoints([...pts, ...(close ? [pts[0]] : [])].map(([x, yy]) => new THREE.Vector3(x, y, -yy)));
      const l = new THREE.Line(g, this.mat(k, () => new THREE.LineDashedMaterial({ color: P.acc, dashSize: 3, gapSize: 2 })));
      l.computeLineDistances(); this.over.add(l);
    };
    if (p.boundary) ring(open(p.boundary.coordinates[0]), "ranh", true);
    const dr = this.ed.draftPts();
    if (dr.length) ring(dr, "draft", false, 0.6);
    this.updMs = performance.now() - t0;
    this.render();
  }
  private clear(g: THREE.Group) { for (const o of [...g.children]) { (o as any).geometry?.dispose(); g.remove(o); } }

  // ---------- camera ----------
  private focus(): { c: Pt; span: number } {
    const p = this.ed.p, pts: Pt[] = [...(p.boundary?.coordinates[0] ?? []), ...p.masses.flatMap((m: any) => massRing(m))];
    if (pts.length < 2) return { c: [0, 0], span: 250 };
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return { c: [(x0 + x1) / 2, (y0 + y1) / 2], span: Math.max(x1 - x0, y1 - y0, 60) };
  }
  /** Default view: from the south-west-ish (az 35° from south, 36° up), framed on the boundary + masses; at least 620 m away. */
  home() {
    const { c, span } = this.focus();
    const d = Math.max(620, span * 7), az = this.az * rad, el = this.el * rad;
    this.ctl.target.set(c[0], 0, -c[1]);
    this.cam.position.set(c[0] + d * Math.sin(az) * Math.cos(el), d * Math.sin(el), -c[1] + d * Math.cos(az) * Math.cos(el));
    this.ctl.update(); this.setSun(this.sunVec);
  }
  /** Same direction, closer / farther so the boundary + masses fill the view. */
  fit() {
    const { c, span } = this.focus(), dir = this.cam.position.clone().sub(this.ctl.target).normalize();
    this.ctl.target.set(c[0], 0, -c[1]);
    this.cam.position.copy(this.ctl.target).addScaledVector(dir, Math.max(620, span * 7));
    this.ctl.update();
  }
  relayout() { this.resize(); }
  private resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.r.setSize(w, h, false); this.r.domElement.style.width = "100%"; this.r.domElement.style.height = "100%";
    this.cam.aspect = w / h;
    const [l, t, r, b] = this.pad(), dx = (l - r) / 2, dy = (t - b) / 2;
    if (dx || dy) this.cam.setViewOffset(w, h, -dx, -dy, w, h); else this.cam.clearViewOffset();
    this.cam.updateProjectionMatrix(); this.render();
  }
  req() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.render(); }); }
  render() {
    const t = performance.now();
    this.r.render(this.sc, this.cam);
    this.lastMs = performance.now() - t;
    this.frames.push(this.lastMs); if (this.frames.length > 400) this.frames.shift();
  }

  // ---------- pointer: tools of the editor on the ground plane ----------
  private hit(e: PointerEvent | MouseEvent): { at: Pt | null; id: string | null } {
    const b = this.r.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1), this.cam);
    const m = this.ray.intersectObjects(this.masses.children, false)[0];
    const g = new THREE.Vector3(), ok = this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), g);
    return { at: ok ? [g.x, -g.z] : null, id: (m?.object.userData.id as string) ?? null };
  }
  /** The small corner view is for looking around: a drawing tool must not take points there (they land far from the site). */
  private get noDraw() { const t = this.ed.tool; return this.host.classList.contains("pip") && (t === "ranh" || t === "poly" || t === "box"); }
  private down(e: PointerEvent) {
    if (e.button !== 0) return;
    const { at, id } = this.hit(e);
    const took = this.ed.extDown(at, id, e.clientY);
    this.drag = { x: e.clientX, y: e.clientY, moved: false, took };
    if (took) { this.ctl.enabled = false; this.host.setPointerCapture(e.pointerId); }
  }
  private move(e: PointerEvent) {
    const d = this.drag;
    if (!d) {
      if (this.noDraw) return;
      if (this.ed.draftLen || this.ed.tool === "ranh" || this.ed.tool === "poly") { const { at } = this.hit(e); this.ed.extHover(at, this.ppm(at), e.altKey); }
      else if (!e.buttons && this.ed.view === "phac" && (this.ed.tool === "sel" || this.ed.tool === "h")) this.hoverAt(e);
      else if (this.hov) this.setHover(null);
      return;
    }
    if (this.hov) this.setHover(null);
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) d.moved = true;
    if (d.took) { const { at } = this.hit(e); this.ed.extMove(at, e.clientY, e.shiftKey); }
  }
  private up(e: PointerEvent) {
    const d = this.drag;
    this.drag = null; this.ctl.enabled = true;
    if (!d || this.noDraw) return;
    const { at, id } = this.hit(e);
    this.ed.extUp(at, id, d.moved, d.took, this.ppm(at), e.altKey);
  }
  // ---------- hover: light the roof under the pointer + chip (v0.2.1) ----------
  /** The nearest roof / wall under the pointer: a proposed mass, else an existing building in front of it. */
  private hoverAt(e: PointerEvent) {
    const t0 = performance.now(), b = this.r.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1), this.cam);
    const m = this.ray.intersectObjects(this.masses.children, false)[0], x = this.ray.intersectObject(this.bld, false)[0];
    let key: string | null = null;
    if (m && (!x || m.distance <= x.distance + 0.01)) key = `m:${m.object.userData.id}`;
    else if (x?.faceIndex != null) { const i = this.bldAt(x.faceIndex * 3); if (i >= 0) key = `b:${i}`; }
    this.hoverMs = performance.now() - t0;
    if (key !== this.hov) this.setHover(key);
  }
  /** Building # of a position in the drawn index buffer (binary search over cur). */
  private bldAt(k: number): number {
    let lo = 0, hi = this.cur.length - 1;
    while (lo <= hi) { const mid = (lo + hi) >> 1, [a, c, i] = this.cur[mid]; if (k < a) hi = mid - 1; else if (k >= a + c) lo = mid + 1; else return i; }
    return -1;
  }
  private setHover(key: string | null, draw = true) {
    if (key === this.hov && (key || !this.chip.on)) return;
    this.hov = key; this.hovAt = null; this.clear(this.hl); this.chip.hide();
    if (key) {
      let polys: Pt[][][] = [], h = 0, txt: [string, string] = ["", ""], col = "#ffd27a", op = 0.55;
      if (key[0] === "m") {
        const m = this.ed.p.masses.find((q: any) => q.id === key.slice(2));
        if (m) (polys = [[massRing(m)]]), (h = m.height_m ?? m.floors * this.ed.p.floor_height_m), (txt = this.ed.chipOf(m));
      } else {
        const b = this.site.buildings.find((q: any) => q.id === this.ids[Number(key.slice(2))]);
        if (b) (polys = polysOf(b.footprint)), (h = b.height_m), (txt = this.ed.chipOfBld(b)), (col = "#9fd0ff"), (op = 0.45);
      }
      if (polys.length) {
        // light roof just above the real one (no z-fight); its outline drawn through whatever stands in front (sketch p1),
        // so a roof half hidden by a neighbour still reads as one building
        const fill = this.mat(`hl${col}`, () => new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
        this.hl.add(new THREE.Mesh(flat(polys, h + 0.05), fill));
        for (const poly of polys) {
          const r = open(poly[0]), g = new THREE.BufferGeometry().setFromPoints([...r, r[0]].map(([px, py]) => new THREE.Vector3(px, h + 0.08, -py)));
          const l = new THREE.Line(g, this.mat(`hll${col}`, () => new THREE.LineBasicMaterial({ color: col, depthTest: false, transparent: true, opacity: 0.95 })));
          l.renderOrder = 10; this.hl.add(l);
        }
        const c = ringCentroid(polys[0][0]);
        this.hovAt = { c: new THREE.Vector3(c[0], h, -c[1]), txt };
        this.placeChip();
      }
    }
    if (draw) this.req();
  }
  private placeChip() {
    const a = this.hovAt;
    if (!a) return this.chip.hide();
    const v = a.c.clone().project(this.cam), w = this.r.domElement.clientWidth, hh = this.r.domElement.clientHeight;
    if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) return this.chip.hide();
    this.chip.show(((v.x + 1) / 2) * w, ((1 - v.y) / 2) * hh, a.txt);
  }
  /** Screen px per ground metre at a ground point (the larger of the two axes): snap radii stay in px in 3D. */
  private ppm(at: Pt | null): number {
    if (!at) return 0;
    const b = this.r.domElement.getBoundingClientRect(), P = (x: number, y: number) => new THREE.Vector3(x, 0, -y).project(this.cam);
    const o = P(at[0], at[1]), u = P(at[0] + 1, at[1]), v = P(at[0], at[1] + 1);
    const px = (a: THREE.Vector3) => Math.hypot(((a.x - o.x) * b.width) / 2, ((a.y - o.y) * b.height) / 2);
    return Math.max(px(u), px(v));
  }
}
