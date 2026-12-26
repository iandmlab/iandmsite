// I&M Site MCP — the tools as plain functions over one session (no MCP types here, so tests call them directly).
// Everything drawn comes from the Shared core (app/core) and the TS cutter (app/cut) — the same modules the app runs —
// so a tile made here is byte-identical to the tile the app shows for the same site + options (B7 check A2/C3).
// Reads the region pack from disk; no network at run time. Writes only the files it names, under the output folder.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { asyncBufferFromFile } from "hyparquet";
import { renderTile, export3dm, TILES, TILE_INFO, STYLES, SHEETS, NODATA_NAMES, applyProposal, proposalStats, hiddenIds, type TileId, type Params } from "../app/core/index.ts";
import { context } from "../app/core/chrome.ts";
import { overviewCells } from "../app/core/tiles/overview.ts";
import { RISE_DEFAULT } from "../app/core/tiles/rise.ts";
import { SUN_DATES } from "../app/core/m7/sun.ts";
import { cutSite, eastOfLimit, EAST_LIMIT_LON, EAST_LIMIT_MSG, type PackSource } from "../app/cut/cut.ts";
import { loadGeos, type Geos } from "../app/cut/geos.ts";
import { pyDumps } from "../app/cut/pyjson.ts";
import { frameOf, inside } from "../app/core/frame.ts";
import { CHIPS, fold, hitName, indexGazetteer, insideExtent, pointName, roundPoint, searchGazetteer, siteIdOf, type GazIndexed } from "../app/cut/pick.ts";
import { NODATA_HOW, nodataHow, QUESTION, tileNumbers } from "../app/sheet-info.ts";
import { GONE_FLAG, isFilled, validate } from "../schema/index.ts";

const bi = (x: [string, string]) => ({ vi: x[0], en: x[1] });
const REPO = fileURLToPath(new URL("..", import.meta.url));
/** Full core pack if built on this machine, else the small sample pack shipped in the repo (B8). */
export const PACK_CANDIDATES = ["v2026.Q4-core", "v2026.Q4-sample"].map((v) => join(REPO, "data", "packs", "vn-hcm", v));
export const DEFAULT_PACK = PACK_CANDIDATES.find((p) => existsSync(join(p, "manifest.json"))) ?? PACK_CANDIDATES[0];
export const DEFAULT_OUT = join(REPO, "out", "mcp");
/** The app's radius slider: 200–800 m, step 50. */
export const R_MIN = 200, R_MAX = 800, R_STEP = 50;
/** SVGs above this size are never returned inline (they would flood the model's context); the file is always written. */
export const INLINE_MAX = 200 * 1024;

/** Error the tools return to the model: a stable code + a message in Vietnamese and English. */
export class ToolError extends Error {
  code: string; detail?: unknown;
  constructor(code: string, message: string, detail?: unknown) { super(message); this.code = code; this.detail = detail; }
}

/** Pack source on disk (same shape as the app's HTTP source, app/cut/http.ts). */
export function fileSource(dir: string): PackSource {
  const json = (f: string) => JSON.parse(readFileSync(join(dir, f), "utf8"));
  return { manifest: json("manifest.json"), landmarks: json("landmarks.json"), wind: existsSync(join(dir, "wind.json")) ? json("wind.json") : undefined, file: (name) => asyncBufferFromFile(join(dir, name)) };
}

/** What each tile parameter means (list_tiles). Defaults live in the tiles; these are the same values. */
export const PARAM_DOC: Record<string, string> = {
  threshold_m: `số, mét — ngưỡng cao tầng / thấp tầng (mặc định highrise ${RISE_DEFAULT.highrise} m, lowrise ${RISE_DEFAULT.lowrise} m)`,
  season: "year | dry | wet — mùa của hoa gió (mặc định year; khô = tháng 12–4, mưa = 5–11; ngoài Việt Nam: dry = tháng 11–4, wet = tháng 5–10)",
  date: `${SUN_DATES.join(" | ")} — ngày tính nắng / bóng (mặc định 12-21, ngày ít nắng nhất)`,
  hour: "7…17 — giờ của tấm Bóng đổ (mặc định 15)",
  compare: "true | false — Bóng đổ: chỉ vẽ phần khác so với hiện trạng (cần Proposal)",
  labels: "value | numbered — nhãn ghi số trên nhà hay đánh số + bảng",
  units: "m | floors — nhãn theo mét hay số tầng (3,3 m / tầng)",
  hatch_c: "true | false — gạch chéo nhà mức tin C (mặc định bật)",
  base: "true | false — nền đường, cây, nước dưới nhà",
  context: "true | false — nhà mờ làm nền cho tấm hạ tầng",
};

type Entry = { site: any; from: "cut" | "file"; name: { vi: string; en?: string } };

export class Session {
  packDir: string; outDir: string;
  private src?: PackSource; private gaz?: GazIndexed[]; private geos?: Geos; private rhino?: any;
  sites = new Map<string, Entry>();
  proposals = new Map<string, any>(); // site id → Proposal (one per site, as in the app)
  last?: string; // last site id (tools default to it)

  constructor(o: { packDir?: string; outDir?: string } = {}) {
    this.packDir = resolve(o.packDir ?? process.env.IANDMSITE_PACK ?? DEFAULT_PACK);
    this.outDir = resolve(o.outDir ?? process.env.IANDMSITE_OUT ?? DEFAULT_OUT);
  }

  pack(): PackSource {
    if (!this.src) {
      if (!existsSync(join(this.packDir, "manifest.json")))
        throw new ToolError("NO_PACK", `Không thấy gói dữ liệu ở ${this.packDir} (cần manifest.json). Dựng gói bằng pipeline (py -3.12 pipeline/run.py core) hoặc đặt biến IANDMSITE_PACK. · No region pack at that folder.`);
      this.src = fileSource(this.packDir);
    }
    return this.src;
  }
  gazetteer(): GazIndexed[] {
    if (!this.gaz) {
      const f = join(this.packDir, "gazetteer.json");
      this.gaz = existsSync(f) ? indexGazetteer(JSON.parse(readFileSync(f, "utf8"))) : [];
    }
    return this.gaz;
  }
  entry(id?: string): Entry {
    const k = id ?? this.last;
    if (!k) throw new ToolError("NO_SITE", "Chưa có khu đất: gọi find_site trước. · No site yet: call find_site first.");
    const e = this.sites.get(k);
    if (!e) throw new ToolError("NO_SITE", `Không có khu đất '${k}' trong phiên (có: ${[...this.sites.keys()].join(", ") || "—"}). · Unknown site id.`);
    return e;
  }
  proposalOf(siteId: string, use: boolean | undefined): any {
    if (!use) return undefined;
    const p = this.proposals.get(siteId);
    if (!p) throw new ToolError("NO_PROPOSAL", `Khu đất '${siteId}' chưa có Proposal: gọi set_proposal trước. · No proposal on this site.`);
    return p;
  }
  out(dir?: string): string {
    if (dir && !isAbsolute(dir)) throw new ToolError("BAD_OUT_DIR", `out_dir phải là đường dẫn tuyệt đối (nhận '${dir}'). · out_dir must be absolute.`);
    const d = resolve(dir ?? this.outDir);
    mkdirSync(d, { recursive: true });
    return d;
  }
  async rh(): Promise<any> {
    if (!this.rhino) this.rhino = await (await import("rhino3dm")).default();
    return this.rhino;
  }

  // ---------------------------------------------------------------- coverage
  coverage() {
    const m = this.pack().manifest;
    const b = m.layers.find((l: any) => l.id === "buildings");
    return {
      pack: { id: m.id, version: m.version, name: m.name, built_at: m.built_at, folder: this.packDir },
      extent_bbox_wgs84: m.extent.bbox_wgs84,
      // real outline of the area with data (a site centre must lie inside it); absent in old packs → the bbox is the area
      coverage: m.extent.coverage_wgs84 ? { km2: m.extent.coverage_km2, wards: m.extent.coverage_wards, outline_wgs84: m.extent.coverage_wgs84 } : null,
      east_limit_lon: EAST_LIMIT_LON,
      buildings: b?.feature_count, confidence: m.confidence,
      layers: m.layers.map((l: any) => ({ id: l.id, features: l.feature_count, sources: l.sources, license: l.license })),
      sources: m.sources.map((s: any) => ({ id: s.id, name: s.name, release: s.release, license: s.license, attribution: s.attribution })),
      gazetteer_entries: this.gazetteer().length,
      chips: CHIPS.map(([name, lat, lon]) => ({ name, lat, lon, in_pack: insideExtent(m, lon, lat) })),
      radius_m: { min: R_MIN, max: R_MAX, step: R_STEP, default: 400 },
      other_regions: "Gói khác: tự dựng bằng pipeline (docs/tu-dung-vung.md). · Other regions: build a pack with the pipeline (docs/build-your-area.md).",
    };
  }

  // ---------------------------------------------------------------- find_site
  async findSite(a: { query?: string; lat?: number; lon?: number; r?: number; frame?: "circle" | "square"; site_file?: string }) {
    if (a.site_file) return this.loadSite(a.site_file);
    const r = a.r ?? 400;
    if (!Number.isInteger(r) || r < R_MIN || r > R_MAX || r % R_STEP)
      throw new ToolError("BAD_RADIUS", `R phải là ${R_MIN}–${R_MAX} m, bước ${R_STEP} (như thanh kéo của app); nhận ${r}. · Radius must be ${R_MIN}–${R_MAX} m in steps of ${R_STEP}.`);
    let lat: number, lon: number, name: { vi: string; en: string } | undefined, matched: any, alternatives: any[] = [];
    if (a.query != null && a.query.trim()) {
      const q = fold(a.query);
      const chip = CHIPS.find(([n]) => fold(n) === q);
      if (chip) {
        [, lat, lon] = chip; name = { vi: chip[0], en: chip[0] }; matched = { kind: "chip", name: chip[0] };
      } else {
        const hits = searchGazetteer(this.gazetteer(), a.query);
        if (!hits.length) throw new ToolError("NOT_FOUND", `Không tìm thấy "${a.query}" trong gazetteer gói ${this.pack().manifest.version} (tên đường + địa danh chọn tay). Thử tên khác, hoặc đưa toạ độ lat/lon. · Not found in the pack gazetteer; try another name or pass lat/lon.`);
        const h = hits[0];
        lat = h.lat; lon = h.lon; name = hitName(h);
        matched = { kind: h.kind, name: h.name, name_en: h.name_en, level: h.level };
        alternatives = hits.slice(1, 6).map((x) => ({ kind: x.kind, name: x.name, lat: x.lat, lon: x.lon }));
      }
    } else if (a.lat != null && a.lon != null) {
      lat = a.lat; lon = a.lon;
    } else throw new ToolError("BAD_INPUT", "Cần query (tên) hoặc lat + lon, hoặc site_file. · Need a query, lat + lon, or site_file.");
    // 1) east limit — the cutter's own rule (app/cut/cut.ts eastOfLimit), asked before anything else
    if (eastOfLimit(lat, lon, r)) throw new ToolError("EAST_LIMIT", EAST_LIMIT_MSG, { lat, lon, r, east_limit_lon: EAST_LIMIT_LON });
    // 2) inside the area with data: the pack's real outline (the app refuses a pick outside it the same way)
    const man = this.pack().manifest;
    if (!insideExtent(man, lon, lat))
      throw new ToolError("OUTSIDE_PACK", `Điểm ${lat.toFixed(5)}, ${lon.toFixed(5)} nằm ngoài vùng có dữ liệu của gói ${man.id} ${man.version}${man.extent.coverage_km2 ? ` (ranh ${man.extent.coverage_km2} km², xem coverage.outline_wgs84)` : ` (khung ${JSON.stringify(man.extent.bbox_wgs84)})`}. Chọn trong vùng, hoặc dựng gói vùng đó: py -3.12 pipeline/run.py --tam ${lon.toFixed(3)},${lat.toFixed(3)}. · Outside the area with data.`, { bbox_wgs84: man.extent.bbox_wgs84, has_outline: !!man.extent.coverage_wgs84 });
    const pt = roundPoint(lat, lon);
    const frame = a.frame === "square" ? "square" : "circle";
    const id = siteIdOf(pt.lat, pt.lon, r, frame);
    const nm = name ?? pointName(pt.lat, pt.lon);
    this.geos ??= await loadGeos();
    const t0 = performance.now();
    let site: any, stats: any;
    try {
      ({ site, stats } = await cutSite(this.pack(), this.geos, { id, lat: pt.lat, lon: pt.lon, r, name: nm, frame }));
    } catch (e: any) {
      if (e.message === EAST_LIMIT_MSG) throw new ToolError("EAST_LIMIT", EAST_LIMIT_MSG);
      throw e;
    }
    const issues = validate(site, "site-context");
    if (issues.length) throw new ToolError("SITE_INVALID", `Khu đất cắt ra không qua schema (${issues.length} lỗi). · Cut site failed the schema.`, issues.slice(0, 5));
    this.sites.set(id, { site, from: "cut", name: nm }); this.last = id; this.proposals.delete(id);
    const warnings = this.warnings(site, man);
    if (matched?.kind === "road")
      warnings.push(`Tâm khu đất là một điểm trên tim đường ${matched.name} (tìm theo tên đường), không phải lô đất: trước khi đặt khối, hỏi người dùng toạ độ lô (lat/lon) rồi gọi lại find_site. · The centre is a point on the road centre line, not a plot — ask for the plot's coordinates before placing masses.`);
    return {
      site_id: id, name: nm, matched, alternatives, center: pt, r_m: r, frame,
      pack: `${man.id} ${man.version}`, summary: site.summary,
      layers: { roads: site.roads.length, green: site.green.length, water: site.water.length, landmarks: site.landmarks.length, facilities: site.facilities?.length ?? 0, trees: site.trees?.length ?? 0 },
      cut_ms: Math.round(performance.now() - t0), read_kb: Math.round(Object.values(stats.bytes as Record<string, number>).reduce((x, y) => x + y, 0) / 1024),
      warnings,
      next: "list_tiles → create_tile (site_id + tile) · describe_site cho số liệu kèm nguồn + mức tin",
    };
  }
  private warnings(site: any, man?: any): string[] {
    const w: string[] = [];
    if (!site.summary.buildings_in_frame)
      w.push("Khu đất không có nhà trong gói (0 nhà trong khung R): tấm Nhà / Chiều cao sẽ trống — dữ liệu mở ở đây chưa có footprint, không phải khu đất trống thật. · No buildings in the pack inside the frame.");
    if (man) {
      const { lat, lon } = site.anchor.center, R = site.frame.radius_m;
      const dLat = R / 111320, dLon = dLat / Math.cos(lat * Math.PI / 180);
      // 32 points on the frame circle against the real outline (bbox for packs without one)
      const cross = Array.from({ length: 32 }, (_, k) => (k / 32) * 2 * Math.PI).some((t) => !insideExtent(man, lon + dLon * Math.cos(t), lat + dLat * Math.sin(t)));
      if (cross)
        w.push("Vòng R chạm mép vùng có dữ liệu: phần ngoài ranh gói không có dữ liệu (tấm sẽ trống phần đó). · The frame crosses the edge of the area with data.");
    }
    const C = site.summary.by_confidence?.C ?? 0, n = site.summary.buildings_in_frame;
    if (n && C / n > 0.5) w.push(`${Math.round((C / n) * 100)} % nhà trong khung là mức tin C (chiều cao ước thô). · Over half the buildings are confidence C.`);
    return w;
  }
  private loadSite(file: string) {
    if (!existsSync(file)) throw new ToolError("NO_FILE", `Không thấy file ${file}. · File not found.`);
    const site = JSON.parse(readFileSync(file, "utf8"));
    const issues = validate(site, "site-context");
    if (issues.length) throw new ToolError("SITE_INVALID", `File không phải Site context hợp lệ (${issues.length} lỗi). · Not a valid Site context.`, issues.slice(0, 5));
    this.sites.set(site.id, { site, from: "file", name: site.name }); this.last = site.id; this.proposals.delete(site.id);
    return {
      site_id: site.id, name: site.name, center: site.anchor.center, r_m: site.frame.radius_m, frame: site.frame.shape, from_file: file,
      pack: `${site.region_pack.id} ${site.region_pack.version}`, summary: site.summary, warnings: this.warnings(site),
      next: "list_tiles → create_tile · describe_site",
    };
  }

  // ---------------------------------------------------------------- list_tiles
  listTiles() {
    return {
      tiles: (Object.keys(TILES) as TileId[]).map((id) => ({
        id, name: TILE_INFO[id].name, status: TILE_INFO[id].status,
        group: bi((SHEETS[id] ?? NODATA_NAMES[id]).group), description: SHEETS[id] ? bi(SHEETS[id].desc) : undefined,
        question: QUESTION[id] || undefined,
        no_open_data_reason: TILE_INFO[id].status === "no_open_data" ? NODATA_HOW[id] : undefined,
        params: TILE_INFO[id].params ?? [],
        proposal: ["overview", "shadow", "height", "sun", "density"].includes(id) ? "phản ứng với Proposal (tính lại)" : "vẽ được kèm Proposal (khối mức U)",
      })),
      params: PARAM_DOC,
      styles: Object.keys(STYLES), langs: ["vi", "en"],
      status_meaning: { data: "vẽ từ dữ liệu mở", conditional: "có dữ liệu ở một số vùng (vd địa hình phẳng thì ít ý nghĩa)", no_open_data: "VN không có dữ liệu mở, nước khác thì app chưa có nguồn — tấm ghi lý do + cách thay thế, không vẽ bừa" },
    };
  }

  // ---------------------------------------------------------------- create_tile
  createTile(a: { site_id?: string; tile: string; style?: "paper" | "dark"; lang?: "vi" | "en"; params?: Params; use_proposal?: boolean; out_dir?: string; inline?: boolean }) {
    const e = this.entry(a.site_id), site = e.site;
    if (!(a.tile in TILES)) throw new ToolError("UNKNOWN_TILE", `Không có tấm '${a.tile}'. Có: ${Object.keys(TILES).join(", ")}. · Unknown tile.`);
    const tile = a.tile as TileId, style = a.style ?? "paper", lang = a.lang ?? "vi", params = a.params ?? {};
    const P = this.proposalOf(site.id, a.use_proposal);
    const t0 = performance.now();
    const svg = renderTile(site, { tile, style, lang, params, proposal: P });
    const ms = Math.round(performance.now() - t0);
    const name = P ? `${site.id}__${P.id}__${tile}__${style}__${lang}.svg` : `${site.id}__${tile}__${style}__${lang}.svg`;
    const path = join(this.out(a.out_dir), name);
    writeFileSync(path, svg);
    const bytes = Buffer.byteLength(svg);
    const info = TILE_INFO[tile];
    const numbers = info.status === "no_open_data" ? [] : tileNumbers(P ? applyProposal(site, P) : site, tile, params, lang);
    const res: any = {
      file: path, bytes, sha256: createHash("sha256").update(svg).digest("hex").slice(0, 16), render_ms: ms,
      site_id: site.id, tile, title: info.name[lang], status: info.status, style, lang, params, proposal: P ? P.id : null,
      numbers: numbers.map((n) => ({ value: n.v, label: n.k, sub: n.sub })),
      note: info.status === "no_open_data" ? `${site.place ? "App chưa có nguồn dữ liệu cho nước này" : "Không có dữ liệu mở ở VN"} — tấm chỉ ghi lý do. Thay thế: ${nodataHow(site, tile)}` : undefined,
    };
    if (a.inline) {
      if (bytes <= INLINE_MAX) res.svg = svg;
      else res.inline_skipped = `SVG ${Math.round(bytes / 1024)} KB > ${INLINE_MAX / 1024} KB — mở file thay vì đọc nội dung.`;
    }
    return res;
  }

  // ---------------------------------------------------------------- describe_site
  describeSite(a: { site_id?: string; lang?: "vi" | "en"; use_proposal?: boolean; date?: string }) {
    const e = this.entry(a.site_id), site = e.site, lang = a.lang ?? "vi";
    const P = this.proposalOf(site.id, a.use_proposal);
    const p: Params = a.date ? { date: a.date as any } : {};
    const c = context(P ? applyProposal(site, P) : site, STYLES.paper, lang, p);
    const { cells, notes } = overviewCells(c);
    const SRC: Record<string, { sources: string[]; confidence: string; how: string }> = P ? {} : {
      bld: { sources: ["overture-buildings"], confidence: "A", how: "đếm footprint chạm vòng R" },
      cover: { sources: ["overture-buildings"], confidence: "A", how: "diện tích hợp footprint trong vòng / diện tích vòng" },
      tallest: { sources: ["google-open-buildings-25d", "overture-buildings"], confidence: "B", how: "cao nhất trong nhà mức A/B (bỏ nhà C)" },
      green: { sources: ["overture-base"], confidence: "A", how: "hợp vùng cây xanh + mặt nước trong vòng / diện tích vòng" },
      roads: { sources: ["overture-transportation"], confidence: "A", how: "tổng dài tim đường trong vòng" },
      "conf-c": { sources: ["google-open-buildings-25d", "overture-buildings"], confidence: "A", how: "tỉ lệ nhà mức C (chiều cao ước thô) trong khung" },
    };
    const used = [...c.used], fr = site.buildings.filter((b: any) => b.in_frame);
    const filled = fr.filter(isFilled).length, gone = fr.filter((b: any) => b.flag === GONE_FLAG).length;
    return {
      site_id: site.id, name: site.name, center: site.anchor.center, r_m: site.frame.radius_m, frame: site.frame.shape,
      mode: P ? "proposal" : "existing", proposal: P ? { id: P.id, author: P.author, state: P.state } : undefined,
      overview: cells.map((x) => ({
        id: x.id, label: x.k, value: x.n, unit: x.unit, text: x.v, sub: x.sub, ...(x.before !== undefined ? { before: x.before } : {}),
        confidence: P ? "U" : SRC[x.id]?.confidence, sources: P ? ["proposal"] : SRC[x.id]?.sources, how: P ? "tính từ khối đề xuất (mức U: người dùng / AI nhập, chưa kiểm)" : SRC[x.id]?.how,
      })),
      notes,
      buildings: { total: site.summary.buildings_total, in_frame: site.summary.buildings_in_frame, with_height: site.summary.buildings_with_height, by_confidence: site.summary.by_confidence, by_tier: site.summary.by_tier,
        // heights the pipeline filled in (5 m, or "at least" from GLO-30) and empty footprints that may be gone; packs with neither: no fields
        ...(filled ? { height_filled_in: filled } : {}), ...(gone ? { maybe_gone: gone } : {}) },
      wind: site.wind ? {
        direction_meaning: "Hướng = nơi gió THỔI TỪ đó tới (ĐN = gió đông nam, từ đông nam thổi về tây bắc), quy ước khí tượng. · Direction the wind blows FROM.",
        confidence: "B", source: site.wind.source,
        how: `tái phân tích ERA5 ô ${site.wind.cell?.cell_deg ?? "?"}°, cách khu đất ${site.wind.distance_km ?? "?"} km, cao ${site.wind.height_m ?? 10} m, năm ${(site.wind.years ?? []).join("–")} — không phải đo tại khu đất`,
        seasons: (["year", "dry", "wet"] as const).map((season) => {
          const ns = tileNumbers(site, "wind", { season }, lang);
          return { season, ...(site.place ? { months: site.wind.seasons?.[season] } : {}), from_direction: ns[0]?.v, share: ns[0]?.sub?.trim(), mean_speed: ns[1]?.v, calm: ns[2]?.v };
        }),
      } : null,
      confidence_scale: { A: "đo trong nguồn mở", B: "ước từ dữ liệu mở", C: "ước thô", D: "suy ra bằng công cụ (luật / mô hình / AI)", U: "người dùng nhập, chưa kiểm" },
      sources: site.sources.filter((s: any) => used.includes(s.id) || !P).map((s: any) => ({ id: s.id, name: s.name, release: s.release, license: s.license, attribution: s.attribution })),
      no_open_data: (Object.keys(TILE_INFO) as TileId[]).filter((k) => TILE_INFO[k].status === "no_open_data").map((k) => ({ tile: k, name: TILE_INFO[k].name[lang], instead: nodataHow(site, k) })),
      rule: "Chỉ dùng số trong kết quả này / create_tile; số nào không có ở đây thì nói là không có dữ liệu, không ước đoán.",
    };
  }

  // ---------------------------------------------------------------- set_proposal
  setProposal(a: {
    site_id?: string; proposal_file?: string; name?: string; author?: "ai" | "user";
    boundary?: [number, number][] | null; masses?: any[]; hide_existing_inside?: boolean; floor_height_m?: number; state?: "sketch" | "locked"; clear?: boolean;
  }) {
    const e = this.entry(a.site_id), site = e.site;
    if (a.clear) { this.proposals.delete(site.id); return { site_id: site.id, proposal: null, cleared: true }; }
    let doc: any;
    if (a.proposal_file) {
      if (!existsSync(a.proposal_file)) throw new ToolError("NO_FILE", `Không thấy file ${a.proposal_file}. · File not found.`);
      doc = JSON.parse(readFileSync(a.proposal_file, "utf8"));
      if (JSON.stringify(doc.anchor) !== JSON.stringify(site.anchor))
        throw new ToolError("ANCHOR_MISMATCH", `Proposal neo ở ${JSON.stringify(doc.anchor?.center)}, khu đất '${site.id}' neo ở ${JSON.stringify(site.anchor.center)}: toạ độ khối sẽ lệch. Cắt đúng khu đất của Proposal trước. · Proposal anchor differs from the site.`);
    } else {
      const ring = (pts: [number, number][]) => {
        if (pts.length < 3) throw new ToolError("PROPOSAL_INVALID", "Ranh / đa giác cần ≥ 3 điểm. · A ring needs ≥ 3 points.");
        const f = pts[0], l = pts[pts.length - 1];
        return f[0] === l[0] && f[1] === l[1] ? pts : [...pts, [f[0], f[1]] as [number, number]];
      };
      const masses = (a.masses ?? []).map((m: any, i: number) => {
        const o: any = { id: m.id ?? `m${i + 1}`, shape: m.shape ?? (m.footprint ? "polygon" : "box"), position: m.position, rotation_deg: m.rotation_deg ?? 0 };
        for (const k of ["label", "base_m", "floors", "height_m", "length_m", "width_m"]) if (m[k] != null) o[k] = m[k];
        if (m.footprint) o.footprint = { type: "Polygon", coordinates: [ring(m.footprint)] };
        return o;
      });
      const kind = a.author ?? "ai";
      doc = {
        kind: "proposal", schema_version: "1.0.0", id: "de-xuat-1", name: a.name ?? (kind === "ai" ? "Đề xuất AI" : "Đề xuất 1"), site_context: site.id, anchor: site.anchor,
        state: a.state ?? "locked", confidence: "U", author: kind === "ai" ? { kind: "ai", tool: "mcp:set_proposal" } : { kind: "user" },
        boundary: a.boundary ? { type: "Polygon", coordinates: [ring(a.boundary)] } : null,
        hide_existing_inside: a.hide_existing_inside ?? true, floor_height_m: a.floor_height_m ?? 3.3, masses,
      };
    }
    const issues = validate(doc, "proposal");
    if (issues.length) throw new ToolError("PROPOSAL_INVALID", `Proposal không qua schema (${issues.length} lỗi). · Proposal failed the schema.`, issues.slice(0, 6));
    const st = proposalStats(doc), R = site.frame.radius_m, fr = frameOf(site);
    const warn: string[] = [];
    for (const m of st.masses) if (m.ring.some(([x, y]) => !inside(fr, x, y))) warn.push(fr.shape === "square" ? `Khối ${m.id} ra ngoài khung vuông ${2 * R} × ${2 * R} m.` : `Khối ${m.id} ra ngoài vòng R ${R} m.`);
    if (!doc.boundary) warn.push("Chưa có ranh: FAR / mật độ xây dựng không tính được (chỉ có tổng sàn).");
    this.proposals.set(site.id, doc);
    const r1 = (x: number | null) => (x == null ? null : Math.round(x * 10) / 10);
    return {
      site_id: site.id, proposal_id: doc.id, author: doc.author, state: doc.state, confidence: "U",
      stats: { boundary_m2: r1(st.boundary_m2), footprint_m2: r1(st.footprint_m2), gfa_m2: r1(st.gfa_m2), gfa_sum_m2: r1(st.gfa_sum_m2), far: st.far == null ? null : Math.round(st.far * 100) / 100, coverage: st.coverage == null ? null : Math.round(st.coverage * 1000) / 1000, max_h_m: r1(st.max_h) },
      masses: st.masses.map((m) => ({ id: m.id, label: m.label, floors: m.floors, height_m: r1(m.height_m), footprint_m2: r1(m.area_m2), gfa_m2: r1(m.gfa_m2) })),
      hidden_existing: hiddenIds(site, doc).length,
      warnings: warn,
      coordinates: "mét, gốc = tâm khu đất, x về đông, y về bắc; box: position = tâm, length theo x, width theo y trước khi xoay ngược kim đồng hồ.",
      next: "create_tile (use_proposal: true) — tấm overview / height / shadow / sun / density tính lại; get_file kind 3dm có layer Proposal",
    };
  }

  // ---------------------------------------------------------------- get_file
  async getFile(a: { site_id?: string; kind: "3dm" | "svg_all" | "site_json" | "proposal_json"; style?: "paper" | "dark"; lang?: "vi" | "en"; use_proposal?: boolean; out_dir?: string }) {
    const e = this.entry(a.site_id), site = e.site, dir = this.out(a.out_dir);
    const P = this.proposalOf(site.id, a.use_proposal || a.kind === "proposal_json");
    const t0 = performance.now();
    const files: { file: string; bytes: number }[] = [];
    const put = (name: string, data: string | Uint8Array) => { const f = join(dir, name); writeFileSync(f, data); files.push({ file: f, bytes: typeof data === "string" ? Buffer.byteLength(data) : data.length }); };
    if (a.kind === "3dm") {
      const bytes = export3dm(site, { rhino: await this.rh(), proposal: P?.masses.length ? P : undefined });
      put(`${site.id}${P?.masses.length ? `__${P.id}` : ""}.3dm`, bytes);
    } else if (a.kind === "site_json") put(`${site.id}.site-context.json`, pyDumps(site));
    else if (a.kind === "proposal_json") put(`${site.id}__${P.id}.proposal.json`, JSON.stringify(P, null, 1));
    else if (a.kind === "svg_all") {
      const style = a.style ?? "paper", lang = a.lang ?? "vi";
      for (const tile of Object.keys(TILES) as TileId[]) {
        const svg = renderTile(site, { tile, style, lang, proposal: P });
        put(P ? `${site.id}__${P.id}__${tile}__${style}__${lang}.svg` : `${site.id}__${tile}__${style}__${lang}.svg`, svg);
      }
    } else throw new ToolError("BAD_INPUT", `kind phải là 3dm | svg_all | site_json | proposal_json (nhận '${a.kind}').`);
    return {
      site_id: site.id, kind: a.kind, proposal: P ? P.id : null, files, ms: Math.round(performance.now() - t0),
      note: a.kind === "3dm" ? "1 file, English layer names, Dark colour scale; mở trong Rhino 7/8. Layer Proposal có khối mức U nếu có Proposal." : undefined,
    };
  }
}
