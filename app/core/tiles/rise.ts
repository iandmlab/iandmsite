// Tiles "High-rise" and "Low-rise" — one threshold (metres, set by the User; default on the tier edges),
// the selected buildings in the tile colour, the rest light, no-height in its own colour. Confidence C among the selected
// is hatched (switch hatch_c). Answer block: how many, and the zone holding most of their footprint (arc on the frame).
// High-rise labels the tallest buildings (at most 12, spread apart, never a level-C building): the height in metres or
// floors (units), or a number 1…n on the map with the values in the legend (labels: "numbered").
import { T } from "../i18n.ts";
import { answer, FLOOR_M, footer, frameAndHeader, page, zoneMark, type Ctx } from "../chrome.ts";
import { bgroup, bpath, centroid, fillNote, framed, heightConfidence, isFilled, legend, mainZone, polyArea, spread } from "../parts.ts";
import { int, n, pct, tag } from "../svg.ts";

export const RISE_DEFAULT = { highrise: 28, lowrise: 14 } as const; // ≥ 28 m ≈ 9+ floors · < 14 m ≈ 1–4 floors
const MAX_LABELS = 12, LABEL_GAP = 40;

function rise(c: Ctx, id: "highrise" | "lowrise"): string {
  const { s, lang } = c, col = s.color, t = T[lang] as any;
  const th = c.p.threshold_m ?? RISE_DEFAULT[id];
  const inb = framed(c, true);
  const hasH = inb.filter((b: any) => b.height_m != null);
  const sel = hasH.filter((b: any) => (id === "highrise" ? b.height_m >= th : b.height_m < th));
  const selIds = new Set(sel.map((b: any) => b.id));
  const other = hasH.filter((b: any) => !selIds.has(b.id));
  const none = inb.filter((b: any) => b.height_m == null);
  const selC = c.p.hatch_c === false ? [] : sel.filter((b: any) => b.confidence === "C");

  const [open, close] = page(c, id);
  const SEL = col.sel ?? col.text, OTHER = col.other ?? col.tier[0]; // per-tile palette (style.tiles[id]) or the shared tokens
  const o = [open, bgroup(c, "other", OTHER, other), bgroup(c, "none", col.no_data, none), bgroup(c, "sel", SEL, sel, { "data-threshold": th })];
  if (selC.length) o.push(tag("g", { id: "conf-C", fill: "url(#hatch)", "fill-rule": "evenodd", "data-n": selC.length }, selC.map((b: any) => bpath(c, b)).join("")));

  // labels: tallest first, level C never gets a number
  const fmt = (h: number) => (c.p.units === "floors" ? `${Math.round(h / FLOOR_M)}${t.ans.floors}` : `${n(h, 0)} m`);
  const numbered = c.p.labels === "numbered";
  const lab = id === "highrise"
    ? spread(c, [...sel].filter((b: any) => b.confidence !== "C").sort((a: any, b: any) => b.height_m - a.height_m || (a.id < b.id ? -1 : 1)),
      (b: any) => centroid(b.footprint), MAX_LABELS, numbered ? 26 : LABEL_GAP)
    : [];
  if (lab.length) {
    const L = 12;
    o.push(tag("g", { id: "height-labels", "font-family": s.font.sans, "font-size": L, "font-weight": 600, "text-anchor": "middle", fill: col.text, stroke: col.bg, "stroke-width": 3.2, "paint-order": "stroke", "data-n": lab.length, "data-mode": numbered ? "numbered" : "value" },
      lab.map((p, i) => numbered
        ? tag("g", { "data-id": p.it.id }, tag("circle", { cx: p.x, cy: p.y, r: 9, fill: col.bg, stroke: col.text, "stroke-width": 1 }) +
            tag("text", { x: p.x, y: p.y + L * 0.36, stroke: "none", "font-size": 11 }, String(i + 1)))
        : tag("text", { x: p.x, y: p.y + L * 0.35, "data-id": p.it.id }, fmt(p.it.height_m))).join("")));
  }
  // where most of the selected footprint sits → arc on the frame ring
  const mz = mainZone(c, sel.map((b: any) => b.footprint), polyArea);
  o.push(close);
  if (mz) o.push(zoneMark(c, mz.zone, SEL)); // outside the clip: the full arc width sits on the frame ring
  o.push(frameAndHeader(c, t[`${id}.kicker`], t[`${id}.title`]));
  const A = t.ans, P = (str: string, k: string, v: string) => str.replace(`{${k}}`, v);
  o.push(answer(c, [
    id === "highrise"
      ? { v: int(sel.length, lang), k: P(A.n_high, "t", n(th, 1)), color: SEL }
      : { v: pct(sel.length, hasH.length, lang), k: P(A.n_low, "t", n(th, 1)), color: SEL },
    ...(mz ? [mz.zone < 0 ? { v: A.spread, k: A.spread_k } : { v: t.zone[mz.zone], k: P(id === "highrise" ? A.where_high : A.where_low, "p", pct(mz.share, 1, lang)) }] : []),
  ]));

  // floors on the same convention as the tier names (28 m starts "9–16", 14 m ends "3–4")
  const fl = id === "highrise" ? Math.ceil(th / FLOOR_M - 1e-9) : Math.ceil(th / FLOOR_M - 1e-9) - 1;
  const selLabel = id === "highrise" ? `≥ ${n(th, 1)} m` : `< ${n(th, 1)} m`;
  const selSub = id === "highrise" ? (lang === "vi" ? `≥ ${fl} tầng` : `≥ ${fl} fl`) : (lang === "vi" ? `≤ ${fl} tầng` : `≤ ${fl} fl`);
  const items: any[] = [{ id: "sel", fill: SEL, label: selLabel, sub: `${selSub} · ${int(sel.length, lang)}`, n: sel.length }];
  if (other.length) items.push({ id: "other", fill: OTHER, label: t.rise_other, sub: int(other.length, lang), n: other.length });
  if (none.length) items.push({ id: "none", fill: col.no_data, label: t.no_height, sub: int(none.length, lang), n: none.length });
  if (selC.length) items.push({ id: "conf-C", fill: "url(#hatch)", under: SEL, label: inb.some(isFilled) ? t.fill.legend_c : t.conf_c, sub: int(selC.length, lang), n: selC.length });
  const notes = [t["rise.note"]];
  if (numbered && lab.length) {
    const list = lab.map((p, i) => `${i + 1} · ${fmt(p.it.height_m)}`);
    notes.unshift(list.slice(0, 6).join("   "), ...(list.length > 6 ? [list.slice(6).join("   ")] : []));
  }
  if (notes.length < 3) notes.push(...fillNote(c, inb)); // three lines fit above the footer (which also counts them)
  o.push(legend(c, t[`${id}.legend`], items, notes));
  o.push(footer(c, heightConfidence(c, t.confidence, t.with_height)));
  o.push("</svg>");
  return o.join("\n") + "\n";
}

export const highrise = (c: Ctx) => rise(c, "highrise");
export const lowrise = (c: Ctx) => rise(c, "lowrise");
