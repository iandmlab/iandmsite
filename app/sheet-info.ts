// Panel beside each tile (PA2 "Sổ tấm"): three numbers + the old question (MCP list_tiles; the panel shows the description from core/names.ts).
// Numbers come from the same Shared core helpers the tile draws with (framed, unionAreaInDisc, lengthInDisc, wind roses),
// so the panel and the tile never disagree (A3). UI only — nothing here changes a tile.
import { context } from "./core/chrome.ts";
import { T } from "./core/i18n.ts";
import { framed, isFilled, lengthInDisc, unionAreaInDisc } from "./core/parts.ts";
import { int, pct, n, touchesDisc } from "./core/svg.ts";
import { STYLES, type TileId, type Params } from "./core/index.ts";
import { RISE_DEFAULT } from "./core/tiles/rise.ts";
import { terrainStats } from "./core/tiles/terrain.ts";
import { blocks } from "./core/m7/blocks.ts";
import { blockUse, markIslands } from "./core/m7/density.ts";
import { walk, WALK_M_PER_MIN } from "./core/m7/walk.ts";
import { sunHours, SUN_DATES } from "./core/m7/sun.ts";
import { median } from "./core/tiles/block.ts";
import { frameArea, insideK, touchesFrame } from "./core/frame.ts";

export type Lang = "vi" | "en";
export type Num = { v: string; sub?: string; k: string };
export const QUESTION: Record<TileId, string> = {
  buildings: "Nhà dày hay thưa, khoảng trống nằm ở đâu?",
  height: "Khu nào cao, khu nào thấp?",
  highrise: "Nhà cao tầng tập trung ở đâu?",
  lowrise: "Nền thấp tầng còn lại bao nhiêu, ở đâu?",
  green: "Cây xanh, mặt nước ở đâu, chiếm bao nhiêu?",
  roads: "Đường nào chính, mạng hẻm ra sao?",
  wind: "Gió chủ đạo thổi từ hướng nào, mạnh cỡ nào?",
  confidence: "Số chiều cao trên các tấm tin được tới đâu?",
  use: "Tầng trệt quanh khu đất dùng để làm gì?",
  facilities: "Trường, trạm y tế, chợ, nơi thờ tự nào nằm trong khu?",
  trees: "Bóng cây thật (cả cây đường phố) phủ bao nhiêu, ở đâu?",
  terrain: "Đất dốc hay phẳng, chênh cao bao nhiêu?",
  density: "Khu xây dày tới đâu — ô phố nào đặc, ô nào thưa?",
  block: "Ô phố to hay nhỏ, mạng đường dày hay thưa?",
  walking: "Từ khu đất đi bộ 5 phút tới được những đâu?",
  sun: "Ngày ít nắng nhất, mặt đất chỗ nào nắng, chỗ nào bị che?",
  overview: "Khu đất này tóm lại trong vài con số thì ra sao?",
  shadow: "Ở một giờ trong ngày, bóng nhà phủ mặt đất tới đâu?",
  zoning: "", special: "", cadastral: "", plot: "",
};
export const QUESTION_EN: Record<TileId, string> = {
  buildings: "Dense or sparse, and where is the open space?",
  height: "Which parts are tall, which are low?",
  highrise: "Where do the high-rise buildings cluster?",
  lowrise: "How much low-rise fabric is left, and where?",
  green: "Where are green and water, and how much?",
  roads: "Which roads are main, and how does the alley network run?",
  wind: "Where does the prevailing wind come from, and how strong?",
  confidence: "How far can the height numbers on the sheets be trusted?",
  use: "What is the ground floor around the site used for?",
  facilities: "Which schools, clinics, markets and places of worship are in the area?",
  trees: "How much real canopy (street trees included) is there, and where?",
  terrain: "Sloped or flat, and by how much?",
  density: "How dense is the area — which blocks are full, which are sparse?",
  block: "Large or small blocks, dense or sparse street grid?",
  walking: "Where can you walk to from the site in 5 minutes?",
  sun: "On the darkest day, where does the ground get sun and where is it shaded?",
  overview: "What does this site look like in a few numbers?",
  shadow: "At one hour of the day, how far do building shadows reach?",
  zoning: "", special: "", cadastral: "", plot: "",
};
export const question = (id: TileId, lang: Lang) => (lang === "en" ? QUESTION_EN : QUESTION)[id];
/** No open data in VN (Q21): what to use instead. Vietnamese offices: elsewhere use nodataHow. */
export const NODATA_HOW: Partial<Record<TileId, string>> = {
  zoning: "Quy hoạch phân khu 1/2000 — xin ở Sở QH-KT hoặc tra cổng thông tin quy hoạch TP, vẽ tay lên tấm Nhà.",
  special: "Khu bảo tồn / di sản / an ninh — theo quyết định công nhận của TP; đánh dấu tay.",
  cadastral: "Bản đồ địa chính — văn phòng đăng ký đất đai; không có bản mở.",
  plot: "Diện tích lô — cần địa chính; tạm đo lô trên ảnh vệ tinh.",
};

/** What to use instead, for the country of the site: outside Vietnam the general advice printed on the sheet. */
export const nodataHow = (site: any, id: TileId): string | undefined =>
  site?.place && NODATA_HOW[id] ? (T.vi as any)[`${id}.alt`].join(" ") : NODATA_HOW[id];

const C16 = ["B", "BĐB", "ĐB", "ĐĐB", "Đ", "ĐĐN", "ĐN", "NĐN", "N", "NTN", "TN", "TTN", "T", "TTB", "TB", "BTB"];
const C16_EN = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
const km = (m: number, lang: Lang = "vi") => `${lang === "vi" ? (m / 1000).toFixed(2).replace(".", ",") : (m / 1000).toFixed(2)} km`;

/** Three numbers for the tile panel, computed with the core helpers. */
export function tileNumbers(site: any, tile: TileId, p: Params, lang: Lang = "vi"): Num[] {
  const c = context(site, STYLES.paper, lang, p);
  const w = (vi: string, en: string) => (lang === "en" ? en : vi);
  const R = c.f, disc = frameArea(c.f);
  const inb = framed(c);
  const hasH = inb.filter((b: any) => b.height_m != null);
  const maxH = hasH.reduce((a: number, b: any) => (isFilled(b) ? a : Math.max(a, b.height_m)), 0); // filled-in heights never make the tallest
  const C = inb.filter((b: any) => b.confidence === "C").length;
  switch (tile) {
    case "buildings": {
      const built = unionAreaInDisc(inb.map((b: any) => b.footprint), R);
      return [{ v: int(inb.length, lang), k: w("nhà trong khung", "buildings in frame") }, { v: pct(built, disc, lang), k: w("mật độ xây dựng", "site coverage") }, { v: `${int(built, lang)} m²`, k: w("diện tích nền nhà", "footprint area") }];
    }
    case "height":
      return [{ v: int(hasH.length, lang), sub: `/${int(inb.length, lang)}`, k: w("nhà có số chiều cao", "buildings with a height") }, { v: `${n(maxH, 0)} m`, k: w("cao nhất", "tallest") }, { v: pct(C, inb.length, lang), k: w("nhà mức tin C", "rating C buildings") }];
    case "highrise":
    case "lowrise": {
      const th = p.threshold_m ?? RISE_DEFAULT[tile];
      const sel = hasH.filter((b: any) => (tile === "highrise" ? b.height_m >= th : b.height_m < th));
      const area = unionAreaInDisc(sel.map((b: any) => b.footprint), R);
      return [
        { v: int(sel.length, lang), k: tile === "highrise" ? w(`nhà ≥ ${n(th, 1)} m`, `buildings ≥ ${n(th, 1)} m`) : w(`nhà < ${n(th, 1)} m`, `buildings < ${n(th, 1)} m`) },
        { v: pct(sel.length, hasH.length, lang), k: w("trong số nhà có số", "of buildings with a height") },
        tile === "highrise" ? { v: `${n(maxH, 0)} m`, k: w("cao nhất", "tallest") } : { v: pct(area, disc, lang), k: w("nền nhà / khu đất", "footprint / site") },
      ];
    }
    case "green": {
      const g = site.green.filter((f: any) => touchesFrame(f.geometry, R));
      const wt = site.water.filter((f: any) => touchesFrame(f.geometry, R));
      const ga = g.length ? unionAreaInDisc(g.map((f: any) => f.geometry), R) : 0;
      const wa = wt.length ? unionAreaInDisc(wt.map((f: any) => f.geometry), R) : 0;
      return [{ v: pct(ga, disc, lang), k: w("cây xanh / khu đất", "green / site") }, { v: pct(wa, disc, lang), k: w("mặt nước / khu đất", "water / site") }, { v: int(g.length + wt.length, lang), k: w("mảng xanh + nước", "green + water patches") }];
    }
    case "roads": {
      const rs = site.roads.filter((f: any) => touchesFrame(f.geometry, R));
      const lv = (f: any) => Math.min(5, Math.max(1, f.level ?? 5));
      const L = (k: (x: number) => boolean) => rs.filter((f: any) => k(lv(f))).reduce((a: number, f: any) => a + lengthInDisc(f.geometry, R), 0);
      return [{ v: km(L(() => true), lang), k: w("tổng chiều dài đường", "total road length") }, { v: km(L((x) => x <= 2), lang), k: w("đường chính (cấp 1–2)", "main roads (level 1–2)") }, { v: km(L((x) => x === 5), lang), k: w("lối đi / hẻm", "paths / alleys") }];
    }
    case "wind": {
      const W = site.wind, rose = W?.roses?.[p.season ?? "year"];
      if (!rose) return [{ v: "—", k: w("không có số gió", "no wind data") }];
      const tot = rose.freq.map((r: number[]) => r.reduce((a, b) => a + b, 0));
      const i = tot.indexOf(Math.max(...tot));
      const d = W.directions === 16 ? (lang === "en" ? C16_EN : C16)[i] : `${n((i * 360) / W.directions, 0)}°`;
      return [{ v: d, sub: ` ${pct(tot[i], 1, lang)}`, k: w("gió thổi từ hướng này nhiều giờ nhất", "most frequent wind direction") }, { v: `${lang === "vi" ? String(rose.mean_speed).replace(".", ",") : rose.mean_speed} m/s`, k: w("tốc độ trung bình", "mean speed") }, { v: pct(rose.calm_ratio, 1, lang), k: w("lặng gió", "calm") }];
    }
    case "confidence": {
      const k = (x: string) => inb.filter((b: any) => b.confidence === x).length;
      return [{ v: pct(k("A"), inb.length, lang), k: w("mức A · đo / khai báo", "rating A · measured / declared") }, { v: pct(k("B"), inb.length, lang), k: w("mức B · ước từ dữ liệu mở", "rating B · estimated from open data") }, { v: pct(C, inb.length, lang), k: w("mức C · nhà nhỏ / không số", "rating C · small / no number") }];
    }
    case "use": {
      const known = inb.filter((b: any) => b.use);
      const k = (g: string) => known.filter((b: any) => b.use === g).length;
      return [{ v: pct(known.length, inb.length, lang), k: w("nhà có dữ liệu chức năng", "buildings with use data") }, { v: pct(k("commercial"), known.length, lang), k: w("thương mại / nhà biết chức năng", "commercial / known use") },
        { v: pct(k("residential"), known.length, lang), k: w("ở / nhà biết chức năng", "residential / known use") }];
    }
    case "facilities": {
      const f = (site.facilities ?? []).filter((x: any) => insideK(R, x.position[0], x.position[1], 1));
      const k = (g: string) => f.filter((x: any) => x.kind === g).length;
      return [{ v: int(f.length, lang), k: w("công trình công cộng", "public facilities") }, { v: int(k("education"), lang), k: w("trường học", "schools") }, { v: int(k("health"), lang), k: w("y tế", "health") }];
    }
    case "trees": {
      const t = (site.trees ?? []).filter((x: any) => touchesDisc(x.geometry, R));
      const a = t.length ? unionAreaInDisc(t.map((x: any) => x.geometry), R) : 0;
      const tall = t.filter((x: any) => x.band === 3);
      return [{ v: pct(a, disc, lang), k: w("tán cây / khu đất", "canopy / site") }, { v: `${int(a, lang)} m²`, k: w("diện tích tán", "canopy area") }, { v: `${int(tall.length ? unionAreaInDisc(tall.map((x: any) => x.geometry), R) : 0, lang)} m²`, k: w("tán cao ≥ 20 m", "tall canopy ≥ 20 m") }];
    }
    case "terrain": {
      const st = terrainStats(site, R);
      if (!st) return [{ v: "—", k: w("không có dữ liệu địa hình", "no terrain data") }];
      return [{ v: st.flat ? w("Phẳng", "Flat") : `${n(st.relief, 0)} m`, k: st.flat ? w("chênh cao < 15 m", "relief < 15 m") : w("chênh cao trong khung", "relief in frame") }, { v: `${n(st.p5, 0)}–${n(st.p95, 0)} m`, k: w("cao độ mặt đất ước", "estimated ground level") }, { v: "D", k: w("mức tin (suy từ DSM 30 m)", "rating (from 30 m DSM)") }];
    }
    case "density": {
      const use = blockUse(markIslands(blocks(site.roads, R), site.buildings), site.buildings).filter((u) => !u.block.island);
      const floor = use.reduce((a, u) => a + u.floor, 0);
      const built = unionAreaInDisc(inb.map((b: any) => b.footprint), R);
      return [{ v: dec(floor / disc, 2, lang), k: w("hệ số SDĐ cả khung", "FAR, whole frame") }, { v: pct(built, disc, lang), k: w("mật độ xây dựng", "site coverage") }, { v: `${int(floor, lang)} m²`, k: w("tổng sàn ước", "estimated floor area") }];
    }
    case "block": {
      const whole = markIslands(blocks(site.roads, R), site.buildings).filter((b) => !b.cut && !b.island).map((b) => b.area / 1e4);
      if (!whole.length) return [{ v: "—", k: w("không có ô phố đủ trong khung", "no whole block in frame") }];
      return [{ v: `${dec(median(whole), 2, lang)} ha`, k: w("ô phố trung vị", "median block") }, { v: int(whole.length, lang), k: w("ô phố đủ", "whole blocks") }, { v: `${dec(Math.max(...whole), 2, lang)} ha`, k: w("ô lớn nhất", "largest block") }];
    }
    case "walking": {
      const wk = walk(site.roads, R);
      const L = [0, 1, 2, 3].map((k) => wk.pieces.filter((x) => x.band === k).reduce((a, x) => a + lengthInDisc({ type: "LineString", coordinates: x.pts }, R), 0));
      const all = L.reduce((a, b) => a + b, 0);
      return [{ v: pct(L[0], all, lang), k: w("đường trong khung < 5 phút", "roads in frame < 5 min") }, { v: `${dec(wk.max_in_R / WALK_M_PER_MIN, 1, lang)} ${w("phút", "min")}`, k: w("đi xa nhất trong khung", "longest walk in frame") }, { v: km(L[0], lang), k: w("đường < 5 phút", "roads < 5 min") }];
    }
    case "sun": {
      const md = SUN_DATES.includes(p.date as any) ? (p.date as string) : "12-21";
      const g = sunHours(site, md, R);
      const hs: number[] = [];
      for (let q = 0; q < g.n * g.n; q++) if (g.ground[q]) hs.push(Math.round(g.hours[q] * 60) / 60);
      if (!hs.length) return [{ v: "—", k: w("không có mặt đất", "no ground") }];
      return [{ v: `${dec(median(hs), 1, lang)} ${w("giờ", "h")}`, k: w("nắng trung vị trên mặt đất", "median ground sunlight") }, { v: pct(hs.filter((h) => h < 2).length, hs.length, lang), k: w("mặt đất < 2 giờ nắng", "ground < 2 h of sun") }, { v: `${dec(g.day_h, 1, lang)} ${w("giờ", "h")}`, k: w("mặt trời trên đường chân trời", "sun above the horizon") }];
    }
    default:
      return [];
  }
}
const dec = (x: number, d: number, lang: Lang) => (lang === "vi" ? x.toFixed(d).replace(".", ",") : x.toFixed(d));

/** Six site facts under the sticky bar. */
export function siteFacts(site: any, lang: Lang = "vi"): Num[] {
  const c = context(site, STYLES.paper, lang, {});
  const w = (vi: string, en: string) => (lang === "en" ? en : vi);
  const R = c.f, disc = frameArea(c.f);
  const inb = framed(c);
  const built = unionAreaInDisc(inb.map((b: any) => b.footprint), R);
  const maxH = inb.reduce((a: number, b: any) => (b.height_m != null && !isFilled(b) ? Math.max(a, b.height_m) : a), 0);
  // green + water, as the Site overview tile and MCP describe_site count it (same number on the same screen)
  const g = [...site.green, ...site.water].filter((f: any) => touchesFrame(f.geometry, R));
  const ga = g.length ? unionAreaInDisc(g.map((f: any) => f.geometry), R) : 0;
  const roads = site.roads.filter((f: any) => touchesFrame(f.geometry, R)).reduce((a: number, f: any) => a + lengthInDisc(f.geometry, R), 0);
  const C = inb.filter((b: any) => b.confidence === "C").length;
  return [
    { v: int(inb.length, lang), k: w("Nhà trong khung", "Buildings in frame") }, { v: pct(built, disc, lang), k: w("Mật độ xây dựng", "Site coverage") },
    { v: `${n(maxH, 0)} m`, k: w("Cao nhất", "Tallest") }, { v: pct(ga, disc, lang), k: w("Cây xanh & nước", "Green & water") },
    { v: km(roads, lang), k: w("Đường (tổng dài)", "Roads (total length)") }, { v: pct(C, inb.length, lang), k: w("Nhà mức tin C", "Rating C buildings") },
  ];
}
