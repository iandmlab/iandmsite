// npm test: sites outside Vietnam. A pack built there carries `analysis` (country, clock); the cut copies it to the site as
// `place`; the shadow clock, the wind-rose months and the "no data" sheets follow it. Without it everything stays as in Vietnam.
// Uses the shipped sample pack and sample site only; no network, no pack from outside Vietnam needed.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { asyncBufferFromFile } from "hyparquet";
import { renderTile, sunAt, windSeason } from "../app/core/index.ts";
import { cutSite, type PackSource } from "../app/cut/cut.ts";
import { loadGeos } from "../app/cut/geos.ts";
import { nodataHow, NODATA_HOW } from "../app/sheet-info.ts";
import { validate } from "../schema/index.ts";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
let bad = 0;
const row = (ok: boolean, what: string, note = "") => { if (!ok) bad++; console.log(`${ok ? "PASS" : "FAIL"}  ${what.padEnd(50)} ${note}`); };
const json = (p: string) => JSON.parse(readFileSync(here(p), "utf8"));
const vn = json("../schema/samples/site-context.ben-thanh.json");
const PLACE = { country: "FR", timezone: "Europe/Paris", utc_offset_min: 60 };
/** The sample site moved: only the anchor, the clock and the months change. */
const move = (lat: number, lon: number, place?: any) => {
  const s = structuredClone(vn);
  s.anchor.center = { lat, lon };
  s.anchor.crs.epsg = 32600 + Math.floor((lon + 180) / 6) + 1;
  if (place) { s.place = place; s.wind.seasons = { dry: [11, 12, 1, 2, 3, 4], wet: [5, 6, 7, 8, 9, 10] }; }
  return s;
};
const paris = move(48.8738, 2.295, PLACE);

// ---- shadow clock: the sun must be highest at the clock time of local noon (12:00 + 4 min per degree west of the zone's
// meridian − equation of time, +2 min on 21 Dec), at 90 − latitude − 23.44 degrees
const noon = (s: any) => { let best = 0; for (let m = 0; m < 1440; m++) if (sunAt(s, "12-21", m).alt > sunAt(s, "12-21", best).alt) best = m; return best; };
const hm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
for (const [name, lat, lon, off, tz] of [["Paris UTC+1", 48.8738, 2.295, 60, "Europe/Paris"], ["Delhi UTC+5:30", 28.6129, 77.2295, 330, "Asia/Kolkata"],
  ["Bangkok UTC+7", 13.7437, 100.4889, 420, "Asia/Bangkok"], ["Ho Chi Minh City, no place", 10.7725, 106.698, 420, ""]] as [string, number, number, number, string][]) {
  const s = move(lat, lon, tz ? { country: "XX", timezone: tz, utc_offset_min: off } : undefined);
  const got = noon(s), want = 720 + 4 * (off / 4 - lon) - 2, alt = sunAt(s, "12-21", got).alt;
  row(Math.abs(got - want) <= 3 && Math.abs(alt - (90 - lat - 23.44)) < 0.3, `sun highest at local noon: ${name}`, `${hm(got)} (expected ${hm(Math.round(want))}) · ${alt.toFixed(1)}°`);
}
const sheet = (s: any, tile: any, lang: "vi" | "en" = "en", params: any = {}) => renderTile(s, { tile, style: "paper", lang, params, validate: false } as any);
row(sheet(paris, "shadow").includes("local standard time UTC+1, no daylight saving") && sheet(paris, "shadow", "vi").includes("giờ chuẩn UTC+1"), "shadow sheet states its clock");
row(sheet(move(28.6129, 77.2295, { country: "IN", timezone: "Asia/Kolkata", utc_offset_min: 330 }), "shadow").includes("UTC+5:30"), "half-hour clock printed as UTC+5:30");

// ---- wind rose: months, never dry / wet
const w = (["dry", "wet"] as const).map((k) => [windSeason(paris, k, "en"), windSeason(paris, k, "vi")].join(" / "));
row(w.join(" · ") === "Nov–Apr / tháng 11–4 · May–Oct / tháng 5–10", "wind rose named by its months", w.join(" · "));
const words = (["dry", "wet"] as const).flatMap((season) => [sheet(paris, "wind", "en", { season }), sheet(paris, "wind", "vi", { season })]).join("");
row(!/dry season|wet season|mùa khô|mùa mưa/.test(words) && words.includes("Nov–Apr") && words.includes("tháng 5–10"), "wind sheet: no dry / wet season");
row(windSeason(vn, "dry", "en") === "dry season (Dec–Apr)" && windSeason(vn, "wet", "vi") === "mùa mưa (tháng 5–11)", "Vietnam keeps dry / wet season");

// ---- the four sheets without data
const four = ["zoning", "special", "cadastral", "plot"] as const;
row(four.every((t) => !/in Vietnam</.test(sheet(paris, t)) && sheet(paris, t).includes("The app has no data source for this country") && !sheet(paris, t, "vi").includes("Không có dữ liệu mở ở Việt Nam")),
  "no-data sheets do not say 'in Vietnam'");
row(four.every((t) => sheet(vn, t).includes("No open data in Vietnam")), "Vietnam keeps its sentence");
row(four.every((t) => nodataHow(vn, t) === NODATA_HOW[t] && !/Sở|TP/.test(nodataHow(paris, t)!)), "advice outside Vietnam names no Vietnamese office");

// ---- schema and cut
row(validate(paris, "site-context").length === 0, "site with place passes the schema", JSON.stringify(validate(paris, "site-context")).slice(0, 120));
row(validate({ ...paris, place: { country: "FR" } }, "site-context").length > 0, "place without a clock is refused");
const man = json("../schema/samples/region-pack.hcm-sample.json"), analysis = { scope_kind: "box", ...PLACE };
row(validate({ ...man, analysis }, "region-pack").length === 0 && validate({ ...man, analysis: { ...analysis, utc_offset_min: 1.5 } }, "region-pack").length > 0, "manifest.analysis: checked by the schema");

const P = here("../data/packs/vn-hcm/v2026.Q4-sample");
if (existsSync(`${P}/manifest.json`)) {
  const rd = (f: string) => JSON.parse(readFileSync(`${P}/${f}`, "utf8"));
  const src: PackSource = { manifest: rd("manifest.json"), landmarks: rd("landmarks.json"), wind: rd("wind.json"), file: (n) => asyncBufferFromFile(`${P}/${n}`) };
  const geos = await loadGeos(), o = { id: "x", name: { vi: "x", en: "x" }, lat: 10.7725, lon: 106.698, r: 200 };
  const a = (await cutSite(src, geos, o)).site, b = (await cutSite({ ...src, manifest: { ...src.manifest, analysis } }, geos, o)).site;
  const { place, ...rest } = b;
  row(!("place" in a) && JSON.stringify(place) === JSON.stringify(PLACE) && JSON.stringify(rest) === JSON.stringify(a), "cut copies the clock, nothing else changes");
}
console.log(bad ? `${bad} failed` : "all passed");
process.exit(bad ? 1 : 0);
