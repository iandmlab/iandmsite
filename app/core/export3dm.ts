// I&M Site — .3dm export (decision 2026-12-04: planar surfaces for ground / roads / green / water, one file only,
// English layers, Dark colour ramp). Shared core rule: no fs, no network, no clock, no randomness.
//   export3dm(site, { rhino }) → Uint8Array (a Rhino 8 .3dm file)
// `rhino` is an initialised rhino3dm module (McNeel, MIT, WebAssembly). The caller loads it, because loading the
// .wasm is I/O and differs per place: Node `await rhino3dm()`, browser `rhino3dm({ locateFile })`, Worker
// `rhino3dm({ instantiateWasm })` + the no-eval patch (README, ".3dm").
//
// Content (layer tree in LAYERS below):
//   buildings  LOD1 block = footprint extruded to height_m, one layer per height tier (layer name = tier by floors);
//              buildings without a height = flat closed curves. Chosen by `in_frame` like the tiles, kept whole.
//   ground     planar disk, frame + buffer · green / water = planar surfaces · roads = planar surface of
//              site.road_area (centre lines × assumed width, from the pipeline) + the centre lines as curves.
//   z levels   flat surfaces sit a few cm apart so they never flicker: ground −0.10 · green/water −0.05 · roads 0.
//   proposal   (B6) opts.proposal → layer Proposal on: Masses (LOD1 blocks, confidence U, floors / gfa share in user
//              text) + Boundary (closed curve); existing buildings hidden by the boundary go to Existing::Buildings::
//              Hidden by proposal (off). Without a proposal the Proposal layer stays, empty and off.
//   other      frame circle. Metres, local coordinates around the site centre
//              (x east, y north), Earth anchor = site centre. Sources + licences + confidence in Document User Text,
//              and per object (height, confidence, source) in its Attribute User Text.
// Layers get GUIDs derived from the site id; object GUIDs are random (rhino3dm keeps ObjectAttributes.id read-only),
// so two exports are equal in content, not in bytes (tests/export3dm.ts checks content).
import { DEFAULT_METHOD, GLO30_METHOD, isFilled, validate } from "../../schema/index.ts";
import { SiteInvalidError } from "./index.ts";
import { T } from "./i18n.ts";
import { applyProposal } from "./proposal.ts";
import dark from "./styles/dark.json" with { type: "json" };

export type Export3dmOptions = { rhino: any; validate?: boolean; proposal?: unknown };
type Pt = [number, number];
const t = T.en;
const C = dark.color;

/** Layer tree (full paths) and colours: the Dark tile palette, so tall buildings are the brightest on a dark viewport. */
export const LAYERS = {
  existing: { path: "Existing", color: C.text_muted },
  buildings: { path: "Existing::Buildings", color: C.text_muted },
  tiers: t.tiers.map((name, k) => ({ path: `Existing::Buildings::${name}`, color: C.tier[k] })),
  no_height: { path: "Existing::Buildings::No height data", color: C.accent },
  roads: { path: "Existing::Roads", color: C.road_major },
  centre_lines: { path: "Existing::Roads::Centre lines", color: C.text_muted },
  green: { path: "Existing::Green", color: C.green },
  water: { path: "Existing::Water", color: C.water },
  ground: { path: "Existing::Ground", color: C.map_bg },
  frame: { path: "Existing::Frame", color: C.frame },
  proposal: { path: "Proposal", color: "#2c6fe0" },
  masses: { path: "Proposal::Masses", color: "#2c6fe0" },
  boundary: { path: "Proposal::Boundary", color: C.accent },
  hidden: { path: "Existing::Buildings::Hidden by proposal", color: C.text_muted },
};
export const Z = { ground: -0.1, green: -0.05, water: -0.05, roads: 0 };

export function export3dm(site: any, opts: Export3dmOptions): Uint8Array {
  if (opts.validate !== false) {
    const issues = validate(site, "site-context");
    if (issues.length) throw new SiteInvalidError(issues);
    if (opts.proposal) { const pi = validate(opts.proposal, "proposal"); if (pi.length) throw new SiteInvalidError(pi); }
  }
  const P: any = opts.proposal ? applyProposal(site, opts.proposal).proposal : null;
  const hidden = new Set<string>(P?.hidden ?? []);
  const rh = opts.rhino;
  if (!rh?.File3dm) throw new Error("export3dm: opts.rhino must be an initialised rhino3dm module");
  const gid = guid(site.id);
  const doc = new rh.File3dm();
  doc.applicationName = "I&M Site Analysis";
  doc.applicationUrl = "https://github.com/iandmlab/site-analysis";
  doc.applicationDetails = `site-context ${site.schema_version} · ${site.region_pack.id} ${site.region_pack.version}`;

  // units + tolerance + Earth anchor (model origin = site centre)
  const st = doc.settings();
  st.modelUnitSystem = rh.UnitSystem.Meters;
  st.modelAbsoluteTolerance = 0.001;
  const ea = st.earthAnchorPoint;
  ea.earthBasepointLatitude = site.anchor.center.lat;
  ea.earthBasepointLongitude = site.anchor.center.lon;
  ea.modelBasePoint = [0, 0, 0];
  ea.name = site.name.en;
  st.earthAnchorPoint = ea;

  // layers, parents first; each child points at its parent by GUID
  const layers = doc.layers(), made = new Map<string, { index: number; id: string }>();
  const addLayer = (l: { path: string; color: string }, visible = true) => {
    const parts = l.path.split("::");
    const L = new rh.Layer();
    L.name = parts[parts.length - 1];
    L.id = gid(`layer:${l.path}`);
    L.color = rgb(l.color);
    if (parts.length > 1) L.parentLayerId = made.get(parts.slice(0, -1).join("::"))!.id;
    L.visible = visible;
    const index = layers.add(L);
    if (index < 0) throw new Error(`export3dm: Rhino refused layer '${l.path}'`);
    const r = { index, id: L.id };
    made.set(l.path, r);
    return r;
  };
  const Lx = LAYERS;
  addLayer(Lx.existing); addLayer(Lx.buildings);
  const lTier = Lx.tiers.map((l) => addLayer(l));
  const lNone = addLayer(Lx.no_height);
  const lRoads = addLayer(Lx.roads), lCentre = addLayer(Lx.centre_lines);
  const lGreen = addLayer(Lx.green), lWater = addLayer(Lx.water), lGround = addLayer(Lx.ground), lFrame = addLayer(Lx.frame);
  const lHidden = P ? addLayer(Lx.hidden, false) : null;
  addLayer(Lx.proposal, !!P);
  const lMass = P ? addLayer(Lx.masses) : null, lBound = P?.boundary ? addLayer(Lx.boundary) : null;

  const objs = doc.objects();
  const used = new Set<string>();
  const add = (geom: any, layer: { index: number }, name: string, text: Record<string, unknown>) => {
    const a = new rh.ObjectAttributes();
    a.layerIndex = layer.index;
    a.name = name;
    for (const [k, v] of Object.entries(text)) if (v !== null && v !== undefined && v !== "") a.setUserString(k, String(v));
    objs.add(geom, a);
  };
  const byId = (a: any, b: any) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const polys = (g: any): Pt[][][] => (g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : []);

  // buildings in the frame, id order (same as the tile)
  for (const b of site.buildings.filter((b: any) => b.in_frame).sort(byId)) {
    used.add(b.footprint_source);
    if (b.height_source) used.add(b.height_source);
    const info = {
      id: b.id, height_m: b.height_m, tier: b.tier, confidence: b.confidence, area_m2: b.area_m2,
      height_source: b.height_source, height_method: b.height_method, footprint_source: b.footprint_source,
      height_note: b.height_method === GLO30_METHOD ? "at least this high (filled in)" : b.height_method === DEFAULT_METHOD ? "convention, not measured (filled in)" : undefined,
      flag: b.flag,
    };
    for (const rings of polys(b.footprint)) {
      if (hidden.has(b.id)) (b.height_m == null || !b.tier ? rings.forEach((r) => add(curve(rh, r), lHidden!, b.id, info)) : add(extrude(rh, rings, b.height_m, b.id), lHidden!, b.id, info));
      else if (b.height_m == null || !b.tier) rings.forEach((r) => add(curve(rh, r), lNone, b.id, info));
      else add(extrude(rh, rings, b.height_m, b.id), lTier[b.tier - 1], b.id, info);
    }
  }

  // ground: the disk the data covers (frame + buffer)
  if (site.frame.shape === "circle") {
    const R = site.frame.radius_m + site.frame.buffer_m;
    // made on z = 0 and moved as a whole: a plane set lower than its trim circle gives an edge off the surface
    const disk = rh.Brep.createTrimmedPlane(rh.Plane.worldXY(), new rh.Circle(R).toNurbsCurve());
    if (!disk) throw new Error("export3dm: Rhino could not make the ground disk");
    disk.translate([0, 0, Z.ground]);
    add(disk, lGround, `Ground R ${R} m`, { radius_m: R });
    add(new rh.Circle(site.frame.radius_m).toNurbsCurve(), lFrame, `R ${site.frame.radius_m} m`,
      { radius_m: site.frame.radius_m, buffer_m: site.frame.buffer_m });
  } else if (site.frame.shape === "square") {
    // square frame: ground = the square kept (half side R + buffer), frame = the square of half side R
    const sq = (h: number) => { const pl = new rh.Polyline(5); for (const [x, y] of [[h, -h], [h, h], [-h, h], [-h, -h], [h, -h]]) pl.add(x, y, 0); return pl.toPolylineCurve(); };
    const R = site.frame.radius_m + site.frame.buffer_m;
    const ground = rh.Brep.createTrimmedPlane(rh.Plane.worldXY(), sq(R));
    if (!ground) throw new Error("export3dm: Rhino could not make the ground square");
    ground.translate([0, 0, Z.ground]);
    add(ground, lGround, `Ground ${2 * R} × ${2 * R} m`, { half_side_m: R });
    add(sq(site.frame.radius_m), lFrame, `Square ${2 * site.frame.radius_m} × ${2 * site.frame.radius_m} m`,
      { half_side_m: site.frame.radius_m, buffer_m: site.frame.buffer_m });
  }
  // green, water: planar surfaces
  for (const [list, layer, z] of [[site.green, lGreen, Z.green], [site.water, lWater, Z.water]] as const)
    for (const f of [...list].sort(byId)) {
      used.add(f.source);
      for (const rings of polys(f.geometry)) add(planar(rh, rings, z, f.id), layer, `${f.id} ${f.class}`, { id: f.id, class: f.class, source: f.source });
    }
  // roads: road surface (pipeline) + centre lines
  if (site.road_area) {
    const ra = site.road_area;
    used.add(ra.source);
    polys(ra.geometry).forEach((rings, i) => add(planar(rh, rings, Z.roads, `road_area ${i}`), lRoads, `Road surface ${i + 1}`,
      { confidence: ra.confidence, method: ra.method, widths_m: JSON.stringify(ra.widths_m), source: ra.source }));
  }
  for (const f of [...site.roads].sort(byId)) {
    used.add(f.source);
    const g = f.geometry;
    const parts: Pt[][] = g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : [];
    parts.forEach((pts) => add(curve(rh, pts), lCentre, f.name ?? f.id, { id: f.id, class: f.class, level: f.level, name: f.name, source: f.source }));
  }

  // proposal: masses as blocks (confidence U) + the boundary curve
  if (P) {
    const pr: any = opts.proposal;
    for (const m of P.stats.masses) add(extrude(rh, [m.ring], m.height_m, m.id), lMass!, m.label ? `${m.id} ${m.label}` : m.id, {
      proposal: P.id, mass: m.id, label: m.label, confidence: "U", floors: m.floors, height_m: Math.round(m.height_m * 100) / 100,
      area_m2: Math.round(m.area_m2 * 100) / 100, gfa_m2: Math.round(m.gfa_m2 * 100) / 100, floor_height_m: P.floor_height_m, author: pr.author?.kind,
    });
    if (P.boundary) for (const r of P.boundary.coordinates) add(curve(rh, r), lBound!, "Boundary", { proposal: P.id, confidence: "U", area_m2: Math.round((P.stats.boundary_m2 ?? 0) * 100) / 100 });
  }

  // Document User Text: where everything came from, under which licence, how sure
  const sm = site.summary, tot = sm.buildings_in_frame;
  const srcs = site.sources.filter((s: any) => used.has(s.id));
  const put = (k: string, v: string) => doc.strings().set(k, v);
  put("iandmsite.site", `${site.id} · ${site.name.en}`);
  put("iandmsite.units", "metres; local coordinates, origin = site centre, x east, y north");
  put("iandmsite.anchor", `EPSG:${site.anchor.crs.epsg} origin ${site.anchor.crs.origin.join(", ")} · lat ${site.anchor.center.lat}, lon ${site.anchor.center.lon}`);
  put("iandmsite.frame", `${site.frame.shape} ${site.frame.shape === "square" ? `${2 * site.frame.radius_m} × ${2 * site.frame.radius_m}` : `R ${site.frame.radius_m}`} m · buffer ${site.frame.buffer_m} m`);
  put("iandmsite.z_levels", `flat surfaces a few cm apart so they do not flicker: ground ${Z.ground} · green/water ${Z.green} · roads ${Z.roads} m; buildings stand on 0`);
  if (site.road_area) put("iandmsite.road_area", `confidence ${site.road_area.confidence} · ${site.road_area.method} · widths (m) ${Object.entries(site.road_area.widths_m).map(([k, v]) => `${k} ${v}`).join(", ")}`);
  put("iandmsite.region_pack", `${site.region_pack.id} ${site.region_pack.version}`);
  put("iandmsite.licenses", [...new Set(srcs.map((s: any) => s.license))].join(", "));
  srcs.forEach((s: any) => put(`iandmsite.source.${s.id}`, [s.name, s.release, s.license, s.attribution, s.url].filter(Boolean).join(" · ")));
  const filled = site.buildings.filter((b: any) => b.in_frame && isFilled(b)).length;
  put("iandmsite.confidence", `${t.confidence}: ` +
    (["A", "B", "C", "D"] as const).filter((k) => sm.by_confidence[k] > 0).map((k) => `${k} ${sm.by_confidence[k]}`).join(" · ") +
    ` · ${sm.buildings_with_height}/${tot} ${t.with_height}` + (filled ? ` (${filled} ${t.fill.short})` : ""));
  if (P) {
    const st = P.stats;
    put("iandmsite.proposal", `${P.id}${P.name ? ` · ${P.name}` : ""} · confidence U (user input, unverified) · ${st.masses.length} masses · floor area ${Math.round(st.gfa_m2)} m² (overlaps counted once per floor; plain sum ${Math.round(st.gfa_sum_m2)}) · ` +
      `${st.boundary_m2 ? `boundary ${Math.round(st.boundary_m2)} m² · FAR ${st.far!.toFixed(2)} · coverage ${(st.coverage! * 100).toFixed(1)} % · ` : ""}tallest ${st.max_h.toFixed(1)} m · ${P.hidden.length} existing buildings hidden (layer '${Lx.hidden.path}', off)`);
  }
  put("iandmsite.counts", ["1", "2", "3", "4", "5", "none"].map((k) => `${k === "none" ? "none" : "tier" + k} ${sm.by_tier[k]}`).join(" · "));
  const write = new rh.File3dmWriteOptions();
  write.version = 7;            // Rhino 7 cannot read a version 8 file; Rhino 8 reads both
  return doc.toByteArrayOptions(write);
}

/** Closed or open polyline curve on z = 0 (shifted by -o: profile-plane coordinates for an extrusion). */
function curve(rh: any, pts: Pt[], o: Pt = [0, 0]) {
  const pl = new rh.Polyline(pts.length);
  for (const [x, y] of pts) pl.add(x - o[0], y - o[1], 0);
  return pl.toPolylineCurve();
}

/** LOD1 block: footprint (outer ring + holes) extruded straight up by h. Rhino stores extrusion profiles in the
 * profile plane, not in world space, so the path runs up from the first vertex with "up" = +y: that plane is the
 * world XY plane moved to that vertex, and the profiles are passed in those coordinates. Outer ring counter-clockwise
 * and holes clockwise, as Rhino expects. */
function extrude(rh: any, rings: Pt[][], h: number, id: string) {
  const o = rings[0][0];
  const ex = new rh.Extrusion();
  const ok = ex.setPathAndUp([o[0], o[1], 0], [o[0], o[1], h], [0, 1, 0]) &&
    ex.setOuterProfile(curve(rh, orient(rings[0], true), o), true) &&
    rings.slice(1).every((r) => ex.addInnerProfile(curve(rh, orient(r, false), o)));
  if (!ok) throw new Error(`export3dm: Rhino could not extrude ${id}`);
  return ex;
}

/** Planar surface with holes at height z: rhino3dm cannot trim a plane by several loops, but an extrusion can carry
 * holes, so build a 1 m one and keep its top cap (normal +z), moved down to z. */
function planar(rh: any, rings: Pt[][], z: number, id: string) {
  const br = extrude(rh, rings, 1, id).toBrep(true), F = br.faces();
  for (let i = 0; i < F.count; i++) {
    const face = F.get(i).duplicateFace(false), bb = face.getBoundingBox();
    if (Math.abs(bb.min[2] - 1) < 1e-9 && Math.abs(bb.max[2] - 1) < 1e-9) {
      face.translate([0, 0, z - 1]);
      return face;
    }
  }
  throw new Error(`export3dm: no top face for ${id}`);
}

/** Ring with the wanted turning direction (shoelace sign). */
function orient(r: Pt[], ccw: boolean): Pt[] {
  let a = 0;
  for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
  return (a > 0) === ccw ? r : [...r].reverse();
}

/** "#rrggbb" → Rhino colour object. */
function rgb(hex: string) {
  const v = parseInt(hex.slice(1), 16);
  return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255, a: 255 };
}

/** GUID from a seed + key: FNV-1a over 4 lanes → 128 bits, version 5 / RFC 4122 variant bits set. Not crypto, only stable. */
function guid(seed: string) {
  return (key: string) => {
    const s = `${seed}/${key}`;
    const h = [0x811c9dc5, 0x01000193 ^ 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35];
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      for (let j = 0; j < 4; j++) h[j] = Math.imul(h[j] ^ (c + j * 131), 0x01000193) >>> 0;
    }
    for (let j = 0; j < 4; j++) h[j] = Math.imul(h[j] ^ (h[(j + 1) & 3] >>> 13), 0x5bd1e995) >>> 0;
    const x = h.map((v) => v.toString(16).padStart(8, "0")).join("").split("");
    x[12] = "5";
    x[16] = ((parseInt(x[16], 16) & 3) | 8).toString(16);
    const z = x.join("");
    return `${z.slice(0, 8)}-${z.slice(8, 12)}-${z.slice(12, 16)}-${z.slice(16, 20)}-${z.slice(20)}`;
  };
}
