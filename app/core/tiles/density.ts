// Tile "Density" — floor area ratio (FAR = floor area / block area) of every city block (M7 blocks + density),
// FAR written on the blocks big enough; building outlines on top. Blocks cut by the frame count their part inside it.
// Answer: FAR of the whole frame (gross: all floor area / frame area) + site coverage (footprints / frame area).
import { T } from "../i18n.ts";
import { answer, footer, frameAndHeader, page, type Ctx } from "../chrome.ts";
import { fillNote, framed, heightConfidence, legend, unionAreaInDisc } from "../parts.ts";
import { int, pathD, pct, tag, touchesDisc } from "../svg.ts";
import { blocks, BLOCK_MAX_LEVEL } from "../m7/blocks.ts";
import { blockUse, markIslands } from "../m7/density.ts";
import { blockGeom, blockLabels, classOf, outlines } from "./block.ts";
import { dec } from "./walking.ts";
import { frameArea, frameDist, inside, insideK, touchesFrame } from "../frame.ts";

/** FAR classes: < 1 · 1–2 · 2–4 · 4–8 · ≥ 8 */
export const FAR_CUTS = [1, 2, 4, 8];

export function density(c: Ctx): string {
  const { s, lang, R, v } = c, col = s.color, t = T[lang] as any;
  c.site.roads.filter((f: any) => (f.level ?? 5) <= BLOCK_MAX_LEVEL && touchesFrame(f.geometry, c.f)).forEach((f: any) => c.used.add(f.source));
  const inb = framed(c, true);
  const all = blockUse(markIslands(blocks(c.site.roads, c.f), c.site.buildings), c.site.buildings);
  const use = all.filter((u) => !u.block.island), isl = all.filter((u) => u.block.island);
  const CLS = (k: number) => col.far_band?.[k] ?? col.tier[k];
  const [open, close] = page(c, "density");
  const o = [open];
  const groups = FAR_CUTS.map(() => [] as typeof use).concat([[]]);
  use.forEach((u) => groups[classOf(u.floor / u.block.area, FAR_CUTS)].push(u));
  const gap = { stroke: col.bg, "stroke-width": 2.2, "stroke-linejoin": "round" };
  if (isl.length) o.push(tag("g", { id: "far-island", fill: col.block_island ?? col.bg, ...gap, "fill-rule": "evenodd", "data-n": isl.length },
    isl.map((u) => tag("path", { d: pathD(blockGeom(u.block), v), "data-id": u.block.id })).join("")));
  groups.forEach((list, k) => list.length && o.push(tag("g", { id: `far${k}`, fill: CLS(k), ...gap, "fill-rule": "evenodd", "data-n": list.length },
    list.map((u) => tag("path", { d: pathD(blockGeom(u.block), v), "data-id": u.block.id, "data-far": dec(u.floor / u.block.area, 2, "en") })).join(""))));
  o.push(outlines(c, inb));
  o.push(blockLabels(c, "far-labels", use.filter((u) => u.n > 0).map((u) => ({ b: u.block, s: dec(u.floor / u.block.area, 1, lang) }))));
  o.push(close);
  o.push(frameAndHeader(c, t["density.kicker"], t["density.title"]));
  const disc = frameArea(c.f);
  const floor = use.reduce((a, u) => a + u.floor, 0), noH = use.reduce((a, u) => a + u.no_h, 0);
  // coverage = the Buildings tile's number (union of footprints inside the frame), so two tiles never disagree
  const built = unionAreaInDisc(inb.map((b: any) => b.footprint), c.f);
  o.push(answer(c, [{ v: dec(floor / disc, 2, lang), k: t.ans.far_gross, color: CLS(3) }, { v: pct(built, disc, lang), k: t.ans.cover_gross }]));
  const items: any[] = groups.map((list, k) => list.length ? { id: `far${k}`, fill: CLS(k), label: t.far_band[k],
    sub: `${int(list.length, lang)} ${t.far_blocks}`, n: list.length } : null).filter(Boolean);
  o.push(legend(c, t["density.legend"], items, [t["density.note"].replace("{n}", int(noH, lang)), t["density.note2"].replace("{f}", int(floor, lang)), ...fillNote(c, inb)]));
  o.push(footer(c, heightConfidence(c, t.confidence, t.with_height)));
  o.push("</svg>");
  return o.join("\n") + "\n";
}
