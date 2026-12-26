// npm test (part 2) — Shared core tiles (Height from B1, the rest of the V1 library from B5).
//   A3  numbers on the tile = numbers in the data (count drawn, per tier, C hatch, legend, footer sources + licences + confidence)
//   C3  same arguments → byte-identical SVG
//   A2  drift guard: SVG = approved golden in tests/golden/ (skipped, not failed, until the tile is approved)
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderTile, TILES } from "../app/core/index.ts";
import { esc } from "../app/core/svg.ts";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const site = JSON.parse(readFileSync(here("../schema/samples/site-context.ben-thanh.json"), "utf8"));
let bad = 0;
const row = (ok: boolean | null, what: string, note = "") => {
  if (ok === false) bad++;
  console.log(`${ok === null ? "SKIP" : ok ? "PASS" : "FAIL"}  ${what.padEnd(36)} ${note}`);
};
/** Inner text of <g id="…"> (groups in tiles are not nested inside themselves). */
const group = (svg: string, id: string) => svg.match(new RegExp(`<g id="${id}"[^>]*>([\\s\\S]*?)</g>`))?.[1] ?? "";
const ids = (s: string) => [...s.matchAll(/data-id="([^"]+)"/g)].map((m) => m[1]);

const sm = site.summary;
const inb = site.buildings.filter((b: any) => b.in_frame);
console.log("— tiles: A3 numbers · C3 identical bytes · A2 golden");
for (const style of ["paper", "dark"] as const)
  for (const lang of ["vi", "en"] as const) {
    const name = `height__${style}__${lang}`;
    const t0 = performance.now();
    const svg = renderTile(site, { tile: "height", style, lang });
    const ms = performance.now() - t0;

    // A3 · drawn buildings = buildings in the frame, exactly the same ids
    const tiers = ["1", "2", "3", "4", "5"].map((k) => ids(group(svg, `tier${k}`)));
    const none = ids(group(svg, "tier0"));
    const drawn = [...tiers.flat(), ...none];
    const want = new Set(inb.map((b: any) => b.id));
    row(drawn.length === sm.buildings_in_frame && new Set(drawn).size === drawn.length && drawn.every((id) => want.has(id)),
      `${name} A3 drawn = in frame`, `${drawn.length} drawn / ${sm.buildings_in_frame} in frame`);
    // per tier (+ none) = summary.by_tier, and the legend says the same
    const per = [...tiers.map((l) => l.length), none.length];
    const wantPer = ["1", "2", "3", "4", "5", "none"].map((k) => sm.by_tier[k]);
    const legend = ["tier1", "tier2", "tier3", "tier4", "tier5", "none"].map((k) => Number(svg.match(new RegExp(`data-legend="${k}" data-n="(\\d+)"`))?.[1] ?? 0));
    row(per.join() === wantPer.join() && legend.join() === wantPer.join(), `${name} A3 per tier + legend`, per.join(" · "));
    // C hatch = confidence C
    const c = ids(group(svg, "conf-C"));
    row(c.length === sm.by_confidence.C, `${name} A3 C hatch`, `${c.length} / ${sm.by_confidence.C}`);
    // footer: every source behind a drawn building is listed, with its attribution and SPDX licence, + confidence numbers
    const foot = group(svg, "footer") + (svg.match(/<g id="footer"[^>]*>/)?.[0] ?? "");
    const srcIds = new Set<string>(inb.flatMap((b: any) => [b.footprint_source, b.height_source].filter(Boolean)));
    const srcs = site.sources.filter((s: any) => srcIds.has(s.id));
    const missing = srcs.filter((s: any) => !foot.includes(esc(s.attribution)) || !foot.includes(s.license)).map((s: any) => s.id);
    const confOk = ["A", "B", "C"].every((k) => foot.includes(`${k} ${sm.by_confidence[k]} (`)) && foot.includes(`${sm.buildings_with_height}/${sm.buildings_in_frame}`);
    row(missing.length === 0 && confOk, `${name} A3 footer`, missing.length ? `missing ${missing.join(", ")}` : `${srcs.length} building sources · confidence ok`);

    // C3 · same arguments → same bytes (fresh deep copy of the input too)
    const again = renderTile(JSON.parse(JSON.stringify(site)), { tile: "height", style, lang });
    row(again === svg, `${name} C3 identical bytes`, `${(svg.length / 1024).toFixed(0)} KB · ${ms.toFixed(0)} ms`);

    // A2 · drift guard against the approved golden
    const gf = here(`./golden/${name}.svg`);
    if (!existsSync(gf)) row(null, `${name} A2 golden`, "no golden yet (waiting for approval A1)");
    else {
      const g = readFileSync(gf, "utf8").replace(/\r\n/g, "\n");
      row(g === svg, `${name} A2 golden`, g === svg ? "identical" : `differs (${g.length} vs ${svg.length} bytes) → send images for re-approval`);
    }
  }

// ---------- B5 library: every other tile ----------
console.log("— B5 tiles: A3 numbers vs tests/b5-expected.json (shapely) · footer · C3 · A2");
const ex = JSON.parse(readFileSync(here("./b5-expected.json"), "utf8"));
const inSet = new Set(inb.map((b: any) => b.id));
const near = (a: number, b: number, rel = 0.002, abs = 1) => Math.abs(a - b) <= Math.max(abs, rel * Math.abs(b));
/** number from a legend sub line: "36.351 m²" (vi) / "36,351 m²" (en) → 36351 */
const legendSub = (svg: string, id: string) => svg.match(new RegExp(`data-legend="${id}"[^>]*>[\\s\\S]*?</text><text[^>]*>([^<]*)</text>`))?.[1] ?? "";
const num = (s: string, lang: string) => Number((lang === "vi" ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "")).match(/[\d.]+/)?.[0] ?? NaN);
const nIn = (svg: string, id: string) => ids(group(svg, id)).length;

const checks: Record<string, (svg: string, lang: string) => [boolean, string][]> = {
  buildings: (svg, lang) => {
    const d = ids(group(svg, "bld"));
    const built = num(legendSub(svg, "cover").split("/")[0], lang);
    return [
      [d.length === ex.buildings.n && d.every((x) => inSet.has(x)), `drawn ${d.length} / ${ex.buildings.n}`],
      [near(built, ex.buildings.built_m2, 0.001), `built ${built} m² vs shapely ${ex.buildings.built_m2}`],
    ];
  },
  highrise: (svg) => {
    const sel = nIn(svg, "sel"), all = sel + nIn(svg, "other") + nIn(svg, "none");
    return [[sel === ex.highrise_28 && all === sm.buildings_in_frame, `≥ 28 m ${sel} / ${ex.highrise_28} · all ${all}`]];
  },
  lowrise: (svg) => {
    const sel = nIn(svg, "sel"), all = sel + nIn(svg, "other") + nIn(svg, "none");
    return [[sel === ex.lowrise_14 && all === sm.buildings_in_frame, `< 14 m ${sel} / ${ex.lowrise_14} · all ${all}`]];
  },
  green: (svg, lang) => {
    const g = num(legendSub(svg, "green"), lang), w = num(legendSub(svg, "water"), lang);
    return [
      [nIn(svg, "green-areas") === ex.green.n && near(g, ex.green.area_m2, 0.002), `green ${g} m² vs ${ex.green.area_m2} (${ex.green.n})`],
      [nIn(svg, "water-areas") === ex.water.n && near(w, ex.water.area_m2, 0.02, 1), `water ${w} m² vs ${ex.water.area_m2}`],
    ];
  },
  roads: (svg, lang) => {
    const per = [1, 2, 3, 4, 5].map((k) => ({ n: nIn(svg, `road${k}`), km: num(legendSub(svg, `road${k}`), lang) }));
    const ok = per.every((p, i) => p.n === ex.roads[i + 1].n && (p.n === 0 || Math.abs(p.km - ex.roads[i + 1].km) <= 0.006));
    const names = [...group(svg, "road-names").matchAll(/>([^<>]+)<\/textPath>/g)].map((m) => m[1]);
    const known = new Set(site.roads.filter((r: any) => r.level <= 3).map((r: any) => esc(r.name ?? "")));
    return [
      [ok, per.map((p) => `${p.n}/${p.km}`).join(" · ")],
      [names.length > 0 && names.length <= 10 && names.every((x) => known.has(x)) && new Set(names).size === names.length, `${names.length} names, all level 1–3, unique`],
    ];
  },
  confidence: (svg) => {
    const A = nIn(svg, "conf-A"), B = nIn(svg, "conf-B"), C = nIn(svg, "conf-Cs") + nIn(svg, "conf-Cn");
    return [[A === sm.by_confidence.A && B === sm.by_confidence.B && C === sm.by_confidence.C && A + B + C === sm.buildings_in_frame, `A ${A} · B ${B} · C ${C}`]];
  },
  wind: (svg, lang) => {
    const e = ex.wind.year;
    const shares = e.bin_share.map((_: number, j: number) => num(legendSub(svg, `bin${j}`), lang) / 100);
    const petals = [...svg.matchAll(/data-dir="(\d+)" data-f="([\d.]+)"/g)].reduce((a, m) => a + Number(m[2]), 0);
    const prev = Number(svg.match(/id="prevailing" data-dir="(\d+)"/)?.[1]);
    return [
      [shares.every((s: number, j: number) => Math.abs(s - e.bin_share[j]) <= 0.0006 || e.bin_share[j] === 0), `bin shares ${shares.map((s: number) => s.toFixed(3)).join(" ")}`],
      [Math.abs(petals - e.bin_share.reduce((a: number, b: number) => a + b, 0)) < 0.001 && prev === e.max_dir, `petals sum ${petals.toFixed(4)} · prevailing ${prev}`],
    ];
  },
};
// B5 round 2
checks.use = (svg) => {
  const want = ex.use, groups = Object.keys(want).filter((g) => g !== "none");
  const ok = groups.every((g) => nIn(svg, `use-${g}`) === want[g]) && (nIn(svg, "use-none") ?? 0) === (want.none ?? 0);
  return [[ok, `per use group ${JSON.stringify(want)}`]];
};
checks.facilities = (svg) => {
  const f = ex.facilities, markers = (svg.match(/<circle[^>]*data-kind=/g) ?? []).length;
  const kinds = Object.entries(f.by_kind).every(([k, v]) => (svg.match(new RegExp(`data-kind="${k}"`, "g")) ?? []).length === v);
  const solid = (svg.match(/<circle[^>]*data-conf="A"/g) ?? []).length;
  return [[markers === f.n && kinds, `${markers} markers vs ${f.n} · by kind ${JSON.stringify(f.by_kind)}`], [solid === f.solid, `${solid} solid (with outline) vs ${f.solid}`]];
};
checks.trees = (svg, lang) => {
  const t = ex.trees, subs = [1, 2, 3].map((k) => (t.by_band[k] ? num(legendSub(svg, `tree-band-${k}`), lang) : 0));
  return [[[1, 2, 3].every((k, i) => !t.by_band[k] || near(subs[i], t.by_band[k], 0.002, 2)), `band areas ${subs.join(" / ")} vs ${[1, 2, 3].map((k) => t.by_band[k]).join(" / ")} m²`],
    [[1, 2, 3].reduce((a, k) => a + (nIn(svg, `tree-band-${k}`) ?? 0), 0) === t.n, `${t.n} patches`]];
};
checks.terrain = (svg) => {
  const t = ex.terrain, want = `${Math.round(t.p5)}–${Math.round(t.p95)} m`;
  return [[svg.includes(`>${want}<`), `ground p5–p95 ${want} (numpy ${t.p5} / ${t.p95})`]];
};
// B5 round 3 (M7) — numbers from scripts/m7_expected.py (networkx · shapely polygonize · Ladybug sun + ray test)
const m7 = JSON.parse(readFileSync(here("./m7-expected.json"), "utf8"));
const kmOf = (svg: string, id: string, lang: string) => num(legendSub(svg, id), lang) * 1000;
const nOf = (svg: string, id: string) => Number(svg.match(new RegExp(`<g id="${id}"[^>]*data-n="(\\d+)"`))?.[1] ?? 0);
checks.walking = (svg, lang) => {
  const w = m7.walking, got = [0, 1, 2, 3, 4].map((k) => (w.band_m[k] ? kmOf(svg, `walk${k}`, lang) : 0));
  return [[got.every((g, k) => near(g, w.band_m[k], 0.01, 10)), `band km ${got.map((g) => (g / 1000).toFixed(2)).join(" / ")} vs ${w.band_m.map((x: number) => (x / 1000).toFixed(2)).join(" / ")} (networkx)`]];
};
checks.block = (svg) => {
  const b = m7.block, got = [0, 1, 2, 3, 4].map((k) => nOf(svg, `block${k}`));
  return [[got.join() === b.classes.join() && nOf(svg, "block-cut") === b.cut && nOf(svg, "block-island") === b.island,
    `per class ${got.join(" ")} vs ${b.classes.join(" ")} · cut ${nOf(svg, "block-cut")} vs ${b.cut} · islands ${nOf(svg, "block-island")} vs ${b.island} (polygonize)`]];
};
checks.density = (svg, lang) => {
  const d = m7.density, got = [0, 1, 2, 3, 4].map((k) => nOf(svg, `far${k}`));
  const fl = num(svg.match(/≈ ([\d.,]+) m²/)?.[1] ?? "", lang);
  return [[got.join() === d.far_classes.join(), `FAR classes ${got.join(" ")} vs ${d.far_classes.join(" ")}`], [near(fl, d.floor_m2, 0.0005, 2), `floor area ${fl} vs ${d.floor_m2} m²`]];
};
checks.sun = (svg) => {
  const tot = [0, 1, 2, 3, 4, 5].reduce((a, k) => a + nOf(svg, `sun${k}`), 0);
  return [[tot > 0 && /21\/12|21 Dec/.test(svg), `${tot} ground cells, default date 21/12`]];
};
// B6 — numbers from scripts/b6_expected.py (shapely unions + Ladybug sun), independent of the core
const b6 = JSON.parse(readFileSync(here("./b6-expected.json"), "utf8"));
const cell = (svg: string, id: string) => svg.match(new RegExp(`data-cell="${id}" data-v="([^"]*)"`))?.[1] ?? "";
checks.overview = (svg, lang) => {
  const e = b6.overview, pc = (x: number) => (100 * x);
  const got = { n: num(cell(svg, "bld"), lang), cover: num(cell(svg, "cover"), lang), tallest: num(cell(svg, "tallest"), lang),
    green: num(cell(svg, "green"), lang), km: num(cell(svg, "roads"), lang), c: num(cell(svg, "conf-c"), lang) };
  return [[got.n === e.n && near(got.cover, pc(e.built_m2 / e.frame_m2), 0, 0.06) && got.tallest === e.tallest,
    `${got.n} bld · cover ${got.cover} % vs ${pc(e.built_m2 / e.frame_m2).toFixed(2)} · tallest ${got.tallest} m`],
    [near(got.green, pc(e.green_water_m2 / e.frame_m2), 0, 0.06) && near(got.km, e.roads_km, 0, 0.006) && near(got.c, pc(e.conf_c / e.n), 0, 0.06),
    `green+water ${got.green} % · roads ${got.km} km vs ${e.roads_km} · C ${got.c} %`]];
};
checks.shadow = (svg, lang) => {
  const e = b6.shadow.existing, share = 100 * e.shade_m2 / e.ground_m2;
  const v = num(svg.match(/<g data-answer="0"><text[^>]*>([^<]*)</)?.[1] ?? "", lang);
  return [[near(v, share, 0, 0.6) && /15:00/.test(svg) && /21\/12|21 Dec/.test(svg), `ground in shadow ${v} % vs ${share.toFixed(2)} % (shapely) · 21/12 15:00`]];
};
for (const id of ["zoning", "special", "cadastral", "plot"]) checks[id] = (svg) => [[/<g id="nodata" data-status="no-open-data">/.test(svg) && /data-legend="context"/.test(svg), "no-open-data card + context legend"]];

for (const tile of Object.keys(TILES).filter((x) => x !== "height") as (keyof typeof TILES)[])
  for (const style of ["paper", "dark"] as const)
    for (const lang of ["vi", "en"] as const) {
      const name = `${tile}__${style}__${lang}`;
      const t0 = performance.now();
      const svg = renderTile(site, { tile, style, lang });
      const ms = performance.now() - t0;
      const res = checks[tile]?.(svg, lang) ?? [[false, "no A3 check for this tile"]];
      res.forEach(([ok, note], i) => row(ok, `${name} A3${res.length > 1 ? "." + (i + 1) : ""}`, note));
      // footer: every source the tile names is in the site, with attribution + licence; a confidence line exists
      const head = svg.match(/<g id="footer" data-sources="([^"]*)" data-licences="([^"]*)"/);
      const used = (head?.[1] ?? "").split(" ").filter(Boolean);
      const foot = group(svg, "footer");
      const srcs = site.sources.filter((s: any) => used.includes(s.id));
      row(used.length > 0 && srcs.length === used.length && srcs.every((s: any) => foot.includes(esc(s.attribution)) && foot.includes(s.license)) && (foot.match(/<text/g) ?? []).length >= 4,
        `${name} A3 footer`, used.join(" "));
      const again = renderTile(JSON.parse(JSON.stringify(site)), { tile, style, lang });
      row(again === svg, `${name} C3 identical bytes`, `${(svg.length / 1024).toFixed(0)} KB · ${ms.toFixed(0)} ms`);
      const gf = here(`./golden/${name}.svg`);
      if (!existsSync(gf)) row(null, `${name} A2 golden`, "no golden yet (waiting for approval A1)");
      else {
        const g = readFileSync(gf, "utf8").replace(/\r\n/g, "\n");
        row(g === svg, `${name} A2 golden`, g === svg ? "identical" : `differs (${g.length} vs ${svg.length} bytes) → send images for re-approval`);
      }
    }

// ---------- B6 Proposal mode: A3b numbers + U marks on every tile + shadow difference ----------
console.log("— B6 Proposal mode: A3b (shapely) · marks U on every tile · C3 · shadow compare");
for (const pid of ["p1-box", "p2-overlap", "p3-polygon"]) {
  const prop = JSON.parse(readFileSync(here(`../schema/samples/proposal.${pid}.json`), "utf8")), e = b6.a3b[pid];
  for (const lang of ["vi", "en"] as const) {
    const t0 = performance.now();
    const svg = renderTile(site, { tile: "overview", lang, proposal: prop });
    const ms = performance.now() - t0;
    const gfa = num(cell(svg, "gfa"), lang), ranh = num(cell(svg, "ranh"), lang), far = num(cell(svg, "far"), lang);
    row(near(gfa, e.gfa_m2, 0.01, 0) && near(ranh, e.boundary_m2, 0.01, 0) && near(far, e.gfa_m2 / e.boundary_m2, 0.01, 0.006),
      `${pid} ${lang} A3b floor area`, `${gfa} m² vs ${e.gfa_m2} (sum ${e.gfa_sum_m2}) · ranh ${ranh} · FAR ${far} · ${ms.toFixed(0)} ms`);
  }
  const hid = Number(renderTile(site, { tile: "height", proposal: prop }).match(/<g id="proposal"[^>]*data-hidden="(\d+)"/)?.[1]);
  row(hid === e.hidden, `${pid} A3b hidden inside boundary`, `${hid} vs ${e.hidden} (shapely centroid)`);
  // height sheet: the footer counts the buildings the sheet draws (hidden ones gone, masses in), like its legend
  const hs = renderTile(site, { tile: "height", lang: "en", proposal: prop });
  const n = (re: RegExp) => Number((hs.match(re)?.[1] ?? "0").replace(/,/g, ""));
  const drawn = [...hs.matchAll(/data-tier="[^"]+" data-n="(\d+)"/g)].reduce((a, m) => a + Number(m[1]), 0);
  const none = n(/data-legend="none" data-n="(\d+)"/), c = n(/data-legend="conf-C" data-n="(\d+)"/);
  const want = [drawn - none, drawn, c];
  const read = (svg: string) => [/([\d,]+)\/[\d,]+ buildings with height/, /[\d,]+\/([\d,]+) buildings with height/, / C ([\d,]+) \(/]
    .map((re) => Number((svg.match(re)?.[1] ?? "0").replace(/,/g, "")));
  const got = read(hs);
  row(got.join() === want.join(), `${pid} height footer = legend`, `footer ${got.join(" / ")} vs legend ${want.join(" / ")}`);
  // every other sheet that prints the same line must agree with what the height sheet draws
  const same = (Object.keys(TILES) as (keyof typeof TILES)[]).filter((tile) => tile !== "height")
    .map((tile) => [tile, renderTile(site, { tile, lang: "en", proposal: prop })] as const).filter(([, svg]) => svg.includes("buildings with height"));
  const off = same.filter(([, svg]) => read(svg).join() !== want.join());
  row(same.length > 0 && !off.length, `${pid} footers of the other sheets = height legend`,
    `${same.map(([tile]) => tile).join(", ")}${off.length ? ` · wrong: ${off.map(([tile, svg]) => `${tile} ${read(svg).join(" / ")}`).join("; ")}` : ""}`);
}
{
  const prop = JSON.parse(readFileSync(here("../schema/samples/proposal.p2-overlap.json"), "utf8"));
  for (const tile of Object.keys(TILES) as (keyof typeof TILES)[]) {
    const t0 = performance.now();
    const svg = renderTile(site, { tile, proposal: prop });
    const ms = performance.now() - t0;
    const nU = (svg.match(/<g data-u="/g) ?? []).length;
    const ok = /<g id="proposal" data-proposal="p2-overlap" data-masses="2"/.test(svg) && nU === 2 && /mức tin U/.test(svg);
    const again = renderTile(JSON.parse(JSON.stringify(site)), { tile, proposal: JSON.parse(JSON.stringify(prop)) });
    row(ok && again === svg && ms <= 5000, `${tile} proposal U · C3 · ≤ 5 s`, `${nU} U tags · ${(svg.length / 1024).toFixed(0)} KB · ${ms.toFixed(0)} ms`);
  }
  const svg = renderTile(site, { tile: "shadow", proposal: prop, params: { compare: true } }), e = b6.shadow.p2;
  const add = num(svg.match(/<g data-answer="0"><text[^>]*>([^<]*)</)?.[1] ?? "", "vi"), lost = num(svg.match(/<g data-answer="1"><text[^>]*>([^<]*)</)?.[1] ?? "", "vi");
  row(near(add, e.added_m2, 0.03, 5) && near(lost, e.lost_m2, 0.03, 5), "p2 shadow compare m²", `+${add} / −${lost} vs +${e.added_m2} / −${e.lost_m2} (shapely)`);
  // A4 WITH masses: sun hours at the 5 ground cells p2 darkens most (scripts/b6_a4.py: Ladybug sun + shapely ray test)
  const a4 = JSON.parse(readFileSync(here("./b6-a4.json"), "utf8"));
  const { applyProposal } = await import("../app/core/proposal.ts");
  const { sunHours } = await import("../app/core/m7/sun.ts");
  const after = applyProposal(site, prop);
  for (const [md, v] of Object.entries(a4.dates) as [string, any[]][]) {
    const g = sunHours(after, md, site.frame.radius_m);
    let ok = 0, worst = 0;
    const got = a4.points.map((q: any, k: number) => {
      const idx = q.j * g.n + q.i, h = g.hours[idx], w = v[k].after, d = Math.abs(h - w);
      worst = Math.max(worst, d);
      if (g.ground[idx] && d <= Math.max(0.1 * w, 1 / 6 + 1e-6)) ok++;
      return `${h.toFixed(2)}/${w.toFixed(2)}`;
    });
    row(ok === a4.points.length, `p2 sun ${md} A4 with masses (5 points)`, `${ok}/5 within 10 % · worst ${(worst * 60).toFixed(0)} min · core/Ladybug ${got.join(" ")}`);
  }
}

// ---------- B5 "rõ trước": answer block + layer switches ----------
console.log("— B5 answer block (A3 vs shapely) · layer switches");
const answerVals = (svg: string) => [...svg.matchAll(/<g data-answer="\d+"><text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
const zoneOf = (svg: string) => Number(svg.match(/id="answer-zone" data-zone="(-?\d+)"/)?.[1] ?? -1);
const pctS = (x: number) => `${(100 * x).toFixed(1).replace(".", ",")} %`;
const kmS = (x: number) => `${x.toFixed(2).replace(".", ",")} km`;
const zoneVi = ["Bắc", "Đông Bắc", "Đông", "Đông Nam", "Nam", "Tây Nam", "Tây", "Tây Bắc", "Quanh tâm"];
const zv = (z: number) => (z < 0 ? "Rải đều" : zoneVi[z]);
const hasH = inb.filter((b: any) => b.height_m != null).length;
const ansWant: Record<string, [string[], number | null]> = {
  buildings: [[pctS(ex.buildings.built_m2 / ex.frame_area_m2), String(ex.buildings.n)], null],
  highrise: [[String(ex.highrise_28), zv(ex.zones.highrise_28.zone)], ex.zones.highrise_28.zone],
  lowrise: [[pctS(ex.lowrise_14 / hasH), zv(ex.zones.lowrise_14.zone)], ex.zones.lowrise_14.zone],
  green: [[pctS(ex.green.area_m2 / ex.frame_area_m2), zv(ex.zones.green.zone)], ex.zones.green.zone],
  roads: [[kmS(ex.roads[1].km + ex.roads[2].km), kmS(ex.roads[5].km)], null],
  confidence: [[pctS((sm.by_confidence.A + sm.by_confidence.B) / sm.buildings_in_frame), pctS(sm.by_confidence.C / sm.buildings_in_frame)], null],
};
for (const [tile, [want, z]] of Object.entries(ansWant)) {
  const svg = renderTile(site, { tile: tile as any, style: "paper", lang: "vi" });
  const got = answerVals(svg);
  // km: shapely and the core clip lines the same way; allow the last digit to differ by 1 (≤ 10 m)
  const same = got.length === want.length && got.every((g, i) => g === want[i] || (g.endsWith(" km") && Math.abs(num(g, "vi") - num(want[i], "vi")) <= 0.011));
  row(same && (z === null || zoneOf(svg) === z), `${tile} answer`, `${got.join(" · ")}${z === null ? "" : ` · zone ${zoneOf(svg)}`} (want ${want.join(" · ")})`);
}
{
  const dir = ["Bắc", "Đông Bắc", "Đông", "Đông Nam", "Nam", "Tây Nam", "Tây", "Tây Bắc"];
  const i = ex.wind.year.max_dir, want = i % 2 ? `${dir[(i - 1) / 2]}–${dir[((i + 1) / 2) % 8]}` : dir[i / 2];
  const got = answerVals(renderTile(site, { tile: "wind", style: "paper", lang: "vi" }));
  row(got[0] === want, "wind answer", `${got.join(" · ")} (want ${want})`);
}
{
  // M7 answers vs scripts/m7_expected.py
  const dec = (x: number, d: number) => x.toFixed(d).replace(".", ",");
  const want: Record<string, string[]> = {
    walking: [pctS(m7.walking.share5), `${dec(m7.walking.max_min, 1)} phút`],
    block: [`${dec(m7.block.median_ha, 2)} ha`, String(m7.block.whole)],
    density: [dec(m7.density.far_gross, 2), pctS(m7.density.cover)],
  };
  for (const [tile, w] of Object.entries(want)) {
    const got = answerVals(renderTile(site, { tile: tile as any, style: "paper", lang: "vi" }));
    row(got.join("|") === w.join("|"), `${tile} answer`, `${got.join(" · ")} (want ${w.join(" · ")})`);
  }
  // A4 sun: hours at ground points vs Ladybug sun + exact ray test (≤ 10 % or ≤ 10 min per point)
  const sg = await import("../app/core/m7/sun.ts");
  for (const [md, d] of Object.entries(m7.sun.dates) as [string, any][]) {
    const g = sg.sunHours(site, md, site.frame.radius_m);
    let ok = 0, sum = 0, worst = 0, notGround = 0;
    for (const [i, j, h] of d.points) {
      const q = j * g.n + i;
      if (!g.ground[q]) { notGround++; continue; }
      const diff = Math.abs(g.hours[q] - h);
      sum += diff; worst = Math.max(worst, diff);
      if (diff <= Math.max(0.1 * h, 1 / 6 + 1e-6)) ok++;
    }
    const n = d.points.length - notGround;
    row(ok / n >= 0.95 && notGround === 0 && Math.abs(g.day_h - d.day_h) < 1e-6,
      `sun ${md} A4 vs Ladybug`, `${ok}/${n} points within 10 % · mean |Δ| ${(sum / n * 60).toFixed(1)} min · worst ${(worst * 60).toFixed(0)} min · day ${g.day_h.toFixed(2)} h`);
  }
}
{
  const h = renderTile(site, { tile: "height", style: "paper", lang: "vi", params: { hatch_c: false } });
  const hr = renderTile(site, { tile: "highrise", style: "paper", lang: "vi", params: { hatch_c: false } });
  row(!/id="conf-C"/.test(h) && !/id="conf-C"/.test(hr), "switch hatch_c=false", "no C hatch on Height / High-rise");
  const g = renderTile(site, { tile: "green", style: "paper", lang: "vi", params: { context: false } });
  const r = renderTile(site, { tile: "roads", style: "paper", lang: "vi", params: { context: false } });
  row(!/id="context"/.test(g) && !/id="context"/.test(r) && !/data-legend="context"/.test(g), "switch context=false", "no faint buildings (Green, Roads)");
  const b = renderTile(site, { tile: "height", style: "paper", lang: "vi", params: { base: true } });
  row(/<g id="roads"/.test(b) && /<g id="green"/.test(b), "switch base=true", "roads + green under Height");
  const num1 = renderTile(site, { tile: "highrise", style: "paper", lang: "vi", params: { labels: "numbered" } });
  const fl = renderTile(site, { tile: "highrise", style: "paper", lang: "vi", params: { units: "floors" } });
  const labIds = ids(group(fl, "height-labels"));
  const cIds = new Set(inb.filter((x: any) => x.confidence === "C").map((x: any) => x.id));
  const nLab = Number(num1.match(/id="height-labels"[^>]*data-n="(\d+)"/)?.[1] ?? 0);
  row(/data-mode="numbered"/.test(num1) && nLab > 0 && nLab <= 12 && /data-legend="sel"/.test(num1) && />1 · \d+ m {3}2 · /.test(num1),
    "switch labels=numbered", `${nLab} numbers on the map, values in the legend`);
  row(labIds.length > 0 && labIds.length <= 12 && labIds.every((x) => !cIds.has(x)) && /\d+ tầng</.test(group(fl, "height-labels")),
    "switch units=floors", `${labIds.length} labels in floors, none on level C`);
}

// ---------- B10 square frame: every tile, golden __square, answers vs shapely (b5 / m7 -expected-square.json) ----------
console.log("— B10 square frame: C3 · A2 golden (__square) · answers vs shapely");
{
  const sq = JSON.parse(readFileSync(here("../schema/samples/site-context.ben-thanh-square.json"), "utf8"));
  const exS = JSON.parse(readFileSync(here("./b5-expected-square.json"), "utf8"));
  const m7S = JSON.parse(readFileSync(here("./m7-expected-square.json"), "utf8"));
  const smS = sq.summary, inbS = sq.buildings.filter((b: any) => b.in_frame);
  let n = 0, same = 0, gold = 0, noGold = 0, square = 0;
  for (const tile of Object.keys(TILES) as (keyof typeof TILES)[])
    for (const style of ["paper", "dark"] as const)
      for (const lang of ["vi", "en"] as const) {
        const name = `${tile}__${style}__${lang}__square`;
        const svg = renderTile(sq, { tile, style, lang });
        n++;
        if (renderTile(JSON.parse(JSON.stringify(sq)), { tile, style, lang }) === svg) same++;
        if (/<clipPath id="frame"><rect /.test(svg)) square++;
        const gf = here(`./golden/${name}.svg`);
        if (!existsSync(gf)) noGold++;
        else if (readFileSync(gf, "utf8").replace(/\r\n/g, "\n") === svg) gold++;
        else row(false, `${name} A2 golden`, "differs → send images for re-approval");
      }
  row(same === n, "square C3 identical bytes", `${same}/${n} tile renders`);
  row(square === n, "square frame drawn as a square", `${square}/${n} clip paths are a rect`);
  row(noGold === n ? null : gold === n, "square A2 golden", noGold === n ? "no golden yet" : `${gold}/${n} identical`);
  const hasHS = inbS.filter((b: any) => b.height_m != null).length;
  const dec = (x: number, d: number) => x.toFixed(d).replace(".", ",");
  const want: Record<string, [string[], number | null]> = {
    buildings: [[pctS(exS.buildings.built_m2 / exS.frame_area_m2), String(exS.buildings.n).replace(/\B(?=(\d{3})+(?!\d))/g, ".")], null],
    highrise: [[String(exS.highrise_28), zv(exS.zones.highrise_28.zone)], exS.zones.highrise_28.zone],
    lowrise: [[pctS(exS.lowrise_14 / hasHS), zv(exS.zones.lowrise_14.zone)], exS.zones.lowrise_14.zone],
    green: [[pctS(exS.green.area_m2 / exS.frame_area_m2), zv(exS.zones.green.zone)], exS.zones.green.zone],
    roads: [[kmS(exS.roads[1].km + exS.roads[2].km), kmS(exS.roads[5].km)], null],
    confidence: [[pctS((smS.by_confidence.A + smS.by_confidence.B) / smS.buildings_in_frame), pctS(smS.by_confidence.C / smS.buildings_in_frame)], null],
    walking: [[pctS(m7S.walking.share5), `${dec(m7S.walking.max_min, 1)} phút`], null],
    block: [[`${dec(m7S.block.median_ha, 2)} ha`, String(m7S.block.whole)], null],
    density: [[dec(m7S.density.far_gross, 2), pctS(m7S.density.cover)], null],
  };
  for (const [tile, [w, z]] of Object.entries(want)) {
    const svg = renderTile(sq, { tile: tile as any, style: "paper", lang: "vi" });
    const got = answerVals(svg);
    // walking %: the core walks 4 m pieces banded at their middle, the shapely script integrates every 0,25 m → band
    // edges move a few metres (Ben Thanh: +5,7 m in < 5 min for both frames, 0,02 point) — allow 0,1 point
    const ok = got.length === w.length && got.every((g, i) => g === w[i] || (g.endsWith(" km") && Math.abs(num(g, "vi") - num(w[i], "vi")) <= 0.011)
      || (tile === "walking" && i === 0 && Math.abs(num(g, "vi") - num(w[i], "vi")) <= 0.1 + 1e-9));
    row(ok && (z === null || zoneOf(svg) === z), `square ${tile} answer`, `${got.join(" · ")}${z === null ? "" : ` · zone ${zoneOf(svg)}`} (want ${w.join(" · ")})`);
  }
  const b = renderTile(sq, { tile: "buildings", style: "paper", lang: "vi" });
  const d = ids(group(b, "bld")), built = num(legendSub(b, "cover").split("/")[0], "vi");
  row(d.length === exS.buildings.n && near(built, exS.buildings.built_m2, 0.001), "square buildings drawn + built m²", `${d.length} / ${exS.buildings.n} · ${built} m² vs shapely ${exS.buildings.built_m2}`);
}
console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);
