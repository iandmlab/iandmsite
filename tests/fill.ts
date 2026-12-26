// Heights filled in by the pipeline (level C) and footprints that may be gone: schema rules, sheets, panel numbers, .3dm.
// Site = the Ben Thanh sample with a few blank-able buildings patched; the sample itself has none (goldens unchanged).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { validate, tierOf, isFilled, DEFAULT_METHOD, GLO30_METHOD, GONE_FLAG } from "../schema/index.ts";
import { renderTile, type TileId } from "../app/core/index.ts";
import { tallestOf } from "../app/core/parts.ts";
import { siteFacts, tileNumbers } from "../app/sheet-info.ts";

const base = readFileSync(fileURLToPath(new URL("../schema/samples/site-context.ben-thanh.json", import.meta.url)), "utf8");
let bad = 0;
const row = (ok: boolean, what: string, note = "") => { if (!ok) bad++; console.log(`${ok ? "PASS" : "FAIL"}  ${what.padEnd(40)} ${note}`); };

const site = JSON.parse(base);
const inb = site.buildings.filter((b: any) => b.in_frame);
const top = Math.max(...inb.filter((b: any) => b.confidence !== "C").map((b: any) => b.height_m ?? 0));
const set = (b: any, h: number | null, source: string | null, method?: string, flag?: string) => {
  Object.assign(b, { height_m: h, tier: tierOf(h), confidence: "C", height_source: source });
  method ? (b.height_method = method) : delete b.height_method;
  if (flag) b.flag = flag;
};
const low = inb.filter((b: any) => b.height_m < 20);
const big = low.find((b: any) => b.area_m2 >= 600), mid = low.filter((b: any) => b !== big && b.area_m2 > 40);
set(big, 400, "copernicus-dem-glo30", GLO30_METHOD); // higher than anything else: must still not be "tallest"
for (const b of mid.slice(0, 3)) set(b, 5, null, DEFAULT_METHOD);
for (const b of mid.slice(3, 5)) set(b, null, null, undefined, GONE_FLAG);
const cnt = (k: string, v: any) => inb.filter((b: any) => b[k] === v).length;
site.summary.buildings_with_height = inb.filter((b: any) => b.height_m != null).length;
for (const k of ["A", "B", "C", "D"]) site.summary.by_confidence[k] = cnt("confidence", k);
for (const k of [1, 2, 3, 4, 5]) site.summary.by_tier[k] = cnt("tier", k);
site.summary.by_tier.none = cnt("tier", null);

const ok = validate(site, "site-context");
row(ok.length === 0, "filled site is valid", JSON.stringify(ok.slice(0, 2)));
const reject = (what: string, f: (s: any) => void) => {
  const s = JSON.parse(JSON.stringify(site)); f(s);
  const i = validate(s, "site-context");
  row(i.length > 0, `rejected: ${what}`, i[0]?.message ?? "accepted");
};
const at = (s: any, b: any) => s.buildings.find((x: any) => x.id === b.id);
reject("filled height at level B", (s) => (at(s, mid[0]).confidence = "B"));
reject("default height with a source", (s) => (at(s, mid[0]).height_source = "overture-buildings"));
reject("GLO-30 height on a small footprint", (s) => Object.assign(at(s, mid[0]), { height_method: GLO30_METHOD, height_source: "copernicus-dem-glo30" }));
reject("may-be-gone with a height", (s) => (at(s, mid[0]).flag = GONE_FLAG));
reject("Google height at level C, 30 m² and up", (s) => Object.assign(at(s, mid[0]), { height_method: "gob-2.5d-p90", height_source: "google-open-buildings-25d" }));

const n = (svg: string, id: string) => Number(svg.match(new RegExp(`id="${id}"[^>]*data-n="(\\d+)"`))?.[1] ?? 0);
for (const lang of ["vi", "en"] as const) {
  const T = (tile: TileId) => renderTile(site, { tile, style: "paper", lang });
  const gone = lang === "vi" ? "có thể đã mất" : "may be gone", least = lang === "vi" ? "theo GLO-30 (ít nhất)" : "from GLO-30 (at least)";
  const h = T("height"), c = T("confidence");
  row(n(h, "gone") === 2 && h.includes(gone) && h.includes(least), `height ${lang}`, `gone ${n(h, "gone")}`);
  row(h.includes("DLR e.V."), `height ${lang} names Copernicus`);
  row(!h.includes(">400 m<") && !T("overview").includes(">400 m<"), `tallest ${lang} ignores filled heights`, `${Math.round(top)} m`);
  row(n(c, "conf-Cf") === 4 && n(c, "conf-Cg") === 2 && n(c, "conf-Cs") + n(c, "conf-Cn") + 6 === site.summary.by_confidence.C, `confidence ${lang}`, `filled ${n(c, "conf-Cf")} · gone ${n(c, "conf-Cg")}`);
  for (const t of ["highrise", "lowrise", "density", "sun", "shadow"] as TileId[]) row(T(t).includes(least), `${t} ${lang} says what was filled in`);
  const nums = [...siteFacts(site, lang), ...tileNumbers(site, "height", {}, lang), ...tileNumbers(site, "highrise", {}, lang)];
  row(!nums.some((x) => x.v === "400 m") && nums.some((x) => x.v === `${Math.round(top)} m`), `panel numbers ${lang}`);
}
const say = (l: any[]) => { const t = tallestOf(l); return `${t.mark}${t.h}${t.filled ? " filled" : ""}`; };
const real = inb.find((b: any) => b.height_m > 10 && b.confidence === "B");
const got = [[big, mid[0]], [mid[0], mid[3]], [mid[0], real], [mid[3]], []].map(say);
row(got.join() === ["≥ 400 filled", "~5 filled", `${real.height_m}`, "0", "0"].join(), "tallest hidden building says when filled in", got.join(" · "));
row(!inb.some((b: any) => isFilled(b) && b.confidence !== "C"), "every filled height is level C");
console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);
