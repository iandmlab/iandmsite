// B6 · Proposal mode in the Shared core (app, MCP B7, exports): mass geometry, merge of a Proposal into the Site context
// model, proposal numbers (floor area with overlaps counted once per floor), shadows at a clock time (ground + lower roofs)
// and the shadow difference against the existing site. Pure and deterministic like the rest of the core.
import { tierOf } from "../../schema/index.ts";
import { inRing } from "./m7/blocks.ts";
import { convergence, sunHours, sunPos } from "./m7/sun.ts";
import { centroid } from "./parts.ts";
import { frameOf, inside } from "./frame.ts";

type Pt = [number, number];
/** Vietnam clock = UTC+7 (no daylight saving): sites without `place`. */
export const TZ_MIN = 420;
/** Clock of the site in minutes from UTC: standard time of its time zone, never daylight saving. */
export const clockOf = (site: any): number => site.place?.utc_offset_min ?? TZ_MIN;
/** "UTC+7", "UTC+5:30". */
export const utcLabel = (site: any): string => {
  const m = clockOf(site), a = Math.abs(m);
  return `UTC${m < 0 ? "−" : "+"}${Math.floor(a / 60)}${a % 60 ? `:${String(a % 60).padStart(2, "0")}` : ""}`;
};
/** Sun hours number of the Site overview: mean over open ground within this distance outside the boundary. */
export const RING_M = 60;

const rad = Math.PI / 180;
const ringsOf = (g: any): Pt[][] => (g?.type === "Polygon" ? g.coordinates : g?.type === "MultiPolygon" ? g.coordinates.flat() : []);
const signed = (r: Pt[]) => { let s = 0; for (let i = 0; i < r.length - 1; i++) s += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return s / 2; };
const r2 = (x: number) => Math.round(x * 100) / 100;

// ---------- masses ----------
/** Closed outer ring of a mass in site coordinates (box centred on position; polygon footprint relative to position; then rotated CCW). */
export function massRing(m: any): Pt[] {
  const a = (m.rotation_deg ?? 0) * rad, ca = Math.cos(a), sa = Math.sin(a), [px, py] = m.position;
  const local: Pt[] = m.shape === "box"
    ? [[-m.length_m / 2, -m.width_m / 2], [m.length_m / 2, -m.width_m / 2], [m.length_m / 2, m.width_m / 2], [-m.length_m / 2, m.width_m / 2], [-m.length_m / 2, -m.width_m / 2]]
    : m.footprint.coordinates[0];
  const r = local.map(([x, y]) => [r2(px + x * ca - y * sa), r2(py + x * sa + y * ca)] as Pt);
  r[r.length - 1] = [r[0][0], r[0][1]];
  return signed(r) < 0 ? r.reverse() : r;
}
/** Height of a mass: given height, else floors × floor height. */
export const massHeight = (m: any, fh: number): number => m.height_m ?? m.floors * fh;
/** Floors of a mass: given floors, else round(height / floor height), at least 1. */
export const massFloorsOf = (m: any, fh: number): number => m.floors ?? Math.max(1, Math.round(m.height_m / fh));

/** Area of the union of closed rings (scan lines every dy m, midpoint rule; intervals merged across rings). */
export function unionArea(rings: Pt[][], dy = 0.02): number {
  if (!rings.length) return 0;
  let y0 = Infinity, y1 = -Infinity;
  for (const r of rings) for (const p of r) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  let area = 0;
  for (let y = y0 + dy / 2; y < y1; y += dy) {
    const iv: Pt[] = [];
    for (const r of rings) {
      const xs: number[] = [];
      for (let i = 0; i < r.length - 1; i++) { const a = r[i], b = r[i + 1]; if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1])); }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) iv.push([xs[i], xs[i + 1]]);
    }
    iv.sort((a, b) => a[0] - b[0]);
    let cur: Pt | null = null;
    for (const s of iv) {
      if (cur && s[0] <= cur[1]) cur[1] = Math.max(cur[1], s[1]);
      else { if (cur) area += (cur[1] - cur[0]) * dy; cur = [s[0], s[1]]; }
    }
    if (cur) area += (cur[1] - cur[0]) * dy;
  }
  return area;
}

export type MassInfo = { id: string; label?: string; ring: Pt[]; area_m2: number; floors: number; height_m: number; gfa_m2: number; foot_m2: number };
export type ProposalStats = {
  boundary_m2: number | null; footprint_m2: number; gfa_m2: number; gfa_sum_m2: number; far: number | null; coverage: number | null;
  max_h: number; masses: MassInfo[];
};
/** Numbers of a proposal. Floor area counts each floor once where masses overlap (decision 2026-12-04): for every
 *  floor k, the union of the masses with ≥ k floors. Each mass carries its share (taller masses first, then id), so the
 *  shares add up to the total and the Density tile can add them per block. */
export function proposalStats(p: any): ProposalStats {
  const fh = p.floor_height_m;
  const ms = p.masses.map((m: any) => {
    const ring = massRing(m);
    return { id: m.id, label: m.label, ring, area_m2: Math.abs(signed(ring)), floors: massFloorsOf(m, fh), height_m: massHeight(m, fh), gfa_m2: 0, foot_m2: 0 };
  });
  const order = [...ms].sort((a, b) => b.floors - a.floors || (a.id < b.id ? -1 : 1));
  const levels = [...new Set<number>(ms.map((m: MassInfo) => m.floors))].sort((a, b) => a - b); // floors where the set of masses changes
  let gfa = 0;
  for (let li = 0; li < levels.length; li++) {
    const n = levels[li] - (li ? levels[li - 1] : 0); // floors (levels[li-1], levels[li]] share the same set
    const set = order.filter((m) => m.floors >= levels[li]);
    let before = 0;
    const acc: Pt[][] = [];
    for (const m of set) { acc.push(m.ring); const u = unionArea(acc); m.gfa_m2 += (u - before) * n; before = u; }
    gfa += before * n;
  }
  const acc: Pt[][] = [];
  let foot = 0;
  for (const m of order) { acc.push(m.ring); const u = unionArea(acc); m.foot_m2 = u - foot; foot = u; }
  const b = p.boundary ? Math.abs(signed(p.boundary.coordinates[0])) - p.boundary.coordinates.slice(1).reduce((a: number, r: Pt[]) => a + Math.abs(signed(r)), 0) : null;
  return {
    boundary_m2: b, footprint_m2: foot, gfa_m2: gfa, gfa_sum_m2: ms.reduce((a: number, m: MassInfo) => a + m.area_m2 * m.floors, 0),
    far: b ? gfa / b : null, coverage: b ? foot / b : null, max_h: ms.reduce((a: number, m: MassInfo) => Math.max(a, m.height_m), 0), masses: ms,
  };
}

/** Existing buildings hidden by the proposal: centroid of the first outer ring inside the boundary (toggle hide_existing_inside). */
export function hiddenIds(site: any, p: any): string[] {
  if (!p.hide_existing_inside || !p.boundary) return [];
  const outer = p.boundary.coordinates[0], holes = p.boundary.coordinates.slice(1);
  return site.buildings.filter((b: any) => { const c = centroid(b.footprint); return inRing(c, outer) && !holes.some((h: Pt[]) => inRing(c, h)); }).map((b: any) => b.id).sort();
}

const merged = new WeakMap<object, Map<string, any>>();
/** Site context + Proposal → the site the tiles draw in Proposal mode (site not mutated). Existing buildings inside the
 *  boundary leave (when hidden), masses join as buildings of confidence U (id "P-<mass id>", footprint_source "proposal",
 *  gfa_m2 = the mass's share of floor area). `proposal` on the result carries boundary, hidden ids and the numbers. */
export function applyProposal(site: any, p: any): any {
  const key = JSON.stringify(p);
  let m = merged.get(site);
  if (!m) merged.set(site, (m = new Map()));
  const hit = m.get(key);
  if (hit) return hit;
  const st = proposalStats(p), hid = new Set(hiddenIds(site, p)), f = frameOf(site);
  const massB = st.masses.map((x) => ({
    id: `P-${x.id}`, footprint: { type: "Polygon", coordinates: [x.ring] }, area_m2: r2(x.area_m2), height_m: r2(x.height_m), tier: tierOf(x.height_m),
    confidence: "U", height_source: "proposal", height_method: "proposal", footprint_source: "proposal",
    in_frame: x.ring.some(([a, b]) => inside(f, a, b)), gfa_m2: x.gfa_m2, foot_m2: x.foot_m2, floors: x.floors, label: x.label, proposal: true,
  }));
  const out = {
    ...site, buildings: [...site.buildings.filter((b: any) => !hid.has(b.id)), ...massB],
    proposal: { id: p.id, name: p.name, author: p.author, boundary: p.boundary, hidden: [...hid], hidden_buildings: site.buildings.filter((b: any) => hid.has(b.id)), stats: st, floor_height_m: p.floor_height_m },
  };
  Object.defineProperty(out, "__base", { value: site, enumerable: false }); // the existing site, for before / after numbers
  m.set(key, out);
  return out;
}

// ---------- shadows at a clock time ----------
export type SunAt = { alt: number; az: number; vec: Pt };
/** Sun at a clock time of the place (minutes after midnight, standard time) on MM-DD; vec = ground shadow offset per metre of height (grid x east, y north). */
export function sunAt(site: any, md: string, clockMin: number): SunAt {
  const { lat, lon } = site.anchor.center;
  const s = sunPos(lat, lon, md, clockMin - clockOf(site));
  const a = (s.az - convergence(site.anchor.crs?.epsg ?? 0, lat, lon)) * rad;
  const L = s.alt > 0 ? 1 / Math.tan(s.alt * rad) : 0;
  return { alt: s.alt, az: s.az, vec: [-Math.sin(a) * L, -Math.cos(a) * L] };
}
const open = (r: Pt[]) => (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r);
const ccw = (r: Pt[]) => { const c = [...r, r[0]]; return signed(c) < 0 ? r.reverse() : r; };
/** Shadow of a prism of height h on a plane at its base: the roof outline moved by h·vec + one quad per wall, all CCW
 *  (fill-rule nonzero → their union). Open rings. */
export function shadowPolys(rings: Pt[][], h: number, vec: Pt): Pt[][] {
  const sx = vec[0] * h, sy = vec[1] * h, out: Pt[][] = [];
  if (h <= 0) return out;
  for (const r0 of rings) {
    const r = open(r0);
    out.push(ccw(r.map((p) => [p[0] + sx, p[1] + sy] as Pt)));
    const cw = signed([...r, r[0]]) < 0;
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length];
      // only walls facing the shadow direction sweep new ground (outward normal · shadow ≥ 0); the rest lie under the roof / its shadow
      const nx = cw ? -(b[1] - a[1]) : b[1] - a[1], ny = cw ? b[0] - a[0] : -(b[0] - a[0]);
      if (nx * sx + ny * sy < 0) continue;
      out.push(ccw([a, b, [b[0] + sx, b[1] + sy], [a[0] + sx, a[1] + sy]]));
    }
  }
  return out;
}
export type Prism = { id: string; rings: Pt[][]; h: number; mass: boolean };
export const prismsOf = (site: any): Prism[] =>
  site.buildings.filter((b: any) => b.height_m > 0).map((b: any) => ({ id: b.id, rings: ringsOf(b.footprint), h: b.height_m, mass: !!b.proposal }))
    .sort((a: Prism, b: Prism) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
const bbox = (rs: Pt[][]) => { let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const r of rs) for (const p of r) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; } return [x0, y0, x1, y1]; };

/** Shadows that land on a lower roof: for receiver Q (roof at h_Q) and caster P taller than Q, the shadow of the part of P
 *  above h_Q, on the roof plane, clipped (by the caller) to Q's footprint. Only pairs whose boxes meet. */
export function roofShadows(casters: Prism[], receivers: Prism[], vec: Pt): { recv: Prism; polys: Pt[][]; mass: boolean }[] {
  const out: { recv: Prism; polys: Pt[][]; mass: boolean }[] = [];
  const cb = casters.map((p) => { const [x0, y0, x1, y1] = bbox(p.rings); const s = [vec[0] * p.h, vec[1] * p.h]; return [Math.min(x0, x0 + s[0]), Math.min(y0, y0 + s[1]), Math.max(x1, x1 + s[0]), Math.max(y1, y1 + s[1])]; });
  for (const q of receivers) {
    const [qx0, qy0, qx1, qy1] = bbox(q.rings);
    for (const mass of [false, true]) {
      const polys: Pt[][] = [];
      casters.forEach((p, i) => {
        if (p.mass !== mass || p.id === q.id || p.h <= q.h + 0.01) return;
        const b = cb[i];
        if (b[2] < qx0 || b[0] > qx1 || b[3] < qy0 || b[1] > qy1) return;
        for (const s of shadowPolys(p.rings, p.h - q.h, vec)) { // only pieces that reach this roof
          const [x0, y0, x1, y1] = bbox([s]);
          if (!(x1 < qx0 || x0 > qx1 || y1 < qy0 || y0 > qy1)) polys.push(s);
        }
      });
      if (polys.length) out.push({ recv: q, polys, mass });
    }
  }
  return out;
}

/** Ground shadow difference at one time, on a cell grid over the frame (disc / square): ground = outside every footprint of both
 *  sites. added = shadowed after but sunlit before; lost = the other way. m². */
export function shadowDiff(before: any, after: any, vec: Pt, cell = 1): { added_m2: number; lost_m2: number; ground_m2: number; shade_m2: number } {
  const f = frameOf(before), R = f.R, n = Math.ceil((2 * R) / cell), x0 = -(n * cell) / 2;
  const fill = (rs: Pt[][], into: Uint8Array) => {
    const [, y0, , y1] = bbox(rs);
    const j0 = Math.max(0, Math.ceil((y0 - x0) / cell - 0.5)), j1 = Math.min(n - 1, Math.floor((y1 - x0) / cell - 0.5));
    for (let j = j0; j <= j1; j++) {
      const y = x0 + (j + 0.5) * cell, xs: number[] = [];
      for (const r0 of rs) { const r = open(r0); for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1])); } }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const i0 = Math.max(0, Math.ceil((xs[k] - x0) / cell - 0.5)), i1 = Math.min(n - 1, Math.floor((xs[k + 1] - x0) / cell - 0.5));
        for (let i = i0; i <= i1; i++) into[j * n + i] = 1;
      }
    }
  };
  const s0 = new Uint8Array(n * n), s1 = new Uint8Array(n * n), foot = new Uint8Array(n * n);
  // each shadow piece separately: the even-odd fill of one ring at a time keeps overlapping pieces a union
  for (const p of prismsOf(before)) for (const q of shadowPolys(p.rings, p.h, vec)) fill([q], s0);
  for (const p of prismsOf(after)) for (const q of shadowPolys(p.rings, p.h, vec)) fill([q], s1);
  for (const b of before.buildings) fill(ringsOf(b.footprint), foot);
  for (const b of after.buildings) fill(ringsOf(b.footprint), foot);
  let add = 0, lost = 0, gr = 0, sh = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = x0 + (i + 0.5) * cell, y = x0 + (j + 0.5) * cell, k = j * n + i;
    if (!inside(f, x, y) || foot[k]) continue;
    gr++; if (s1[k]) sh++;
    if (s1[k] && !s0[k]) add++;
    else if (s0[k] && !s1[k]) lost++;
  }
  const a = cell * cell;
  return { added_m2: add * a, lost_m2: lost * a, ground_m2: gr * a, shade_m2: sh * a };
}

/** Distance from p to the boundary ring (0 inside). */
function outside(p: Pt, ring: Pt[]): number {
  if (inRing(p, ring)) return 0;
  let d = Infinity;
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i], b = ring[i + 1], dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    d = Math.min(d, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
  }
  return d;
}
/** Mean sun hours (M7 grid) on open ground within RING_M outside the boundary, before and after the proposal. */
export function sunAround(site: any, after: any, md: string): { before: number; after: number; cells: number } | null {
  const b = after.proposal?.boundary;
  if (!b) return null;
  const R = frameOf(site), ring: Pt[] = b.coordinates[0];
  const g0 = sunHours(site, md, R), g1 = sunHours(after, md, R);
  let s0 = 0, s1 = 0, n = 0;
  for (let j = 0; j < g1.n; j++) for (let i = 0; i < g1.n; i++) {
    const k = j * g1.n + i;
    if (!g1.ground[k] || !g0.ground[k]) continue;
    const d = outside([g1.x0 + (i + 0.5) * g1.cell, g1.x0 + (j + 0.5) * g1.cell], ring);
    if (d > 0 && d <= RING_M) { s0 += g0.hours[k]; s1 += g1.hours[k]; n++; }
  }
  return n ? { before: s0 / n, after: s1 / n, cells: n } : null;
}
