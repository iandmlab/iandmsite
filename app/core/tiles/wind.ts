// Tile "Wind rose" — regional climate wind (ERA5, nearest cell of the Region pack), never a site simulation.
// 16 petals stacked by speed bin over faint buildings; petal length = share of hours the wind blows FROM that side.
// Season by parameter: year (default) · dry · wet. Outside Vietnam the two are half-years, named by their months only.
import { T } from "../i18n.ts";
import { answer, footer, frameAndHeader, MAP, page, text, type Ctx } from "../chrome.ts";
import { contextBuildings, framed, legend } from "../parts.ts";
import { int, n, pct, tag } from "../svg.ts";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Name of a rose: Vietnam's dry / wet season; elsewhere the months counted (a rainy season cannot be told from latitude). */
export function windSeason(site: any, season: string, lang: "vi" | "en"): string {
  const m: number[] | undefined = site.wind?.seasons?.[season];
  if (!site.place || !m?.length) return (T[lang].season as any)[season] ?? season;
  const a = m[0], b = m[m.length - 1];
  return lang === "vi" ? `tháng ${a}–${b}` : `${MON[a - 1]}–${MON[b - 1]}`;
}

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

export function wind(c: Ctx): string {
  const { s, lang, v, site } = c, col = s.color, t = T[lang];
  const inb = framed(c);
  const W8 = site.wind;
  const season = c.p.season ?? "year";
  const rose = W8?.roses?.[season];
  const [open, close] = page(c, "wind");
  const o = [open, contextBuildings(c, inb)];
  const seasonLabel = windSeason(site, season, lang);
  if (!rose) {
    o.push(close, frameAndHeader(c, t["wind.kicker"], t["wind.title"]));
    o.push(tag("g", { id: "legend" }, text(c, 330, 1044, lang === "vi" ? "Gói vùng không có dữ liệu gió cho khu này" : "The region pack has no wind data here", { size: 13 })));
    o.push(footer(c, t["wind.conf"]), "</svg>");
    return o.join("\n") + "\n";
  }
  c.used.add(W8.source);
  const nd = W8.directions, bins: number[] = W8.speed_bins_ms, F: number[][] = rose.freq;
  const tot = F.map((r) => r.reduce((a, b) => a + b, 0));
  const max = Math.max(...tot);
  const step = [0.02, 0.025, 0.05, 0.1, 0.2].find((st) => max / st <= 5) ?? 0.25;
  const top = Math.ceil(max / step) * step;
  const Rmax = (c.hp) * 0.8, k = Rmax / top;
  const P = (r: number, deg: number) => {
    const a = (deg * Math.PI) / 180;
    return `${n(v.ox + r * Math.sin(a))},${n(v.oy - r * Math.cos(a))}`;
  };
  const ramp = (j: number) => col.tier[Math.min(col.tier.length - 1, Math.round((j * (col.tier.length - 1)) / Math.max(1, bins.length - 1)))];
  // rings
  const rings: string[] = [];
  for (let r = step; r <= top + 1e-9; r += step)
    rings.push(tag("circle", { cx: v.ox, cy: v.oy, r: r * k, fill: "none", stroke: col.rule, "stroke-width": 0.7, "stroke-dasharray": "2 3" }) +
      text(c, v.ox + 4, v.oy - r * k - 3, pct(r, 1, lang).replace(",0", "").replace(".0", ""), { mono: true, size: 10, muted: true }));
  const spokes = Array.from({ length: 8 }, (_, i) => tag("line", { x1: v.ox, y1: v.oy, x2: v.ox + top * k * Math.sin((i * Math.PI) / 4), y2: v.oy - top * k * Math.cos((i * Math.PI) / 4), stroke: col.rule, "stroke-width": 0.5 })).join("");
  o.push(tag("g", { id: "rose-grid" }, tag("circle", { cx: v.ox, cy: v.oy, r: top * k + 6, fill: col.bg, "fill-opacity": 0.82 }) + spokes + rings.join("")));
  // petals: one group per speed bin (inner → outer), petal i centred on i × 360/nd
  const half = (360 / nd) * 0.4;
  const petals: string[] = [];
  bins.forEach((_, j) => {
    const ps: string[] = [];
    for (let i = 0; i < nd; i++) {
      const r0 = F[i].slice(0, j).reduce((a, b) => a + b, 0) * k, r1 = r0 + F[i][j] * k;
      if (F[i][j] <= 0 || r1 - r0 < 0.05) continue;
      const a0 = i * (360 / nd) - half, a1 = i * (360 / nd) + half;
      ps.push(tag("path", { d: `M${P(r0, a0)}L${P(r1, a0)}A${n(r1)},${n(r1)} 0 0 1 ${P(r1, a1)}L${P(r0, a1)}${r0 > 0 ? `A${n(r0)},${n(r0)} 0 0 0 ${P(r0, a0)}` : ""}Z`, "data-dir": i, "data-f": n(F[i][j], 5) }));
    }
    if (ps.length) petals.push(tag("g", { id: `bin${j}`, fill: ramp(j), stroke: col.bg, "stroke-width": 0.6 }, ps.join("")));
  });
  o.push(tag("g", { id: "rose", "data-season": season, "data-max": n(max, 5) }, petals.join("")));
  // prevailing direction: accent tick + label
  const iMax = tot.indexOf(max), aMax = iMax * (360 / nd);
  o.push(tag("g", { id: "prevailing", "data-dir": iMax },
    tag("path", { d: `M${P(max * k + 6, aMax)}L${P(max * k + 22, aMax)}`, stroke: col.accent, "stroke-width": 2.4 }) +
    text(c, Number(P(max * k + 36, aMax).split(",")[0]), Number(P(max * k + 36, aMax).split(",")[1]) + 4, `${compass16(iMax, nd)} · ${pct(max, 1, lang)}`, { mono: true, size: 12, weight: 600, anchor: "middle" })));
  // compass letters inside the frame edge
  o.push(tag("g", { id: "compass", "font-family": s.font.mono, "font-size": 12, "text-anchor": "middle", fill: col.text_muted },
    COMPASS.map((l, i) => tag("text", { x: Number(P(c.hp - 22, i * 45).split(",")[0]), y: Number(P(c.hp - 22, i * 45).split(",")[1]) + 4 }, l)).join("")));
  o.push(close);
  o.push(frameAndHeader(c, t["wind.kicker"], `${t["wind.title"]} · ${seasonLabel}`));
  const dirName = nd === 16 ? (iMax % 2 ? `${t.zone_dir[Math.floor(iMax / 2)]}–${t.zone_dir[Math.ceil(iMax / 2) % 8]}` : t.zone_dir[iMax / 2]) : `${n((iMax * 360) / nd, 0)}°`;
  o.push(answer(c, [
    { v: dirName, k: t.ans.wind_dir.replace("{p}", pct(max, 1, lang)), color: ramp(bins.length - 2) },
    { v: `${lang === "vi" ? String(rose.mean_speed).replace(".", ",") : rose.mean_speed} m/s`, k: t.ans.wind_mean.replace("{p}", pct(rose.calm_ratio, 1, lang)) },
  ]));

  const share = bins.map((_, j) => F.reduce((a, r) => a + r[j], 0));
  const lab = (j: number) => (j < bins.length - 1 ? `${n(bins[j])}–${n(bins[j + 1])} m/s` : `≥ ${n(bins[j])} m/s`);
  const items = bins.map((_, j) => ({ id: `bin${j}`, fill: ramp(j), label: lab(j), sub: pct(share[j], 1, lang), n: null })).filter((_, j) => share[j] > 0);
  const deg = (x: number) => (lang === "vi" ? String(x).replace(".", ",") : String(x));
  o.push(legend(c, t["wind.legend"], items, [
    `${t["wind.from"]} · ${t["wind.calm"]} ${pct(rose.calm_ratio, 1, lang)} · ${t["wind.mean"]} ${deg(rose.mean_speed)} m/s`,
    `${t["wind.cell"]} ${deg(W8.cell.lat)} N ${deg(W8.cell.lon)} E (${deg(W8.cell.cell_deg)}°) · ${deg(W8.distance_km)} km · ${W8.years[0]}–${W8.years[1]} · ${int(rose.hours, lang)} h`,
    t["wind.note"],
  ]));
  o.push(footer(c, t["wind.conf"]));
  o.push("</svg>");
  return o.join("\n") + "\n";
}

const C16 = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
const compass16 = (i: number, nd: number) => (nd === 16 ? C16[i] : `${n((i * 360) / nd, 0)}°`);
