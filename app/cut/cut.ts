// M6 — cut a site from a released Region pack into a Site context model (TypeScript port of pipeline/cut_site.py).
// Reads only the GeoParquet row groups whose bbox statistics touch the site (HTTP range requests in the browser,
// file reads in Node), projects to local metres around the centre (UTM, rounded to cm), and rebuilds the same
// site-context JSON as the Python cutter, operation for operation with GEOS. Output is meant to be byte-identical
// to cut_site.py when serialised with pyDumps().
import { parquetMetadataAsync, parquetReadObjects, type AsyncBuffer, type FileMetaData } from "hyparquet";
import { compressors } from "hyparquet-compressors";
import proj4 from "proj4";
import { readWkb, mapCoords, type Geom } from "./wkb.ts";
import { npRound, pyRound, pyFloat } from "./pyjson.ts";
import type { Geos, G } from "./geos.ts";
import { GONE_FLAG } from "../../schema/index.ts";

/** Where the cutter reads a pack from. `file(name)` returns an AsyncBuffer (hyparquet) for one pack file. */
export type PackSource = {
  manifest: any;
  landmarks: any;
  /** wind.json of the pack (ERA5 roses per point); absent in packs without wind. */
  wind?: any;
  file(name: string): Promise<AsyncBuffer>;
  /** Optional layer files (B5 round 2: facilities / trees / terrain) — false when the pack has none. */
  has?(name: string): boolean;
};
/** r = radius (circle) or half the side (square, sides along the local UTM grid axes, not rotated). */
export type CutOptions = { id: string; name: { vi: string; en: string }; lat: number; lon: number; r: number; frame?: "circle" | "square" };
export type CutStats = { bytes: Record<string, number>; rowGroups: Record<string, string>; rows: Record<string, number>; ms: number };

const BUFFER = 0.1;
/** No site east of this meridian (pipeline/config.py EAST_LIMIT_LON). tests/cut.ts checks both match. */
export const EAST_LIMIT_LON = 109.5;
export const EAST_LIMIT_MSG =
  "Ngoài vùng hỗ trợ: I&M Site Analysis chỉ dựng dữ liệu phía tây kinh tuyến 109,5°E (đất liền và đảo ven bờ). " +
  "Outside the supported area: I&M Site Analysis only builds data west of 109.5°E (mainland and near-shore islands).";
// copied from pipeline/config.py (ROAD_WIDTH) and cut_site.py (ROAD_CLASSES, SITE_SOURCES); npm test compares outputs
const ROAD_WIDTH: Record<string, number> = {
  motorway: 24, trunk: 24, primary: 20, secondary: 14, tertiary: 10, residential: 7, living_street: 6, unclassified: 6,
  service: 4, pedestrian: 4, track: 3, crosswalk: 3, footway: 2, path: 2, steps: 2, cycleway: 2, sidewalk: 2, bridleway: 2,
  unknown: 5,
};
const ROAD_CLASSES = new Set(Object.keys(ROAD_WIDTH));
const SITE_SOURCES = new Set(["overture-buildings", "overture-transportation", "overture-base", "overture-places", "google-open-buildings-25d", "era5-open-meteo",
  "meta-canopy-height", "copernicus-dem-glo30"]);
// B5 round 2 — copied from cut_site.py (TERRAIN_STEP, TERRAIN_METHOD)
const TERRAIN_STEP = 30;
const TERRAIN_METHOD = "Copernicus GLO-30 DSM, ground = min filter 150 m + mean 3x3 (removes buildings / trees smaller than the window), " +
  "bilinear to a local 30 m grid";

/** Python bisect.bisect_right on an ascending array. */
function bisectRight(a: number[], x: number): number {
  let lo = 0, hi = a.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (x < a[mid]) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** Local square grid from −E to E (step TERRAIN_STEP), bilinear from the pack's DEM points — same operations as cut_site.py dem_grid(). */
function demGrid(pts: { row: number; col: number; z: number | null; x: number; y: number }[], E: number, inv: (x: number, y: number) => number[], ox: number, oy: number) {
  if (!pts.length) return null;
  const z = new Map<string, number | null>();
  const colx = new Map<number, number>(), rowy = new Map<number, number>();
  for (const p of pts) {
    z.set(`${p.row},${p.col}`, p.z);
    colx.set(p.col, p.x); rowy.set(p.row, p.y);
  }
  const cols = [...colx.keys()].sort((a, b) => a - b), rows = [...rowy.keys()].sort((a, b) => a - b);
  const xs = cols.map((c) => colx.get(c)!), ys = rows.map((r) => rowy.get(r)!), neg = ys.map((y) => -y);
  const n = Math.round((2 * E) / TERRAIN_STEP) + 1;
  const out: (number | null)[] = [];
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const lx = -E + i * TERRAIN_STEP, ly = -E + j * TERRAIN_STEP;
      const [lo, la] = inv(lx + ox, ly + oy);
      const a = bisectRight(xs, lo) - 1, b = bisectRight(neg, -la) - 1;
      if (a < 0 || b < 0 || a + 1 >= xs.length || b + 1 >= ys.length) { out.push(null); continue; }
      const k = [[rows[b], cols[a]], [rows[b], cols[a + 1]], [rows[b + 1], cols[a]], [rows[b + 1], cols[a + 1]]].map(([r, c]) => z.get(`${r},${c}`));
      if (k.some((v) => v == null)) { out.push(null); continue; }
      const tx = (lo - xs[a]) / (xs[a + 1] - xs[a]);
      const ty = (ys[b] - la) / (ys[b] - ys[b + 1]);
      const v = k[0]! * (1 - tx) * (1 - ty) + k[1]! * tx * (1 - ty) + k[2]! * (1 - tx) * ty + k[3]! * tx * ty;
      out.push(pyRound(v, 1));
    }
  return { source: "copernicus-dem-glo30", method: TERRAIN_METHOD, confidence: "D", step_m: TERRAIN_STEP, x0: -E, y0: -E, nx: n, ny: n, z: out };
}

/** Bytes actually fetched through an AsyncBuffer (to report what a cut costs over the network). */
export function counted(buf: AsyncBuffer, tally: { n: number }): AsyncBuffer {
  return {
    byteLength: buf.byteLength,
    slice(start: number, end?: number) {
      tally.n += (end ?? buf.byteLength) - start;
      return buf.slice(start, end);
    },
  };
}

type Box = { x0: number; x1: number; y0: number; y1: number };

/** Rows whose bbox overlaps the query box (strict, as the SQL in cut_site.py), sorted by id. */
async function readLayer(src: PackSource, layer: string, cols: string[], box: Box, stats: CutStats) {
  const tally = { n: 0 };
  const file = counted(await src.file(`${layer}.parquet`), tally);
  const meta: FileMetaData = await parquetMetadataAsync(file, { geoparquet: false } as any); // keep geometry as WKB
  const stat = (rg: any, name: string) => {
    const c = rg.columns.find((c: any) => c.meta_data?.path_in_schema.join(".") === `bbox.${name}`)?.meta_data?.statistics;
    return { min: Number(c?.min_value ?? -Infinity), max: Number(c?.max_value ?? Infinity) };
  };
  const rows: any[] = [];
  const used: number[] = [];
  let start = 0;
  for (const [i, rg] of meta.row_groups.entries()) {
    const n = Number(rg.num_rows);
    const hit = stat(rg, "xmin").min < box.x1 && stat(rg, "xmax").max > box.x0 && stat(rg, "ymin").min < box.y1 && stat(rg, "ymax").max > box.y0;
    if (hit) {
      used.push(i);
      const part = await parquetReadObjects({
        file, metadata: meta, columns: [...cols, "geometry", "bbox"], rowStart: start, rowEnd: start + n,
        compressors, geoparquet: false, utf8: false,
      } as any);
      for (const r of part) {
        const b = r.bbox;
        if (b.xmin < box.x1 && b.xmax > box.x0 && b.ymin < box.y1 && b.ymax > box.y0) rows.push(r);
      }
    }
    start += n;
  }
  rows.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  stats.bytes[layer] = tally.n;
  stats.rowGroups[layer] = `${used.length}/${meta.row_groups.length}`;
  stats.rows[layer] = rows.length;
  return rows;
}

/** Keep the parts of dimension dim (1 lines, 2 polygons) — same as cut_site.py only(); null when none. */
export function only(g: Geom, dim: 1 | 2): Geom | null {
  const parts: any[] = [];
  const walk = (x: Geom) => {
    if (x.type === "GeometryCollection") x.geometries.forEach(walk);
    else if (dim === 2 && x.type === "Polygon") parts.push(x.coordinates);
    else if (dim === 2 && x.type === "MultiPolygon") parts.push(...x.coordinates);
    else if (dim === 1 && x.type === "LineString") parts.push(x.coordinates);
    else if (dim === 1 && x.type === "MultiLineString") parts.push(...x.coordinates);
  };
  if (g.type !== "GeometryCollection") return (dim === 2 ? /Polygon$/ : /LineString$/).test(g.type) ? g : null;
  walk(g);
  if (!parts.length) return null;
  const [one, multi] = dim === 2 ? ["Polygon", "MultiPolygon"] : ["LineString", "MultiLineString"];
  return (parts.length === 1 ? { type: one, coordinates: parts[0] } : { type: multi, coordinates: parts }) as Geom;
}

const str = (v: any) => (v == null ? null : typeof v === "string" ? v : new TextDecoder().decode(v));
const num = (v: any) => (v == null ? null : Number(v));

/** True when the area read for a site (R + buffer, as the cut reads it) reaches east of EAST_LIMIT_LON. The cutter refuses
 *  such a site before any read; the MCP server asks the same question first (one rule, one place). */
export function eastOfLimit(lat: number, lon: number, r: number): boolean {
  const d = (r * (1 + BUFFER)) / 111320 * 1.05 / Math.cos(lat * (Math.PI / 180));
  return lon + d > EAST_LIMIT_LON;
}

/** False where pipeline/run.py refuses to build the 0.1° cell of a point: east of EAST_LIMIT_LON, or a cell touching the equator
 *  or the prime meridian and beyond (box_scope). Sea is not checked here: the command says so. */
export const canBuild = (lon: number, lat: number) => lon >= 0.1 && lat >= 0.1 && lon < EAST_LIMIT_LON;

/** Square |x|, |y| ≤ h as shapely.box(-h, -h, h, h) builds it (same vertex order, so GEOS cuts the same way). */
export const squareRing = (h: number): Geom => ({ type: "Polygon", coordinates: [[[h, -h], [h, h], [-h, h], [-h, -h], [h, -h]]] } as Geom);

export async function cutSite(src: PackSource, geos: Geos, o: CutOptions): Promise<{ site: any; stats: CutStats }> {
  if (eastOfLimit(o.lat, o.lon, o.r)) throw new Error(EAST_LIMIT_MSG); // before any read
  const t0 = performance.now();
  const stats: CutStats = { bytes: {}, rowGroups: {}, rows: {}, ms: 0 };
  const man = src.manifest;
  const { r, lat, lon } = o;
  const zone = Math.floor((lon + 180) / 6) + 1;
  const epsg = 32600 + zone;
  const tf = proj4("EPSG:4326", `+proj=utm +zone=${zone} +datum=WGS84 +units=m +no_defs`);
  const [ox, oy] = tf.forward([lon, lat]);
  const toLoc = (g: Geom) => mapCoords(g, (p) => {
    const [x, y] = tf.forward([p[0], p[1]]);
    return [npRound(x - ox, 2), npRound(y - oy, 2)];
  });
  const owned: G[] = [];
  const own = (g: G) => (owned.push(g), g);
  const origin = own(geos.point(0, 0));
  const square = o.frame === "square";
  const keep = own(square ? geos.fromGeom(squareRing(r * (1 + BUFFER))) : geos.buffer(origin, r * (1 + BUFFER), 64)); // area kept (as chuan_bi.py)
  const frame = own(square ? geos.fromGeom(squareRing(r)) : geos.buffer(origin, r, 256));
  const deg = (r * (1 + BUFFER)) / 111320 * 1.05;
  const dl = deg / Math.cos(lat * (Math.PI / 180));
  const box = { x0: lon - dl, x1: lon + dl, y0: lat - deg, y1: lat + deg };
  const local = (wkb: Uint8Array) => own(geos.fromGeom(toLoc(readWkb(wkb))));

  try {
    // buildings: footprint kept whole when it touches the kept area
    const buildings: any[] = [];
    const layerOf = (name: string) => man.layers.find((l: any) => l.files.some((f: any) => f.path === `${name}.parquet`));
    const hasLayer = (name: string) => (src.has ? src.has(name) : true) && !!layerOf(name);
    // packs before B5 round 2 have no use columns: buildings layer then lists no overture-places source
    const withUse = layerOf("buildings")?.sources.includes("overture-places");
    // packs built before blank footprints were filtered: the buildings layer lists no Copernicus source, nothing is flagged
    const withGone = layerOf("buildings")?.sources.includes("copernicus-dem-glo30");
    for (const x of await readLayer(src, "buildings", ["id", "area_m2", "height_m", "tier", "confidence", "height_source", "height_method", ...(withGone ? ["flag"] : []), ...(withUse ? ["use", "use_source", "use_confidence"] : [])], box, stats)) {
      const g = local(x.geometry);
      if (geos.isEmpty(g) || !geos.intersects(g, keep)) continue;
      const rec: any = {
        id: `b${String(buildings.length + 1).padStart(4, "0")}`, footprint: geos.toGeom(g), area_m2: pyRound(geos.area(g), 2),
        height_m: num(x.height_m), tier: num(x.tier), confidence: str(x.confidence), height_source: str(x.height_source),
        footprint_source: "overture-buildings", in_frame: geos.intersects(g, frame),
      };
      if (str(x.height_method)) rec.height_method = str(x.height_method);
      if (withGone && str(x.flag) === GONE_FLAG) rec.flag = GONE_FLAG;
      if (withUse && str(x.use)) Object.assign(rec, { use: str(x.use), use_source: str(x.use_source), use_confidence: str(x.use_confidence) });
      buildings.push(rec);
    }

    // roads / green / water: cut to the kept area
    // a cut can leave stray points / lines where an edge grazes the circle: keep only the layer's own dimension
    const clip = async (layer: string, cols: string[], dim: 1 | 2) => {
      const out: [any, Geom][] = [];
      for (const x of await readLayer(src, layer, cols, box, stats)) {
        const gi = own(geos.setPrecision(own(geos.intersection(local(x.geometry), keep)), 0));
        const g = geos.isEmpty(gi) ? null : only(geos.toGeom(gi), dim);
        if (g) out.push([x, g]);
      }
      return out;
    };
    const roads: any[] = [];
    const widths: Record<string, number> = {};
    let measured = 0;
    const roadW: number[] = [];
    for (const [x, g] of await clip("roads", ["id", "class", "level", "name", "width_m", "width_source"], 1)) {
      const c0 = str(x.class)!;
      const cls = ROAD_CLASSES.has(c0) ? c0 : "unknown";
      roads.push({ id: `r${String(roads.length + 1).padStart(4, "0")}`, class: cls, level: Math.trunc(Number(x.level)), name: str(x.name), geometry: g, source: "overture-transportation" });
      roadW.push(Number(x.width_m));
      if (str(x.width_source) === "overture-width") measured++;
      else widths[cls] = ROAD_WIDTH[cls] ?? 5;
    }
    const green = (await clip("green", ["id", "class"], 2)).map(([x, g], i) => ({
      id: `g${String(i + 1).padStart(3, "0")}`, class: str(x.class), geometry: g, source: "overture-base",
    }));
    const water = (await clip("water", ["id", "subtype", "class"], 2)).map(([x, g], i) => ({
      id: `w${String(i + 1).padStart(3, "0")}`, class: str(x.class) || str(x.subtype), geometry: g, source: "overture-base",
    }));

    // road area: centre lines buffered by width, merged (GEOS owns the parts after unaryUnion)
    const parts = roads.map((x, i) => {
      const line = geos.fromGeom(x.geometry);
      const b = geos.buffer(line, roadW[i] / 2, 8);
      geos.drop(line);
      return b;
    });
    const merged = own(geos.unaryUnion(parts));
    const ra = own(geos.setPrecision(own(geos.simplify(own(geos.intersection(merged, keep)), 0.05)), 0.01));
    let method = "centre line buffered by assumed width per class, merged, cut to frame + buffer";
    if (measured) method += `; ${measured} segment(s) use the Overture width_rules value instead`;
    // no road in reach (edge of the pack): no road_area (optional in the schema)
    const raGeom = geos.isEmpty(ra) ? null : only(geos.toGeom(ra), 2);
    const road_area = raGeom && {
      geometry: raGeom, method, widths_m: Object.fromEntries(Object.entries(widths).sort(([a], [b]) => (a < b ? -1 : 1))),
      confidence: "C", source: "overture-transportation",
    };

    const lmj = src.landmarks;
    const landmarks: any[] = [];
    for (const it of lmj.items) {
      const [x, y] = tf.forward([it.lon, it.lat]);
      const p = [pyRound(x - ox, 1), pyRound(y - oy, 1)];
      const pt = own(geos.point(p[0], p[1]));
      if (geos.within(pt, keep))
        landmarks.push({
          id: it.id, name: it.name, kind: it.kind, position: p, source: lmj.source, confidence: lmj.confidence, curated_by: lmj.curated_by,
          note: `Overture place '${it.overture_name}' (confidence ${typeof it.overture_confidence === "number" ? pyFloat(it.overture_confidence) : it.overture_confidence}); chưa duyệt vị trí`,
        });
    }

    // wind: nearest ERA5 point of the pack (equirectangular km, same formula as cut_site.py)
    let wind: any = null;
    if (src.wind) {
      const wj = src.wind;
      const km = (p: any) => Math.hypot((p.lon - lon) * Math.cos((lat * Math.PI) / 180) * 111.32, (p.lat - lat) * 110.57);
      const best = [...wj.points].sort((a: any, b: any) => km(a) - km(b) || a.lon - b.lon || a.lat - b.lat)[0];
      wind = {
        source: wj.source, years: wj.years, height_m: wj.height_m, directions: wj.directions, direction_convention: wj.direction_convention,
        speed_bins_ms: wj.speed_bins_ms, calm_below_ms: wj.calm_below_ms, seasons: wj.seasons,
        cell: { lon: best.lon, lat: best.lat, cell_deg: best.cell_deg }, distance_km: pyRound(km(best), 1), roses: best.roses,
      };
    }

    // ---- B5 round 2: public facilities · tree canopy · terrain (absent in older packs) ----
    let facilities: any[] | null = null;
    if (hasLayer("facilities")) {
      facilities = [];
      for (const x of await readLayer(src, "facilities", ["id", "kind", "name", "source", "confidence", "px", "py"], box, stats)) {
        const [fx, fy] = tf.forward([Number(x.px), Number(x.py)]);
        const pos = [pyRound(fx - ox, 1), pyRound(fy - oy, 1)];
        const pt = own(geos.point(pos[0], pos[1]));
        if (!geos.within(pt, keep)) continue;
        const g = toLoc(readWkb(x.geometry));
        const rec: any = { id: `f${String(facilities.length + 1).padStart(3, "0")}`, kind: str(x.kind), name: str(x.name) };
        if (g.type === "Polygon" || g.type === "MultiPolygon") rec.geometry = g;
        Object.assign(rec, { position: pos, source: str(x.source), confidence: str(x.confidence) });
        facilities.push(rec);
      }
    }
    const trees = hasLayer("trees")
      ? (await clip("trees", ["id", "band"], 2)).map(([x, g], i) => ({ id: `t${String(i + 1).padStart(4, "0")}`, band: Math.trunc(Number(x.band)), geometry: g, source: "meta-canopy-height" }))
      : null;
    let terrain: any = null;
    if (hasLayer("terrain")) {
      const E = Math.ceil((r * (1 + BUFFER)) / TERRAIN_STEP) * TERRAIN_STEP;
      const hd = (E + 2 * TERRAIN_STEP) / 110570, hl = (E + 2 * TERRAIN_STEP) / (111320 * Math.cos((lat * Math.PI) / 180));
      const pts = (await readLayer(src, "terrain", ["id", "row", "col", "z_ground"], { x0: lon - hl, x1: lon + hl, y0: lat - hd, y1: lat + hd }, stats))
        .map((x: any) => {
          const p = readWkb(x.geometry) as any;
          return { row: Number(x.row), col: Number(x.col), z: num(x.z_ground), x: p.coordinates[0], y: p.coordinates[1] };
        });
      terrain = demGrid(pts, E, (x, y) => tf.inverse([x, y]), ox, oy);
    }

    const inb = buildings.filter((b) => b.in_frame);
    const count = (k: string, v: any) => inb.filter((b) => b[k] === v).length;
    const summary = {
      buildings_total: buildings.length, buildings_in_frame: inb.length,
      buildings_with_height: inb.filter((b) => b.height_m !== null).length,
      by_confidence: Object.fromEntries(["A", "B", "C", "D"].map((k) => [k, count("confidence", k)])),
      by_tier: { ...Object.fromEntries([1, 2, 3, 4, 5].map((k) => [String(k), count("tier", k)])), none: count("tier", null) },
      roads_named: roads.filter((x) => x.name).length,
    };
    const site = {
      kind: "site-context", schema_version: man.schema_version, id: o.id, name: o.name,
      anchor: { center: { lat, lon }, crs: { epsg, origin: [pyRound(ox, 2), pyRound(oy, 2)] }, units: "m" },
      frame: { shape: square ? "square" : "circle", radius_m: r, buffer_m: pyRound(r * BUFFER, 2) },
      region_pack: { id: man.id, version: man.version },
      // only packs built outside Vietnam carry it: country and clock of the place
      ...(man.analysis ? { place: { country: man.analysis.country, timezone: man.analysis.timezone, utc_offset_min: man.analysis.utc_offset_min } } : {}),
      sources: man.sources.filter((s: any) => SITE_SOURCES.has(s.id) && (s.id !== "era5-open-meteo" || wind)
        && (s.id !== "meta-canopy-height" || trees) && (s.id !== "copernicus-dem-glo30" || terrain || buildings.some((b) => b.height_source === s.id))),
      buildings, roads, green, water, ...(road_area ? { road_area } : {}), landmarks, ...(wind ? { wind } : {}),
      ...(facilities ? { facilities } : {}), ...(trees ? { trees } : {}), ...(terrain ? { terrain } : {}), summary,
    };
    stats.ms = Math.round(performance.now() - t0);
    return { site, stats };
  } finally {
    owned.forEach(geos.drop);
  }
}
