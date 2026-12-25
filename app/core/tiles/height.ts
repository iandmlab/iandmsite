// Tile "Height" — buildings in the frame filled by 5 floor tiers, dot screen on buildings with a height,
// confidence C hatched in the accent colour, "no height" in its own colour. Legend lists only what is drawn.
import { T } from "../i18n.ts";
import { answer, baseShown, footer, frameAndHeader, MAP_BOTTOM, page, text, type Ctx } from "../chrome.ts";
import { int, pathD, pct, tag } from "../svg.ts";

export function height(c: Ctx): string {
  const { site, s, v, lang } = c, col = s.color, t = T[lang];
  const inb = site.buildings.filter((b: any) => b.in_frame);
  inb.forEach((b: any) => {
    c.used.add(b.footprint_source);
    if (b.height_source) c.used.add(b.height_source);
  });
  const [open, close] = page(c, "height");
  const o = [open];

  // one group per tier (low → tall, so tall roofs sit on top); id order inside a group
  const byId = (a: any, b: any) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const groups = [0, 1, 2, 3, 4, 5].map((k) => inb.filter((b: any) => (b.tier ?? 0) === k).sort(byId));
  const bpath = (b: any) => tag("path", { d: pathD(b.footprint, v), "data-id": b.id });
  groups.forEach((list, k) => {
    if (!list.length) return;
    o.push(tag("g", { fill: k ? col.tier[k - 1] : col.no_data, "fill-rule": "evenodd" },
      tag("g", { id: `tier${k}`, "data-tier": k ? String(k) : "none", "data-n": list.length }, list.map(bpath).join(""))));
  });
  // dot screen over buildings with a height (same paths, re-used, no second copy of the geometry)
  if (s.dots) for (let k = 1; k <= 5; k++) if (groups[k].length) o.push(tag("use", { href: `#tier${k}`, fill: "url(#dots)" }));
  // confidence C: accent hatch over the tier fill
  const confC = c.p.hatch_c === false ? [] : inb.filter((b: any) => b.confidence === "C").sort(byId);
  if (confC.length) o.push(tag("g", { id: "conf-C", fill: "url(#hatch)", "fill-rule": "evenodd", "data-n": confC.length }, confC.map(bpath).join("")));
  // floor labels on the tallest buildings (tier ≥ labels.min_tier), centred on the footprint, halo in the page colour
  if (s.labels) {
    const L = s.labels, lab = inb.filter((b: any) => (b.tier ?? 0) >= L.min_tier && b.confidence !== "C").sort((a: any, b: any) => b.height_m - a.height_m || byId(a, b));
    o.push(tag("g", { id: "floor-labels", "font-family": s.font.sans, "font-size": L.size, "font-weight": 600, "text-anchor": "middle", fill: col.text, stroke: col.bg, "stroke-width": 3, "paint-order": "stroke", "data-n": lab.length },
      lab.map((b: any) => {
        const [cx, cy] = centroid(b.footprint.type === "Polygon" ? b.footprint.coordinates[0] : b.footprint.coordinates[0][0]);
        return tag("text", { x: v.ox + cx * v.k, y: v.oy - cy * v.k + L.size * 0.35 }, L.floor_m ? `${Math.round(b.height_m / L.floor_m)}${t.fl}` : `${Math.round(b.height_m)} m`);
      }).join("")));
  }
  o.push(close);
  o.push(frameAndHeader(c, t["height.kicker"], t["height.title"]));
  // answer: tallest building with a trusted number (A/B) + share of low buildings (< 14 m, tiers 1–2) among those with a height
  const trusted = inb.filter((b: any) => b.height_m != null && b.confidence !== "C");
  const tallest = trusted.reduce((a: number, b: any) => Math.max(a, b.height_m), 0);
  const withH = groups.slice(1).reduce((a, l) => a + l.length, 0);
  o.push(answer(c, [
    ...(trusted.length ? [{ v: `${Math.round(tallest)} m`, k: t.ans.tallest, color: col.tier[4] }] : []),
    { v: pct(groups[1].length + groups[2].length, withH, lang), k: t.ans.low_share },
  ]));

  // legend: tiers present (with counts), then no-height, C hatch, green, water — only if on the tile
  const lx = 330, ly = MAP_BOTTOM + 34, cw = 120;
  const leg = [text(c, lx, ly, t["height.legend"], { size: 11, muted: true })];
  let i = 0;
  for (let k = 1; k <= 5; k++) {
    const nk = groups[k].length;
    if (!nk) continue;
    const x = lx + i++ * cw;
    leg.push(tag("g", { "data-legend": `tier${k}`, "data-n": nk },
      tag("rect", { x, y: ly + 10, width: cw - 8, height: 14, fill: col.tier[k - 1] }) +
      (s.dots ? tag("rect", { x, y: ly + 10, width: cw - 8, height: 14, fill: "url(#dots)" }) : "") +
      text(c, x, ly + 40, t.tiers[k - 1], { size: 12 }) +
      text(c, x, ly + 56, `${t.tierM[k - 1]} · ${int(nk, lang)}`, { mono: true, size: 10.5, muted: true })));
  }
  const extra: [string, string, string, number | null][] = [];
  if (groups[0].length) extra.push(["none", col.no_data, t.no_height, groups[0].length]);
  if (confC.length) extra.push(["conf-C", "url(#hatch)", t.conf_c, confC.length]);
  const base = baseShown(c);
  if (base.green) extra.push(["green", col.green, t.green, null]);
  if (base.water) extra.push(["water", col.water, t.water, null]);
  let x = lx;
  const y2 = ly + 74;
  for (const [id, fill, label, cnt] of extra) {
    const str = cnt == null ? label : `${label} · ${int(cnt, lang)}`;
    leg.push(tag("g", { "data-legend": id, "data-n": cnt },
      (id === "conf-C" ? tag("rect", { x, y: y2, width: 14, height: 10, fill: col.tier[1] }) : "") +
      tag("rect", { x, y: y2, width: 14, height: 10, fill }) + text(c, x + 20, y2 + 10, str, { size: 11, muted: true })));
    x += 28 + str.length * 6.1;
  }
  o.push(tag("g", { id: "legend" }, leg.join("")));

  // footer: overall height confidence = share of A/B/C among buildings in the frame + how many have a number.
  // With a proposal the sheet draws another set of buildings (hidden ones gone, masses in), so count what is drawn:
  // site.summary still describes the existing site.
  const sm = site.proposal ? {
    buildings_in_frame: inb.length,
    buildings_with_height: inb.filter((b: any) => b.height_m != null).length,
    by_confidence: Object.fromEntries(["A", "B", "C", "D"].map((k) => [k, inb.filter((b: any) => b.confidence === k).length])),
  } : site.summary, tot = sm.buildings_in_frame;
  const lv = (["A", "B", "C", "D"] as const).filter((k) => sm.by_confidence[k] > 0);
  const conf = `${t.confidence}: ` + lv.map((k) => `${k} ${int(sm.by_confidence[k], lang)} (${pct(sm.by_confidence[k], tot, lang)})`).join(" · ") +
    ` · ${int(sm.buildings_with_height, lang)}/${int(tot, lang)} ${t.with_height}` +
    (site.proposal ? ` · U ${int(site.proposal.stats.masses.length, lang)} ${lang === "vi" ? "khối đề xuất" : "proposed masses"}` : "");
  o.push(footer(c, conf));
  o.push("</svg>");
  return o.join("\n") + "\n";
}


/** Area centroid of a closed ring (local metres). */
function centroid(r: [number, number][]): [number, number] {
  let A = 0, x = 0, y = 0;
  for (let i = 0; i < r.length - 1; i++) {
    const f = r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
    A += f; x += (r[i][0] + r[i + 1][0]) * f; y += (r[i][1] + r[i + 1][1]) * f;
  }
  return A ? [x / (3 * A), y / (3 * A)] : r[0];
}
