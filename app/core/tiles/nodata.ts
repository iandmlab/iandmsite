// The 4 tiles with no open data in Vietnam (and no source in the app elsewhere): Zoning, Special districts, Cadastral, Plot size.
// They exist in the library so the User sees why and what to do instead — faint buildings to locate the site + a note card.
import { T } from "../i18n.ts";
import { footer, frameAndHeader, page, text, type Ctx } from "../chrome.ts";
import { contextBuildings, framed, legend } from "../parts.ts";
import { int, tag } from "../svg.ts";

export const NODATA = ["zoning", "special", "cadastral", "plot"] as const;
type Id = (typeof NODATA)[number];

function nodata(c: Ctx, id: Id): string {
  const { s, lang, v } = c, col = s.color, t = T[lang] as any;
  const inb = framed(c);
  // the reasons were researched for Vietnam only: elsewhere the sheet says so instead of repeating them
  const head = c.site.place ? t.nodata_abroad : t.nodata, why: string[] = c.site.place ? t.nodata_abroad_why : t[`${id}.why`];
  const [open, close] = page(c, id);
  const o = [open, contextBuildings(c, inb), close, frameAndHeader(c, t[`${id}.kicker`], t[`${id}.title`])];
  // card in the middle of the frame
  const cw = 520, ch = 250, x = v.ox - cw / 2, y = v.oy - ch / 2;
  const lines = [
    text(c, x + 28, y + 42, head, { size: 13, weight: 600 }),
    text(c, x + 28, y + 82, t.nodata_why, { size: 11, muted: true }),
    ...why.map((l, i: number) => text(c, x + 28, y + 102 + i * 19, l, { size: 14 })),
    text(c, x + 28, y + 162, t.nodata_alt, { size: 11, muted: true }),
    ...t[`${id}.alt`].map((l: string, i: number) => text(c, x + 28, y + 182 + i * 19, l, { size: 14 })),
  ];
  o.push(tag("g", { id: "nodata", "data-status": "no-open-data" },
    tag("rect", { x, y, width: cw, height: ch, fill: col.bg, stroke: col.accent, "stroke-width": 1.4 }) +
    tag("rect", { x, y, width: 6, height: ch, fill: col.accent }) + lines.join("")));
  o.push(legend(c, head, [{ id: "context", fill: col.context, label: t.bld, sub: int(inb.length, lang), n: inb.length }]));
  o.push(footer(c, t["nodata.conf"]));
  o.push("</svg>");
  return o.join("\n") + "\n";
}

export const zoning = (c: Ctx) => nodata(c, "zoning");
export const special = (c: Ctx) => nodata(c, "special");
export const cadastral = (c: Ctx) => nodata(c, "cadastral");
export const plot = (c: Ctx) => nodata(c, "plot");
