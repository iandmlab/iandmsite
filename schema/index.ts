// I&M Site — schema package: JSON Schema validation (Ajv, draft 2020-12) + semantic checks
// that JSON Schema cannot express (ring closure, cross references, counts, data rules).
// Runs unchanged in Node, the browser and a Cloudflare Worker (no fs, no network).
import Ajv2020 from "ajv/dist/2020.js";
import common from "./common.schema.json" with { type: "json" };
import regionPack from "./region-pack.schema.json" with { type: "json" };
import siteContext from "./site-context.schema.json" with { type: "json" };
import proposal from "./proposal.schema.json" with { type: "json" };

export type Kind = "region-pack" | "site-context" | "proposal";
export type Issue = { layer: "schema" | "semantic"; path: string; message: string };

const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false, allowUnionTypes: true });
ajv.addSchema(common);
const validators = {
  "region-pack": ajv.compile(regionPack),
  "site-context": ajv.compile(siteContext),
  proposal: ajv.compile(proposal),
};

// ---------- helpers ----------
type Pt = [number, number];
const shoelace = (ring: Pt[]): number => {
  let s = 0;
  for (let i = 0; i < ring.length - 1; i++) s += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return s / 2;
};
/** Area of a GeoJSON Polygon / MultiPolygon (outer minus holes), m². */
export function area(g: any): number {
  const poly = (rings: Pt[][]) => Math.abs(shoelace(rings[0])) - rings.slice(1).reduce((a, r) => a + Math.abs(shoelace(r)), 0);
  return g.type === "Polygon" ? poly(g.coordinates) : g.coordinates.reduce((a: number, p: Pt[][]) => a + poly(p), 0);
}
function rings(g: any): Pt[][] {
  if (g?.type === "Polygon") return g.coordinates;
  if (g?.type === "MultiPolygon") return g.coordinates.flat();
  return [];
}
/** Height tier by floors: < 7 · 7–14 · 14–28 · 28–55 · > 55 m. */
export const tierOf = (h: number | null): number | null =>
  h == null ? null : h < 7 ? 1 : h < 14 ? 2 : h < 28 ? 3 : h < 55 ? 4 : 5;
/** Road level from class: 1 main · 2 secondary · 3 tertiary · 4 local · 5 service & paths. */
const ROAD_LEVEL: Record<string, number> = {
  motorway: 1, trunk: 1, primary: 1, secondary: 2, tertiary: 3, residential: 4, living_street: 4, unclassified: 4,
};
export const roadLevel = (cls: string): number => ROAD_LEVEL[cls] ?? 5;

class Checker {
  issues: Issue[] = [];
  fail(path: string, message: string) {
    this.issues.push({ layer: "semantic", path, message });
  }
  closed(g: any, path: string) {
    rings(g).forEach((r, i) => {
      const a = r[0], b = r[r.length - 1];
      if (a[0] !== b[0] || a[1] !== b[1]) this.fail(`${path}/coordinates`, `ring ${i} not closed`);
    });
  }
  unique(list: { id: string }[], path: string) {
    const seen = new Set<string>();
    list.forEach((x, i) => {
      if (seen.has(x.id)) this.fail(`${path}/${i}/id`, `duplicate id '${x.id}'`);
      seen.add(x.id);
    });
  }
  known(ids: Set<string>, ref: string | null, path: string) {
    if (ref != null && !ids.has(ref)) this.fail(path, `unknown source '${ref}'`);
  }
}

// ---------- semantic rules per kind ----------
function checkRegionPack(d: any, c: Checker) {
  c.unique(d.sources, "/sources");
  const lic = new Map<string, string>(d.sources.map((s: any) => [s.id, s.license]));
  const ids = new Set(lic.keys());
  d.layers.forEach((l: any, i: number) => {
    l.sources.forEach((s: string, j: number) => c.known(ids, s, `/layers/${i}/sources/${j}`));
    const want = [...new Set(l.sources.map((s: string) => lic.get(s)).filter(Boolean))].sort().join(",");
    const got = [...l.license].sort().join(",");
    if (want !== got) c.fail(`/layers/${i}/license`, `licence [${got}] does not match its sources [${want}]`);
  });
  const [w, s, e, n] = d.extent.bbox_wgs84;
  if (!(w < e && s < n)) c.fail("/extent/bbox_wgs84", "bbox must be [west < east, south < north]");
  const cov = d.extent.coverage_wgs84;
  if (cov) {
    const rings: number[][][] = cov.type === "Polygon" ? cov.coordinates : cov.coordinates.flat();
    const eps = 1e-4;
    const out = rings.flat().find(([x, y]) => !(x >= w - eps && x <= e + eps && y >= s - eps && y <= n + eps));
    if (out) c.fail("/extent/coverage_wgs84", `outline point ${out} lies outside bbox_wgs84`);
    if (rings.some((r) => r.length < 4)) c.fail("/extent/coverage_wgs84", "every ring needs ≥ 4 points (closed)");
  }
  const cf = d.confidence;
  const lv = (["A", "B", "C", "D"] as const).filter((k) => cf[k]);
  const sum = lv.reduce((a, k) => a + cf[k].count, 0);
  if (sum !== cf.total) c.fail("/confidence", `A+B+C+D counts = ${sum} ≠ total ${cf.total}`);
  lv.forEach((k) => {
    const want = cf.total ? cf[k].count / cf.total : 0;
    if (Math.abs(cf[k].ratio - want) > 5e-4) c.fail(`/confidence/${k}/ratio`, `ratio ${cf[k].ratio} ≠ count/total ${want.toFixed(4)}`);
  });
  const bm = d.building_merge;
  if (bm && bm.before + bm.added - bm.duplicates_dropped !== bm.after)
    c.fail("/building_merge", "before + added − duplicates_dropped ≠ after");
}

// B5: building with Overture num_floors but no height → floors × 3.3 m, level B (copy of pipeline/config.py FLOOR_METHOD)
export const FLOOR_METHOD = "num-floors-x3.3";
// Heights the pipeline fills in where no source has a number (copies of pipeline/config.py): always level C, any footprint size.
// GLO30_METHOD = at least this high (30 m surface model minus the ground); DEFAULT_METHOD = a convention, so no height_source.
export const GLO30_METHOD = "glo30-dsm-minus-ground";
export const DEFAULT_METHOD = "default-5m";
export const GLO30_MIN_AREA = 600;
export const isFilled = (b: any): boolean => b.height_method === GLO30_METHOD || b.height_method === DEFAULT_METHOD;
/** Footprint Google saw no building on in 2023 and only Microsoft lists: left without a height, may be gone. */
export const GONE_FLAG = "maybe-gone";

function checkSiteContext(d: any, c: Checker) {
  const ids = new Set<string>(d.sources.map((s: any) => s.id));
  c.unique(d.sources, "/sources");
  for (const k of ["buildings", "roads", "green", "water", "landmarks"]) c.unique(d[k], `/${k}`);
  if (d.frame.shape === "polygon") c.closed(d.frame.boundary, "/frame/boundary");
  if (d.road_area) c.known(ids, d.road_area.source, "/road_area/source");

  d.buildings.forEach((b: any, i: number) => {
    const p = `/buildings/${i}`;
    c.closed(b.footprint, `${p}/footprint`);
    c.known(ids, b.footprint_source, `${p}/footprint_source`);
    c.known(ids, b.height_source, `${p}/height_source`);
    const a = area(b.footprint);
    if (Math.abs(a - b.area_m2) > Math.max(0.01, 0.01 * a)) c.fail(`${p}/area_m2`, `area_m2 ${b.area_m2} ≠ footprint area ${a.toFixed(2)}`);
    if (tierOf(b.height_m) !== b.tier) c.fail(`${p}/tier`, `tier ${b.tier} ≠ tier of height ${b.height_m} (${tierOf(b.height_m)})`);
    if (b.height_method === DEFAULT_METHOD ? b.height_source != null : (b.height_m == null) !== (b.height_source == null))
      c.fail(`${p}/height_source`, "height_m and height_source must be both set or both null (default height: no source)");
    if (b.flag === GONE_FLAG && (b.height_m != null || b.confidence !== "C")) c.fail(`${p}/flag`, `${GONE_FLAG} needs an empty height at level C`);
    //: A = height in source · B = Overture num_floors × 3.3 m (any size, B5) or Google 2.5D and ≥ 30 m² · C = < 30 m² or no height · D = tool estimate
    //: heights filled in by the pipeline (isFilled) are C at any size
    // The pack decides the 30 m² rule on the full-precision UTM area; a site re-measures the footprint after rounding to
    // cm around its own origin, so a building at 29.99 m² in the pack can read 30.02 here (B4, 10.7604/106.6667).
    // area_m2 is trusted to the same 1 % as the check above, so the threshold is too.
    const T30 = 0.01 * 30;
    const rule =
      isFilled(b) ? b.confidence === "C" && b.height_m != null && (b.height_method !== GLO30_METHOD || b.area_m2 >= 0.99 * GLO30_MIN_AREA)
      : b.confidence === "A" ? b.height_m != null && b.height_method === "source"
      : b.confidence === "B" ? b.height_m != null && (b.height_method === FLOOR_METHOD || (b.height_method !== "source" && b.area_m2 >= 30 - T30))
      : b.confidence === "C" ? b.height_m == null || (b.height_method !== "source" && b.height_method !== FLOOR_METHOD && b.area_m2 < 30 + T30)
      : b.height_m != null && !!b.height_method && b.height_method !== "source";
    if (!rule) c.fail(`${p}/confidence`, `confidence ${b.confidence} contradicts height ${b.height_m} / method ${b.height_method} / area ${b.area_m2}`);
  });

  d.roads.forEach((r: any, i: number) => {
    c.known(ids, r.source, `/roads/${i}/source`);
    if (roadLevel(r.class) !== r.level) c.fail(`/roads/${i}/level`, `level ${r.level} ≠ level of class ${r.class} (${roadLevel(r.class)})`);
  });
  for (const k of ["green", "water"]) d[k].forEach((f: any, i: number) => {
    c.closed(f.geometry, `/${k}/${i}/geometry`);
    c.known(ids, f.source, `/${k}/${i}/source`);
  });
  d.landmarks.forEach((l: any, i: number) => c.known(ids, l.source, `/landmarks/${i}/source`));
  // B5 round 2: building use, public facilities, tree canopy, terrain grid
  d.buildings.forEach((b: any, i: number) => b.use_source && c.known(ids, b.use_source, `/buildings/${i}/use_source`));
  for (const k of ["facilities", "trees"]) if (d[k]) {
    c.unique(d[k], `/${k}`);
    d[k].forEach((f: any, i: number) => {
      if (f.geometry) c.closed(f.geometry, `/${k}/${i}/geometry`);
      c.known(ids, f.source, `/${k}/${i}/source`);
    });
  }
  (d.facilities ?? []).forEach((f: any, i: number) => {
    // a point facility (Overture place) is never level A: positions of places are noisy
    if (!f.geometry && f.confidence === "A") c.fail(`/facilities/${i}/confidence`, "a facility without geometry (place point) cannot be level A");
  });
  if (d.terrain) {
    const t = d.terrain;
    c.known(ids, t.source, "/terrain/source");
    if (t.z.length !== t.nx * t.ny) c.fail("/terrain/z", `${t.z.length} values ≠ nx × ny = ${t.nx * t.ny}`);
  }

  const inb = d.buildings.filter((b: any) => b.in_frame);
  const s = d.summary;
  const eq = (path: string, got: number, want: number) => got !== want && c.fail(`/summary/${path}`, `${got} ≠ counted ${want}`);
  eq("buildings_total", s.buildings_total, d.buildings.length);
  eq("buildings_in_frame", s.buildings_in_frame, inb.length);
  eq("buildings_with_height", s.buildings_with_height, inb.filter((b: any) => b.height_m != null).length);
  for (const k of ["A", "B", "C", "D"]) eq(`by_confidence/${k}`, s.by_confidence[k], inb.filter((b: any) => b.confidence === k).length);
  for (const k of ["1", "2", "3", "4", "5", "none"])
    eq(`by_tier/${k}`, s.by_tier[k], inb.filter((b: any) => String(b.tier ?? "none") === k).length);
  eq("roads_named", s.roads_named, d.roads.filter((r: any) => r.name).length);
}

function checkProposal(d: any, c: Checker) {
  if (d.boundary) c.closed(d.boundary, "/boundary");
  c.unique(d.masses, "/masses");
  if (d.author.kind === "ai" && !d.author.tool) c.fail("/author/tool", "AI-placed proposal must name the tool");
  d.masses.forEach((m: any, i: number) => {
    const p = `/masses/${i}`;
    if (m.shape === "polygon") {
      c.closed(m.footprint, `${p}/footprint`);
      if (area(m.footprint) <= 0) c.fail(`${p}/footprint`, "footprint has zero area");
    }
    if (m.floors != null && m.height_m != null && Math.abs(m.height_m - m.floors * d.floor_height_m) > d.floor_height_m)
      c.fail(p, `height_m ${m.height_m} inconsistent with ${m.floors} floors × ${d.floor_height_m} m`);
  });
}

/** Footprint area of one proposal mass (m²). */
export const massArea = (m: any): number => (m.shape === "box" ? m.length_m * m.width_m : area(m.footprint));
/** Floors of one mass: given floors, else round(height / floor height). */
export const massFloors = (m: any, floorHeight: number): number => m.floors ?? Math.round(m.height_m / floorHeight);

/** Validate any I&M Site document; kind is read from the document unless given. */
export function validate(doc: any, kind?: Kind): Issue[] {
  const k = (kind ?? doc?.kind) as Kind;
  const v = validators[k];
  if (!v) return [{ layer: "schema", path: "/kind", message: `unknown kind '${doc?.kind}'` }];
  if (!v(doc)) return (v.errors ?? []).map((e) => ({ layer: "schema", path: e.instancePath || "/", message: `${e.keyword}: ${e.message}` }));
  const c = new Checker();
  ({ "region-pack": checkRegionPack, "site-context": checkSiteContext, proposal: checkProposal })[k](doc, c);
  return c.issues;
}
