// Tile "Shadows" (B6, Q30) — building shadows at one clock time: prism shadows on the ground and on lower roofs.
// Existing site: shadows grey. Proposal mode: masses in the accent colour, their new shadows hatched in the accent colour,
// existing shadows grey. compare = only what differs: shadow added (accent) / removed (green), with m² on the ground.
// Answer: share of the ground in shadow (or the m² added / removed when comparing). Default 21/12 15:00 (B6 question 6).
import { T } from "../i18n.ts";
import { answer, footer, frameAndHeader, page, type Ctx } from "../chrome.ts";
import { fillNote, framed, heightConfidence, legend } from "../parts.ts";
import { int, n, pathD, pct, tag } from "../svg.ts";
import { SUN_DATES, type SunDate } from "../m7/sun.ts";
import { prismsOf, roofShadows, shadowDiff, shadowPolys, sunAt, utcLabel, type Prism } from "../proposal.ts";
import { dec } from "./walking.ts";

type Pt = [number, number];
export const SHADOW_HOURS = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];

export function shadow(c: Ctx): string {
  const { s, lang, R, v } = c, col = s.color, t = T[lang] as any, sh = t.sh;
  const md: SunDate = SUN_DATES.includes(c.p.date as SunDate) ? (c.p.date as SunDate) : "12-21";
  const hour = SHADOW_HOURS.includes(c.p.hour as number) ? (c.p.hour as number) : 15;
  const P = c.site.proposal, cmp = !!(c.p.compare && P);
  const inb = framed(c, true);
  const sun = sunAt(c.site, md, hour * 60), vec = sun.vec, up = sun.alt > 0;
  const X = (p: Pt) => n(v.ox + p[0] * v.k), Y = (p: Pt) => n(v.oy - p[1] * v.k);
  const d = (rs: Pt[][]) => rs.map((r) => "M" + r.map((p) => `${X(p)},${Y(p)}`).join("L") + "Z").join("");
  const near = (p: Prism) => p.rings.some((r) => r.some(([x, y]) => c.f.shape === "square" ? Math.max(Math.abs(x), Math.abs(y)) < R + 80 : x * x + y * y < (R + 80) * (R + 80))); // frame + room for long shadows in
  const all = prismsOf(c.site).filter(near);
  const SH = col.shadow ?? col.text_muted, LOST = col.shadow_lost ?? "#3f9152", ADD = col.accent;
  const [open, close] = page(c, "shadow");
  const o = [open.replace("</defs>",
    tag("pattern", { id: "hatch-new", width: 5, height: 5, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" },
      tag("rect", { width: 5, height: 5, fill: ADD, "fill-opacity": 0.14 }) + tag("line", { x1: 0, y1: 0, x2: 0, y2: 5, stroke: ADD, "stroke-width": 1.6 })) + "</defs>")];
  const items: any[] = [];
  let ans: { v: string; k: string; color?: string }[] = [{ v: "—", k: sh.night }];
  const kept = c.site.buildings.filter((b: any) => !b.proposal);
  const bpaths = (list: any[]) => list.map((b: any) => pathD(b.footprint, v)).join("");
  if (up && !cmp) {
    const old = all.filter((p) => !p.mass), mass = all.filter((p) => p.mass);
    o.push(tag("path", { id: "shadow-old", d: d(old.flatMap((p) => shadowPolys(p.rings, p.h, vec))), fill: SH, "fill-opacity": 0.38, "data-n": old.length }));
    if (mass.length) o.push(tag("path", { id: "shadow-new", d: d(mass.flatMap((p) => shadowPolys(p.rings, p.h, vec))), fill: "url(#hatch-new)", "data-n": mass.length }));
    o.push(tag("path", { id: "shadow-bld", d: bpaths(kept), fill: col.context, stroke: col.rule, "stroke-width": 0.4, "fill-rule": "evenodd" }));
    // shadows on lower roofs, clipped to each roof
    const rf = roofShadows(all, all, vec);
    const defs: string[] = [], gOld: string[] = [], gNew: string[] = [];
    rf.forEach((r, i) => {
      const id = `rf${i}`;
      defs.push(tag("clipPath", { id }, tag("path", { d: d(r.recv.rings) })));
      (r.mass ? gNew : gOld).push(tag("path", { d: d(r.polys), "clip-path": `url(#${id})`, "data-roof": r.recv.id }));
    });
    if (defs.length) o.push(`<defs>${defs.join("")}</defs>`);
    if (mass.length) o.push(tag("g", { id: "mass", fill: ADD }, mass.map((p) => tag("path", { d: d(p.rings), "data-id": p.id })).join("")));
    if (gOld.length) o.push(tag("g", { id: "roof-old", fill: SH, "fill-opacity": 0.38, "data-n": gOld.length }, gOld.join("")));
    if (gNew.length) o.push(tag("g", { id: "roof-new", fill: "url(#hatch-new)", "data-n": gNew.length }, gNew.join("")));
    const st = shadowDiff({ ...c.site, buildings: [] }, c.site, vec);
    ans = [{ v: pct(st.shade_m2, st.ground_m2, lang), k: sh.ans_share, color: SH }];
    items.push({ id: "shadow-old", fill: SH, label: sh.old });
    if (mass.length) items.push({ id: "shadow-new", fill: "url(#hatch-new)", label: sh.new }, { id: "mass", fill: ADD, label: sh.mass });
  } else if (up && cmp) {
    const before = c.site.__base;
    const oldD = d(prismsOf(before).filter(near).flatMap((p) => shadowPolys(p.rings, p.h, vec)));
    const newD = d(all.flatMap((p) => shadowPolys(p.rings, p.h, vec)));
    o.push(`<defs><mask id="not-old" maskUnits="userSpaceOnUse" x="0" y="0" width="1000" height="1250"><rect width="1000" height="1250" fill="#fff"/><path d="${oldD}" fill="#000"/></mask>` +
      `<mask id="not-new" maskUnits="userSpaceOnUse" x="0" y="0" width="1000" height="1250"><rect width="1000" height="1250" fill="#fff"/><path d="${newD}" fill="#000"/></mask></defs>`);
    o.push(tag("path", { id: "shadow-added", d: newD, fill: ADD, "fill-opacity": 0.85, mask: "url(#not-old)" }));
    o.push(tag("path", { id: "shadow-lost", d: oldD, fill: LOST, "fill-opacity": 0.8, mask: "url(#not-new)" }));
    o.push(tag("path", { id: "shadow-bld", d: bpaths(kept), fill: col.context, "fill-rule": "evenodd" }));
    const hid = P.hidden_buildings ?? [];
    if (hid.length) o.push(tag("path", { id: "hidden", d: bpaths(hid), fill: "none", stroke: col.text_muted, "stroke-width": 0.8, "stroke-dasharray": "2 2" }));
    const df = shadowDiff(before, c.site, vec);
    ans = [{ v: `+${int(Math.round(df.added_m2), lang)}`, k: sh.ans_added, color: ADD }, { v: `−${int(Math.round(df.lost_m2), lang)}`, k: sh.ans_lost, color: LOST }];
    items.push({ id: "shadow-added", fill: ADD, label: sh.added, sub: sh.m2.replace("{v}", int(Math.round(df.added_m2), lang)) },
      { id: "shadow-lost", fill: LOST, label: sh.lost, sub: sh.m2.replace("{v}", int(Math.round(df.lost_m2), lang)) });
  } else {
    o.push(tag("path", { id: "shadow-bld", d: bpaths(kept), fill: col.context, "fill-rule": "evenodd" }));
  }
  o.push(close);
  const tt = `${String(hour).padStart(2, "0")}:00`, dd = t.sun_date[SUN_DATES.indexOf(md)].split(" ").slice(0, lang === "vi" ? 1 : 2).join(" ");
  o.push(frameAndHeader(c, t["shadow.kicker"], t[cmp ? "shadow.title_cmp" : "shadow.title"].replace("{d}", dd).replace("{t}", tt)));
  o.push(answer(c, ans));
  o.push(legend(c, t["shadow.legend"].replace("{t}", tt).replace("{a}", dec(Math.max(0, sun.alt), 0, lang)).replace("{z}", dec(sun.az, 0, lang)), items,
    [sh.note.replace("{b}", int(c.site.frame.buffer_m ?? 0, lang)), ...(c.site.place ? [sh.note_clock.replace("{z}", utcLabel(c.site))] : []), ...(cmp ? [sh.note_cmp] : []), ...fillNote(c, inb)]));
  o.push(footer(c, heightConfidence(c, t.confidence, t.with_height)));
  o.push("</svg>");
  return o.join("\n") + "\n";
}
