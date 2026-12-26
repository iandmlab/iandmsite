"""M1 · Tải theo ô lưới, ghi phiên bản nguồn.

Vùng (ranh Overture divisions 2025) → các ô tải 0,1° chạm vùng → mỗi ô × mỗi lớp một truy vấn S3 (Overture,
phiên bản cố định ở config) → work/<scope>/m1/<lớp>/<ô>.parquet. Phần tử thuộc ô theo TÂM bbox (không trùng giữa ô).
Ô đã có file thì bỏ qua → chạy lại tiếp được khi đứt mạng. Ghi m1/fetch.json: phiên bản, số phần tử, byte, giây từng ô.

Chạy: py -3.12 pipeline/m1_fetch.py core|full
"""
import json, math, sys, time
from pathlib import Path
from shapely import wkb, prepared
from shapely.geometry import box, mapping, shape
from shapely.ops import unary_union

sys.path.insert(0, str(Path(__file__).parent))
import config  # noqa: E402
from config import (DATA, FETCH_CELL, HCM_REGION, CORE_WARDS, XANH, EAST_LIMIT_LON, EAST_LIMIT_MSG, EAST_LIMIT_MSG_EN, msg, region_spec,
                    PLACE_MIN_FETCH, CHM_URL, CHM_ZOOM, DEM_URL, duck)  # noqa: E402

LAYERS = {
    # lớp: (theme, type, cột, điều kiện thêm)
    "buildings": ("buildings", "building",
                  "id, ST_AsWKB(geometry) geom, height, num_floors, subtype, class, sources[1].dataset ds, "
                  "names.primary AS name, is_underground", ""),
    "roads": ("transportation", "segment",
              "id, ST_AsWKB(geometry) geom, class, subclass, names.primary AS name, "
              "list_filter(width_rules, lambda w: w.between IS NULL)[1].value AS width_src", "AND subtype = 'road'"),
    "green": ("base", "land_use", "id, ST_AsWKB(geometry) geom, subtype, class",
              "AND class IN (" + ",".join(f"'{c}'" for c in XANH) + ")"),
    "water": ("base", "water", "id, ST_AsWKB(geometry) geom, subtype, class", ""),
    # B5 đợt 2: công năng nhà (Building use) + công trình công cộng (Public facilities)
    # places: chỉ điểm còn hoạt động, confidence ≥ PLACE_MIN_FETCH (lọc chặt hơn ở M3b, config.PLACE_MIN_CONF)
    "places": ("places", "place",
               "id, ST_AsWKB(geometry) geom, names.primary AS name, confidence, taxonomy.primary AS cat, "
               "taxonomy.hierarchy[1] AS top, basic_category AS basic",
               f"AND confidence >= {PLACE_MIN_FETCH} AND coalesce(operating_status, 'open') = 'open'"),
    # land_use đủ lớp (green ở trên chỉ giữ lớp xanh): thửa trường, y tế, tôn giáo… cho Public facilities
    "landuse": ("base", "land_use", "id, ST_AsWKB(geometry) geom, subtype, class, names.primary AS name",
                "AND ST_GeometryType(geometry) IN ('POLYGON', 'MULTIPOLYGON')"),
}


def work(scope):
    w = DATA / "work" / scope
    w.mkdir(parents=True, exist_ok=True)
    return w


def region(scope, con=None):
    """Ranh vùng (WGS84) + bảng phường→quận cũ cho khu lõi. Cache ở work/<scope>/region.geojson."""
    f = work(scope) / "region.geojson"
    if f.exists():
        d = json.loads(f.read_text(encoding="utf-8"))
        return shape(d["geometry"]), d["properties"]
    con = con or duck()
    if scope not in ("core", "full"):
        return region_tinh(scope, con, f)
    t = time.perf_counter()
    rows = con.execute(f"""SELECT names.primary, subtype, class, ST_AsWKB(geometry) FROM
        read_parquet('{config.OVERTURE}/theme=divisions/type=division_area/*', hive_partitioning=1)
        WHERE country = 'VN' AND ((subtype = 'region' AND names.primary = '{HCM_REGION}' AND class = 'land')
                                  OR subtype = 'locality')""").fetchall()
    hcm = next(wkb.loads(bytes(g)) for n, s, c, g in rows if s == "region")
    ph = prepared.prep(hcm)
    wards = {n: wkb.loads(bytes(g)) for n, s, c, g in rows if s == "locality" and ph.contains(wkb.loads(bytes(g)).representative_point())}
    props = dict(source="overture-divisions", release=config.OVERTURE_RELEASE, region=HCM_REGION, fetch_s=round(time.perf_counter() - t, 1))
    if scope == "core":
        parts, table = [], {}
        for q, names in CORE_WARDS.items():
            for n in names:
                g = wards[f"Phường {n}"]
                parts.append(g); table[f"Phường {n}"] = q
        geom = unary_union(parts)
        props["wards"] = table
    else:
        geom = hcm
        props["wards_total"] = len(wards)
    geom = clip_east(geom, props)
    f.write_text(json.dumps(dict(type="Feature", properties=props, geometry=mapping(geom)), ensure_ascii=False), encoding="utf-8")
    # phường (cả vùng) để M3 đếm độ phủ theo phường / quận cũ
    (work(scope) / "wards.geojson").write_text(json.dumps(dict(type="FeatureCollection", features=[
        dict(type="Feature", properties=dict(name=n), geometry=mapping(g)) for n, g in wards.items()
        if geom.intersects(g)]), ensure_ascii=False), encoding="utf-8")
    return geom, props


def region_tinh(scope, con, f):
    """Phạm vi tỉnh (run.py --tinh / --tam, spec ở work/<scope>/scope.json): ranh tỉnh Overture divisions (đất liền, mã
    ISO 3166-2) ∩ khung ô (nếu dựng một phần) · phường / xã chạm phạm vi để M3 đếm độ phủ."""
    spec = region_spec(scope)
    if spec.get("kind") == "box":                  # ô ngoài Việt Nam (run.py box_scope): vùng = khung ô, không có phường
        props = dict(source="box", region=spec["region"], code=spec["code"], clip=spec["clip"], wards_total=0,
                     release=config.OVERTURE_RELEASE, fetch_s=0.0)
        geom = clip_east(box(*spec["clip"]), props)
        f.write_text(json.dumps(dict(type="Feature", properties=props, geometry=mapping(geom)), ensure_ascii=False), encoding="utf-8")
        (work(scope) / "wards.geojson").write_text(json.dumps(dict(type="FeatureCollection", features=[])), encoding="utf-8")
        return geom, props
    t = time.perf_counter()
    rows = con.execute(f"""SELECT ST_AsWKB(geometry) FROM read_parquet('{config.OVERTURE}/theme=divisions/type=division_area/*', hive_partitioning=1)
        WHERE country = 'VN' AND subtype = 'region' AND class = 'land' AND region = '{spec['code']}'""").fetchall()
    if not rows:
        raise SystemExit(msg(f"Không thấy ranh tỉnh {spec['code']} trong Overture divisions {config.OVERTURE_RELEASE}",
                             f"No boundary for province {spec['code']} in Overture divisions {config.OVERTURE_RELEASE}"))
    prov = unary_union([wkb.loads(bytes(g)) for (g,) in rows])
    geom = prov.intersection(box(*spec["clip"])) if spec.get("clip") else prov
    if geom.is_empty:
        raise SystemExit(msg(f"Khung {spec['clip']} không chạm tỉnh {spec['region']}",
                             f"Box {spec['clip']} does not touch the province {spec['region']}"))
    x0, y0, x1, y1 = geom.bounds
    rows = con.execute(f"""SELECT names.primary, ST_AsWKB(geometry) FROM read_parquet('{config.OVERTURE}/theme=divisions/type=division_area/*', hive_partitioning=1)
        WHERE country = 'VN' AND subtype = 'locality' AND bbox.xmin < {x1} AND bbox.xmax > {x0} AND bbox.ymin < {y1} AND bbox.ymax > {y0}""").fetchall()
    pp = prepared.prep(prov)
    wards = {n: g for n, g in ((n, wkb.loads(bytes(g))) for n, g in rows) if pp.contains(g.representative_point())}
    props = dict(source="overture-divisions", release=config.OVERTURE_RELEASE, region=spec["region"], code=spec["code"],
                 clip=spec.get("clip"), wards_total=len(wards), fetch_s=round(time.perf_counter() - t, 1))
    geom = clip_east(geom, props)
    f.write_text(json.dumps(dict(type="Feature", properties=props, geometry=mapping(geom)), ensure_ascii=False), encoding="utf-8")
    (work(scope) / "wards.geojson").write_text(json.dumps(dict(type="FeatureCollection", features=[
        dict(type="Feature", properties=dict(name=n), geometry=mapping(g)) for n, g in wards.items()
        if geom.intersects(g)]), ensure_ascii=False), encoding="utf-8")
    return geom, props


def clip_east(geom, props):
    """Bỏ phần ranh vùng phía đông EAST_LIMIT_LON (config.py); không còn gì thì dừng."""
    if geom.bounds[2] <= EAST_LIMIT_LON:
        return geom
    w, s, e, n = geom.bounds
    kept = geom.intersection(box(min(w, EAST_LIMIT_LON) - 1, s - 1, EAST_LIMIT_LON, n + 1))
    if kept.is_empty:
        raise SystemExit(msg(EAST_LIMIT_MSG, EAST_LIMIT_MSG_EN))
    props["clipped_east_of_lon"] = EAST_LIMIT_LON
    print(msg(f"M1: bỏ phần ranh vùng phía đông {EAST_LIMIT_LON}°E",
                  f"M1: dropped the part of the boundary east of {EAST_LIMIT_LON}°E"), flush=True)
    return kept


def cells(geom):
    w, s, e, n = geom.bounds
    out = []
    for i in range(math.floor(w / FETCH_CELL), math.floor(e / FETCH_CELL) + 1):
        for j in range(math.floor(s / FETCH_CELL), math.floor(n / FETCH_CELL) + 1):
            c = box(i * FETCH_CELL, j * FETCH_CELL, (i + 1) * FETCH_CELL, (j + 1) * FETCH_CELL)
            if c.intersects(geom):
                out.append((f"{i}_{j}", c))
    return out


def quadkey(lon, lat, z):
    n = 2 ** z
    x = int((lon + 180) / 360 * n)
    y = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
    return "".join(str((1 if x & (1 << (i - 1)) else 0) + (2 if y & (1 << (i - 1)) else 0)) for i in range(z, 0, -1))


def canopy_tiles(bounds):
    """Canopy rasters (z9 quadkeys) under the corners of one download cell, or of the part of it inside the area."""
    x0, y0, x1, y1 = bounds
    return sorted({quadkey(x, y, CHM_ZOOM) for x in (x0, x1) for y in (y0, y1)})


def dem_tiles(bounds, pad=0.02):
    """Every 1 degree terrain tile of the area plus the padding of M3b terrain (VN: north, east)."""
    w, s, e, n = bounds
    return [f"N{y:02d}_00_E{x:03d}_00" for y in range(math.floor(s - pad), math.floor(n + pad) + 1)
            for x in range(math.floor(w - pad), math.floor(e + pad) + 1)]


def rasters(geom):
    """B5 đợt 2: ô raster phủ vùng — tán cây Meta (quadkey z9, ~78 km, GeoTIFF 1 m, ~400 MB/ô) và Copernicus DEM
    GLO-30 (ô 1°). Tải nguyên ô vào data/work/src/ (dùng chung mọi phạm vi), có rồi thì bỏ qua."""
    import urllib.error, urllib.request
    # cell by cell, not from the corners of the whole area: a province is wider than several rasters
    parts = [c.intersection(geom) for _, c in cells(geom)]
    chm = sorted({q for p in parts if p.area > 0 for q in canopy_tiles(p.bounds)})
    dem = dem_tiles(geom.bounds)   # DEM theo vùng + đệm 0,02° như M3b terrain (vùng sát đường độ chẵn cần cả ô bên kia)
    jobs = [(f"chm_{q}.tif", CHM_URL.format(q=q)) for q in chm] + [(f"dem_{d}.tif", DEM_URL.format(d=d)) for d in dem]
    src = DATA / "work" / "src"
    src.mkdir(parents=True, exist_ok=True)
    out = {}
    for name, url in jobs:
        f = src / name
        t = time.perf_counter()
        if not f.exists():
            tmp = f.with_suffix(".part")
            try:
                urllib.request.urlretrieve(url, tmp)
            except urllib.error.HTTPError as err:
                if err.code in (403, 404) and name.startswith("dem_"):   # ô DEM toàn biển: Copernicus không phát hành
                    print(msg(f"M1 raster {name}: không có (ô biển) · bỏ qua", f"M1 raster {name}: none (sea cell) · skipped"), flush=True)
                    continue
                raise
            tmp.replace(f)
            print(f"M1 raster {name}: {f.stat().st_size / 1e6:.0f} MB · {time.perf_counter() - t:.0f}s", flush=True)
        out[name] = dict(url=url, bytes=f.stat().st_size)
    return out


def main(scope):
    con = duck()
    log_f = work(scope) / "m1" / "fetch.json"
    log = json.loads(log_f.read_text(encoding="utf-8")) if log_f.exists() else dict(cells={})
    if "release" not in log:                       # new area: tested release, or the newest one
        config.use_overture()
    geom, _ = region(scope, con)
    cs = cells(geom)
    if scope not in ("core", "full"):   # phạm vi tỉnh / ô: mép khung là đường cắt, ô láng giềng chỉ chạm mép thì không tải
        cs = [(cid, c) for cid, c in cs if c.intersection(geom).area > 0]
    if "release" in log:                           # resumed area: never mix two releases
        config.use_overture(log["release"], needed=any(not (work(scope) / "m1" / lay / f"{cid}.parquet").exists()
                                                       for cid, _ in cs for lay in LAYERS))
    log.update(release=config.OVERTURE_RELEASE, source=config.OVERTURE, fetch_cell_deg=FETCH_CELL, scope=scope)
    t_all = time.perf_counter()
    for k, (cid, c) in enumerate(cs, 1):
        x0, y0, x1, y1 = c.bounds
        for lay, (th, ty, cols, extra) in LAYERS.items():
            f = work(scope) / "m1" / lay / f"{cid}.parquet"
            if f.exists():
                continue
            f.parent.mkdir(parents=True, exist_ok=True)
            t = time.perf_counter()
            tmp = f.with_suffix(".part")
            con.execute(f"""COPY (SELECT {cols}, (bbox.xmin + bbox.xmax) / 2 AS cx, (bbox.ymin + bbox.ymax) / 2 AS cy
                FROM read_parquet('{config.OVERTURE}/theme={th}/type={ty}/*', hive_partitioning=1)
                WHERE bbox.xmin < {x1} AND bbox.xmax > {x0} AND bbox.ymin < {y1} AND bbox.ymax > {y0}
                  AND (bbox.xmin + bbox.xmax) / 2 >= {x0} AND (bbox.xmin + bbox.xmax) / 2 < {x1}
                  AND (bbox.ymin + bbox.ymax) / 2 >= {y0} AND (bbox.ymin + bbox.ymax) / 2 < {y1} {extra}
                ORDER BY id) TO '{tmp.as_posix()}' (FORMAT parquet)""")
            tmp.replace(f)
            n = con.execute(f"SELECT count(*) FROM '{f.as_posix()}'").fetchone()[0]
            log["cells"].setdefault(cid, {})[lay] = dict(n=n, bytes=f.stat().st_size, s=round(time.perf_counter() - t, 1))
            log_f.write_text(json.dumps(log, indent=1), encoding="utf-8")
            print(f"[{k}/{len(cs)}] {cid} {lay}: {n} · {time.perf_counter() - t:.0f}s", flush=True)
    log["rasters"] = rasters(geom)
    tot = {lay: sum(c.get(lay, {}).get("n", 0) for c in log["cells"].values()) for lay in LAYERS}
    log["totals"] = tot
    log["bytes"] = sum(v["bytes"] for c in log["cells"].values() for v in c.values())
    log_f.write_text(json.dumps(log, indent=1), encoding="utf-8")
    print(f"M1 {scope}: {len(cs)} {msg('ô', 'cells')} · {tot} · {log['bytes'] / 1e6:.1f} MB · {time.perf_counter() - t_all:.0f}s")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "core")
