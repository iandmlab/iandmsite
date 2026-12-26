// Tile "Sun hours" — hours of direct sun on the ground on one date (M7 sun: NOAA sun position + building prism shadows),
// ground cells of 4 m in 6 classes, buildings on top. Default date = winter solstice (least sun at VN latitudes).
// Answer: median sun hours on the ground + share of the ground with < 2 hours.
import { T } from "../i18n.ts";
import { answer, footer, frameAndHeader, page, type Ctx } from "../chrome.ts";
import { fillNote, framed, heightConfidence, legend } from "../parts.ts";
import { int, n, pathD, pct, tag } from "../svg.ts";
import { SUN_DATES, sunHours, type SunDate } from "../m7/sun.ts";
import { classOf, median } from "./block.ts";
import { dec } from "./walking.ts";
import { frameArea, frameDist, inside, insideK, touchesFrame } from "../frame.ts";

/** Hour classes: < 2 · 2–4 · 4–6 · 6–8 · 8–10 · ≥ 10 */
export const SUN_CUTS = [2, 4, 6, 8, 10];

export function sun(c: Ctx): string {
  const { s, lang, R, v } = c, col = s.color, t = T[lang] as any;
  const md: SunDate = SUN_DATES.includes(c.p.date as SunDate) ? (c.p.date as SunDate) : "12-21";
  const inb = framed(c, true);
  const g = sunHours(c.site, md, c.f);
  const CLS = (k: number) => col.sun_band?.[k] ?? col.tier[Math.min(4, k)];
  const [open, close] = page(c, "sun");
  const o = [open];
  // ground cells: runs of the same class along each row → one path per class
  const runs: string[][] = SUN_CUTS.map(() => [] as string[]).concat([[]]);
  const cnt = new Array(SUN_CUTS.length + 1).fill(0);
  const hs: number[] = [];
  const cw = g.cell * v.k;
  const hOf = (q: number) => Math.round(g.hours[q] * 60) / 60; // whole minutes (steps are 10 min; float32 sums drift)
  for (let j = 0; j < g.n; j++) {
    const y = v.oy - (g.x0 + (j + 1) * g.cell) * v.k;
    for (let i = 0; i < g.n; ) {
      const q = j * g.n + i;
      if (!g.ground[q]) { i++; continue; }
      const k = classOf(hOf(q), SUN_CUTS);
      let e = i;
      while (e < g.n && g.ground[j * g.n + e] && classOf(hOf(j * g.n + e), SUN_CUTS) === k) { hs.push(hOf(j * g.n + e)); e++; }
      cnt[k] += e - i;
      runs[k].push(`M${n(v.ox + (g.x0 + i * g.cell) * v.k)},${n(y)}h${n((e - i) * cw)}v${n(cw)}h${n(-(e - i) * cw)}z`);
      i = e;
    }
  }
  runs.forEach((r, k) => r.length && o.push(tag("g", { id: `sun${k}`, fill: CLS(k), "data-n": cnt[k] }, tag("path", { d: r.join(""), "shape-rendering": "crispEdges" }))));
  // buildings on top: the shadow casters (all of the site, buffer too, so edges read right)
  o.push(tag("g", { id: "sun-bld", fill: col.sun_bld ?? col.context, "fill-rule": "evenodd", "data-n": c.site.buildings.length },
    tag("path", { d: c.site.buildings.map((b: any) => pathD(b.footprint, v)).join("") })));
  o.push(close);
  o.push(frameAndHeader(c, t["sun.kicker"], t["sun.title"].replace("{d}", t.sun_date[SUN_DATES.indexOf(md)])));
  const tot = hs.length;
  const low = cnt[0];
  o.push(answer(c, tot ? [{ v: `${dec(median(hs), 1, lang)}${t.ans.hours}`, k: t.ans.sun_med, color: CLS(4) }, { v: pct(low, tot, lang), k: t.ans.sun_low }]
    : [{ v: "—", k: t.ans.sun_none }]));
  const items: any[] = cnt.map((m, k) => m ? { id: `sun${k}`, fill: CLS(k), label: t.sun_band[k], sub: pct(m, tot, lang), n: m } : null).filter(Boolean);
  const noH = inb.filter((b: any) => !(b.height_m > 0)).length;
  const dayH = dec(g.day_h, 1, lang);
  o.push(legend(c, t["sun.legend"], items, [
    t["sun.note"].replace("{b}", int(c.site.frame.buffer_m ?? 0, lang)).replace("{h}", dayH),
    t["sun.note2"].replace("{h}", dayH).replace("{n}", int(noH, lang)), // the day length sits on this line in English
    ...fillNote(c, inb),
  ]));
  o.push(footer(c, heightConfidence(c, t.confidence, t.with_height)));
  o.push("</svg>");
  return o.join("\n") + "\n";
}
