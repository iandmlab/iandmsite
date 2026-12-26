// I&M Site — app, workbench in 3 zones (B10, approved UX round 5).
// chon: full-bleed map + glass pick card (search, district chips, ring + draggable dot, R 200–800)
// → cat: workbench at once, 5-stage progress in the panel, empty sheet → kq: glass sidebar (groups of sheets, export,
// dark mode, VI | EN, site) · solid sheet in the middle · glass panel (group, description, what can be changed).
// The map stays underneath as the stage: tilted, 3D buildings, blurred. Light / dark and VI / EN open as the machine
// is set, then follow the user's last choice (localStorage). Logic unchanged: M6 cut (app/cut) → Shared core renderTile.
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { renderTile, export3dm, TILES, TILE_INFO, windSeason, type TileId, type Params } from "./core/index.ts";
import { T as TXT } from "./core/i18n.ts";
import { RISE_DEFAULT } from "./core/tiles/rise.ts";
import { zipStore } from "./zip.ts";
import { canBuild, cutSite } from "./cut/cut.ts";
import { islandLayers, loadStyle } from "./basemap.ts";
import { urlSource } from "./cut/http.ts";
import { CHIPS, hitName, indexGazetteer, insideExtent, ll, pointName, roundPoint, searchGazetteer, siteIdOf } from "./cut/pick.ts";
import type { Geos } from "./cut/geos.ts";
import { pyDumps } from "./cut/pyjson.ts";
import { question, siteFacts } from "./sheet-info.ts";
import { ProposalView, PRO_TILES } from "./proposal/view.ts";
import { decodeLink, encodeLink } from "./proposal/link.ts";
import { CHIP_EN, GROUPS, UI, tf, dw, df, GUIDE_URL } from "./ui/chu.ts";
import type { DiagramView } from "./diagram/view.ts";

type Style = "paper" | "dark";
type Lang = "vi" | "en";
const params = new URLSearchParams(location.search);
declare const __DEFAULT_PACK__: string; // vite.config.ts: core pack if built here, else the sample pack in the repo
let PACK = params.get("pack") ?? __DEFAULT_PACK__;
type PackRef = { url: string; id: string; version: string; status?: string; name: { vi: string; en: string }; bbox: number[];
  coverage?: { type: string; coordinates: any }; km2?: number; wards?: number };
const $ = <E extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as E;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const n2 = (i: number) => String(i + 1).padStart(2, "0");
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));

const ALL = Object.keys(TILES) as TileId[];
const DATA = ALL.filter((k) => TILE_INFO[k].status !== "no_open_data");
const NOD = ALL.filter((k) => TILE_INFO[k].status === "no_open_data");
// first open follows the machine (prefers-color-scheme, navigator.language); a choice the user makes is remembered.
// ?theme= / ?lang= override for one visit without being remembered (checks, screenshots).
const store = {
  get: (k: string) => { try { return localStorage.getItem(`iandm.${k}`); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(`iandm.${k}`, v); } catch { /* private mode */ } },
};
const pref = <T extends string>(k: string, ok: readonly T[], fallback: () => T): T => {
  const v = params.get(k) ?? store.get(k);
  return (ok as readonly string[]).includes(v ?? "") ? (v as T) : fallback();
};
const state = {
  style: (pref("theme", ["dark", "paper"] as const, () => (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "paper"))) as Style,
  lang: pref("lang", ["vi", "en"] as const, () => (/^vi\b/i.test(navigator.language) ? "vi" : "en")) as Lang,
  point: null as null | { lat: number; lon: number; name?: { vi: string; en: string } },
  r: 400, frame: (params.get("frame") === "square" ? "square" : "circle") as "circle" | "square", site: null as any, tile: (params.get("tile") ?? "height") as TileId,
  params: {} as Partial<Record<TileId, Params>>,
};
if (!DATA.includes(state.tile)) state.tile = "height";

let toastT = 0;
function say(msg: string, err = false, ms = 3500) {
  const el = $("status");
  el.textContent = msg; el.classList.toggle("err", err); el.hidden = !msg;
  clearTimeout(toastT);
  if (msg && !err) toastT = window.setTimeout(() => (el.hidden = true), ms);
}
const en = () => state.lang === "en";
const W = (k: string) => UI[k][en() ? 1 : 0];
const F = (k: string, v: Record<string, string | number> = {}) => tf(k, en(), v);
const hint = $("hint");
let hintMsg: (() => string) | null = null; // a message is a function so it re-reads in the other language
const setHint = (msg?: string | (() => string), err = false) => {
  hintMsg = msg == null ? null : typeof msg === "string" ? () => msg : msg;
  hint.textContent = hintMsg ? hintMsg() : W("hint0"); hint.classList.toggle("err", err);
};

// ---------- packs ----------
// Every pack on this machine: the dev server lists data/packs/*/*/manifest.json at /packs/index.json (vite.config.ts).
// A point inside another pack opens that pack; a point outside every pack shows the card "No data for this area yet"
// with the command that builds it (pipeline/run.py --tam lon,lat).
let src = await urlSource(PACK);
let man = src.manifest;
const PACKS: PackRef[] = await fetch("/packs/index.json").then((r) => (r.ok ? r.json() : [])).catch(() => []);
if (!PACKS.some((p) => p.url === PACK)) PACKS.push({ url: PACK, id: man.id, version: man.version, status: man.status, name: man.name, bbox: man.extent.bbox_wgs84,
  coverage: man.extent.coverage_wgs84, km2: man.extent.coverage_km2, wards: man.extent.coverage_wards });
const inside = (lon: number, lat: number) => insideExtent(man, lon, lat);
const inBox = (b: number[], lon: number, lat: number) => lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3];
const boxArea = (b: number[]) => (b[2] - b[0]) * (b[3] - b[1]);
/** Pack for a point inside its real outline (coverage; bbox when a pack has none): released before sample, then the smallest
 *  area (the most detailed). */
const packAt = (lon: number, lat: number) => PACKS.filter((p) => insideExtent(p, lon, lat))
  .sort((a, b) => Number(a.status !== "release") - Number(b.status !== "release") || boxArea(a.bbox) - boxArea(b.bbox))[0];
const [bx0, by0, bx1, by1] = man.extent.bbox_wgs84;
const HOME: [number, number] = inBox(man.extent.bbox_wgs84, 106.698, 10.7725) ? [106.698, 10.7725] : [(bx0 + bx1) / 2, (by0 + by1) / 2];
/** Place name after the site name: "TP.HCM" for the HCMC packs, else the pack name up to ":" ("Đà Nẵng: ô 0,1° …"). */
const city = () => (man.id === "vn-hcm" ? W("city") : man.name[state.lang].split(/:| \(| —/)[0]);

// ---------- map (OpenFreeMap bright, filtered by basemap.ts): picker, then the stage under the workbench ----------
// Attribution is our own line (.legal, bottom right) so it reads in dark mode too.
const map = new maplibregl.Map({
  container: "map",
  style: await loadStyle(),
  center: HOME, zoom: 14.5,
  // the whole world: a click opens a pack, explains how to build one, or says the point is outside the supported area
  minZoom: 2, maxZoom: 18.5,
  attributionControl: false, maxPitch: 60,
  canvasContextAttributes: { preserveDrawingBuffer: true },
} as any);
map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
const empty = { type: "FeatureCollection", features: [] } as any;
const circle = (lon: number, lat: number, r: number, n = 128) => {
  const k = Math.cos((lat * Math.PI) / 180);
  const ring = Array.from({ length: n + 1 }, (_, i) => {
    const a = (2 * Math.PI * i) / n;
    return [lon + (r * Math.cos(a)) / (111320 * k), lat + (r * Math.sin(a)) / 110574];
  });
  return { type: "Polygon", coordinates: [ring] };
};
/** Square frame on the map: half side r, sides north–south / east–west (the cut uses the local UTM grid: ≤ 0,3° apart here). */
const square = (lon: number, lat: number, r: number) => {
  const dx = r / (111320 * Math.cos((lat * Math.PI) / 180)), dy = r / 110574;
  return { type: "Polygon", coordinates: [[[lon - dx, lat - dy], [lon + dx, lat - dy], [lon + dx, lat + dy], [lon - dx, lat + dy], [lon - dx, lat - dy]]] };
};
/** Frame size as the card shows it: radius (round) or side (square). */
const sizeText = () => `${state.frame === "square" ? 2 * state.r : state.r} m`;
const frameText = (r = state.r) => (state.frame === "square" ? `${2 * r} × ${2 * r} m` : `R ${r} m`);
// ---------- areas with data (v0.2.1): the real outline of every pack on this machine ----------
// Outside the outlines the map is dimmed; a click there gets the card "No data for this area yet".
const boxPoly = (b: number[]) => ({ type: "Polygon", coordinates: [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]] });
const outline = (p: PackRef) => p.coverage ?? boxPoly(p.bbox);
/** Areas shown and listed: a pack lying inside a bigger pack (the Bến Thành sample inside the core pack) is not a second area. */
const AREAS = PACKS.filter((p) => !PACKS.some((q) => q !== p && boxArea(q.bbox) > boxArea(p.bbox)
  && insideExtent(q, (p.bbox[0] + p.bbox[2]) / 2, (p.bbox[1] + p.bbox[3]) / 2)));
/** Short area name: "TP.HCM khu lõi" from "TP.HCM — khu lõi (24 phường, 7 quận cũ)". */
const areaName = (p: PackRef) => p.name[state.lang].split(" (")[0].replace(/ — |: /, " ");
/** A label point inside the outline, near its top (clear of the street names in the middle): the inside grid point nearest
 *  to the top-centre of the bbox. */
function labelAt(p: PackRef): [number, number] {
  const [x0, y0, x1, y1] = p.bbox, cx = (x0 + x1) / 2, cy = y1;
  let best: [number, number] = [cx, cy], d = Infinity;
  for (let i = 0; i <= 12; i++) for (let j = 0; j <= 12; j++) {
    const x = x0 + ((x1 - x0) * i) / 12, y = y0 + ((y1 - y0) * j) / 12, dd = (x - cx) ** 2 + (y - cy) ** 2;
    if (dd < d && insideExtent(p, x, y)) (best = [x, y]), (d = dd);
  }
  return best;
}
const WORLD = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
const covData = () => ({ type: "FeatureCollection", features: AREAS.map((p) => ({ type: "Feature", properties: {}, geometry: outline(p) })) });
const maskData = () => ({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [WORLD,
  ...AREAS.flatMap((p) => { const g = outline(p); return g.type === "Polygon" ? [g.coordinates[0]] : g.coordinates.map((q: any) => q[0]); })] } });
const labData = () => ({ type: "FeatureCollection", features: AREAS.map((p) => ({ type: "Feature",
  properties: { t: `${areaName(p)} · ${W("cov_has")}` }, geometry: { type: "Point", coordinates: labelAt(p) } })) });
/** Outline paint per theme: dark dims the outside (black veil), light fades it (paper veil) — a dark veil on the light map
 *  greys the glass cards over it below 4.5:1 (contrast check: scripts/b10_ui_check.py). */
function paintCov() {
  if (!map.getLayer("cov-mask")) return;
  const dark = state.style === "dark";
  map.setPaintProperty("cov-mask", "fill-color", dark ? "#0b0b0d" : "#f4f2ee");
  map.setPaintProperty("cov-mask", "fill-opacity", dark ? 0.55 : 0.6);
  map.setPaintProperty("cov-line", "line-color", dark ? "#ffb08a" : "#e4572e");
  map.setPaintProperty("cov-lab", "text-color", dark ? "#ffd3bf" : "#b8401f");
  map.setPaintProperty("cov-lab", "text-halo-color", dark ? "#141416" : "#ffffff");
  (map.getSource("cov-pt") as any).setData(labData());
  for (const l of islandLayers(state.lang, !!map.getSource("openmaptiles"))) {
    map.setLayoutProperty(l.id, "text-field", l.layout["text-field"]);
    map.setPaintProperty(l.id, "text-color", dark ? "#efece6" : "#2b2b2b");
    map.setPaintProperty(l.id, "text-halo-color", dark ? "#141416" : "#ffffff");
  }
}
map.on("load", () => {
  map.addSource("cov", { type: "geojson", data: covData() as any });
  map.addSource("cov-hole", { type: "geojson", data: maskData() as any });
  map.addSource("cov-pt", { type: "geojson", data: labData() as any });
  map.addSource("site", { type: "geojson", data: empty });
  map.addLayer({ id: "cov-mask", type: "fill", source: "cov-hole", paint: { "fill-color": "#0b0b0d", "fill-opacity": 0.55 } });
  map.addLayer({ id: "cov-line", type: "line", source: "cov", paint: { "line-color": "#ffb08a", "line-width": 2 } });
  map.addLayer({ id: "cov-lab", type: "symbol", source: "cov-pt", maxzoom: 15,
    layout: { "text-field": ["get", "t"], "text-size": 13, "text-font": ["Noto Sans Bold"], "text-max-width": 14, "text-anchor": "top", "text-offset": [0, 0.6] },
    paint: { "text-color": "#ffd3bf", "text-halo-color": "#141416", "text-halo-width": 1.6 } });
  for (const l of islandLayers(state.lang, !!map.getSource("openmaptiles"))) map.addLayer({ ...l, paint: { "text-halo-width": 1.4 } });
  paintCov();
  map.addLayer({ id: "site-fill", type: "fill", source: "site", paint: { "fill-color": "#ff7a50", "fill-opacity": 0.18 } });
  map.addLayer({ id: "site-ring", type: "line", source: "site", paint: { "line-color": "#e4572e", "line-width": 2.5, "line-dasharray": [2, 1.5] } });
  // stage under the workbench: OSM buildings of the same tiles, extruded (shown only once the map is tilted)
  if (map.getSource("openmaptiles")) map.addLayer({
    id: "b3d", type: "fill-extrusion", source: "openmaptiles", "source-layer": "building", minzoom: 14, layout: { visibility: "none" },
    paint: { "fill-extrusion-color": "#d9d4cc", "fill-extrusion-height": ["coalesce", ["get", "render_height"], 6], "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0], "fill-extrusion-opacity": 0.95 },
  }, "site-fill");
  drawRing();
  stage(document.body.dataset.st !== "chon");
});
/** Map as picker (flat, interactive) or as the stage under the workbench (tilted, 3D, still — CSS blurs it). */
function stage(on: boolean) {
  if (map.getLayer("b3d")) map.setLayoutProperty("b3d", "visibility", on ? "visible" : "none");
  const c = state.point ? [state.point.lon, state.point.lat] as [number, number] : map.getCenter();
  if (on) map.jumpTo({ center: c, zoom: 16.1, pitch: 55, bearing: -20 });
  else map.jumpTo({ center: c, zoom: 14.5, pitch: 0, bearing: 0 });
}
/** Switch the page state; the map follows (picker ↔ stage). */
function setSt(st: "chon" | "cat" | "kq") {
  const was = document.body.dataset.st;
  document.body.dataset.st = st;
  $("res").hidden = st === "chon";
  if ((was === "chon") !== (st === "chon")) stage(st !== "chon");
  $("back").hidden = !(st === "chon" && state.site);
}
const dotEl = document.createElement("div");
dotEl.className = "ck-dot";
const marker = new maplibregl.Marker({ element: dotEl, draggable: true });
let ndAt: [number, number] | null = null; // point outside every pack (card "No data for this area yet")
function drawRing(lon = state.point?.lon ?? ndAt?.[0], lat = state.point?.lat ?? ndAt?.[1]) {
  const s = map.getSource("site") as maplibregl.GeoJSONSource | undefined;
  if (!s || lon == null || lat == null) return;
  s.setData({ type: "Feature", properties: {}, geometry: (state.frame === "square" ? square : circle)(lon, lat, state.r) } as any);
}
marker.on("drag", () => { const p = marker.getLngLat(); drawRing(p.lng, p.lat); });
marker.on("dragend", () => { const p = marker.getLngLat().wrap(); pick(p.lng, p.lat); });
map.on("click", (e) => { const p = e.lngLat.wrap(); pick(p.lng, p.lat); });

function pick(lon: number, lat: number, name?: { vi: string; en: string }) {
  if (!inside(lon, lat)) {
    const p = packAt(lon, lat);
    if (p) { void openPack(p).then(() => pick(lon, lat, name)); return; }
    noData(lon, lat);
    return;
  }
  $("nd").hidden = true; ndAt = null;
  state.point = { ...roundPoint(lat, lon), name };
  marker.setLngLat([state.point.lon, state.point.lat]).addTo(map);
  drawRing();
  $("tag").hidden = false;
  paintTag();
  $("tag-ll").textContent = ll(state.point.lat, state.point.lon);
  $<HTMLButtonElement>("go").disabled = false;
  if (!name) document.querySelectorAll("#chips button").forEach((b) => b.classList.remove("on"));
  setHint();
}
function paintTag() {
  if (!state.point) return;
  const nm = state.point.name;
  $("tag-name").textContent = nm ? `${nm[state.lang]}, ${city()}` : W("picked");
}
/** Open another pack on this machine (the point is inside it): cutter source, gazetteer, chips, footer line. */
async function openPack(p: PackRef) {
  setHint(() => F("pack_open", { v: `${p.id} ${p.version}` }));
  src = await urlSource(p.url); man = src.manifest; PACK = p.url;
  loadGaz();
  paintSettings();
}
/** Point outside every pack: ring where the user clicked, Analyse locked, the card with the build command. */
function noData(lon: number, lat: number) {
  state.point = null; ndAt = [lon, lat]; ndAdd = false;
  marker.setLngLat([lon, lat]).addTo(map);
  drawRing(lon, lat);
  $("tag").hidden = true;
  $<HTMLButtonElement>("go").disabled = true;
  document.querySelectorAll("#chips button").forEach((b) => b.classList.remove("on"));
  setHint(() => F("out_any", { p: ll(lat, lon) }), true);
  paintNd();
  $("nd").hidden = false;
}
const PY = /win/i.test(navigator.platform || navigator.userAgent) ? "py -3.12" : "python3.12";
const BUILD_MIN = "10–15"; // measured: docs/build-your-area.md (one 0.1° cell, fresh machine)
/** "＋ Thêm vùng khác": the same card as a general guide — the command takes the map centre (follows the map), or a whole province. */
let ndAdd = false;
function addArea() {
  ndAdd = true; ndAt = null;
  paintNd();
  $("nd").hidden = false;
}
map.on("moveend", () => { if (ndAdd && !$("nd").hidden) paintNd(); });
function paintNd() {
  const c = map.getCenter().wrap(), [lon, lat] = ndAdd ? [c.lng, c.lat] : ndAt ?? [0, 0];
  const ok = canBuild(lon, lat); // outside the supported area the card says so and gives no command
  const areas = AREAS.map(areaName);
  $("nd-tt").textContent = W(ndAdd ? "nd_t_add" : ok ? "nd_t" : "nd_t_no");
  $("nd-ol").hidden = !ok;
  $("nd-p").textContent = !ok ? W(ndAdd ? "nd_no_add" : "nd_no") : ndAdd ? F("nd_p_add", { m: BUILD_MIN }) : F("nd_p", { a: areas.filter((v, i) => areas.indexOf(v) === i).join(", "), m: BUILD_MIN });
  $("nd-tinh").hidden = !ndAdd;
  $("nd-cmd").textContent = `${PY} pipeline/run.py --tam ${lon.toFixed(3)},${lat.toFixed(3)}`;
  $("nd-cmd2").textContent = `${PY} pipeline/run.py --tinh "${W("nd_tinh_ph")}"`;
  $<HTMLAnchorElement>("nd-a").href = GUIDE_URL[state.lang];
}
$("nd-cp").addEventListener("click", () => navigator.clipboard?.writeText($("nd-cmd").textContent ?? "")
  .then(() => say(W("nd_copied")), () => say(W("nd_copy_err"), true)));
$("nd-x").addEventListener("click", () => { $("nd").hidden = true; ndAdd = false; });

// pick card row "Areas with data on this computer": each area (name, km², wards) + View ↗ (fit) + "＋ Add another area"
function paintCovRow() {
  const nf = (x: number) => x.toLocaleString(state.lang === "vi" ? "vi-VN" : "en-US", { maximumFractionDigits: 1 });
  $("cov-n").textContent = AREAS.length === 1 ? F("cov_n1", {}) : F("cov_n", { n: AREAS.length });
  $("cov-list").innerHTML = AREAS.map((p, i) => {
    const sz = [p.km2 != null ? `${nf(p.km2)} km²` : "", p.wards ? F("cov_wards", { n: p.wards }) : ""].filter(Boolean).join(" · ");
    return `<div class="cov-it"><span>${esc(areaName(p))}</span><span class="mono">${sz}</span><button data-i="${i}">${W("cov_view")} ↗</button></div>`;
  }).join("");
}
$("cov-list").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-i]");
  if (!b) return;
  const p = AREAS[Number(b.dataset.i)], w = $("pick").offsetWidth + 48;
  map.fitBounds(p.bbox as any, { padding: { left: w, top: 40, right: 40, bottom: 40 }, duration: 700 });
});
$("cov-add").addEventListener("click", addArea);
// the card sits under the pick card, whatever height that has — or beside it when it would run off the bottom of the window
function placeNd() {
  const pk = $("pick"), nd = $("nd"), below = pk.offsetTop + pk.offsetHeight + 16;
  const fits = below + nd.offsetHeight <= innerHeight - 16;
  nd.style.top = `${fits ? below : pk.offsetTop}px`;
  nd.style.left = fits ? "" : `${pk.offsetLeft + pk.offsetWidth + 16}px`;
}
const ro = new ResizeObserver(placeNd);
ro.observe($("pick")); ro.observe($("nd"));
addEventListener("resize", placeNd);
const rIn = $<HTMLInputElement>("r");
rIn.addEventListener("input", () => ((state.r = Number(rIn.value)), ($("rv").textContent = sizeText()), drawRing()));
// frame toggle Tròn / Vuông: the slider keeps R (radius / half side), the card shows the radius or the side
function setFrame(f: "circle" | "square") {
  state.frame = f;
  for (const k of ["circle", "square"] as const) {
    const b = $(`fr-${k}`);
    b.classList.toggle("on", k === f); b.setAttribute("aria-pressed", String(k === f));
  }
  const lab = $("r-lab");
  lab.dataset.u = f === "square" ? "side" : "radius"; lab.textContent = W(lab.dataset.u);
  $("rv").textContent = sizeText();
  drawRing();
}
$("fr-circle").addEventListener("click", () => setFrame("circle"));
$("fr-square").addEventListener("click", () => setFrame("square"));
setFrame(state.frame);

// district chips (HCMC; outside every pack → locked, no fake run)
for (const [name, lat, lon] of CHIPS) {
  const b = document.createElement("button");
  const ok = !!packAt(lon, lat);
  b.dataset.name = name;
  b.disabled = !ok;
  b.addEventListener("click", () => {
    document.querySelectorAll("#chips button").forEach((x) => x.classList.toggle("on", x === b));
    pick(lon, lat, { vi: name, en: CHIP_EN[name] ?? name });
    map.flyTo({ center: [lon, lat], zoom: 14.5, duration: 600 });
  });
  $("chips").append(b);
}
if (inside(CHIPS[0][2], CHIPS[0][1])) ($("chips").firstElementChild as HTMLButtonElement).click();
else pick(...HOME);

// ---------- name search (gazetteer) ----------
let gaz: any[] = [];
function loadGaz() {
  const at = PACK;
  gaz = [];
  fetch(`${at}/gazetteer.json`).then((r) => r.json()).then((g) => at === PACK && (gaz = indexGazetteer(g)));
}
loadGaz();
const qIn = $<HTMLInputElement>("q"), hitsEl = $<HTMLUListElement>("hits");
let hits: any[] = [], sel = 0;
function showHits() {
  hitsEl.innerHTML = "";
  hits.forEach((h, i) => {
    const li = document.createElement("li");
    li.setAttribute("aria-selected", String(i === sel));
    li.innerHTML = `<span>${esc(h.name)}</span><small>${h.kind === "landmark" ? W("hit_landmark") : F("hit_road", { l: h.level })}</small>`;
    li.addEventListener("mousedown", (e) => (e.preventDefault(), choose(h)));
    hitsEl.append(li);
  });
  hitsEl.hidden = !hits.length;
}
function choose(h: any) {
  qIn.value = h.name; hits = []; showHits();
  pick(h.lon, h.lat, hitName(h));
  // a road name lands on the road's centre line, not on a plot (otherwise a mass placed "in the middle" sits on the carriageway)
  if (h.kind === "road" && state.point) setHint(() => F("on_road", { n: h.name }));
  map.flyTo({ center: [h.lon, h.lat], zoom: Math.max(map.getZoom(), 14.5), duration: 600 });
}
function search() {
  sel = 0;
  hits = searchGazetteer(gaz, qIn.value);
  showHits();
}
qIn.addEventListener("input", search);
qIn.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !hits.length) search();
  if (!hits.length) return;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") (e.preventDefault(), (sel = (sel + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length), showHits());
  if (e.key === "Enter") (e.preventDefault(), choose(hits[sel]));
  if (e.key === "Escape") ((hits = []), showHits());
});
qIn.addEventListener("blur", () => ((hits = []), showHits()));
$("find").addEventListener("click", () => {
  search();
  if (hits.length) choose(hits[0]);
  else { const q = qIn.value.trim(); setHint(q ? () => F("not_found", { q, v: man.version }) : undefined, !!q); }
});

// ---------- tiles: render cache + thumbnails ----------
const cache = new Map<string, string>();
const pOf = (id: TileId) => state.params[id] ?? {};
function svgOf(id: TileId, check = false): string {
  const key = `${id}|${state.style}|${state.lang}|${JSON.stringify(pOf(id))}`;
  let s = cache.get(key);
  if (!s) cache.set(key, (s = renderTile(state.site, { tile: id, style: state.style, lang: state.lang, params: pOf(id), validate: check })));
  return s;
}
const thumbs = new Map<TileId, string>();
function thumb(id: TileId) {
  const old = thumbs.get(id);
  if (old) URL.revokeObjectURL(old);
  const u = URL.createObjectURL(new Blob([svgOf(id)], { type: "image/svg+xml" }));
  thumbs.set(id, u);
  return u;
}
const DLAB: Record<string, string> = { "03-21": "21/3", "06-21": "21/6", "09-23": "23/9", "12-21": "21/12" };
const title = (id: TileId) => (((TXT[state.lang] as any)[`${id}.title`] as string) ?? TILE_INFO[id].name[state.lang])
  .replace("{d}", DLAB[(pOf(id).date as string) ?? "12-21"] ?? "21/12").replace("{t}", `${String(pOf(id).hour ?? 15).padStart(2, "0")}:00`);

// ---------- result view: sidebar (groups of sheets) + panel ----------
type Row = (typeof GROUPS)[number][2][number];
const ROW = new Map<string, { g: (typeof GROUPS)[number]; r: Row }>(GROUPS.flatMap((g) => g[2].map((r) => [r[0], { g, r }] as const)));
for (const id of DATA) if (!ROW.has(id)) console.warn("[sidebar] tile not in ui/chu.ts GROUPS:", id);
/** Reading order = sidebar order (numbering, ← →, lightbox strip). */
const ORDER = [...GROUPS.flatMap((g) => g[2].map((r) => r[0] as TileId)).filter((id) => DATA.includes(id)), ...DATA.filter((id) => !ROW.has(id))];
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
let openG = ROW.get(state.tile)?.g[1][0] ?? ""; // group open in the sidebar (VI name as key)
let filt = "";
let showAll = false; // "All sheets": every sheet on one screen in the middle (v0.2.1)
function drawFacts() {
  $("facts").innerHTML = siteFacts(state.site, state.lang).map((f) => `<div><b>${esc(f.v)}</b><span>${esc(f.k)}</span></div>`).join("");
}
function drawIndex() {
  const cur = mode !== "ht" || showAll ? "" : state.tile, q = fold(filt.trim());
  let h = `<div class="lab sec">${W("sec_an")}</div>`;
  if (!q) h += `<button class="ni ${mode === "ht" && showAll ? "on" : ""}" data-all data-tip="${W("all")}" data-d="${W("all_d")}"><span class="ic">▦</span><span class="tx">${W("all")}</span><span class="bd">${ORDER.length}</span></button>`;
  for (const [ic, nm, rows] of GROUPS) {
    const tiles = rows.filter((r) => DATA.includes(r[0] as TileId) && (!q || fold(`${r[1]} ${r[2]} ${nm[0]} ${nm[1]}`).includes(q)));
    if (!tiles.length) continue;
    const name = esc(nm[en() ? 1 : 0]);
    if (rows.length === 1) {
      const id = rows[0][0];
      h += `<button class="ni ix ${id === cur ? "on" : ""}" data-t="${id}" data-tip="${name}" data-d="${esc(rows[0][en() ? 4 : 3])}"><span class="ic">${ic}</span><span class="tx">${name}</span></button>`;
      continue;
    }
    const open = !!q || openG === nm[0], has = tiles.some((r) => r[0] === cur);
    h += `<button class="ni grp${has && !open ? " on" : ""}${has ? " has" : ""}" data-g="${esc(nm[0])}" data-tip="${name}" data-d="${tiles.length} ${W("tiles")}"><span class="ic">${ic}</span><span class="tx">${name}</span>` +
      `<span class="bd">${tiles.length}</span><span class="chev">${open ? "▴" : "▾"}</span></button>` +
      `<div class="sub"${open ? "" : " hidden"}>${tiles.map((r) => `<button class="ix ${r[0] === cur ? "on" : ""}" data-t="${r[0]}">${esc(r[en() ? 2 : 1])}</button>`).join("")}</div>`;
  }
  h += `<div class="lab sec">${W("sec_de")}</div><div id="mode">` +
    `<button class="ni ${mode === "dg" ? "on" : ""}" data-m="dg" data-tip="${W("diagram")}" data-d="${W("d_dg")}"><span class="ic">⧉</span><span class="tx">${W("diagram")}</span>${mode === "dg" ? "" : `<span class="new">${W("new")}</span>`}</button>` +
    `<button class="ni ${mode === "dx" ? "on" : ""}" data-m="dx" data-tip="${W("massing")}" data-d="${W("d_dx")}"><span class="ic">▲</span><span class="tx">${W("massing")}</span></button></div>`;
  const nav = $("idx");
  nav.innerHTML = h;
  nav.querySelector<HTMLButtonElement>("[data-all]")?.addEventListener("click", () => { if (mode !== "ht") setMode("ht"); setAll(true); });
  nav.querySelectorAll<HTMLButtonElement>("[data-t]").forEach((b) => b.addEventListener("click", () => {
    if (mode !== "ht") setMode("ht");
    go(b.dataset.t as TileId);
  }));
  nav.querySelectorAll<HTMLButtonElement>("[data-g]").forEach((b) => b.addEventListener("click", () => {
    const g = b.dataset.g!;
    if ($("sb").classList.contains("mini")) { // collapsed: the group icon opens its first sheet
      if (mode !== "ht") setMode("ht");
      return go(GROUPS.find((x) => x[1][0] === g)![2][0][0] as TileId);
    }
    openG = openG === g ? "" : g;
    drawIndex();
  }));
  nav.querySelector<HTMLButtonElement>('[data-m="dx"]')!.addEventListener("click", () => state.site && setMode(mode === "dx" ? "ht" : "dx"));
  nav.querySelector<HTMLButtonElement>('[data-m="dg"]')!.addEventListener("click", () => state.site && setMode(mode === "dg" ? "ht" : "dg"));
}
// ---------- sidebar hover (v0.2.1): one pill slides to the item under the pointer;
// collapsed: a floating tooltip (name + one line) — fixed to the window, so the scrolling list cannot clip it ----------
{
  const sb = $("sb"), pill = $("sb-pill"), tip = $("sbtip"), navl = $("idx");
  let shown = false;
  const hide = () => { pill.classList.remove("on"); shown = false; tip.hidden = true; };
  const showTip = (el: HTMLElement) => {
    const n = el.dataset.tip;
    if (!sb.classList.contains("mini") || !n) return void (tip.hidden = true);
    tip.innerHTML = `<b>${esc(n)}</b>${el.dataset.d ? `<small>${esc(el.dataset.d)}</small>` : ""}`;
    const r = el.getBoundingClientRect();
    tip.style.left = `${r.right + 12}px`; tip.style.top = `${r.top + r.height / 2}px`; tip.hidden = false;
  };
  const to = (el: HTMLElement) => {
    const r = el.getBoundingClientRect(), s = sb.getBoundingClientRect();
    if (!shown) pill.style.transition = "none"; // first item: appear in place, then slide between items
    pill.style.transform = `translate(${r.left - s.left - sb.clientLeft}px, ${r.top - s.top - sb.clientTop}px)`;
    pill.style.width = `${r.width}px`; pill.style.height = `${r.height}px`; pill.style.borderRadius = getComputedStyle(el).borderRadius;
    if (!shown) { void pill.offsetWidth; pill.style.transition = ""; }
    pill.classList.add("on"); shown = true;
    showTip(el);
  };
  sb.addEventListener("mouseover", (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>(".ni, .ix");
    if (el && sb.contains(el) && !(el as HTMLButtonElement).disabled) to(el);
  });
  sb.addEventListener("mouseleave", hide);
  navl.addEventListener("scroll", hide, { passive: true });
  // after a click the list is redrawn (or the bar collapses): follow the item now under the pointer
  sb.addEventListener("click", () => requestAnimationFrame(() => { const el = [...sb.querySelectorAll<HTMLElement>(".ni:hover, .ix:hover")].pop(); hide(); if (el) to(el); }));
}
const DLAB_EN: Record<string, string> = { "03-21": "21 Mar", "06-21": "21 Jun", "09-23": "23 Sep", "12-21": "21 Dec" };
/** The tile's description (approved word table); the sun sheet names the date it is drawn for. */
function descOf(id: TileId) {
  const row = ROW.get(id);
  let d = row ? row.r[en() ? 4 : 3] : question(id, state.lang);
  if (id === "sun") { const k = (pOf(id).date as string) ?? "12-21"; d = d.replace("21/12", DLAB[k] ?? "21/12").replace("21 Dec", DLAB_EN[k] ?? "21 Dec"); }
  return d;
}
function infoHTML(id: TileId) {
  const i = ORDER.indexOf(id), row = ROW.get(id);
  const p = TILE_INFO[id].params ?? [];
  let opts = "";
  if (p.includes("threshold_m")) {
    const v = pOf(id).threshold_m ?? RISE_DEFAULT[id as "highrise" | "lowrise"];
    opts += `<div class="op"><span>${W(id === "highrise" ? "th_high" : "th_low")}</span><input type="range" data-p="threshold_m" min="7" max="100" step="1" value="${v}"><span class="mono" data-out>${flLabel(id, v)}</span></div>`;
  }
  if (p.includes("season")) {
    const cur = pOf(id).season ?? "year";
    const half = (k: string, w: string) => { // outside Vietnam: the months, not "dry / wet"
      const l = state.site?.place ? windSeason(state.site, k, state.lang) : W(w);
      return l[0].toUpperCase() + l.slice(1);
    };
    opts += `<div class="op"><span>${W("season")}</span><span class="seg3">${([["year", W("s_year")], ["dry", half("dry", "s_dry")], ["wet", half("wet", "s_wet")]] as const)
      .map(([k, l]) => `<button data-season="${k}" class="${k === cur ? "on" : ""}">${l}</button>`).join("")}</span></div>`;
  }
  // layer switches (core Params; absent = the tile's default): on/off → switch, several values → segments, date → chips
  const SW: [keyof Params, string, [any, string][], any][] = [
    ["hatch_c", W("t_hatch"), [[true, ""], [false, ""]], true],
    ["base", W("t_base"), [[true, ""], [false, ""]], false],
    ["context", W("t_context"), [[true, ""], [false, ""]], true],
    ["labels", W("t_labels"), [["value", W("l_value")], ["numbered", W("l_num")]], "value"],
    ["units", W("t_units"), [["m", W("u_m")], ["floors", W("u_fl")]], "m"],
  ];
  const jv = (v: any) => JSON.stringify(v).replace(/"/g, "&quot;");
  for (const [k, label, choices, def] of SW) {
    if (!p.includes(k)) continue;
    const cur = (pOf(id) as any)[k] ?? def;
    if (typeof def === "boolean") opts += `<button class="op" data-sw="${k}" data-v="${jv(!cur)}"><span>${esc(label)}</span><span class="sw${cur ? " on" : ""}"></span></button>`;
    else opts += `<div class="op"><span>${esc(label)}</span><span class="seg3">${choices
      .map(([v, l]) => `<button data-sw="${k}" data-v="${jv(v)}" class="${v === cur ? "on" : ""}">${l}</button>`).join("")}</span></div>`;
  }
  let date = "";
  if (p.includes("date")) {
    const cur = (pOf(id).date as string) ?? "12-21";
    date = `<div class="lab">${W("date")}</div><div style="margin-bottom:12px">${Object.entries(DLAB)
      .map(([v, l]) => `<button class="chip${v === cur ? " on" : ""}" data-sw="date" data-v="${jv(v)}">${l}</button>`).join("")}</div>`;
  }
  return `<div class="lab">${esc(row ? row.g[1][en() ? 1 : 0] : "")} · ${i + 1}/${DATA.length}</div>
    <h2>${esc(descOf(id))}</h2>${date}
    ${opts ? `<div class="lab">${W("on_sheet")}</div>${opts}` : ""}
    <div class="act"><button data-a="layer"${dv?.has(id) ? ` class="in" title="${dw("in_dg", en())}"` : ""}>${dv?.has(id) ? "✓ " : ""}${W("add_layer")}</button><button class="p" data-a="mass">${W("test_mass")}</button></div>`;
}
// floors on the core convention (FLOOR_M 3.3): ≥ th → smallest n with n × 3.3 ≥ th · < th → largest n with n × 3.3 < th
const flLabel = (id: TileId, v: number) => (id === "highrise" ? F("fl_hi", { v, n: Math.ceil(v / 3.3 - 1e-9) }) : F("fl_lo", { v, n: Math.ceil(v / 3.3 - 1e-9) - 1 }));
function wireInfo(root: HTMLElement) {
  const id = state.tile;
  root.querySelectorAll<HTMLButtonElement>("[data-a]").forEach((b) => b.addEventListener("click", () => {
    const a = b.dataset.a;
    if (a === "svg") saveSvg(id);
    if (a === "png") savePng(id);
    if (a === "big") openLb();
    if (a === "prev" || a === "next") step(a === "next" ? 1 : -1);
    if (a === "mass") setMode("dx");
    if (a === "layer") addLayer(id);
  }));
  const rng = root.querySelector<HTMLInputElement>("input[data-p]");
  if (rng) {
    const out = root.querySelector("[data-out]")!;
    rng.addEventListener("input", () => (out.textContent = flLabel(id, Number(rng.value))));
    rng.addEventListener("change", () => ((state.params[id] = { ...pOf(id), threshold_m: Number(rng.value) }), refreshTile(id)));
  }
  root.querySelectorAll<HTMLButtonElement>("[data-season]").forEach((b) => b.addEventListener("click", () => {
    state.params[id] = { ...pOf(id), season: b.dataset.season as any };
    refreshTile(id);
  }));
  root.querySelectorAll<HTMLButtonElement>("[data-sw]").forEach((b) => b.addEventListener("click", () => {
    state.params[id] = { ...pOf(id), [b.dataset.sw!]: JSON.parse(b.dataset.v!) };
    refreshTile(id);
  }));
}
/** "All sheets": the sheets as a pin-up board (2 rows), group number on each; click opens the sheet. */
function drawAll() {
  const gi = (id: TileId) => GROUPS.findIndex((g) => g[2].some((r) => r[0] === id));
  $("all").innerHTML = `<div class="all-hd"><b>${W("all")}</b><small><span class="pn">${esc(siteName(state.point?.name))}</span> · ${ORDER.length} ${W("tiles")} · ${W("all_hint")}</small></div>` +
    `<div class="all-gr" style="--n:${Math.ceil(ORDER.length / 2)}">${ORDER.map((id, k) => `<button class="ac${id === state.tile ? " cur" : ""}" data-t="${id}" title="${esc(descOf(id))}">` +
      `<img src="${thumbs.get(id) ?? thumb(id)}" alt=""><span class="c"><span class="chip g${gi(id)}">${String(k + 1).padStart(2, "0")}</span><span class="nm">${esc(title(id))}</span></span></button>`).join("")}</div>`;
  $("all").querySelectorAll<HTMLButtonElement>("[data-t]").forEach((b) => b.addEventListener("click", () => go(b.dataset.t as TileId)));
}
function setAll(v: boolean) {
  showAll = v;
  document.body.dataset.all = v ? "1" : "";
  $("all").hidden = !(v && mode === "ht");
  if (v) drawAll();
  drawIndex();
}
function refreshTile(id: TileId) {
  thumb(id);
  if (showAll) drawAll();
  drawHero();
  drawIndex();
  if (!$("lbx").hidden) drawLb();
}
function drawHero() {
  const sh = $("sheet");
  sh.classList.remove("ske");
  sh.innerHTML = svgOf(state.tile);
  const info = $("info");
  info.innerHTML = infoHTML(state.tile);
  wireInfo(info);
}
function go(id: TileId) {
  state.tile = id;
  if (showAll) { showAll = false; document.body.dataset.all = ""; $("all").hidden = true; }
  const g = ROW.get(id)?.g;
  if (g && g[2].length > 1) openG = g[1][0];
  drawHero();
  drawIndex();
  if (!$("lbx").hidden) drawLb();
}
const step = (d: number) => go(ORDER[(ORDER.indexOf(state.tile) + d + ORDER.length) % ORDER.length]);
document.querySelectorAll<HTMLButtonElement>(".zone [data-go]").forEach((b) => b.addEventListener("click", () => state.site && step(Number(b.dataset.go))));
$("sheet").addEventListener("click", () => state.site && !$("sheet").classList.contains("ske") && openLb());

// ---------- lightbox ----------
function drawLb() {
  $("lb-tile").innerHTML = svgOf(state.tile);
  const side = $("lb-side");
  side.innerHTML = `<div class="lbi">${infoHTML(state.tile)}</div>`;
  wireInfo(side);
  side.querySelector('[data-a="big"]')?.remove();
  $("lb-fs").innerHTML = ORDER.map((id) => `<img data-t="${id}" class="${id === state.tile ? "on" : ""}" src="${thumbs.get(id)}" alt="${esc(title(id))}">`).join("");
  $("lb-fs").querySelectorAll<HTMLImageElement>("img").forEach((im) => im.addEventListener("click", () => go(im.dataset.t as TileId)));
}
function openLb() { $("lbx").classList.remove("one"); $("lbx").hidden = false; document.body.style.overflow = "hidden"; drawLb(); }
/** Lightbox with one given tile (Proposal mode): no film strip, no arrows. */
function openLbWith(svg: string, side: string) {
  $("lbx").classList.add("one"); $("lbx").hidden = false; document.body.style.overflow = "hidden";
  $("lb-tile").innerHTML = svg; $("lb-side").innerHTML = side; $("lb-fs").innerHTML = "";
}
function closeLb() { $("lbx").hidden = true; document.body.style.overflow = ""; }
$("lb-x").addEventListener("click", closeLb);
$("lbx").querySelectorAll<HTMLButtonElement>(".arr").forEach((b) => b.addEventListener("click", () => !$("lbx").classList.contains("one") && step(Number(b.dataset.go))));
document.addEventListener("keydown", (e) => {
  const typing = (e.target as HTMLElement).closest("input, textarea");
  if (!$("lbx").hidden && e.key === "Escape") return closeLb();
  if (typing || !state.site || document.body.dataset.st !== "kq") return;
  if (mode === "dx") return pv?.onKey(e);
  if (mode === "dg") return;
  if (e.key === "ArrowRight") step(1);
  if (e.key === "ArrowLeft") step(-1);
});

// ---------- dark mode / language: one setting for the app and the sheets; remembered ----------
function paintSettings() {
  document.documentElement.classList.toggle("dark", state.style === "dark");
  document.documentElement.lang = state.lang;
  $("sw-dark").classList.toggle("sw-on", state.style === "dark");
  document.querySelectorAll<HTMLButtonElement>('[data-k="lang"] button').forEach((x) => x.classList.toggle("on", x.dataset.v === state.lang));
  document.querySelectorAll<HTMLElement>("[data-u]").forEach((el) => { const w = UI[el.dataset.u!]; if (w) el.textContent = w[en() ? 1 : 0]; });
  document.querySelectorAll<HTMLElement>("[data-u-ph]").forEach((el) => ((el as HTMLInputElement).placeholder = W(el.dataset.uPh!)));
  document.querySelectorAll<HTMLElement>("[data-u-title]").forEach((el) => (el.title = W(el.dataset.uTitle!)));
  document.querySelectorAll<HTMLElement>("[data-u-aria]").forEach((el) => el.setAttribute("aria-label", W(el.dataset.uAria!)));
  if (!$("xuat").hidden) drawX();
  $("pack").textContent = `${W("pack")} ${man.id} ${man.version}`;
  $("chips").hidden = man.id !== "vn-hcm";
  if (!$("nd").hidden) paintNd();
  paintCovRow(); paintCov();
  document.querySelectorAll<HTMLButtonElement>("#chips button").forEach((b) => {
    const nm = en() ? CHIP_EN[b.dataset.name!] ?? b.dataset.name! : b.dataset.name!;
    b.textContent = b.disabled ? `${nm} · ${W("out_pack")}` : nm;
    b.title = b.disabled ? F("chip_out", { v: man.version, n: nm }) : "";
  });
  hint.textContent = hintMsg ? hintMsg() : W("hint0");
  paintTag();
  if (!$("prog").hidden) $("prog").querySelectorAll<HTMLElement>(".stp .sl").forEach((el, k) => (el.textContent = W(`st_${k}`)));
  $("sb-cl").setAttribute("aria-label", W($("sb").classList.contains("mini") ? "expand" : "collapse"));
  $("dl").dataset.tip = W("export_set"); $("sw-dark").dataset.tip = W("dark");
}
function setting(k: "style" | "lang", v: string, remember = true) {
  if ((state as any)[k] === v) return;
  (state as any)[k] = v;
  if (remember) store.set(k === "style" ? "theme" : "lang", v);
  paintSettings();
  if (k === "lang") say(""); // a status line is a finished sentence in the old language: drop it rather than leave it untranslated
  if (k === "lang" && state.point) $("s-name").textContent = siteName(state.point.name);
  if (k === "lang" && state.site) drawFacts();
  if (state.site) (DATA.forEach(thumb), drawHero(), drawIndex(), showAll && drawAll(), ($<HTMLImageElement>("mini").src = thumbs.get("buildings") ?? ""), !$("lbx").hidden && drawLb());
  if (pv) k === "style" ? pv.setStyle() : pv.setLang();
  if (dv) k === "style" ? dv.setStyle() : dv.setLang();
}
$("sw-dark").addEventListener("click", () => setting("style", state.style === "dark" ? "paper" : "dark"));
document.querySelectorAll<HTMLButtonElement>('[data-k="lang"] button').forEach((b) => b.addEventListener("click", () => setting("lang", b.dataset.v!)));
// the machine's setting changes while the app is open (e.g. OS night mode at dusk): follow it unless the user chose
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => {
  if (!store.get("theme") && !params.get("theme")) setting("style", e.matches ? "dark" : "paper", false);
});
paintSettings();
// sidebar: collapse to icons, search sheets (Ctrl K)
$("sb-cl").addEventListener("click", () => {
  const mini = !$("sb").classList.contains("mini");
  $("sb").classList.toggle("mini", mini); document.body.classList.toggle("sb-mini", mini);
  store.set("sidebar", mini ? "mini" : "full");
  paintSettings();
});
if (store.get("sidebar") === "mini") $("sb").classList.add("mini"), document.body.classList.add("sb-mini");
const ts = $<HTMLInputElement>("ts");
ts.addEventListener("input", () => ((filt = ts.value), drawIndex()));
ts.addEventListener("keydown", (e) => {
  if (e.key === "Escape") (ts.value = ""), (filt = ""), drawIndex(), ts.blur();
  if (e.key === "Enter") { const b = $("idx").querySelector<HTMLButtonElement>(".ix"); if (b) b.click(), ts.blur(); }
});
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && document.body.dataset.st === "kq") {
    e.preventDefault();
    if ($("sb").classList.contains("mini")) $("sb-cl").click();
    ts.focus(); ts.select();
  }
});

// ---------- cut: 5 stages, shown in the panel while the workbench fills ----------
let geos: Geos | null = null;
function prog(i: number, extra = "", t0 = 0) {
  $("prog").innerHTML = [0, 1, 2, 3, 4].map((k) =>
    `<div class="stp ${k < i ? "ok" : k === i ? "now" : ""}"><i>${k < i ? "✓" : k + 1}</i><span class="sl">${W(`st_${k}`)}</span>${k === i && extra ? ` ${extra}` : ""}</div>`).join("") +
    (t0 ? `<span class="t">${((performance.now() - t0) / 1000).toFixed(1).replace(".", ",")} s</span>` : "");
}
const siteName = (name?: { vi: string; en: string }) =>
  `${name ? name[state.lang] : W("picked")}, ${city()}`;
$("go").addEventListener("click", async () => {
  if (!state.point) return;
  const goBtn = $<HTMLButtonElement>("go");
  goBtn.disabled = true;
  const t0 = performance.now();
  const { lat, lon, name } = state.point, r = state.r;
  setHint(() => F("cutting", { r, p: ll(lat, lon) }));
  // workbench appears at once: empty sheet in the middle, progress in the panel
  const wasDx = mode === "dx", wasDg = mode === "dg";
  setMode("ht");
  setSt("cat");
  $("sheet").className = "sheet ske"; $("sheet").innerHTML = "";
  $("info").innerHTML = `<div class="lab">${frameText(r)} · ${ll(lat, lon)}</div><h2>${esc(siteName(name))}</h2>`;
  $("prog").hidden = false;
  $("facts").innerHTML = ""; $("idx").innerHTML = "";
  $("s-name").textContent = siteName(name); $("s-ll").textContent = frameText(r); $<HTMLImageElement>("mini").removeAttribute("src");
  try {
    prog(0, "", t0); await frame();
    let tg = 0;
    if (!geos) {
      const t = performance.now();
      geos = await (await import("./cut/geos.ts")).loadGeos();
      tg = Math.round(performance.now() - t);
    }
    prog(1, "", t0); await frame();
    const id = siteIdOf(lat, lon, r, state.frame);
    const { site, stats } = await cutSite(src, geos, { id, lat, lon, r, name: name ?? pointName(lat, lon), frame: state.frame });
    state.site = site; state.params = {}; cache.clear();
    pv?.dispose(); pv = null; $("pro").innerHTML = "";
    dv?.dispose(); dv = null; xExtra.delete("diagram");
    prog(2, "", t0); await frame();
    drawFacts();
    $("s-ll").title = `${lat.toFixed(4)} N · ${lon.toFixed(4)} E`;
    const tt = performance.now();
    for (let k = 0; k < DATA.length; k++) {
      prog(3, `${k + 1}/${DATA.length}`, t0); await frame();
      svgOf(DATA[k], k === 0); // first tile also validates the cut Site context against the schema
      if (DATA[k] === state.tile) $("sheet").className = "sheet", $("sheet").innerHTML = svgOf(state.tile);
    }
    const tileMs = Math.round(performance.now() - tt);
    prog(4, "", t0); await frame();
    DATA.forEach(thumb);
    $<HTMLImageElement>("mini").src = thumbs.get("buildings") ?? "";
    $("prog").hidden = true;
    drawHero(); drawIndex();
    const bytes = Object.values(stats.bytes).reduce((a, b) => a + b, 0);
    const mb = (bytes / 1048576).toFixed(1);
    $("foot").textContent = `${F("foot", { id, pk: `${man.id} ${man.version}`, mb: en() ? mb : mb.replace(".", ","), ms: stats.ms, n: DATA.length, tms: tileMs })}${tg ? F("foot_geos", { t: tg }) : ""}.`;
    console.info("[cut]", id, JSON.stringify(stats), `tiles ${tileMs} ms`);
    setSt("kq");
    setHint();
    if (wasDx) setMode("dx");
    if (wasDg) setMode("dg");
  } catch (e: any) {
    console.error(e);
    setSt(state.site ? "kq" : "chon");
    setHint(() => F("err_cut", { e: e.message ?? e }), true);
    if (state.site) say(F("err_cut", { e: e.message ?? e }), true), drawHero(), drawIndex();
  } finally {
    $("prog").hidden = true;
    goBtn.disabled = false;
  }
});
// Đổi: back to the map to pick another site; the sheets stay until a new cut replaces them
$("edit").addEventListener("click", () => setSt("chon"));
$("back").addEventListener("click", () => state.site && setSt("kq"));

// ---------- downloads ----------
const save = (data: BlobPart, type: string, file: string) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
};
const fname = (id: TileId) => `${state.site.id}__${id}__${state.style}__${state.lang}`;
const saveSvg = (id: TileId) => save(svgOf(id), "image/svg+xml", `${fname(id)}.svg`);
/** PNG of a sheet at 2× (2000 × 2500), from the same SVG the app shows. */
async function pngOf(svg: string): Promise<Uint8Array> {
  const u = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const im = new Image();
    im.src = u;
    await im.decode();
    const cv = document.createElement("canvas");
    cv.width = 2000; cv.height = 2500;
    cv.getContext("2d")!.drawImage(im, 0, 0, cv.width, cv.height);
    const blob: Blob = await new Promise((r) => cv.toBlob((b) => r(b!), "image/png"));
    return new Uint8Array(await blob.arrayBuffer());
  } finally { URL.revokeObjectURL(u); }
}
async function savePng(id: TileId) {
  try {
    save(await pngOf(svgOf(id)), "image/png", `${fname(id)}.png`);
  } catch (e: any) {
    say(F("err_png", { e: e.message ?? e }), true);
  }
}
let rhino: any = null;
async function make3dm(proposal?: any): Promise<Uint8Array> {
  if (!rhino) {
    say(W("load_3dm"));
    const [{ default: init }, { default: wasm }] = await Promise.all([
      import("rhino3dm/rhino3dm.module.js" as any),
      import("rhino3dm/rhino3dm.wasm?url" as any),
    ]);
    rhino = await init({ locateFile: () => wasm });
  }
  const t = performance.now();
  const bytes: Uint8Array = export3dm(state.site, { rhino, proposal });
  say(`.3dm ${(bytes.length / 1048576).toFixed(2)} MB · ${Math.round(performance.now() - t)} ms`);
  return bytes;
}
// ---------- Export set dialog (word table: Xuất bộ tấm): which sheets, SVG | PNG, model / data → one download ----------
const xd = $("xuat");
const xSel = new Set<TileId>(ALL);
let xFmt: "svg" | "png" = "svg";
const xExtra = new Set<string>();
const withProposal = () => mode === "dx" && pv?.step === "chot" && (pv?.p.masses.length ?? 0) > 0;
function xFiles(): string[] {
  const n = xSel.size, f = xFmt.toUpperCase(), out: string[] = [];
  if (n) out.push(F("x_n", { n, f, s: W(state.style === "dark" ? "x_dark" : "x_paper"), l: state.lang.toUpperCase() }));
  if (n && withProposal()) out.push(F("x_pro", { n: PRO_TILES.length + 1 }));
  if (xExtra.has("diagram") && dv) out.push(df("x_dg", en(), { n: dv.keys.length, f: xFmt.toUpperCase() }));
  if (xExtra.has("3dm")) out.push(`${state.site?.id ?? "site"}.3dm`);
  if (xExtra.has("json")) out.push(`${state.site?.id ?? "site"}.site-context.json`);
  return out;
}
/** Number of files the download holds: one file goes out as itself, more go in one .zip. */
const xCount = () => xSel.size * (withProposal() ? 2 : 1) + xExtra.size;
function drawX() {
  const ck = (id: TileId, label: string) => `<label class="ck"><input type="checkbox" data-xt="${id}"${xSel.has(id) ? " checked" : ""} /><span>${esc(label)}</span></label>`;
  $("x-tiles").innerHTML = GROUPS.map(([, nm, rows]) => `<div class="g"><b>${esc(nm[en() ? 1 : 0])}</b>${rows.filter((r) => ALL.includes(r[0] as TileId))
    .map((r) => ck(r[0] as TileId, r[en() ? 2 : 1])).join("")}</div>`).join("") +
    `<div class="g"><b>${W("x_nodata")}</b>${NOD.map((id) => ck(id, TILE_INFO[id].name[state.lang])).join("")}</div>`;
  $("x-tiles").querySelectorAll<HTMLInputElement>("[data-xt]").forEach((i) => i.addEventListener("change", () => {
    const id = i.dataset.xt as TileId;
    i.checked ? xSel.add(id) : xSel.delete(id);
    drawXSum();
  }));
  xd.querySelectorAll<HTMLButtonElement>("[data-fmt]").forEach((b) => b.classList.toggle("on", b.dataset.fmt === xFmt));
  xd.querySelectorAll<HTMLInputElement>("[data-xe]").forEach((i) => (i.checked = xExtra.has(i.dataset.xe!)));
  drawXSum();
}
function drawXSum() {
  const files = xFiles(), n = xCount();
  $("x-sum").innerHTML = files.length ? files.map((x) => `<li>${esc(x)}</li>`).join("") : `<li>${W("x_empty")}</li>`;
  $("x-note").textContent = F("x_note") + (mode === "dx" && !withProposal() && xSel.size ? ` ${F("zip_ht").replace(/^ · /, "")}` : "");
  const go = $<HTMLButtonElement>("x-go");
  go.disabled = n === 0;
  go.textContent = n > 1 ? F("x_go_zip") : n === 1 ? F("x_go_one", { f: xSel.size ? xFmt.toUpperCase() : xExtra.has("3dm") ? ".3dm" : ".json" }) : W("x_empty");
}
function openX(on: boolean) {
  xd.hidden = !on;
  if (on) drawX();
}
$("dl").addEventListener("click", () => state.site && openX(true));
$("x-close").addEventListener("click", () => openX(false));
xd.addEventListener("click", (e) => e.target === xd && openX(false));
document.addEventListener("keydown", (e) => e.key === "Escape" && !xd.hidden && openX(false));
xd.querySelectorAll<HTMLButtonElement>("[data-x]").forEach((b) => b.addEventListener("click", () => {
  xSel.clear();
  if (b.dataset.x === "all") ALL.forEach((id) => xSel.add(id));
  if (b.dataset.x === "cur") xSel.add(state.tile);
  drawX();
}));
xd.querySelectorAll<HTMLButtonElement>("[data-fmt]").forEach((b) => b.addEventListener("click", () => ((xFmt = b.dataset.fmt as "svg" | "png"), drawX())));
xd.querySelectorAll<HTMLInputElement>("[data-xe]").forEach((i) => i.addEventListener("change", () => ((i.checked ? xExtra.add(i.dataset.xe!) : xExtra.delete(i.dataset.xe!)), drawXSum())));
$("x-go").addEventListener("click", async () => {
  if (!state.site || !xCount()) return;
  const go = $<HTMLButtonElement>("x-go");
  go.disabled = true;
  const t = performance.now();
  try {
    const files: { name: string; data: string | Uint8Array }[] = [];
    const ids = ORDER.concat(NOD).filter((id) => xSel.has(id));
    for (const id of ids) files.push({ name: `${fname(id)}.${xFmt}`, data: xFmt === "svg" ? svgOf(id) : await pngOf(svgOf(id)) });
    // Khối đề xuất with locked masses: the sheets that react to the Proposal go in a folder of their own
    if (ids.length && withProposal()) for (const id of [...PRO_TILES, "shadow"] as TileId[]) {
      const svg = pv!.svgOf(id);
      files.push({ name: `${pv!.p.id}/${state.site.id}__${pv!.p.id}__${id}__${state.style}__${state.lang}.${xFmt}`, data: xFmt === "svg" ? svg : await pngOf(svg) });
    }
    if (xExtra.has("diagram") && dv?.s3) files.push({ name: dv.fname(xFmt), data: xFmt === "svg" ? dv.svg() : await dv.png() });
    const P = mode === "dx" && pv?.p.masses.length ? pv.doc() : undefined;
    if (xExtra.has("3dm")) files.push({ name: `${state.site.id}${P ? `__${pv!.p.id}` : ""}.3dm`, data: await make3dm(P) });
    if (xExtra.has("json")) files.push({ name: `${state.site.id}.site-context.json`, data: pyDumps(state.site) });
    const type = (n: string) => (n.endsWith(".svg") ? "image/svg+xml" : n.endsWith(".png") ? "image/png" : n.endsWith(".json") ? "application/json" : "application/octet-stream");
    let out: string, bytes: number;
    if (files.length === 1) {
      out = files[0].name.split("/").pop()!;
      bytes = typeof files[0].data === "string" ? new TextEncoder().encode(files[0].data).length : files[0].data.length;
      save(files[0].data as BlobPart, type(out), out);
    } else {
      const zip = zipStore(files);
      out = `${state.site.id}${withProposal() ? `__${pv!.p.id}` : ""}__${state.style}__${state.lang}.zip`;
      bytes = zip.length;
      save(zip, "application/zip", out);
    }
    say(F("x_done", { f: out, n: files.length, mb: (bytes / 1048576).toFixed(1), ms: Math.round(performance.now() - t) }), false, 4500);
    openX(false);
  } catch (e: any) {
    console.error(e);
    say(F("err_dl", { k: xFmt, e: e.message ?? e }), true);
  } finally { go.disabled = false; }
});

// ---------- Proposal mode (B6; sidebar "Khối đề xuất"): Hiện trạng / Đề xuất ----------
let mode: "ht" | "dx" | "dg" = "ht";
let pv: ProposalView | null = null;
let dv: DiagramView | null = null;
function setMode(m: "ht" | "dx" | "dg") {
  mode = m;
  document.body.dataset.mode = m;
  $("pro").hidden = m !== "dx";
  $("dg").hidden = m !== "dg";
  $("all").hidden = !(m === "ht" && showAll);
  if (m === "dg" && state.site) openDiagram().then((v) => v.proposalChanged());
  if (state.site) drawIndex();
  if (m === "dx" && state.site && !pv) {
    pv = new ProposalView($("pro"), {
      site: state.site, style: () => state.style, lang: () => state.lang, save, say, big: openLbWith, make3dm,
      link: async (p) => withFrame(await encodeLink({ lat: state.point!.lat, lon: state.point!.lon, r: state.r, name: state.point!.name?.vi, p })),
    });
    if (pendingP) { pv.load(pendingP); pendingP = null; }
  }
}
// ---------- Exploded diagram (sidebar "Diagram tách lớp"; "Thêm lớp" on a sheet) ----------
const lockedP = () => (pv && pv.step === "chot" && pv.p.masses.length ? pv.doc() : null);
async function openDiagram(): Promise<DiagramView> {
  if (dv) return dv;
  const { DiagramView } = await import("./diagram/view.ts");
  dv ??= new DiagramView($("dg"), {
    site: state.site, style: () => state.style, lang: () => state.lang, params: (id) => pOf(id), proposal: lockedP,
    siteName: () => siteName(state.point?.name), save, say,
    inSet: () => xExtra.has("diagram"),
    toggleSet: () => { const on = !xExtra.has("diagram"); on ? xExtra.add("diagram") : xExtra.delete("diagram"); say(on ? df("set_on", en(), { f: xFmt.toUpperCase() }) : df("set_off", en())); },
  });
  return dv;
}
/** "Thêm lớp" on a sheet: the sheet joins the diagram (on top); a second click opens the diagram. */
async function addLayer(id: TileId) {
  if (dv?.has(id)) return setMode("dg");
  const v = await openDiagram();
  const n = v.add(id);
  say(df("added", en(), { n: TILE_INFO[id].name[state.lang], k: n }));
  drawHero();
}
/** The link carries the frame next to the Proposal token (?p=…&frame=square; no frame = round). */
function withFrame(url: string): string {
  const u = new URL(url);
  if (state.frame === "square") u.searchParams.set("frame", "square"); else u.searchParams.delete("frame");
  if (PACK !== __DEFAULT_PACK__) u.searchParams.set("pack", PACK); else u.searchParams.delete("pack");
  return u.toString();
}
// a shared link (?p=…) opens the same site + Proposal: pick, cut, then Proposal mode
let pendingP: any = null;
if (params.get("p")) {
  try {
    const L = await decodeLink(params.get("p")!);
    pendingP = L.p;
    if (L.r) (rIn.value = String(L.r)), (state.r = L.r), ($("rv").textContent = sizeText());
    pick(L.lon, L.lat, L.name ? { vi: L.name, en: L.name } : undefined);
    map.jumpTo({ center: [L.lon, L.lat] });
    mode = "dx";
    $("go").click();
  } catch (e: any) { console.error(e); setHint(() => F("err_link", { e: e.message ?? e }), true); }
}

// dev hook for automated checks: window.__iandm.pick(lon, lat, r, name?) then click "go"
(window as any).__iandm = {
  make3dm, json: () => pyDumps(state.site), state, go, svgOf, pv: () => pv, dv: () => dv, setMode, dataTiles: DATA, packs: PACKS, pack: () => PACK, map,
  pick: (lon: number, lat: number, r?: number, name?: string, frame?: "circle" | "square") => {
    if (frame) setFrame(frame);
    if (r) (rIn.value = String(r)), (state.r = r), ($("rv").textContent = sizeText());
    pick(lon, lat, name ? { vi: name, en: name } : undefined);
    map.jumpTo({ center: [lon, lat] });
  },
};
