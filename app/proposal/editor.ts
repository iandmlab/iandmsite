// M10 Proposal editor (one toolset shared with the 3D view) — 2D plan in SVG, no map library. The Proposal document is the only state; the editor
// draws it over a simple base (existing buildings one grey, roads white, green / water light) and edits it in place.
// Geometry lives in one group in site metres (transform = pan / zoom, non-scaling strokes); handles and text are drawn in
// screen pixels on top. "phac" = sketch (no calculation) · "chot" = locked map with shadows at one clock time
// (core prismsOf / shadowPolys / roofShadows) · "so" = only what differs (shadow added / lost).
import { DEFAULT_METHOD, GLO30_METHOD } from "../../schema/index.ts";
import { hiddenIds, massRing, prismsOf, roofShadows, shadowPolys, type Prism } from "../core/proposal.ts";

type Pt = [number, number];
export type Tool = "sel" | "ranh" | "box" | "poly" | "h" | "del";
export type View = "phac" | "chot" | "so";
export type Pal = Record<"bg" | "bld" | "bld2" | "road" | "green" | "water" | "ink" | "mut" | "acc" | "shadow" | "edge" | "lost" | "hbg", string>;
export const PAL: Record<"paper" | "dark", Pal> = {
  paper: { bg: "#f4f2ed", bld: "#dcd8cf", bld2: "#d9d5cc", road: "#ffffff", green: "#dfe5d5", water: "#d3dee0", ink: "#1b1a19", mut: "#6f6b64", acc: "#e0522c", shadow: "#6f6a60", edge: "#a8a297", lost: "#3f9152", hbg: "#f4f2ed" },
  dark: { bg: "#17181a", bld: "#3c3d40", bld2: "#2c2d30", road: "#232427", green: "#1f2a22", water: "#1c2629", ink: "#ecebe8", mut: "#9a978f", acc: "#ff6a3d", shadow: "#000000", edge: "#55565a", lost: "#5cbf72", hbg: "#17181a" },
};
export const DEFAULT_FLOORS = 10;
const NS = "http://www.w3.org/2000/svg";
const ringsOf = (g: any): Pt[][] => (g?.type === "Polygon" ? g.coordinates : g?.type === "MultiPolygon" ? g.coordinates.flat() : []);
const f1 = (x: number) => (Math.round(x * 10) / 10).toString();
const r1 = (x: number) => Math.round(x * 10) / 10;
const r2 = (x: number) => Math.round(x * 100) / 100;
const dM = (rs: Pt[][]) => rs.map((r) => "M" + r.map((p) => `${f1(p[0])},${f1(p[1])}`).join("L") + "Z").join("");
const rad = Math.PI / 180;
const rot = ([x, y]: Pt, a: number): Pt => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
const signed = (r: Pt[]) => { let s = 0; for (let i = 0; i < r.length - 1; i++) s += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return s / 2; };
/** Area centroid of a closed ring. */
export function ringCentroid(r: Pt[]): Pt {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < r.length - 1; i++) { const c = r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; a += c; cx += (r[i][0] + r[i + 1][0]) * c; cy += (r[i][1] + r[i + 1][1]) * c; }
  if (Math.abs(a) < 1e-9) { const n = r.length - 1; return [r.slice(0, n).reduce((s, p) => s + p[0], 0) / n, r.slice(0, n).reduce((s, p) => s + p[1], 0) / n]; }
  return [cx / (3 * a), cy / (3 * a)];
}
const close = (pts: Pt[]): Pt[] => [...pts, [pts[0][0], pts[0][1]]];

/** Hover chip (v0.2.1): a white dot on the roof and a dark label beside it — "Tháp · 20 tầng" /
 *  "mái +66,0 m". HTML in the view host, pointer-events off; flips to the left near the right edge. Shared by 2D and 3D. */
export class Chip {
  private el = document.createElement("div"); private dot = document.createElement("div");
  private t = document.createElement("b"); private s = document.createElement("small");
  constructor(private host: HTMLElement) {
    this.el.className = "pe-chip"; this.dot.className = "pe-chip-dot";
    this.el.append(this.t, this.s); this.hide(); host.append(this.dot, this.el);
  }
  get on() { return this.el.style.display !== "none"; }
  show(x: number, y: number, [t, s]: [string, string]) {
    if (this.t.textContent !== t) this.t.textContent = t;
    if (this.s.textContent !== s) this.s.textContent = s;
    this.el.style.display = this.dot.style.display = "";
    this.dot.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
    const w = this.el.offsetWidth, W = this.host.clientWidth, left = x + 14 + w > W - 6 ? x - 14 - w : x + 14;
    this.el.style.transform = `translate(${left.toFixed(1)}px,${Math.max(4, y - 46).toFixed(1)}px)`;
  }
  hide() { this.el.style.display = this.dot.style.display = "none"; }
  remove() { this.el.remove(); this.dot.remove(); }
}

/** New, empty Proposal on a site (state sketch, 3,3 m per floor — the app's floor convention). */
export function newProposal(site: any, name = "Đề xuất 1"): any {
  return {
    kind: "proposal", schema_version: "1.0.0", id: "de-xuat-1", name, site_context: site.id, anchor: site.anchor,
    state: "sketch", confidence: "U", author: { kind: "user" }, boundary: null, hide_existing_inside: true, floor_height_m: 3.3, masses: [],
  };
}

/** Picking (measured 06.12, scripts/do_bat_diem.py): a handle is taken by distance, not by the drawn 8–9 px square —
 *  the nearest within HIT px (vertices / corners / knob before edge midpoints); an edit starts only after DRAG_PX of
 *  movement (a click never moves anything); the grabbed point keeps its offset to the pointer; while drawing or dragging
 *  a vertex it snaps to a vertex within SNAP_V px, else to an edge within SNAP_E px (Alt = no snap). */
const HIT = 12, HIT_MID = 10, DRAG_PX = 4, SNAP_V = 12, SNAP_E = 8;
type Arm = { sx: number; sy: number; live: boolean };
type Drag =
  | { k: "pan"; sx: number; sy: number; cx: number; cy: number; moved: boolean }
  | ({ k: "move"; id: string; at: Pt; p0: Pt } & Arm)
  | ({ k: "moveB"; at: Pt; ring0: Pt[][] } & Arm)
  | ({ k: "corner"; id: string; opp: Pt; off: Pt } & Arm)
  | ({ k: "rot"; id: string; a0: number; r0: number } & Arm)
  | ({ k: "vtx"; id: string; i: number; off: Pt } & Arm)
  | ({ k: "bvtx"; i: number; off: Pt; ins?: number } & Arm)
  | { k: "boxDraw"; a: Pt; b: Pt; sx: number; sy: number }
  | { k: "click"; sx: number; sy: number; moved: boolean; cx: number; cy: number }
  | { k: "height"; id: string; sy: number; f0: number; h0: number };

export type EditorOpts = {
  style: "paper" | "dark"; onChange: (what: "geom" | "sel" | "tool" | "view" | "draft") => void;
  /** floors suffix on the plan ("T" / "F") and the label of a new mass ("Khối" / "Mass") */
  words: () => { fl: string; mass: string; floors: string; roof: string; existing: string; en: boolean };
  /** room kept free by floating panels, px [left, top, right, bottom]: fit centres in the rest, scale bar sits inside */
  pad: () => [number, number, number, number];
  /** the plan sits in the small corner view: frame the boundary + masses tight (as sketch 2c), no 250 m floor */
  tight?: () => boolean;
};

export class Editor {
  p: any; site: any; tool: Tool = "sel"; sel: string | null = null; view: View = "phac";
  /** last full redraw of the dynamic layer, ms (C1: drag / edit ≤ 100 ms) */
  lastMs = 0; maxDragMs = 0;
  sun: { vec: Pt; up: boolean } = { vec: [0, 0], up: false };
  private host: HTMLElement; private svg: SVGSVGElement; private gm: SVGGElement; private gs: SVGGElement;
  private W = 800; private H = 700; private cx = 0; private cy = 0; private k = 3;
  private pal: Pal; private bldD: string[] = []; private bldIds: string[] = []; private hidKey = "";
  private drag: Drag | null = null; private draft: Pt[] = []; private hover: Pt | null = null;
  private raf = 0; private dirty = false; private emitGeom = false;
  private shadowKey = "";
  /** handles drawn last frame (svg px), the one under the pointer, the snap target shown */
  private hp: { h: string; x: number; y: number; mid: boolean }[] = []; private hot: string | null = null;
  private snapMark: { p: Pt; e: boolean } | null = null;
  /** mass under the pointer (Select / Height tool, not on a handle): outline + chip */
  private hov: string | null = null; private chip!: Chip;
  constructor(host: HTMLElement, site: any, p: any, private o: EditorOpts) {
    this.host = host; this.site = site; this.p = p; this.pal = PAL[o.style];
    host.innerHTML = "";
    this.svg = document.createElementNS(NS, "svg");
    this.svg.setAttribute("class", "pe-svg");
    this.svg.innerHTML = `<defs><pattern id="pe-hatch" patternUnits="userSpaceOnUse"><rect/><line/></pattern></defs>
      <rect class="pe-bg" x="0" y="0" width="100%" height="100%"/><g class="pe-m"></g><g class="pe-s"></g>`;
    this.gm = this.svg.querySelector(".pe-m")!; this.gs = this.svg.querySelector(".pe-s")!;
    host.append(this.svg);
    this.chip = new Chip(host);
    this.buildBase();
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize(); this.fit();
    this.svg.addEventListener("pointerdown", (e) => this.down(e));
    this.svg.addEventListener("pointermove", (e) => this.move(e));
    this.svg.addEventListener("pointerup", (e) => this.up(e));
    this.svg.addEventListener("pointercancel", () => (this.drag = null));
    this.svg.addEventListener("dblclick", (e) => { if (this.draft.length >= 3) (e.preventDefault(), this.finishDraft()); });
    this.svg.addEventListener("wheel", (e) => this.wheel(e), { passive: false });
    this.svg.addEventListener("pointerleave", () => { this.hover = null; if (this.draft.length || this.hov) (this.hov = null), this.req(); });
    // Alt = no snap (as in Rhino); releasing Alt alone would put the focus on the browser menu (Chrome / Windows)
    const alt = (e: KeyboardEvent) => { if (e.key !== "Alt") return; if (!this.host.isConnected) return window.removeEventListener("keyup", alt); if (this.view === "phac") e.preventDefault(); };
    window.addEventListener("keyup", alt);
  }

  // ---------- coordinates ----------
  // the view centre is the middle of the free area (outside the floating panels)
  private get ox() { const [l, , r] = this.o.pad(); return l + (this.W - l - r) / 2; }
  private get oy() { const [, t, , b] = this.o.pad(); return t + (this.H - t - b) / 2; }
  toM(sx: number, sy: number): Pt { return [this.cx + (sx - this.ox) / this.k, this.cy - (sy - this.oy) / this.k]; }
  toS(p: Pt): Pt { return [this.ox + (p[0] - this.cx) * this.k, this.oy - (p[1] - this.cy) * this.k]; }
  private ev(e: PointerEvent | WheelEvent | MouseEvent): [number, number] { const b = this.svg.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }
  private resize() { const b = this.host.getBoundingClientRect(); if (b.width && b.height) { this.W = b.width; this.H = b.height; this.req(); } }
  /** Frame the boundary + masses (or 250 m around the site centre). */
  fit() {
    const pts: Pt[] = [...(this.p.boundary?.coordinates[0] ?? []), ...this.p.masses.flatMap((m: any) => massRing(m))];
    const [l, t, r, b] = this.o.pad(), w = Math.max(80, this.W - l - r), h = Math.max(80, this.H - t - b);
    if (pts.length < 2) { this.cx = 0; this.cy = 0; this.k = Math.min(w, h) / 250; this.req(); return; }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    this.cx = (x0 + x1) / 2; this.cy = (y0 + y1) / 2;
    const tight = this.o.tight?.() ?? false, span = Math.max(x1 - x0, y1 - y0, 60) * (tight ? 1.7 : 2.6);
    this.k = Math.min(w, h) / Math.max(span, tight ? 100 : 250);
    this.req();
  }

  // ---------- base (once per site / style) ----------
  private buildBase() {
    const s = this.site;
    this.bldD = s.buildings.map((b: any) => dM(ringsOf(b.footprint)));
    this.bldIds = s.buildings.map((b: any) => b.id);
    this.hidKey = "\u0000";
    const roads = dM(ringsOf(s.road_area?.geometry)), green = dM((s.green ?? []).flatMap((x: any) => ringsOf(x.geometry))), water = dM((s.water ?? []).flatMap((x: any) => ringsOf(x.geometry)));
    this.gm.innerHTML = `<path class="b-green" d="${green}"/><path class="b-water" d="${water}"/><path class="b-road" d="${roads}" fill-rule="evenodd"/>
      <g class="sh"></g><path class="b-bld"/><g class="rf"></g><path class="b-hid" fill="none" stroke-dasharray="2 2"/><g class="dyn"></g>`;
    this.paint();
  }
  /** Colours of the static layers (style switch keeps geometry). */
  private paint() {
    const P = this.pal, q = (c: string) => this.gm.querySelector<SVGElement>(c)!;
    (this.svg.querySelector(".pe-bg") as SVGElement).setAttribute("fill", P.bg);
    q(".b-green").setAttribute("fill", P.green); q(".b-water").setAttribute("fill", P.water); q(".b-road").setAttribute("fill", P.road);
    const b = q(".b-bld");
    b.setAttribute("fill", this.view === "so" ? P.bld2 : P.bld);
    b.setAttribute("stroke", this.view === "chot" ? P.edge : "none"); b.setAttribute("stroke-width", "0.7"); b.setAttribute("vector-effect", "non-scaling-stroke");
    const h = q(".b-hid");
    h.setAttribute("stroke", P.mut); h.setAttribute("stroke-width", "0.8"); h.setAttribute("vector-effect", "non-scaling-stroke");
    h.style.display = this.view === "chot" ? "none" : "";
    const pat = this.svg.querySelector("#pe-hatch")!;
    pat.querySelector("rect")!.setAttribute("fill", P.acc); pat.querySelector("rect")!.setAttribute("fill-opacity", "0.14");
    pat.querySelector("line")!.setAttribute("stroke", P.acc);
  }
  setStyle(style: "paper" | "dark") { this.pal = PAL[style]; this.paint(); this.shadowKey = ""; this.req(); }
  setView(v: View) {
    if (v === this.view) return;
    this.view = v; this.drag = null; this.draft = []; this.hov = null;
    if (v !== "phac") { this.tool = "sel"; }
    this.paint(); this.shadowKey = ""; this.req(); this.o.onChange("view");
  }
  /** Sun for the locked views (shadow offset per metre of height). */
  setSun(vec: Pt, up: boolean) { this.sun = { vec, up }; this.shadowKey = ""; this.req(); }
  setTool(t: Tool) { this.tool = t; this.draft = []; this.hot = null; this.snapMark = null; this.hov = null; this.svg.style.cursor = ""; if (t !== "sel") this.sel = null; this.svg.dataset.tool = t; this.req(); this.o.onChange("tool"); }
  select(id: string | null) { this.sel = id; this.req(); this.o.onChange("sel"); }
  get mass(): any { return this.p.masses.find((m: any) => m.id === this.sel); }

  // ---------- edits (all go through here, then one redraw per frame) ----------
  changed() { this.p.state = "sketch"; this.emitGeom = true; this.req(); }
  nextId() { let i = 1; while (this.p.masses.some((m: any) => m.id === `m${i}`)) i++; return `m${i}`; }
  /** Direction of the boundary's longest edge (deg), so new boxes line up with the plot. */
  plotAngle(): number {
    const r: Pt[] | undefined = this.p.boundary?.coordinates[0];
    if (!r) return 0;
    let best = 0, a = 0;
    for (let i = 0; i < r.length - 1; i++) { const dx = r[i + 1][0] - r[i][0], dy = r[i + 1][1] - r[i][1], L = Math.hypot(dx, dy); if (L > best) { best = L; a = Math.atan2(dy, dx) / rad; } }
    a = ((a % 180) + 180) % 180; if (a > 90) a -= 180;
    return Math.round(a * 10) / 10;
  }
  addBox(at?: Pt, len = 30, wid = 20, rotDeg?: number) {
    const c = at ?? (this.p.boundary ? ringCentroid(this.p.boundary.coordinates[0]) : [this.cx, this.cy] as Pt);
    const id = this.nextId();
    this.p.masses.push({ id, label: `${this.o.words().mass} ${id.slice(1)}`, shape: "box", position: [r1(c[0]), r1(c[1])], rotation_deg: rotDeg ?? this.plotAngle(), length_m: r1(len), width_m: r1(wid), floors: DEFAULT_FLOORS });
    this.tool = "sel"; this.svg.dataset.tool = "sel"; this.sel = id;
    this.changed(); this.o.onChange("sel"); this.o.onChange("tool");
  }
  addPolygon(pts: Pt[]) {
    const ring = close(pts), c = ringCentroid(ring.slice());
    const id = this.nextId(), pos: Pt = [r1(c[0]), r1(c[1])];
    let loc = ring.map(([x, y]) => [r2(x - pos[0]), r2(y - pos[1])] as Pt);
    if (signed(loc) < 0) loc = loc.reverse();
    this.p.masses.push({ id, label: `${this.o.words().mass} ${id.slice(1)}`, shape: "polygon", position: pos, rotation_deg: 0, footprint: { type: "Polygon", coordinates: [loc] }, floors: DEFAULT_FLOORS });
    this.tool = "sel"; this.svg.dataset.tool = "sel"; this.sel = id;
    this.changed(); this.o.onChange("sel"); this.o.onChange("tool");
  }
  setBoundary(pts: Pt[] | null) {
    if (!pts) this.p.boundary = null;
    else { let r = close(pts.map(([x, y]) => [r2(x), r2(y)] as Pt)); if (signed(r) < 0) r = r.reverse(); this.p.boundary = { type: "Polygon", coordinates: [r] }; }
    this.tool = "sel"; this.svg.dataset.tool = "sel"; this.sel = pts ? "@ranh" : null;
    this.changed(); this.o.onChange("sel"); this.o.onChange("tool");
  }
  remove(id: string | null = this.sel) {
    if (!id) return;
    if (id === "@ranh") this.p.boundary = null;
    else this.p.masses = this.p.masses.filter((m: any) => m.id !== id);
    if (this.sel === id) this.sel = null;
    this.changed(); this.o.onChange("sel");
  }
  /** Box ⇄ polygon (polygon → box = its bounding box in the mass's own axes). */
  convert(m: any, shape: "box" | "polygon") {
    if (m.shape === shape) return;
    if (shape === "polygon") {
      const L = m.length_m / 2, W = m.width_m / 2;
      m.footprint = { type: "Polygon", coordinates: [[[-L, -W], [L, -W], [L, W], [-L, W], [-L, -W]]] };
      delete m.length_m; delete m.width_m;
    } else {
      const r: Pt[] = m.footprint.coordinates[0];
      const xs = r.map((p) => p[0]), ys = r.map((p) => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const off = rot([(x0 + x1) / 2, (y0 + y1) / 2], m.rotation_deg * rad);
      m.position = [r1(m.position[0] + off[0]), r1(m.position[1] + off[1])];
      m.length_m = r1(x1 - x0); m.width_m = r1(y1 - y0);
      delete m.footprint;
    }
    m.shape = shape;
    this.changed();
  }

  // ---------- pointer ----------
  private down(e: PointerEvent) {
    if (e.button !== 0 && e.button !== 1) return;
    const [sx, sy] = this.ev(e), at = this.toM(sx, sy);
    const t = e.target as Element;
    const mEl = t.closest("[data-m]") as SVGElement | null, bEl = t.closest("[data-bnd]");
    this.svg.setPointerCapture(e.pointerId);
    this.maxDragMs = 0;
    const edit = this.view === "phac";
    if (e.button === 1 || !edit) { this.drag = { k: "pan", sx, sy, cx: this.cx, cy: this.cy, moved: false }; return; }
    if (this.tool === "sel") {
      const k = this.pick(sx, sy), arm = { sx, sy, live: false };
      if (k) {
        const m = this.mass, off = (p: Pt): Pt => [p[0] - at[0], p[1] - at[1]];
        if (k === "rot" && m) this.drag = { k: "rot", id: m.id, a0: Math.atan2(at[1] - m.position[1], at[0] - m.position[0]) / rad, r0: m.rotation_deg, ...arm };
        else if (k[0] === "c" && m) { const ring = massRing(m), i = Number(k.slice(1)); this.drag = { k: "corner", id: m.id, opp: ring[(i + 2) % 4], off: off(ring[i]), ...arm }; }
        else if (k[0] === "v" && m) { const i = Number(k.slice(1)); this.drag = { k: "vtx", id: m.id, i, off: off(this.vtxW(m, i)), ...arm }; }
        else if (k[0] === "b") { const i = Number(k.slice(1)); this.drag = { k: "bvtx", i, off: off(this.p.boundary.coordinates[0][i]), ...arm }; }
        else if (k[0] === "i") { // a boundary vertex is inserted at this edge midpoint once the drag really starts
          const i = Number(k.slice(1)), r: Pt[] = this.p.boundary.coordinates[0];
          this.drag = { k: "bvtx", i: i + 1, ins: i, off: off([(r[i][0] + r[i + 1][0]) / 2, (r[i][1] + r[i + 1][1]) / 2]), ...arm };
        }
        if (this.drag) { this.hot = k; return; }
      }
      if (mEl) {
        const id = mEl.dataset.m!;
        if (this.sel !== id) this.select(id);
        this.drag = { k: "move", id, at, p0: [...this.mass.position] as Pt, ...arm };
        return;
      }
      if (bEl && this.p.boundary) {
        if (this.sel !== "@ranh") this.select("@ranh");
        this.drag = { k: "moveB", at, ring0: this.p.boundary.coordinates.map((r: Pt[]) => r.map((p) => [...p] as Pt)), ...arm };
        return;
      }
      if (this.sel) this.select(null);
      this.drag = { k: "pan", sx, sy, cx: this.cx, cy: this.cy, moved: false };
      return;
    }
    if (this.tool === "del") { if (mEl) this.remove(mEl.dataset.m!); else if (bEl) this.remove("@ranh"); return; }
    if (this.tool === "h") {
      if (mEl) { this.heightDrag(mEl.dataset.m!, sy); return; }
      this.drag = { k: "pan", sx, sy, cx: this.cx, cy: this.cy, moved: false }; return;
    }
    if (this.tool === "box") { const a = this.snapPt(at, e.altKey, null); this.drag = { k: "boxDraw", a, b: a, sx, sy }; return; }
    // ranh / poly: a click adds a point, a drag pans
    this.drag = { k: "click", sx, sy, moved: false, cx: this.cx, cy: this.cy };
  }
  private move(e: PointerEvent) {
    const [sx, sy] = this.ev(e), at = this.toM(sx, sy);
    const d = this.drag;
    if (!d) { this.hoverAt(e, sx, sy, at); return; }
    if ("live" in d && !d.live) {
      if (Math.hypot(sx - d.sx, sy - d.sy) < DRAG_PX) return;
      d.live = true;
      if (d.k === "bvtx" && d.ins != null) { const r: Pt[] = this.p.boundary.coordinates[0], i = d.ins; r.splice(i + 1, 0, [r2((r[i][0] + r[i + 1][0]) / 2), r2((r[i][1] + r[i + 1][1]) / 2)]); }
    }
    const t0 = performance.now();
    switch (d.k) {
      case "pan": case "click": {
        if (Math.hypot(sx - d.sx, sy - d.sy) > 4) d.moved = true;
        if (d.moved) { this.cx = d.cx - (sx - d.sx) / this.k; this.cy = d.cy + (sy - d.sy) / this.k; this.req(); }
        return;
      }
      case "move": {
        const m = this.p.masses.find((x: any) => x.id === d.id);
        m.position = [r1(d.p0[0] + at[0] - d.at[0]), r1(d.p0[1] + at[1] - d.at[1])];
        break;
      }
      case "moveB": {
        const dx = at[0] - d.at[0], dy = at[1] - d.at[1];
        this.p.boundary.coordinates = d.ring0.map((r) => r.map(([x, y]) => [r1(x + dx), r1(y + dy)]));
        break;
      }
      case "corner": {
        const m = this.p.masses.find((x: any) => x.id === d.id), a = m.rotation_deg * rad;
        const q = this.snapPt([at[0] + d.off[0], at[1] + d.off[1]], e.altKey, { whole: d.id });
        const u = rot([q[0] - d.opp[0], q[1] - d.opp[1]], -a);
        const L = Math.max(2, r1(Math.abs(u[0]))), W = Math.max(2, r1(Math.abs(u[1])));
        const c = rot([(Math.sign(u[0]) || 1) * L / 2, (Math.sign(u[1]) || 1) * W / 2], a);
        m.length_m = L; m.width_m = W; m.position = [r1(d.opp[0] + c[0]), r1(d.opp[1] + c[1])];
        break;
      }
      case "rot": {
        const m = this.p.masses.find((x: any) => x.id === d.id);
        let deg = d.r0 + Math.atan2(at[1] - m.position[1], at[0] - m.position[0]) / rad - d.a0;
        deg = e.shiftKey ? Math.round(deg / 15) * 15 : Math.round(deg);
        m.rotation_deg = ((deg + 540) % 360) - 180;
        break;
      }
      case "vtx": {
        const m = this.p.masses.find((x: any) => x.id === d.id), r: Pt[] = m.footprint.coordinates[0];
        const q = this.snapPt([at[0] + d.off[0], at[1] + d.off[1]], e.altKey, { tag: d.id, i: d.i });
        const loc = rot([q[0] - m.position[0], q[1] - m.position[1]], -m.rotation_deg * rad).map(r2) as Pt;
        r[d.i] = loc; if (d.i === 0) r[r.length - 1] = [...loc] as Pt;
        break;
      }
      case "bvtx": {
        const r: Pt[] = this.p.boundary.coordinates[0], s0 = this.snapPt([at[0] + d.off[0], at[1] + d.off[1]], e.altKey, { tag: "@b", i: d.i });
        const q: Pt = this.snapMark ? [r2(s0[0]), r2(s0[1])] : [r1(s0[0]), r1(s0[1])];
        r[d.i] = q; if (d.i === 0) r[r.length - 1] = [...q] as Pt;
        break;
      }
      case "boxDraw": d.b = this.snapPt(at, e.altKey, null); this.req(); return;
      case "height": this.heightTo(d, sy); break;
    }
    this.changed();
    this.lastDragT0 = t0;
  }
  private lastDragT0 = 0;
  private up(e: PointerEvent) {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    const [sx, sy] = this.ev(e), at = this.toM(sx, sy);
    const hadSnap = this.snapMark != null; this.snapMark = null;
    if ("live" in d && !d.live) return; // a click: selected in down(), nothing moved
    if (hadSnap && d.k !== "click") this.req();
    if (d.k === "boxDraw") {
      const moved = Math.hypot(sx - d.sx, sy - d.sy) > 6;
      if (!moved) this.addBox(at);
      else this.addBox([(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2], Math.max(2, Math.abs(d.b[0] - d.a[0])), Math.max(2, Math.abs(d.b[1] - d.a[1])), 0);
      return;
    }
    if (d.k === "click" && !d.moved) {
      const p = this.snapPt(at, e.altKey, null), mk = this.snapMark;
      if (this.draft.length >= 3) { const f = this.toS(this.draft[0]); if ((mk && !mk.e && mk.p === this.draft[0]) || Math.hypot(f[0] - sx, f[1] - sy) < 9) { this.snapMark = null; return this.finishDraft(); } }
      this.draft.push(mk ? [r2(p[0]), r2(p[1])] : [r1(at[0]), r1(at[1])]); this.hover = p; this.req();
      return;
    }
    if (d.k === "bvtx" || d.k === "vtx") this.cleanRings();
    if (d.k !== "pan" && d.k !== "click") this.o.onChange("geom");
  }
  /** The handle under the pointer: nearest vertex / corner / knob within HIT px, else nearest edge midpoint within HIT_MID. */
  private pick(sx: number, sy: number): string | null {
    for (const [mid, R] of [[false, HIT], [true, HIT_MID]] as const) {
      let best: string | null = null, bd = R;
      for (const h of this.hp) if (h.mid === mid) { const d = Math.hypot(h.x - sx, h.y - sy); if (d <= bd) { bd = d; best = h.h; } }
      if (best) return best;
    }
    return null;
  }
  /** Pointer moving with no button: light the handle that a press would take; show the snap target of the drawing tools. */
  private hoverAt(e: PointerEvent, sx: number, sy: number, at: Pt) {
    if (this.view !== "phac") return;
    if (this.tool === "sel" || this.tool === "h") {
      const h = this.tool === "sel" ? this.pick(sx, sy) : null;
      // the mass under the pointer (topmost drawn = the taller one), unless a handle would take the press
      const id = h || e.buttons ? null : ((e.target as Element).closest?.("[data-m]")?.getAttribute("data-m") ?? null);
      if (h !== this.hot || id !== this.hov) { this.hot = h; this.hov = id; if (this.tool === "sel") this.svg.style.cursor = h ? (h === "rot" ? "grab" : h[0] === "i" ? "copy" : "move") : ""; this.req(); }
      return;
    }
    if (this.tool !== "ranh" && this.tool !== "poly" && this.tool !== "box") return;
    const was = JSON.stringify(this.snapMark), p = this.snapPt(at, e.altKey, null);
    if (this.draft.length) { this.hover = p; this.req(); } else if (JSON.stringify(this.snapMark) !== was) this.req();
  }
  /** World position of vertex i of a polygon mass. */
  private vtxW(m: any, i: number): Pt { const w = rot(m.footprint.coordinates[0][i], m.rotation_deg * rad); return [m.position[0] + w[0], m.position[1] + w[1]]; }
  /** Snap p (metres) to a vertex of the boundary / masses / draft within SNAP_V px, else to an edge within SNAP_E px.
   *  skip: the vertex being dragged (its own spot and its two edges), or a whole mass (box corner drag). Sets snapMark. */
  private snapPt(p: Pt, alt: boolean, skip: { tag?: string; i?: number; whole?: string } | null, ppm = this.k): Pt {
    this.snapMark = null;
    if (alt) return p;
    const rings: { tag: string; pts: Pt[]; closed: boolean }[] = [];
    const open = (r: Pt[]) => r.slice(0, -1);
    if (this.p.boundary) rings.push({ tag: "@b", pts: open(this.p.boundary.coordinates[0]), closed: true });
    for (const m of this.p.masses) {
      if (m.id === skip?.whole) continue;
      if (m.id === skip?.tag) rings.push({ tag: m.id, pts: open(m.footprint.coordinates[0]).map((_: Pt, i: number) => this.vtxW(m, i)), closed: true });
      else rings.push({ tag: m.id, pts: open(massRing(m)), closed: true });
    }
    if (this.draft.length) rings.push({ tag: "@d", pts: this.draft, closed: false });
    const k = ppm;
    let best = SNAP_V / k, hit: Pt | null = null, edge = false;
    for (const R of rings) R.pts.forEach((q, j) => {
      if (R.tag === skip?.tag && j === skip.i) return;
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < best) { best = d; hit = q; }
    });
    if (!hit) {
      best = SNAP_E / k;
      for (const R of rings) {
        const n = R.pts.length;
        for (let j = 0; j < (R.closed ? n : n - 1); j++) {
          const j2 = (j + 1) % n;
          if (R.tag === skip?.tag && (j === skip.i || j2 === skip.i)) continue;
          const a = R.pts[j], b = R.pts[j2], vx = b[0] - a[0], vy = b[1] - a[1], L2 = vx * vx + vy * vy;
          if (L2 < 1e-9) continue;
          const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / L2)), q: Pt = [a[0] + t * vx, a[1] + t * vy];
          const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < best) { best = d; hit = q; edge = true; }
        }
      }
    }
    if (!hit) return p;
    this.snapMark = { p: hit, e: edge };
    return [hit[0], hit[1]];
  }
  // ---------- height tool (2D and 3D): drag up / down, one floor per 8 px ----------
  private heightDrag(id: string, sy: number) {
    if (this.sel !== id) this.select(id);
    const m = this.mass, fh = this.p.floor_height_m;
    this.drag = { k: "height", id, sy, f0: m.floors ?? 0, h0: m.height_m ?? m.floors * fh };
  }
  private heightTo(d: { id: string; sy: number; f0: number; h0: number }, sy: number) {
    const m = this.p.masses.find((x: any) => x.id === d.id), n = Math.round((d.sy - sy) / 8);
    if (m.floors != null) m.floors = Math.min(200, Math.max(1, d.f0 + n));
    else m.height_m = Math.min(700, Math.max(0.5, r1(d.h0 + n * this.p.floor_height_m)));
  }
  // ---------- the same tools from the 3D view (ground point in site metres, mass under the pointer) ----------
  get draftLen() { return this.draft.length; }
  /** Draft polyline incl. the point under the pointer (3D draws it too). */
  draftPts(): Pt[] { return this.draft.length ? [...this.draft, ...(this.hover ? [this.hover] : [])] : []; }
  /** ppm: screen px per ground metre under the pointer in 3D (snap radii stay in px); alt: no snap. */
  extHover(at: Pt | null, ppm = 0, alt = false) { this.hover = at && ppm ? this.snapPt(at, alt, null, ppm) : at; this.req(); }
  /** Pointer down in 3D. True = the editor takes this drag (the view must not orbit). */
  extDown(at: Pt | null, id: string | null, sy: number): boolean {
    this.maxDragMs = 0;
    if (this.view !== "phac") return false;
    if (this.tool === "sel" && id && at) { if (this.sel !== id) this.select(id); this.drag = { k: "move", id, at, p0: [...this.mass.position] as Pt, sx: 0, sy: 0, live: true }; return true; }
    if (this.tool === "h" && id) { this.heightDrag(id, sy); return true; }
    return false;
  }
  extMove(at: Pt | null, sy: number, _shift: boolean) {
    const d = this.drag;
    if (!d) return;
    const t0 = performance.now();
    if (d.k === "move" && at) { const m = this.p.masses.find((x: any) => x.id === d.id); m.position = [r1(d.p0[0] + at[0] - d.at[0]), r1(d.p0[1] + at[1] - d.at[1])]; }
    else if (d.k === "height") this.heightTo(d, sy);
    else return;
    this.changed(); this.lastDragT0 = t0;
  }
  /** Pointer up in 3D: a click (not a drag) runs the tool at that ground point / mass. */
  extUp(at: Pt | null, id: string | null, moved: boolean, took: boolean, ppm = 0, alt = false) {
    if (took) { this.drag = null; this.o.onChange("geom"); return; }
    if (moved || this.view !== "phac") return;
    if (this.tool === "sel") { this.select(id); return; }
    if (this.tool === "del") { if (id) this.remove(id); return; }
    if (this.tool === "h") return;
    if (!at) return;
    if (this.tool === "box") { this.addBox(at); return; }
    // ranh / poly: add a point, or close on the first one (within 2 % of the view in metres)
    const p = ppm ? this.snapPt(at, alt, null, ppm) : at, mk = this.snapMark; this.snapMark = null;
    if (this.draft.length >= 3) { const f = this.draft[0]; if ((mk && mk.p === f) || Math.hypot(f[0] - at[0], f[1] - at[1]) < 4) return this.finishDraft(); }
    this.draft.push(mk ? [r2(p[0]), r2(p[1])] : [r1(at[0]), r1(at[1])]); this.hover = p; this.req();
  }
  /** Drop repeated vertices after a vertex drag (a vertex dropped on its neighbour removes it). */
  private cleanRings() {
    const clean = (r: Pt[]) => { const o: Pt[] = []; for (const p of r.slice(0, -1)) if (!o.length || Math.hypot(p[0] - o[o.length - 1][0], p[1] - o[o.length - 1][1]) > 0.3) o.push(p); if (o.length > 2 && Math.hypot(o[0][0] - o[o.length - 1][0], o[0][1] - o[o.length - 1][1]) <= 0.3) o.pop(); return o.length >= 3 ? close(o) : null; };
    if (this.p.boundary) { const r = clean(this.p.boundary.coordinates[0]); if (r) this.p.boundary.coordinates[0] = r; }
    for (const m of this.p.masses) if (m.shape === "polygon") { const r = clean(m.footprint.coordinates[0]); if (r) m.footprint.coordinates[0] = r; }
    this.changed();
  }
  finishDraft() {
    const pts = this.draft;
    this.draft = []; this.hover = null;
    if (pts.length < 3) return this.req();
    if (this.tool === "ranh") this.setBoundary(pts); else this.addPolygon(pts);
  }
  cancelDraft() { if (this.draft.length) { this.draft = []; this.req(); return true; } return false; }
  undoPoint() { if (this.draft.length) { this.draft.pop(); this.req(); return true; } return false; }
  private wheel(e: WheelEvent) {
    e.preventDefault();
    const [sx, sy] = this.ev(e), at = this.toM(sx, sy);
    const k = Math.min(25, Math.max(0.4, this.k * Math.exp(-e.deltaY * 0.0015)));
    this.k = k; this.cx = at[0] - (sx - this.ox) / k; this.cy = at[1] + (sy - this.oy) / k;
    this.req();
  }
  zoom(f: number) { this.k = Math.min(25, Math.max(0.4, this.k * f)); this.req(); }

  // ---------- drawing ----------
  req() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.draw(); }); }
  private draw() {
    const t0 = performance.now(), P = this.pal, k = this.k;
    this.gm.setAttribute("transform", `matrix(${k},0,0,${-k},${this.ox - this.cx * k},${this.oy + this.cy * k})`);
    const pat = this.svg.querySelector("#pe-hatch")!, w = 5 / k;
    pat.setAttribute("width", String(w)); pat.setAttribute("height", String(w)); pat.setAttribute("patternTransform", "rotate(45)");
    const pr = pat.querySelector("rect")!, pl = pat.querySelector("line")!;
    pr.setAttribute("width", String(w)); pr.setAttribute("height", String(w));
    pl.setAttribute("x1", "0"); pl.setAttribute("y1", "0"); pl.setAttribute("x2", "0"); pl.setAttribute("y2", String(w)); pl.setAttribute("stroke-width", String(1.6 / k));
    // existing buildings: hidden ones leave the grey layer and come back as a dotted outline (phac / so)
    const hid = new Set(hiddenIds(this.site, this.p)), key = [...hid].join(",");
    if (key !== this.hidKey) {
      this.hidKey = key;
      let kept = "", gone = "";
      for (let i = 0; i < this.bldD.length; i++) { if (hid.has(this.bldIds[i])) gone += this.bldD[i]; else kept += this.bldD[i]; }
      this.gm.querySelector(".b-bld")!.setAttribute("d", kept);
      this.gm.querySelector(".b-hid")!.setAttribute("d", gone);
      this.shadowKey = "";
    }
    this.drawShadows();
    // proposal geometry (metres)
    const ms = this.p.masses.map((m: any) => ({ m, ring: massRing(m) }));
    let g = "";
    const B = this.p.boundary;
    if (B) g += `<path data-bnd="1" d="${dM(B.coordinates)}" fill="${this.view === "phac" ? P.acc : "none"}" fill-opacity="${this.sel === "@ranh" ? 0.07 : 0.03}" stroke="${P.acc}" stroke-width="${this.sel === "@ranh" ? 2.2 : 1.6}" stroke-dasharray="7 4" vector-effect="non-scaling-stroke"/>`;
    if (this.view === "so") g += ms.map(({ m, ring }: any) => `<path data-m="${m.id}" d="${dM([ring])}" fill="none" stroke="${P.acc}" stroke-width="2" vector-effect="non-scaling-stroke"/>`).join("");
    else {
      // lower masses first so a tower sits on its podium
      const order = [...ms].sort((a: any, b: any) => this.hOf(a.m) - this.hOf(b.m));
      for (const { m, ring } of order) {
        const on = m.id === this.sel;
        const op = this.view === "chot" ? 1 : on ? 0.95 : 0.55;
        g += `<path data-m="${m.id}" d="${dM([ring])}" fill="${P.acc}" fill-opacity="${op}" stroke="${this.view === "chot" ? P.bg : P.acc}" stroke-width="${this.view === "chot" ? 1 : 1.4}" vector-effect="non-scaling-stroke"/>`;
      }
      if (this.view === "chot") g += `<g class="rf-m" fill="#000" fill-opacity=".28">${this.massOnMass}</g>`;
    }
    if (this.drag?.k === "boxDraw") { const { a, b } = this.drag; g += `<path d="${dM([[a, [b[0], a[1]], b, [a[0], b[1]], a]])}" fill="${P.acc}" fill-opacity=".3" stroke="${P.acc}" stroke-dasharray="4 3" vector-effect="non-scaling-stroke"/>`; }
    this.gm.querySelector(".dyn")!.innerHTML = g;
    // screen layer: handles, dimensions, labels, draft
    this.gs.innerHTML = this.screenLayer(ms);
    this.placeChip();
    this.lastMs = performance.now() - t0;
    if (this.emitGeom) { this.emitGeom = false; this.o.onChange("geom"); }
    const dk = `${this.draft.length}|${this.hover}`;
    if (dk !== this.draftKey) { this.draftKey = dk; this.o.onChange("draft"); }
    // C1: from the pointer move to plan + numbers + 3D drawn
    if (this.drag && this.drag.k !== "pan" && this.drag.k !== "click") this.maxDragMs = Math.max(this.maxDragMs, performance.now() - (this.lastDragT0 || t0));
  }
  private draftKey = "";
  /** The hovered mass while nothing is pressed (Phác only). */
  private get hovMass() { return this.hov && !this.drag && this.view === "phac" ? (this.p.masses.find((m: any) => m.id === this.hov) ?? null) : null; }
  /** Chip at the upper-right corner of the hovered mass on screen, pulled 10 px inside. */
  private placeChip() {
    const m = this.hovMass;
    if (!m) return this.chip.hide();
    const ring = massRing(m).map((p) => this.toS(p)), c = this.toS(ringCentroid(massRing(m)));
    const q = ring.reduce((a, p) => (p[0] - p[1] > a[0] - a[1] ? p : a)), L = Math.hypot(c[0] - q[0], c[1] - q[1]) || 1, d = Math.min(10, L / 2);
    this.chip.show(q[0] + ((c[0] - q[0]) / L) * d, q[1] + ((c[1] - q[1]) / L) * d, this.chipOf(m));
  }
  private nf(x: number) { return x.toLocaleString(this.o.words().en ? "en-US" : "vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 }); }
  /** Chip text of a proposed mass: "Tháp · 20 tầng" / "mái +66,0 m" (height given in metres: "~N tầng"). */
  chipOf(m: any): [string, string] {
    const w = this.o.words(), h = this.hOf(m), fl = m.floors != null ? `${m.floors}` : `~${Math.max(1, Math.round(h / this.p.floor_height_m))}`;
    return [`${m.label ?? m.id} · ${fl} ${w.floors}`, `${w.roof} +${this.nf(h)} m`];
  }
  /** Chip text of an existing building: "Nhà hiện trạng" / "mái +20,5 m · ~6 tầng" (floors estimated at the plan's floor height). */
  chipOfBld(b: any): [string, string] {
    const w = this.o.words();
    // filled in by the pipeline: "≥" from the 30 m surface model, "tự điền" for the 5 m default
    if (b.height_method === GLO30_METHOD) return [w.existing, `${w.roof} ≥ ${this.nf(b.height_m)} m · GLO-30`];
    if (b.height_method === DEFAULT_METHOD) return [w.existing, `${w.roof} ~${this.nf(b.height_m)} m · ${w.en ? "filled in" : "tự điền"}`];
    return [w.existing, `${w.roof} +${this.nf(b.height_m)} m · ~${Math.max(1, Math.round(b.height_m / this.p.floor_height_m))} ${w.floors}`];
  }
  private hOf =(m: any) => m.height_m ?? (m.floors ?? 1) * this.p.floor_height_m;
  private massOnMass = "";
  /** Shadows in the locked views: ground + lower roofs (chot), or only the difference (so). Prisms near the view only. */
  private drawShadows() {
    const sh = this.gm.querySelector(".sh")!, rf = this.gm.querySelector(".rf")!;
    if (this.view === "phac" || !this.sun.up) { sh.innerHTML = ""; rf.innerHTML = ""; this.massOnMass = ""; this.shadowKey = ""; return; }
    const key = `${this.view}|${this.sun.vec}|${JSON.stringify(this.p.masses)}|${JSON.stringify(this.p.boundary)}|${this.p.hide_existing_inside}|${Math.round(this.cx / 50)},${Math.round(this.cy / 50)},${Math.round(Math.log(this.k) * 4)}`;
    if (key === this.shadowKey) return;
    this.shadowKey = key;
    const P = this.pal, vec = this.sun.vec;
    const hid = new Set(hiddenIds(this.site, this.p));
    // window: what is on screen plus room for long shadows coming in
    const span = Math.max(this.W, this.H) / this.k / 2 + 150;
    const near = (p: Prism) => p.rings.some((r) => r.some(([x, y]) => Math.abs(x - this.cx) < span && Math.abs(y - this.cy) < span));
    const before = prismsOf(this.site).filter(near);
    const old = before.filter((p) => !hid.has(p.id));
    const fh = this.p.floor_height_m;
    const mass: Prism[] = this.p.masses.map((m: any) => ({ id: `P-${m.id}`, rings: [massRing(m)], h: m.height_m ?? m.floors * fh, mass: true }));
    const ext = (list: Prism[]) => dM(list.flatMap((p) => shadowPolys(p.rings, p.h, vec)));
    if (this.view === "chot") {
      sh.innerHTML = `<path d="${ext(old)}" fill="${P.shadow}" fill-opacity=".38"/><path d="${ext(mass)}" fill="url(#pe-hatch)"/>`;
      const all = [...old, ...mass];
      const recv = all.filter((p) => !p.mass);
      let defs = "", gOld = "", gNew = "";
      roofShadows(all, recv, vec).forEach((r, i) => {
        defs += `<clipPath id="pe-rf${i}"><path d="${dM(r.recv.rings)}"/></clipPath>`;
        const s = `<path d="${dM(r.polys)}" clip-path="url(#pe-rf${i})"/>`;
        if (r.mass) gNew += s; else gOld += s;
      });
      rf.innerHTML = `<defs>${defs}</defs><g fill="${P.shadow}" fill-opacity=".32">${gOld}</g><g fill="url(#pe-hatch)">${gNew}</g>`;
      // a taller mass shading a lower one: drawn on top of the masses
      let mm = "", md = "";
      roofShadows(mass, mass, vec).forEach((r, i) => { md += `<clipPath id="pe-mm${i}"><path d="${dM(r.recv.rings)}"/></clipPath>`; mm += `<path d="${dM(r.polys)}" clip-path="url(#pe-mm${i})"/>`; });
      this.massOnMass = md ? `<defs>${md}</defs>${mm}` : "";
    } else {
      const oldD = ext(before), newD = ext([...old, ...mass]);
      const box = `x="-3000" y="-3000" width="6000" height="6000"`;
      sh.innerHTML = `<defs><mask id="pe-no" maskUnits="userSpaceOnUse" ${box}><rect ${box} fill="#fff"/><path d="${oldD}" fill="#000"/></mask>
        <mask id="pe-nn" maskUnits="userSpaceOnUse" ${box}><rect ${box} fill="#fff"/><path d="${newD}" fill="#000"/></mask></defs>
        <path d="${newD}" fill="${P.acc}" fill-opacity=".85" mask="url(#pe-no)"/><path d="${oldD}" fill="${P.lost}" fill-opacity=".8" mask="url(#pe-nn)"/>`;
      rf.innerHTML = ""; this.massOnMass = "";
    }
  }
  private screenLayer(ms: { m: any; ring: Pt[] }[]): string {
    const P = this.pal, S = (p: Pt) => this.toS(p), n = (x: number) => x.toFixed(1);
    const font = `font-family="IBM Plex Mono,Consolas,monospace"`;
    let o = "";
    const edit = this.view === "phac";
    this.hp = [];
    // handles: pointer-events off (picked by distance, pick()); the one a press would take is drawn larger and filled
    const sq = (p: Pt, h: string, r = 4.5) => {
      const [x, y] = S(p), on = h === this.hot; this.hp.push({ h, x, y, mid: false }); if (on) r += 1.5;
      return `<rect data-h="${h}" x="${n(x - r)}" y="${n(y - r)}" width="${2 * r}" height="${2 * r}" fill="${on ? P.acc : P.bg}" stroke="${P.acc}" stroke-width="1.5" pointer-events="none"/>`;
    };
    const dimTxt = (a: Pt, b: Pt, c: Pt) => {
      // label at the edge midpoint, pushed away from the mass centre
      const [ax, ay] = S(a), [bx, by] = S(b), [cx, cy] = S(c), mx = (ax + bx) / 2, my = (ay + by) / 2;
      const L = Math.hypot(mx - cx, my - cy) || 1, ox = ((mx - cx) / L) * 14, oy = ((my - cy) / L) * 14;
      return `<text x="${n(mx + ox)}" y="${n(my + oy + 4)}" text-anchor="middle" font-size="11" fill="${P.acc}" ${font} pointer-events="none" style="paint-order:stroke" stroke="${P.bg}" stroke-width="3">${f1(Math.hypot(b[0] - a[0], b[1] - a[1])).replace(".", ",")} m</text>`;
    };
    // hovered mass: light outline under the labels and handles (chip: placeChip)
    const hm = this.hovMass;
    if (hm) {
      const hi = this.pal === PAL.dark ? "#ffd27a" : "#c26a00";
      o += `<path d="M${massRing(hm).map((p) => S(p).map(n).join(",")).join("L")}Z" fill="${hi}" fill-opacity=".25" stroke="${hi}" stroke-width="2.5" stroke-linejoin="round" pointer-events="none"/>`;
    }
    // labels: floors on every mass (locked: white on accent, as the mockup)
    for (const { m, ring } of ms) {
      const c = S(ringCentroid(ring));
      const fl = m.floors ?? Math.max(1, Math.round(m.height_m / this.p.floor_height_m));
      if (this.view === "chot") o += `<text x="${n(c[0])}" y="${n(c[1] + 4)}" text-anchor="middle" font-size="12" font-weight="600" fill="#fff" font-family="IBM Plex Sans,Segoe UI,sans-serif" style="paint-order:stroke" stroke="${P.acc}" stroke-width="3" pointer-events="none">${fl}${this.o.words().fl}</text>`;
      else if (this.view === "phac" && m.id !== this.sel && this.k > 1.2) o += `<text x="${n(c[0])}" y="${n(c[1] + 4)}" text-anchor="middle" font-size="10.5" fill="${P.ink}" ${font} pointer-events="none" opacity=".75">${fl}${this.o.words().fl}</text>`;
    }
    if (edit && this.tool === "sel") {
      const m = this.mass;
      if (m) {
        const ring = massRing(m), c = ringCentroid(ring);
        if (m.shape === "box") {
          // ring from massRing is CCW starting at (−L/2, −W/2) when rotation keeps orientation; corners 0..3
          o += dimTxt(ring[0], ring[1], c) + dimTxt(ring[1], ring[2], c);
          ring.slice(0, 4).forEach((p, i) => (o += sq(p, `c${i}`)));
        } else {
          const r: Pt[] = m.footprint.coordinates[0];
          r.slice(0, -1).forEach((q, i) => { const w = rot(q, m.rotation_deg * rad); o += sq([m.position[0] + w[0], m.position[1] + w[1]], `v${i}`, 4); });
        }
        // rotation knob: beyond the "top" (local +y) of the mass
        const a = m.rotation_deg * rad;
        const top = m.shape === "box" ? m.width_m / 2 : Math.max(...m.footprint.coordinates[0].map((p: Pt) => p[1]));
        const base: Pt = [m.position[0] + rot([0, top], a)[0], m.position[1] + rot([0, top], a)[1]];
        const [bx, by] = S(base), up = rot([0, 1], a), qx = bx + up[0] * 26, qy = by - up[1] * 26;
        this.hp.push({ h: "rot", x: qx, y: qy, mid: false });
        const on = this.hot === "rot";
        o += `<line x1="${n(bx)}" y1="${n(by)}" x2="${n(qx)}" y2="${n(qy)}" stroke="${P.acc}" pointer-events="none"/><circle data-h="rot" cx="${n(qx)}" cy="${n(qy)}" r="${on ? 7.5 : 6}" fill="${on ? P.acc : P.bg}" stroke="${P.acc}" stroke-width="1.5" pointer-events="none"/>`;
      }
      if (this.sel === "@ranh" && this.p.boundary) {
        const r: Pt[] = this.p.boundary.coordinates[0];
        for (let i = 0; i < r.length - 1; i++) {
          const mid: Pt = [(r[i][0] + r[i + 1][0]) / 2, (r[i][1] + r[i + 1][1]) / 2], [x, y] = S(mid);
          // no midpoint on an edge shorter than two pick radii: its vertices would always win the press (zoom in to insert)
          const on = this.hot === `i${i}`, ok = Math.hypot(r[i + 1][0] - r[i][0], r[i + 1][1] - r[i][1]) * this.k >= 2 * HIT + 4;
          if (ok) this.hp.push({ h: `i${i}`, x, y, mid: true });
          if (ok) o += `<circle data-h="i${i}" cx="${n(x)}" cy="${n(y)}" r="${on ? 5.5 : 3.5}" fill="${P.acc}" fill-opacity="${on ? 1 : 0.5}" pointer-events="none"/>`;
          o += dimTxt(r[i], r[i + 1], ringCentroid(r));
        }
        r.slice(0, -1).forEach((p, i) => (o += sq(p, `b${i}`, 4.5)));
      }
    }
    // draft polyline (ranh / poly)
    if (this.draft.length) {
      const pts = [...this.draft, ...(this.hover ? [this.hover] : [])].map(S);
      o += `<polyline points="${pts.map(([x, y]) => `${n(x)},${n(y)}`).join(" ")}" fill="${this.tool === "poly" ? P.acc : "none"}" fill-opacity=".2" stroke="${P.acc}" stroke-width="1.6" stroke-dasharray="${this.tool === "ranh" ? "7 4" : "0"}"/>`;
      this.draft.forEach((p, i) => { const [x, y] = S(p); o += `<circle cx="${n(x)}" cy="${n(y)}" r="${i === 0 ? 6 : 3.5}" fill="${i === 0 ? P.bg : P.acc}" stroke="${P.acc}" stroke-width="1.5"/>`; });
    }
    // snap target: a square on a vertex, a diamond on an edge
    if (this.snapMark) {
      const [x, y] = S(this.snapMark.p);
      o += this.snapMark.e ? `<path d="M${n(x)},${n(y - 7)}L${n(x + 7)},${n(y)}L${n(x)},${n(y + 7)}L${n(x - 7)},${n(y)}Z" fill="none" stroke="${P.ink}" stroke-width="1.6" pointer-events="none"/>`
        : `<rect x="${n(x - 7)}" y="${n(y - 7)}" width="14" height="14" fill="none" stroke="${P.ink}" stroke-width="1.6" pointer-events="none"/>`;
    }
    // scale bar + north (grid north = up)
    const [pl, , pr, pb] = this.o.pad(), bx = this.W - pr - 16, by = this.H - pb - 16, room = (this.W - pl - pr) * 0.36;
    const sb = [200, 100, 50, 20, 10].find((x) => 2 * x * this.k <= room) ?? 10, L = sb * this.k;
    o += `<g transform="translate(${n(bx - 48 - 2 * L)},${n(by - 18)})" pointer-events="none"><rect width="${n(L)}" height="5" fill="${P.ink}"/><rect x="${n(L)}" width="${n(L)}" height="5" fill="none" stroke="${P.ink}"/>
      <text y="19" font-size="11" fill="${P.mut}" ${font}>0</text><text x="${n(L - 6)}" y="19" font-size="11" fill="${P.mut}" ${font}>${sb}</text><text x="${n(2 * L - 14)}" y="19" font-size="11" fill="${P.mut}" ${font}>${2 * sb} m</text></g>`;
    o += `<g transform="translate(${n(bx - 14)},${n(by - 22)})" pointer-events="none"><path d="M0,-14 L7,8 L0,3 L-7,8Z" fill="${P.ink}"/><text y="24" font-size="10" text-anchor="middle" fill="${P.mut}" ${font}>N</text></g>`;
    return o;
  }
}
