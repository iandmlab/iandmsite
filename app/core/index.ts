// I&M Site — Shared core. One entry for the app, the MCP Worker and exports:
//   renderTile(site, { tile, style, lang, params }) → SVG string
// Same arguments → byte-identical SVG (check C3). No fs, no network, no DOM, no clock, no randomness.
import { validate } from "../../schema/index.ts";
import { context, type Params, type Style } from "./chrome.ts";
import type { Lang } from "./i18n.ts";
import { height } from "./tiles/height.ts";
import { buildings } from "./tiles/buildings.ts";
import { highrise, lowrise } from "./tiles/rise.ts";
import { green } from "./tiles/green.ts";
import { roads } from "./tiles/roads.ts";
import { confidence } from "./tiles/confidence.ts";
import { wind } from "./tiles/wind.ts";
import { cadastral, plot, special, zoning } from "./tiles/nodata.ts";
import { use } from "./tiles/use.ts";
import { facilities } from "./tiles/facilities.ts";
import { trees } from "./tiles/trees.ts";
import { terrain } from "./tiles/terrain.ts";
import { density } from "./tiles/density.ts";
import { block } from "./tiles/block.ts";
import { walking } from "./tiles/walking.ts";
import { sun } from "./tiles/sun.ts";
import { overview } from "./tiles/overview.ts";
import { shadow } from "./tiles/shadow.ts";
import { applyProposal } from "./proposal.ts";
import { sheetName } from "./names.ts";
import { proposalMarks } from "./marks.ts";
import paper from "./styles/paper.json" with { type: "json" };
import dark from "./styles/dark.json" with { type: "json" };

export const STYLES: Record<string, Style> = { paper, dark } as any;
export const TILES = { buildings, height, highrise, lowrise, green, roads, wind, confidence, use, facilities, trees, terrain, density, block, walking, sun, overview, shadow, zoning, special, cadastral, plot } as const;
export type TileId = keyof typeof TILES;

/** Library catalogue: status "data" = drawn from open data · "no_open_data" = present with the reason.
 *  `params` lists what the User may change; defaults live in the tile. */
const N = (id: string): Record<Lang, string> => ({ vi: sheetName(id, "vi"), en: sheetName(id, "en") });
export const TILE_INFO: Record<TileId, { name: Record<Lang, string>; status: "data" | "conditional" | "no_open_data"; params?: string[] }> = {
  buildings: { name: N("buildings"), status: "data", params: ["base"] },
  height: { name: N("height"), status: "data", params: ["hatch_c", "base"] },
  highrise: { name: N("highrise"), status: "data", params: ["threshold_m", "labels", "units", "hatch_c", "base"] },
  lowrise: { name: N("lowrise"), status: "data", params: ["threshold_m", "hatch_c", "base"] },
  green: { name: N("green"), status: "data", params: ["context"] },
  roads: { name: N("roads"), status: "data", params: ["context"] },
  wind: { name: N("wind"), status: "data", params: ["season", "context"] },
  confidence: { name: N("confidence"), status: "data", params: ["base"] },
  use: { name: N("use"), status: "data", params: ["base"] },
  facilities: { name: N("facilities"), status: "data", params: ["context", "base"] },
  trees: { name: N("trees"), status: "data", params: ["context", "base"] },
  terrain: { name: N("terrain"), status: "conditional", params: ["context"] },
  density: { name: N("density"), status: "data", params: ["context"] },
  block: { name: N("block"), status: "data", params: ["context"] },
  walking: { name: N("walking"), status: "data", params: ["context"] },
  sun: { name: N("sun"), status: "data", params: ["date"] },
  overview: { name: N("overview"), status: "data", params: ["date"] },
  shadow: { name: N("shadow"), status: "data", params: ["date", "hour", "compare"] },
  zoning: { name: N("zoning"), status: "no_open_data" },
  special: { name: N("special"), status: "no_open_data" },
  cadastral: { name: N("cadastral"), status: "no_open_data" },
  plot: { name: N("plot"), status: "no_open_data" },
};
/** proposal (B6): a Proposal document → the tile is drawn on the site with the proposal merged (masses = buildings of
 *  confidence U, existing buildings inside the boundary hidden) and carries the proposal marks. */
export type RenderOptions = { tile: TileId; style?: "paper" | "dark"; lang?: Lang; params?: Params; validate?: boolean; proposal?: unknown };

export class SiteInvalidError extends Error {
  issues: unknown[];
  constructor(issues: unknown[]) {
    super(`site context model is invalid (${issues.length} issue(s)): ${JSON.stringify(issues.slice(0, 3))}`);
    this.issues = issues;
  }
}

export function renderTile(site: unknown, opts: RenderOptions): string {
  if (opts.validate !== false) {
    const issues = validate(site, "site-context");
    if (issues.length) throw new SiteInvalidError(issues);
    if (opts.proposal) {
      const pi = validate(opts.proposal, "proposal");
      if (pi.length) throw new SiteInvalidError(pi);
    }
  }
  const draw = TILES[opts.tile];
  if (!draw) throw new Error(`unknown tile '${opts.tile}' (have: ${Object.keys(TILES).join(", ")})`);
  const style = STYLES[opts.style ?? "paper"];
  if (!style) throw new Error(`unknown style '${opts.style}'`);
  // a style may give a tile its own colours (style.tiles[tile] merged over style.color); absent → shared tokens, output unchanged
  const own = (style as any).tiles?.[opts.tile];
  const s = own ? { ...style, color: { ...style.color, ...own } } : style;
  if (!opts.proposal) return draw(context(site, s, opts.lang ?? "vi", opts.params ?? {}));
  const c = context(applyProposal(site, opts.proposal), s, opts.lang ?? "vi", opts.params ?? {});
  const svg = draw(c), end = svg.lastIndexOf("</svg>");
  return svg.slice(0, end) + proposalMarks(c) + "\n" + svg.slice(end);
}
export type { Params } from "./chrome.ts";
export { export3dm, type Export3dmOptions } from "./export3dm.ts";
export { windSeason } from "./tiles/wind.ts";
export { applyProposal, proposalStats, hiddenIds, massRing, sunAt, shadowDiff, sunAround } from "./proposal.ts";
export { SHEET_GROUPS, SHEETS, NODATA_NAMES, sheetName, sheetKicker, type Bi, type SheetGroup, type SheetRow } from "./names.ts";
