// Background map of the site picker: the third-party style (OpenFreeMap "bright", data © OpenStreetMap contributors) with the
// labels and lines about territory taken out. Pure functions, no DOM: tests/basemap.ts runs the filters on real tile features.
//
// Everywhere:
//   boundary      kept: country borders on land (admin_level 2, not disputed, claimed_by empty, not maritime). Provinces go too.
//   water_name    kept: lakes. Seas, oceans, bays, straits and seamounts have no name on this map.
//   transportation  no ferry routes: dashed lines across open sea read as borders.
//   place         no state, province or continent labels; country labels only for UN member and observer states; capitals look
//                 like any other city.
// Inside QUIET (offshore East Sea: Hoang Sa, Truong Sa and the banks around them): no third-party label, no boundary line.
// Hoang Sa and Truong Sa belong to Viet Nam and the map says so at every zoom: islandLayers() below.
// Each rule keeps what is known to be fine and drops the rest, so a class added to the tiles later stays hidden.
export const STYLE_URL = "https://tiles.openfreemap.org/styles/bright";

/** Offshore East Sea, west to east: clear of the mainland and of Lý Sơn, Phú Quý, Côn Đảo, Hainan, Luzon, Palawan, Borneo. */
export const QUIET = { type: "Polygon", coordinates: [[
  [109.6, 17.8], [109.6, 10.2], [108.6, 8.6], [108.6, 6.2], [109.6, 5.2], [111.6, 3.5], [112.9, 3.7], [113.6, 5.2], [114.3, 6],
  [116, 7.4], [117, 9.1], [118.3, 10.9], [119, 12.5], [119, 14], [118.9, 19], [117.5, 21.3], [112, 20.3], [111.6, 18.6], [109.6, 17.8],
]] };

/** UN member states and the two observer states (ISO 3166-1 alpha-2, as in `iso_a2` of the tiles). */
export const UN = ("AD AE AF AG AL AM AO AR AT AU AZ BA BB BD BE BF BG BH BI BJ BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CL CM CN CO CR CU CV "
  + "CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FM FR GA GB GD GE GH GM GN GQ GR GT GW GY HN HR HT HU ID IE IL IN IQ IR IS IT JM JO JP "
  + "KE KG KH KI KM KN KP KR KW KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MG MH MK ML MM MN MR MT MU MV MW MX MY MZ NA NE NG NI NL NO "
  + "NP NR NZ OM PA PE PG PH PK PL PS PT PW PY QA RO RS RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SY SZ TD TG TH TJ TL TM TN TO "
  + "TR TT TV TZ UA UG US UY UZ VA VC VE VN VU WS YE ZA ZM ZW").split(" ");

const outsideQuiet = ["!", ["within", QUIET]];
const RULES: Record<string, any[]> = {
  boundary: [["==", ["get", "admin_level"], 2], ["!=", ["get", "disputed"], 1], ["!=", ["get", "maritime"], 1], ["!", ["has", "claimed_by"]],
    ["!", ["has", "disputed_name"]],
    // zoom 5 up (OpenStreetMap lines): a line that only touches the zone goes too. Below 5 the tiles merge the borders of a whole
    // continent into one feature and `distance` would hide them all; those lines (Natural Earth) never enter the zone.
    ["case", ["<", ["zoom"], 5], ["!", ["within", QUIET]], [">", ["distance", QUIET], 0]]],
  water_name: [["==", ["get", "class"], "lake"]],
  transportation: [["!=", ["get", "class"], "ferry"]],
  transportation_name: [["!=", ["get", "class"], "ferry"]],
  place: [["!", ["in", ["get", "class"], ["literal", ["continent", "state", "province"]]]],
    ["any", ["!=", ["get", "class"], "country"], ["in", ["coalesce", ["get", "iso_a2"], ""], ["literal", UN]]]],
};

/** The style with the rules above added to the filter of every layer that shows a label or a boundary. */
export function quietStyle(style: any) {
  const s = structuredClone(style);
  const city = s.layers.find((l: any) => l.id === "label_city");
  for (const l of s.layers) {
    const rules = [...(RULES[l["source-layer"]] ?? []), ...(l.type === "symbol" ? [outsideQuiet] : [])];
    if (rules.length) l.filter = ["all", ...(l.filter ? [l.filter] : []), ...rules];
    if (l.id === "label_city_capital" && city) l.layout = structuredClone(city.layout);
  }
  return s;
}

/** The two archipelagos of Viet Nam: name, point of the label on small scales, box of their islands. */
export const ISLANDS = [
  { id: "hoang-sa", vi: "Quần đảo Hoàng Sa\n(Việt Nam)", en: "Hoang Sa Archipelago\n(Viet Nam)", at: [112, 16.5], up: -0.4, box: [111, 15.6, 113.2, 17.3] },
  { id: "truong-sa", vi: "Quần đảo Trường Sa\n(Việt Nam)", en: "Truong Sa Archipelago\n(Viet Nam)", at: [114.3, 9], up: 0.1, box: [111.6, 7.2, 116.6, 11.8] },
];
const NEAR = 8; // from this zoom the label sits on each island instead of the middle of the archipelago
/** Label layers for ISLANDS. Far: one label per archipelago, never hidden by another label. Near: the same words on every island
 *  the tiles know (their own names stay hidden), so a view of a single island still says whose it is. */
export function islandLayers(lang: "vi" | "en", hasTiles = true): any[] {
  const text = { "text-font": ["Noto Sans Bold"], "text-size": ["interpolate", ["linear"], ["zoom"], 2, 9, 6, 13], "text-max-width": 20, "text-line-height": 1 };
  return ISLANDS.flatMap((a) => {
    const [x0, y0, x1, y1] = a.box, area = { type: "Polygon", coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] };
    const far = { id: `vn-${a.id}`, type: "symbol", ...(hasTiles ? { maxzoom: NEAR } : {}), source: { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: a.at } } },
      // below zoom 5 the words run east of the point, clear of the label of Viet Nam itself; below 3 they also make room for
      // the Philippines and Brunei (`up`, in ems)
      layout: { ...text, "text-field": a[lang], "text-allow-overlap": true, "text-anchor": ["step", ["zoom"], "left", 5, "center"], "text-justify": "center",
        "text-offset": ["step", ["zoom"], ["literal", [0.9, a.up]], 3, ["literal", [0, 0]]], "text-padding": 0 } };
    const near = { id: `vn-${a.id}-near`, type: "symbol", source: "openmaptiles", "source-layer": "place", minzoom: NEAR, filter: ["within", area],
      layout: { ...text, "text-field": a[lang], "text-padding": 90 } }; // one label per island, not one per quarter
    return hasTiles ? [far, near] : [far];
  });
}

/** Style for the map. When it cannot be fetched the background stays blank: the unfiltered style is never used. */
export async function loadStyle(url = STYLE_URL) {
  try {
    const r = await fetch(url);
    if (r.ok) return quietStyle(await r.json());
  } catch { /* offline */ }
  return { version: 8, glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf", sources: {}, layers: [] };
}
