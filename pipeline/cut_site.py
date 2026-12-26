"""Cắt một khu đất từ Region pack đã phát hành → Site context model (bản Python của M6, dùng cho mẫu kiểm B3).

Đọc GeoParquet của gói (lọc theo cột bbox), đổi về mét cục bộ quanh tâm (UTM 48N, làm tròn cm), giữ phần tử chạm
khung + đệm (R × 1,1) như bản thử nghiệm trước đó, rồi dựng đúng khuôn site-context (như convert_sample.py).
Khác convert_sample.py: chiều cao, mức tin, bậc, tên đường, bề rộng đường lấy thẳng từ gói (M2/M3), không tính lại.

Chạy (từ gốc repo):
  py -3.12 pipeline/cut_site.py <thư mục gói> [--id hcm-ben-thanh --lat 10.7725 --lon 106.698 --r 400] [--frame square] [--out <file>]
Khung: tròn (mặc định, R = bán kính) hoặc vuông (--frame square, R = nửa cạnh, cạnh theo trục Bắc–Nam / Đông–Tây
của lưới UTM cục bộ, không xoay). Vùng giữ = cùng hình, R × 1,1.
Mặc định ghi schema/samples/site-context.ben-thanh.json (mẫu npm test) + sao manifest gói vào schema/samples/.
"""
import argparse, json, math, shutil, sys
from collections import Counter
from pathlib import Path
import numpy as np
import shapely
from shapely.geometry import Point, mapping
from shapely.ops import unary_union
from pyproj import Transformer

sys.path.insert(0, str(Path(__file__).parent))
from config import ROOT, SCHEMA_VERSION, SOURCES, ROAD_WIDTH, EAST_LIMIT_LON, EAST_LIMIT_MSG, GONE_FLAG, duck  # noqa: E402

BUFFER = 0.1
ROAD_CLASSES = {"motorway", "trunk", "primary", "secondary", "tertiary", "residential", "living_street", "unclassified",
                "service", "pedestrian", "footway", "steps", "path", "track", "cycleway", "bridleway", "sidewalk",
                "crosswalk", "unknown"}
SITE_SOURCES = ("overture-buildings", "overture-transportation", "overture-base", "overture-places", "google-open-buildings-25d", "era5-open-meteo",
                "meta-canopy-height", "copernicus-dem-glo30")
TERRAIN_STEP = 30          # m, lưới địa hình cục bộ (DEM 30 m)
TERRAIN_METHOD = ("Copernicus GLO-30 DSM, ground = min filter 150 m + mean 3x3 (removes buildings / trees smaller than the window), "
                  "bilinear to a local 30 m grid")


def dem_grid(pts, E, inv, ox, oy):
    """Lưới cục bộ bước TERRAIN_STEP từ −E tới E (hai trục), nội suy song tuyến từ lưới DEM (điểm row/col của gói).
    Bản TS: app/cut/cut.ts demGrid() — cùng thứ tự phép tính."""
    if not pts:
        return None
    z = {(int(rw), int(cl)): zg for rw, cl, zg, _, _ in pts}
    colx, rowy = {}, {}
    for rw, cl, _, x, y in pts:
        colx[int(cl)] = x; rowy[int(rw)] = y
    cols = sorted(colx); rows = sorted(rowy)          # rows tăng = đi về nam (y giảm)
    xs = [colx[c] for c in cols]; ys = [rowy[r] for r in rows]
    n = int(round(2 * E / TERRAIN_STEP)) + 1
    out = []
    for j in range(n):
        for i in range(n):
            lx, ly = -E + i * TERRAIN_STEP, -E + j * TERRAIN_STEP
            lo, la = inv.transform(lx + ox, ly + oy)
            out.append(bilinear(z, cols, rows, xs, ys, lo, la))
    return dict(source="copernicus-dem-glo30", method=TERRAIN_METHOD, confidence="D", step_m=TERRAIN_STEP,
                x0=-E, y0=-E, nx=n, ny=n, z=out)


def bilinear(z, cols, rows, xs, ys, lo, la):
    import bisect
    a = bisect.bisect_right(xs, lo) - 1                # cột trái: xs[a] <= lo < xs[a+1]
    neg = [-y for y in ys]                             # ys giảm theo row → tìm trên −y
    b = bisect.bisect_right(neg, -la) - 1              # hàng trên: ys[b] >= la > ys[b+1]
    if a < 0 or b < 0 or a + 1 >= len(xs) or b + 1 >= len(ys):
        return None
    k = [(rows[b], cols[a]), (rows[b], cols[a + 1]), (rows[b + 1], cols[a]), (rows[b + 1], cols[a + 1])]
    if any(q not in z or z[q] is None for q in k):
        return None
    tx = (lo - xs[a]) / (xs[a + 1] - xs[a])
    ty = (ys[b] - la) / (ys[b] - ys[b + 1])
    v = z[k[0]] * (1 - tx) * (1 - ty) + z[k[1]] * tx * (1 - ty) + z[k[2]] * (1 - tx) * ty + z[k[3]] * tx * ty
    return round(v, 1)


def only(g, dim):
    """Giữ phần có đúng số chiều (1 đường, 2 mặt): cắt sát vòng tròn có thể sinh điểm / đoạn thừa → GeometryCollection
    (schema không nhận). Trả None nếu không còn gì. Bản TS: app/cut/cut.ts only()."""
    if g.geom_type != "GeometryCollection":
        return g if g.geom_type.endswith("Polygon" if dim == 2 else "LineString") else None
    parts = []

    def walk(x):
        if x.geom_type == "GeometryCollection":
            for y in x.geoms:
                walk(y)
        elif dim == 2 and x.geom_type in ("Polygon", "MultiPolygon"):
            parts.extend([x] if x.geom_type == "Polygon" else list(x.geoms))
        elif dim == 1 and x.geom_type in ("LineString", "MultiLineString"):
            parts.extend([x] if x.geom_type == "LineString" else list(x.geoms))
    walk(g)
    if not parts:
        return None
    if len(parts) == 1:
        return parts[0]
    return shapely.MultiPolygon(parts) if dim == 2 else shapely.MultiLineString(parts)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("pack"); ap.add_argument("--id", default="hcm-ben-thanh")
    ap.add_argument("--name-vi", default="Chợ Bến Thành, Quận 1, TP.HCM"); ap.add_argument("--name-en", default="Ben Thanh Market, District 1, HCMC")
    ap.add_argument("--lat", type=float, default=10.7725); ap.add_argument("--lon", type=float, default=106.698)
    ap.add_argument("--r", type=float, default=400); ap.add_argument("--out")
    ap.add_argument("--frame", choices=("circle", "square"), default="circle")
    a = ap.parse_args()
    pack = Path(a.pack); man = json.loads((pack / "manifest.json").read_text(encoding="utf-8"))
    r, lat, lon = a.r, a.lat, a.lon
    epsg = 32600 + int((lon + 180) // 6) + 1
    tf = Transformer.from_crs(4326, epsg, always_xy=True)
    ox, oy = tf.transform(lon, lat)
    to_loc = lambda gs: shapely.transform(gs, lambda xy: np.round(np.column_stack(tf.transform(xy[:, 0], xy[:, 1])) - [ox, oy], 2))
    if a.frame == "square":                                  # vuông: cùng thứ tự đỉnh với app/cut/cut.ts squareRing()
        h = r * (1 + BUFFER)
        keep, frame = shapely.box(-h, -h, h, h), shapely.box(-r, -r, r, r)
    else:
        keep = Point(0, 0).buffer(r * (1 + BUFFER), 64)      # vùng giữ (như chuan_bi.py)
        frame = Point(0, 0).buffer(r, 256)
    deg = r * (1 + BUFFER) / 111320 * 1.05; dl = deg / math.cos(math.radians(lat))
    if lon + dl > EAST_LIMIT_LON:                            # không cắt khu đất phía đông 109,5°E
        raise SystemExit(EAST_LIMIT_MSG)
    con = duck()

    def read(lay, cols):
        return con.execute(f"""SELECT {cols}, ST_AsWKB(geometry) AS g FROM '{(pack / f'{lay}.parquet').as_posix()}'
            WHERE bbox.xmin < {lon + dl} AND bbox.xmax > {lon - dl} AND bbox.ymin < {lat + deg} AND bbox.ymax > {lat - deg}
            ORDER BY id""").fetchall()

    # nhà: giữ nguyên footprint nếu chạm vùng giữ
    has = lambda lay: (pack / f"{lay}.parquet").exists()
    bcols = {r[0] for r in con.execute(f"DESCRIBE SELECT * FROM '{(pack / 'buildings.parquet').as_posix()}'").fetchall()}
    use_cols = "use, use_source, use_confidence" if "use" in bcols else "NULL, NULL, NULL"   # gói trước B5 đợt 2: không có công năng
    flag_col = f"CASE WHEN flag = '{GONE_FLAG}' THEN flag END" if "copernicus-dem-glo30" in next(l["sources"] for l in man["layers"] if l["id"] == "buildings") else "NULL"   # gói trước bước lọc: không có cờ này
    rows = read("buildings", f"id, area_m2, height_m, tier, confidence, height_source, height_method, {use_cols}, {flag_col} AS gone")
    gl = to_loc(shapely.from_wkb([bytes(x[-1]) for x in rows]))
    buildings = []
    for x, g in zip(rows, gl):
        if g.is_empty or not g.intersects(keep):
            continue
        oid, area, h, t, conf, hs, hm, use, us, uc, gone, _ = x
        rec = dict(id=f"b{len(buildings) + 1:04d}", footprint=mapping(g), area_m2=round(g.area, 2), height_m=h, tier=t,
                   confidence=conf, height_source=hs, footprint_source="overture-buildings", in_frame=bool(g.intersects(frame)))
        if hm:
            rec["height_method"] = hm
        if gone:
            rec["flag"] = gone
        if use:
            rec.update(use=use, use_source=us, use_confidence=uc)
        buildings.append(rec)

    # đường / xanh / nước: cắt theo vùng giữ
    def clip(lay, cols, dim):
        rows = read(lay, cols)
        gs = to_loc(shapely.from_wkb([bytes(x[-1]) for x in rows]))
        out = []
        for x, g in zip(rows, gs):
            gi = shapely.set_precision(g.intersection(keep), 0)
            if not gi.is_empty and (gi := only(gi, dim)) is not None:
                out.append((x, gi))
        return out

    roads, widths, measured = [], {}, 0
    for (oid, cls, lv, name, wm, ws, _), g in clip("roads", "id, class, level, name, width_m, width_source", 1):
        cls = cls if cls in ROAD_CLASSES else "unknown"
        roads.append(dict(id=f"r{len(roads) + 1:04d}", **{"class": cls}, level=int(lv), name=name, geometry=mapping(g),
                          source="overture-transportation", _w=wm))
        if ws == "overture-width":
            measured += 1
        else:
            widths[cls] = ROAD_WIDTH.get(cls, 5)
    green = [dict(id=f"g{i:03d}", **{"class": c}, geometry=mapping(g), source="overture-base")
             for i, ((oid, c, _), g) in enumerate(clip("green", "id, class", 2), 1)]
    water = [dict(id=f"w{i:03d}", **{"class": c or s}, geometry=mapping(g), source="overture-base")
             for i, ((oid, s, c, _), g) in enumerate(clip("water", "id, subtype, class", 2), 1)]

    ra = unary_union([shapely.geometry.shape(x["geometry"]).buffer(x["_w"] / 2, 8) for x in roads])
    ra = shapely.set_precision(ra.intersection(keep).simplify(0.05), 0.01)
    for x in roads:
        x.pop("_w")
    method = "centre line buffered by assumed width per class, merged, cut to frame + buffer"
    if measured:
        method += f"; {measured} segment(s) use the Overture width_rules value instead"
    ra = None if ra.is_empty else only(ra, 2)          # không có đường nào trong tầm (rìa gói): bỏ road_area
    road_area = None if ra is None else dict(geometry=mapping(ra), method=method, widths_m=dict(sorted(widths.items())), confidence="C",
                     source="overture-transportation")

    lmj = json.loads((pack / "landmarks.json").read_text(encoding="utf-8"))
    landmarks = []
    for it in lmj["items"]:
        x, y = tf.transform(it["lon"], it["lat"])
        p = [round(x - ox, 1), round(y - oy, 1)]
        if Point(p).within(keep):
            landmarks.append(dict(id=it["id"], name=it["name"], kind=it["kind"], position=p, source=lmj["source"],
                                  confidence=lmj["confidence"], curated_by=lmj["curated_by"],
                                  note=f"Overture place '{it['overture_name']}' (confidence {it['overture_confidence']}); chưa duyệt vị trí"))

    # wind: nearest ERA5 point of the pack (equirectangular km; same formula in app/cut/cut.ts)
    wind = None
    wf = pack / "wind.json"
    if wf.exists():
        wj = json.loads(wf.read_text(encoding="utf-8"))
        def km(pt):
            return math.hypot((pt["lon"] - a.lon) * math.cos(math.radians(a.lat)) * 111.32, (pt["lat"] - a.lat) * 110.57)
        best = min(wj["points"], key=lambda pt: (km(pt), pt["lon"], pt["lat"]))
        wind = dict(source=wj["source"], years=wj["years"], height_m=wj["height_m"], directions=wj["directions"],
                    direction_convention=wj["direction_convention"], speed_bins_ms=wj["speed_bins_ms"], calm_below_ms=wj["calm_below_ms"],
                    seasons=wj["seasons"], cell=dict(lon=best["lon"], lat=best["lat"], cell_deg=best["cell_deg"]),
                    distance_km=round(km(best), 1), roses=best["roses"])

    # ---- B5 đợt 2: công trình công cộng · tán cây · địa hình (gói cũ không có thì bỏ) ----
    facilities = None
    if has("facilities"):
        facilities = []
        rows = read("facilities", "id, kind, name, source, confidence, px, py")
        gs = to_loc(shapely.from_wkb([bytes(x[-1]) for x in rows]))
        for (oid, kind, name, src, cf, px, py, _), g in zip(rows, gs):
            x, y = tf.transform(px, py)
            pos = [round(x - ox, 1), round(y - oy, 1)]
            if not Point(pos).within(keep):
                continue
            rec = dict(id=f"f{len(facilities) + 1:03d}", kind=kind, name=name)
            if g.geom_type in ("Polygon", "MultiPolygon"):
                rec["geometry"] = mapping(g)
            rec.update(position=pos, source=src, confidence=cf)
            facilities.append(rec)
    trees = None
    if has("trees"):
        trees = [dict(id=f"t{i:04d}", band=int(bd), geometry=mapping(g), source="meta-canopy-height")
                 for i, ((oid, bd, _), g) in enumerate(clip("trees", "id, band", 2), 1)]
    terrain = None
    if has("terrain"):
        E = math.ceil(r * (1 + BUFFER) / TERRAIN_STEP) * TERRAIN_STEP
        hd = (E + 2 * TERRAIN_STEP) / 110570; hl = (E + 2 * TERRAIN_STEP) / (111320 * math.cos(math.radians(lat)))
        pts = con.execute(f"""SELECT row, col, z_ground, ST_X(geometry), ST_Y(geometry) FROM '{(pack / 'terrain.parquet').as_posix()}'
            WHERE bbox.xmin < {lon + hl} AND bbox.xmax > {lon - hl} AND bbox.ymin < {lat + hd} AND bbox.ymax > {lat - hd}""").fetchall()
        terrain = dem_grid(pts, E, Transformer.from_crs(epsg, 4326, always_xy=True), ox, oy)

    inb = [b for b in buildings if b["in_frame"]]
    cc = Counter(b["confidence"] for b in inb); tc = Counter(b["tier"] for b in inb)
    summary = dict(buildings_total=len(buildings), buildings_in_frame=len(inb),
                   buildings_with_height=sum(1 for b in inb if b["height_m"] is not None),
                   by_confidence={k: cc.get(k, 0) for k in "ABCD"},
                   by_tier={**{str(k): tc.get(k, 0) for k in range(1, 6)}, "none": tc.get(None, 0)},
                   roads_named=sum(1 for x in roads if x["name"]))
    site = dict(kind="site-context", schema_version=SCHEMA_VERSION, id=a.id, name={"vi": a.name_vi, "en": a.name_en},
                anchor=dict(center=dict(lat=lat, lon=lon), crs=dict(epsg=epsg, origin=[round(ox, 2), round(oy, 2)]), units="m"),
                frame=dict(shape=a.frame, radius_m=r, buffer_m=round(r * BUFFER, 2)),
                region_pack={"id": man["id"], "version": man["version"]},
                **({"place": {k: man["analysis"][k] for k in ("country", "timezone", "utc_offset_min")}} if man.get("analysis") else {}),
                sources=[s for s in SOURCES if s["id"] in SITE_SOURCES and (s["id"] != "era5-open-meteo" or wind)
                         and (s["id"] != "meta-canopy-height" or trees is not None) and (s["id"] != "copernicus-dem-glo30" or terrain or any(b["height_source"] == s["id"] for b in buildings))], buildings=buildings, roads=roads, green=green, water=water,
                **({"road_area": road_area} if road_area else {}), landmarks=landmarks, **({"wind": wind} if wind else {}),
                **({"facilities": facilities} if facilities is not None else {}), **({"trees": trees} if trees is not None else {}),
                **({"terrain": terrain} if terrain else {}), summary=summary)
    out = Path(a.out) if a.out else ROOT / "schema" / "samples" / "site-context.ben-thanh.json"
    out.write_text(json.dumps(site, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    if not a.out:
        shutil.copy(pack / "manifest.json", ROOT / "schema" / "samples" / f"region-pack.{man['id']}-{man['version'].split('-')[-1]}.json")
    print(f"{a.id} từ gói {man['id']} {man['version']}: nhà {len(buildings)} (trong khung {len(inb)}) · tin trong khung "
          f"{dict(sorted(cc.items()))} · bậc {summary['by_tier']} · có h {summary['buildings_with_height']} · đường {len(roads)} "
          f"(có tên {summary['roads_named']}, bề rộng Overture {measured}) · xanh {len(green)} nước {len(water)} · địa danh {len(landmarks)} "
          f"· công năng {sum(1 for b in buildings if b.get('use'))} · công trình {len(facilities or [])} · tán {len(trees or [])} "
          f"· địa hình {terrain['nx'] if terrain else 0}² · {out.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
