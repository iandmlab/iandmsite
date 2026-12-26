// Building blocks the B5 tiles share: building sets, legend rows, footer lines, areas and lengths inside the frame.
// Pure and deterministic like the rest of the core (fixed order, numbers through n()).
import { MAP, MAP_BOTTOM, text, W, type Ctx } from "./chrome.ts";
import { int, pathD, tag } from "./svg.ts";
import { asFrame, frameDist, halfAt, lengthIn, zoneOf, type Fr } from "./frame.ts";

import { DEFAULT_METHOD, GLO30_METHOD, GONE_FLAG, isFilled } from "../../schema/index.ts";
import { T } from "./i18n.ts";

type Pt = [number, number];
export { isFilled };
export const maybeGone = (b: any): boolean => b.flag === GONE_FLAG;
/** Height of the tallest building in a list, marked when that number was filled in: "≥ " from GLO-30, "~" for the 5 m default. */
export function tallestOf(list: any[]): { h: number; mark: "" | "≥ " | "~"; filled: boolean } {
  const b = list.reduce((a: any, x: any) => ((x.height_m ?? 0) > (a?.height_m ?? 0) ? x : a), null);
  return { h: b?.height_m ?? 0, mark: b?.height_method === GLO30_METHOD ? "≥ " : b?.height_method === DEFAULT_METHOD ? "~" : "", filled: !!b && isFilled(b) };
}
/** Dashed outline of footprints that may be gone (no height, seen by Microsoft only). */
export const goneStroke = (c: Ctx) => ({ stroke: c.s.color.text_muted, "stroke-width": 0.8, "stroke-dasharray": "2 1.6" });
/** One line on heights the pipeline filled in and on footprints that may be gone; none (old packs: always) → no line. */
export function fillNote(c: Ctx, inb: any[], withGone = true): string[] {
  const w = T[c.lang].fill, k = (f: (b: any) => boolean) => inb.filter(f).length;
  const d = k((b) => b.height_method === DEFAULT_METHOD), g = k((b) => b.height_method === GLO30_METHOD), m = withGone ? k(maybeGone) : 0;
  const filled = [d && w.d.replace("{n}", int(d, c.lang)), g && w.g.replace("{n}", int(g, c.lang))].filter(Boolean).join(" · ");
  const s = [filled && `${w.head}: ${filled}`, m && w.gone.replace("{n}", int(m, c.lang))].filter(Boolean).join(" · ");
  return s ? [`${s}.`] : [];
}
export const byId = (a: any, b: any) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Buildings in the frame, id order; registers their footprint (and optionally height) sources for the footer. */
export function framed(c: Ctx, withHeightSource = false): any[] {
  const inb = c.site.buildings.filter((b: any) => b.in_frame).sort(byId);
  inb.forEach((b: any) => {
    c.used.add(b.footprint_source);
    if (withHeightSource && b.height_source) c.used.add(b.height_source);
  });
  return inb;
}

export const bpath = (c: Ctx, b: any) => tag("path", { d: pathD(b.footprint, c.v), "data-id": b.id });

/** One filled group of buildings: <g fill><g id data-n>paths</g></g> (same shape the Height tile uses, so tests read every tile alike). */
export function bgroup(c: Ctx, id: string, fill: string, list: any[], extra: Record<string, string | number> = {}): string {
  if (!list.length) return "";
  return tag("g", { fill, "fill-rule": "evenodd" }, tag("g", { id, ...extra, "data-n": list.length }, list.map((b) => bpath(c, b)).join("")));
}

/** Context buildings (faint, no ids): only to locate the tile's own layer. */
export function contextBuildings(c: Ctx, list: any[]): string {
  if (!list.length || c.p.context === false) return "";
  return tag("g", { id: "context", fill: c.s.color.context, "fill-rule": "evenodd", "data-n": list.length },
    list.map((b) => tag("path", { d: pathD(b.footprint, c.v) })).join(""));
}

export type LegendItem = { id: string; fill: string; under?: string; label: string; sub?: string; n?: number | null; line?: { w: number; dash?: string } };

/** Legend: a title, then one column per item (swatch, label, mono sub line), then optional note lines. Lists only what is drawn. */
export function legend(c: Ctx, title: string, items: LegendItem[], notes: string[] = []): string {
  const lx = 330, ly = MAP_BOTTOM + 34, span = W - 70 - lx;
  const cw = Math.min(150, Math.floor(span / Math.max(1, items.length)));
  const o = [text(c, lx, ly, title, { size: 11, muted: true })];
  items.forEach((it, i) => {
    const x = lx + i * cw;
    const sw = it.line
      ? tag("line", { x1: x, x2: x + cw - 12, y1: ly + 17, y2: ly + 17, stroke: it.fill, "stroke-width": it.line.w, "stroke-dasharray": it.line.dash ?? null })
      : (it.under ? tag("rect", { x, y: ly + 10, width: cw - 12, height: 14, fill: it.under }) : "") +
        tag("rect", { x, y: ly + 10, width: cw - 12, height: 14, fill: it.fill, stroke: it.fill === c.s.color.no_data ? c.s.color.rule : null, "stroke-width": 0.6 });
    o.push(tag("g", { "data-legend": it.id, "data-n": it.n ?? null },
      sw + text(c, x, ly + 40, it.label, { size: 12 }) + (it.sub ? text(c, x, ly + 56, it.sub, { mono: true, size: 10.5, muted: true }) : "")));
  });
  notes.forEach((s, i) => o.push(text(c, lx, ly + 78 + i * 15, s, { size: 11, muted: true })));
  return tag("g", { id: "legend" }, o.join(""));
}

/** Footer confidence line for tiles that read building heights: share of A/B/C/D + how many have a number. With a
 *  proposal the sheet draws another set of buildings (hidden ones gone, masses in), so count those: site.summary still
 *  describes the existing site. */
export function heightConfidence(c: Ctx, label: string, withHeight: string): string {
  const inb = c.site.proposal ? c.site.buildings.filter((b: any) => b.in_frame) : null;
  const sm = inb ? {
    buildings_in_frame: inb.length,
    buildings_with_height: inb.filter((b: any) => b.height_m != null).length,
    by_confidence: Object.fromEntries(["A", "B", "C", "D"].map((k) => [k, inb.filter((b: any) => b.confidence === k).length])),
  } : c.site.summary, tot = sm.buildings_in_frame, lang = c.lang;
  const lv = (["A", "B", "C", "D"] as const).filter((k) => sm.by_confidence[k] > 0);
  const filled = c.site.buildings.filter((b: any) => b.in_frame && isFilled(b)).length;
  return `${label}: ` + lv.map((k) => `${k} ${int(sm.by_confidence[k], lang)} (${pctOf(sm.by_confidence[k], tot, lang)})`).join(" · ") +
    ` · ${int(sm.buildings_with_height, lang)}/${int(tot, lang)} ${withHeight}` +
    (filled ? ` (${int(filled, lang)} ${T[lang].fill.short})` : "") +
    (c.site.proposal ? ` · U ${int(c.site.proposal.stats.masses.length, lang)} ${lang === "vi" ? "khối đề xuất" : "proposed masses"}` : "");
}
const pctOf = (p: number, t: number, lang: "vi" | "en") => {
  const s = (t ? (100 * p) / t : 0).toFixed(1);
  return lang === "vi" ? `${s.replace(".", ",")} %` : `${s}%`;
};

// ---------- geometry inside the frame (local metres; R = a radius or a frame) ----------

const rings = (g: any): Pt[][] =>
  g.type === "Polygon" ? g.coordinates : g.type === "MultiPolygon" ? g.coordinates.flat() : [];

/** Area of the union of polygons inside the disc of radius R (scan lines every `dy` m, even-odd per polygon,
 *  intervals merged across polygons) — overlapping features (park over grass) are counted once. */
export function unionAreaInDisc(geoms: any[], R: number | Fr, dy = 0.25): number {
  const f = asFrame(R);
  const polys = geoms.map(rings).filter((r) => r.length).map((rs) => {
    let y0 = Infinity, y1 = -Infinity;
    for (const r of rs) for (const p of r) (y0 = Math.min(y0, p[1])), (y1 = Math.max(y1, p[1]));
    return { rs, y0, y1 };
  });
  let area = 0;
  for (let y = -f.R + dy / 2; y < f.R; y += dy) {
    const half = halfAt(f, y);
    const iv: Pt[] = [];
    for (const p of polys) {
      if (y < p.y0 || y > p.y1) continue;
      const xs: number[] = [];
      for (const r of p.rs)
        for (let i = 0; i < r.length - 1; i++) {
          const [ax, ay] = r[i], [bx, by] = r[i + 1];
          if ((ay > y) !== (by > y)) xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
        }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const a = Math.max(xs[i], -half), b = Math.min(xs[i + 1], half);
        if (b > a) iv.push([a, b]);
      }
    }
    iv.sort((a, b) => a[0] - b[0]);
    let cur: Pt | null = null;
    for (const s of iv) {
      if (cur && s[0] <= cur[1]) cur[1] = Math.max(cur[1], s[1]);
      else {
        if (cur) area += (cur[1] - cur[0]) * dy;
        cur = [s[0], s[1]];
      }
    }
    if (cur) area += (cur[1] - cur[0]) * dy;
  }
  return area;
}

/** Length of a line geometry inside the frame (exact clipping; frame.ts lengthIn). */
export const lengthInDisc = (g: any, R: number | Fr): number => lengthIn(g, asFrame(R));

/** Area-weighted centroid of the outer ring of a (Multi)Polygon, local metres. */
export function centroid(g: any): Pt {
  const r: Pt[] = g.type === "Polygon" ? g.coordinates[0] : g.coordinates[0][0];
  let A = 0, x = 0, y = 0;
  for (let i = 0; i < r.length - 1; i++) {
    const f = r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
    A += f; x += (r[i][0] + r[i + 1][0]) * f; y += (r[i][1] + r[i + 1][1]) * f;
  }
  return A ? [x / (3 * A), y / (3 * A)] : r[0];
}

/** Where most of a layer sits: share of area per zone (8 compass sectors of 45° from north, clockwise, or 8 = within R/3
 *  of the centre), each feature counted whole at its centroid. Returns the zone with the largest share. */
export const SPREAD = 0.25;
export function mainZone(c: Ctx, geoms: any[], areaOf: (g: any) => number): { zone: number; share: number } | null {
  const A = new Array(9).fill(0);
  let tot = 0;
  for (const g of geoms) {
    const a = areaOf(g);
    if (!(a > 0)) continue;
    const [x, y] = centroid(g);
    const z = zoneOf(c.f, x, y);
    A[z] += a; tot += a;
  }
  if (!tot) return null;
  let best = 0;
  for (let z = 1; z < 9; z++) if (A[z] > A[best] + 1e-9) best = z;
  // the 9 zones have the same area (centre disc R/3 = 1/9 of the round frame; 3 × 3 equal cells of the square), so an even spread is ~11 % each:
  // below 2.25 × that (25 %) no zone stands out → zone -1 "spread out"
  return { zone: A[best] / tot >= SPREAD ? best : -1, share: A[best] / tot };
}

/** Plain polygon area (local m²) of a (Multi)Polygon, holes subtracted. */
export function polyArea(g: any): number {
  const polys: Pt[][][] = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
  let A = 0;
  for (const p of polys)
    p.forEach((r, i) => {
      let a = 0;
      for (let j = 0; j < r.length - 1; j++) a += r[j][0] * r[j + 1][1] - r[j + 1][0] * r[j][1];
      A += (i ? -1 : 1) * Math.abs(a / 2);
    });
  return A;
}

/** Pick label spots: candidates in priority order, a label is kept only if its centre is ≥ gap px from every kept one. */
export function spread<T>(c: Ctx, list: T[], at: (x: T) => Pt, max: number, gap: number): { it: T; x: number; y: number }[] {
  const out: { it: T; x: number; y: number }[] = [];
  for (const it of list) {
    if (out.length >= max) break;
    const [mx, my] = at(it);
    const x = c.v.ox + mx * c.v.k, y = c.v.oy - my * c.v.k;
    if (frameDist(c.f, mx, my) * c.v.k > c.hp - 26) continue; // a label cut by the frame reads as a different number
    if (out.some((p) => Math.hypot(p.x - x, p.y - y) < gap)) continue;
    out.push({ it, x, y });
  }
  return out;
}
