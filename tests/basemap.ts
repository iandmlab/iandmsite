// npm test: the background map of the site picker (app/basemap.ts). The filters run through the same code MapLibre uses, on
// features copied from the live tiles (OpenFreeMap 2026-12-20), so no network is needed.
import { featureFilter } from "@maplibre/maplibre-gl-style-spec"; // installed with maplibre-gl
import { ISLANDS, QUIET, UN, islandLayers, loadStyle, quietStyle } from "../app/basemap.ts";
import { canBuild } from "../app/cut/cut.ts";

let bad = 0;
const row = (ok: boolean, what: string, note = "") => { if (!ok) bad++; console.log(`${ok ? "PASS" : "FAIL"}  ${what.padEnd(58)} ${note}`); };

// the layers of the style that matter here, filters as published (shortened to what the rules touch)
const cls = (...c: string[]) => ["match", ["get", "class"], c, true, false];
const L = (id: string, type: string, sl: string, filter?: any) => ({ id, type, source: "openmaptiles", "source-layer": sl, ...(filter ? { filter } : {}), layout: { "text-font": [id] } });
const style = { version: 8, sources: {}, layers: [
  { id: "background", type: "background" },
  L("park", "fill", "park"),
  L("boundary_3", "line", "boundary", ["all", [">=", ["get", "admin_level"], 3], ["<=", ["get", "admin_level"], 6]]),
  L("boundary_2", "line", "boundary", ["all", ["==", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1], ["!=", ["get", "disputed"], 1], ["!", ["has", "claimed_by"]]]),
  L("boundary_disputed", "line", "boundary", ["all", ["!=", ["get", "maritime"], 1], ["==", ["get", "disputed"], 1]]),
  L("water_name", "symbol", "water_name"),
  L("poi", "symbol", "poi"),
  L("road_name", "symbol", "transportation_name"),
  L("ferry", "line", "transportation", cls("ferry")),
  L("road", "line", "transportation", cls("primary")),
  L("airport", "symbol", "aerodrome_label"),
  L("label_other", "symbol", "place", ["match", ["get", "class"], ["city", "continent", "country", "state", "town", "village"], false, true]),
  L("label_town", "symbol", "place", cls("town", "village")),
  L("label_state", "symbol", "place", cls("state")),
  L("label_city", "symbol", "place", ["all", cls("city"), ["!=", ["get", "capital"], 2]]),
  L("label_city_capital", "symbol", "place", ["all", cls("city"), ["==", ["get", "capital"], 2]]),
  L("label_country", "symbol", "place", cls("country")),
] };
const before = JSON.stringify(style), quiet = quietStyle(style);
row(JSON.stringify(style) === before, "Input style untouched");
const same = (id: string) => JSON.stringify(quiet.layers.find((l: any) => l.id === id)) === JSON.stringify(style.layers.find((l: any) => l.id === id));
row(same("background") && same("park"), "Layers without labels or boundaries unchanged");

const EXTENT = 8192;
/** Which layers draw a feature given in lon / lat (tile of its first point). */
type Pt = [number, number];
const drawn = (st: any, sl: string, properties: any, ...pts: Pt[]) => drawnAt(8, st, sl, properties, [pts]);
function drawnAt(Z: number, st: any, sl: string, properties: any, lines: Pt[][]) {
  const pts = lines[0];
  const w = (p: [number, number]) => { const r = (p[1] * Math.PI) / 180; return [((p[0] + 180) / 360) * 2 ** Z, ((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * 2 ** Z]; };
  const [x, y] = w(pts[0]).map(Math.floor);
  const geometry = lines.map((ln) => ln.map((p) => { const q = w(p); return { x: Math.round((q[0] - x) * EXTENT), y: Math.round((q[1] - y) * EXTENT) }; }));
  return st.layers.filter((l: any) => l["source-layer"] === sl && l.type !== "fill"
    && featureFilter(l.filter, `layers.${l.id}.filter`).filter({ zoom: Z } as any, { type: pts.length > 1 ? 2 : 1, properties, geometry } as any, { z: Z, x, y } as any)).map((l: any) => l.id);
}
const check = (what: string, want: boolean, sl: string, properties: any, ...pts: [number, number][]) => {
  const raw = drawn(style, sl, properties, ...pts), now = drawn(quiet, sl, properties, ...pts);
  row(raw.length > 0 && now.length > 0 === want, `${want ? "Shown " : "Hidden"} ${what}`, `${raw.join(",") || "never drawn"} → ${now.join(",") || "none"}`);
};

// ---- Hoang Sa, Truong Sa: nothing at all
check("Sansha, Hoang Sa", false, "place", { class: "city", "name:latin": "Sansha", capital: 5 }, [112.334, 16.832]);
check("island in Hoang Sa", false, "place", { class: "island", "name:latin": "Bombay Reef" }, [112.503, 16.047]);
check("Nansha, Truong Sa", false, "place", { class: "city", "name:latin": "Nansha" }, [112.887, 9.545]);
check("Kalayaan, Truong Sa", false, "place", { class: "town", "name:latin": "Kalayaan" }, [114.285, 11.054]);
check("airport in Hoang Sa", false, "aerodrome_label", { class: "public" }, [112.345, 16.833]);
check("street in Hoang Sa", false, "transportation_name", { class: "minor", name: "x" }, [112.33, 16.832], [112.34, 16.836]);
check("place of interest in Truong Sa", false, "poi", { class: "town_hall", rank: 1 }, [111.92, 8.645]);
check("line round Ba Binh, flagged neither disputed nor maritime", false, "boundary", { admin_level: 2, disputed: 0, maritime: 0, adm0_l: "TWN" }, [114.35, 10.37], [114.37, 10.38]);
check("land border line that reaches into the zone", false, "boundary", { admin_level: 2, disputed: 0, maritime: 0 }, [109.3, 15], [109.9, 15]);
// ---- Hoang Sa and Truong Sa are labelled as Viet Nam's, at every zoom, in both languages, with or without tiles
for (const lang of ["vi", "en"] as const) for (const tiles of [true, false]) {
  const ls = islandLayers(lang, tiles), name = lang === "vi" ? "(Việt Nam)" : "(Viet Nam)";
  const every = ISLANDS.every((a) => { const m = ls.filter((l) => l.id.startsWith(`vn-${a.id}`)); let z = 0;
    for (const l of m) { if ((l.minzoom ?? 0) > z) return false; z = l.maxzoom ?? 99; } return z === 99; });
  row(every && ls.every((l) => l.layout["text-field"].endsWith(name)), `Archipelagos carry ${name}, ${tiles ? "tiles" : "no tiles"}`, ls.map((l) => l.id).join(" "));
}
const near = { layers: islandLayers("vi").filter((l) => l["source-layer"]) };
for (const [name, want, lon, lat] of [["Phu Lam", "vn-hoang-sa-near", 112.334, 16.832], ["Tri Ton", "vn-hoang-sa-near", 111.2, 15.78], ["Truong Sa", "vn-truong-sa-near", 111.92, 8.645],
  ["Song Tu Tay", "vn-truong-sa-near", 114.332, 11.429], ["Ba Binh", "vn-truong-sa-near", 114.365, 10.377], ["An Bang", "vn-truong-sa-near", 112.921, 7.892],
  ["Ly Son", "", 109.12, 15.38], ["Palawan", "", 118.7, 9.8]] as [string, string, number, number][]) {
  const got = drawn(near, "place", { class: "village" }, [lon, lat]).join(); row(got === want, `${name}: close-up label`, got || "none");
}
// ---- everywhere
check("South China Sea", false, "water_name", { class: "sea", "name:latin": "South China Sea" }, [115.005, 14.987]);
check("Gulf of Tonkin", false, "water_name", { class: "bay", "name:latin": "Gulf of Tonkin" }, [107.374, 19.518]);
check("Sea of Japan", false, "water_name", { class: "sea" }, [135, 40]);
check("lake Tonle Sap", true, "water_name", { class: "lake" }, [104.1, 12.8]);
check("ferry route", false, "transportation", { class: "ferry" }, [112, 14], [112.4, 13]);
check("road", true, "transportation", { class: "primary" }, [106.7, 10.8], [106.71, 10.81]);
check("disputed border", false, "boundary", { admin_level: 2, disputed: 1, maritime: 0, disputed_name: "LineofControl" }, [75.4, 34.6], [76, 34.6]);
check("province line", false, "boundary", { admin_level: 4, disputed: 0, maritime: 0 }, [106.5, 11], [106.6, 11.1]);
check("land border Vietnam – Cambodia", true, "boundary", { admin_level: 2, disputed: 0, maritime: 0, adm0_l: "VNM", adm0_r: "KHM" }, [106.1, 11.1], [106.2, 11]);
row(drawnAt(4, quiet, "boundary", { admin_level: 2, disputed: 0, maritime: 0 }, [[[102, 20], [103, 21]], [[114, 2], [115, 3]]]).length > 0,
  "Shown  borders of a continent merged in one feature, zoom 4");
check("Vietnam", true, "place", { class: "country", iso_a2: "VN" }, [107.96, 15.93]);
check("country label outside the UN list", false, "place", { class: "country", iso_a2: "TW" }, [120.98, 23.97]);
check("country label without a code", false, "place", { class: "country" }, [45, 9.5]);
check("state", false, "place", { class: "state", "name:latin": "Arunachal Pradesh" }, [94.7, 28]);
check("province", false, "place", { class: "province" }, [106, 20]);
check("Bangkok", true, "place", { class: "city", capital: 2 }, [100.5, 13.75]);
row(JSON.stringify(quiet.layers.find((l: any) => l.id === "label_city_capital").layout) === JSON.stringify(quiet.layers.find((l: any) => l.id === "label_city").layout), "Capitals look like any other city");
// ---- the zone stays off the coasts and the near-shore islands
for (const [name, lon, lat] of [["Ly Son", 109.12, 15.38], ["Phu Quy", 108.94, 10.52], ["Con Dao", 106.6, 8.69], ["Tuy Hoa", 109.32, 13.09],
  ["Nha Trang", 109.2, 12.24], ["Sanya", 109.5, 18.25], ["Kota Kinabalu", 116.07, 5.98], ["El Nido", 119.4, 11.18], ["Miri", 113.99, 4.39]] as [string, number, number][])
  check(name, true, "place", { class: "town" }, [lon, lat]);
row(QUIET.coordinates[0][0].join() === QUIET.coordinates[0].at(-1)!.join(), "Zone is a closed ring", `${QUIET.coordinates[0].length} points`);
row(UN.length === 195 && new Set(UN).size === 195, "UN list", `${UN.length} codes (193 members, 2 observers)`);

// ---- no filtered style → blank background, never the unfiltered one
const real = globalThis.fetch;
globalThis.fetch = (async () => { throw new Error("offline"); }) as any;
row((await loadStyle()).layers.length === 0, "Offline: blank background");
globalThis.fetch = (async () => ({ ok: true, json: async () => style })) as any;
row(JSON.stringify(await loadStyle()) === JSON.stringify(quiet), "Online: filtered style");
globalThis.fetch = real;

// ---- where the card offers a build command (pipeline/run.py box_scope, EAST_LIMIT_LON)
const cases: [string, number, number, boolean][] = [["Bangkok", 100.489, 13.744, true], ["Da Nang", 108.22, 16.07, true], ["Paris", 2.295, 48.874, true],
  ["London", -0.12, 51.5, false], ["cell on the prime meridian", 0.05, 45, false], ["Singapore", 103.85, 1.29, true], ["Jakarta", 106.83, -6.17, false],
  ["Tokyo", 139.77, 35.68, false], ["Hoang Sa", 112.33, 16.83, false], ["109.5° E", 109.5, 12, false]];
const wrong = cases.filter((c) => canBuild(c[1], c[2]) !== c[3]);
row(wrong.length === 0, "Build command offered / not offered", wrong.map((c) => c[0]).join(", ") || `${cases.length} points`);

console.log(bad ? `\n${bad} check(s) FAILED` : "\nALL BASEMAP CHECKS PASSED");
process.exit(bad ? 1 : 0);
