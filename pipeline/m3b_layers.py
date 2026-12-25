"""M3b · Lớp B5 đợt 2: công năng nhà (Building use) · công trình công cộng (Public facilities) · tán cây (Trees) · địa hình (Terrain).

Chạy sau M3 (cần m3/buildings.parquet đã sửa hình, bỏ trùng). Đầu vào M1: places, landuse (Overture) + raster ở
data/work/src/ (Meta CHM 1 m, Copernicus DEM 30 m). Ghi:
  m3/buildings.parquet  thêm cột use · use_source · use_confidence (tính lại mỗi lần chạy, chạy lại không cộng dồn)
  m3/facilities.parquet công trình công cộng: thửa land_use / nhà gắn nhãn (mặt, mức A) + POI rất chắc (điểm, mức C)
  m3/trees.parquet      mảng tán cây theo 3 bậc chiều cao (mặt WGS84), đã bỏ phần trong footprint nhà
  m3/terrain.parquet    lưới DEM 30 m dạng điểm: z_dsm (nguồn) + z_ground (mặt đất ước, lọc min) → cut_site.py nội suy
  m3/layers.json        số đo từng lớp (đưa vào notes manifest + README)
Mọi luật / ngưỡng ở config.py. Chạy: py -3.12 pipeline/m3b_layers.py core|full
"""
import json, math, sys, time
from collections import Counter, defaultdict
from pathlib import Path
import numpy as np
import shapely
from shapely import wkb
from shapely.geometry import box, mapping, shape

sys.path.insert(0, str(Path(__file__).parent))
from config import (DATA, FETCH_CELL, PLACE_MIN_CONF, USE_GROUPS, USE_FROM_SUBTYPE, USE_FROM_CLASS, USE_FROM_PLACE,  # noqa: E402
                    FAC_FROM_LANDUSE, FAC_FROM_PLACE, FAC_PLACE_MIN_CONF,
                    USE_SNAP_M, EPSG, TREE_MIN_H, TREE_BANDS, TREE_MIN_PATCH, TREE_SIMPLIFY, DEM_MIN_WIN, duck, msg)
from m1_fetch import work, region, canopy_tiles, dem_tiles  # noqa: E402

SRC = DATA / "work" / "src"


def m1(scope, lay):
    return (work(scope) / "m1" / lay / "*.parquet").as_posix()


def write(con, rows, cols, out):
    """rows: list of tuples theo cols (geom là WKB bytes) → parquet có cx, cy (tâm bbox, để M4 xếp theo ô)."""
    import pyarrow as pa, pyarrow.parquet as pq
    data = {k: [r[i] for r in rows] for i, k in enumerate(cols)}
    tbl = pa.table(data)
    tmp = out.with_suffix(".part")
    pq.write_table(tbl, tmp, compression="zstd")
    tmp.replace(out)


def utm(gs):
    from pyproj import Transformer
    tf = Transformer.from_crs(4326, EPSG, always_xy=True)
    return shapely.transform(gs, lambda xy: np.column_stack(tf.transform(xy[:, 0], xy[:, 1])))


# ---------------------------------------------------------------- công năng nhà
def tag_use(subtype, cls):
    if cls in USE_FROM_CLASS:
        return USE_FROM_CLASS[cls]
    return USE_FROM_SUBTYPE.get(subtype)


def place_kind_use(top):
    return USE_FROM_PLACE.get(top)


def building_use(con, scope, rep):
    b = (work(scope) / "m3" / "buildings.parquet").as_posix()
    cols = [r[0] for r in con.execute(f"DESCRIBE SELECT * FROM '{b}'").fetchall()]
    keep = [c for c in cols if c not in ("use", "use_source", "use_confidence")]
    rows = con.execute(f"SELECT id, geom, subtype, cls FROM '{b}' ORDER BY id").fetchall()
    geoms = utm(shapely.from_wkb([bytes(r[1]) for r in rows]))
    tree = shapely.STRtree(geoms)
    pl = con.execute(f"SELECT id, geom, top FROM '{m1(scope, 'places')}' WHERE confidence >= {PLACE_MIN_CONF} ORDER BY id").fetchall()
    pts = utm(shapely.from_wkb([bytes(r[1]) for r in pl]))
    # POI thường đặt ở mép đường, sát ngoài nhà (đo 04.12 khu lõi: trong footprint 7.674 / 41.297 điểm thương mại, ≤ 5 m 18.453)
    # → nhà chứa điểm, không có thì nhà gần nhất trong USE_SNAP_M (một điểm chỉ bầu cho một nhà)
    pi, bi = tree.query_nearest(pts, max_distance=USE_SNAP_M, all_matches=False)
    votes = defaultdict(Counter)
    for p, k in zip(pi, bi):
        u = place_kind_use(pl[p][2])
        if u:
            votes[k][u] += 1
    out = []
    n_tag = n_pl = 0
    for k, (oid, _, st, cl) in enumerate(rows):
        u = tag_use(st, cl)
        if u:
            out.append((oid, u, "overture-buildings", "A")); n_tag += 1
        elif votes[k]:
            best = max(votes[k].items(), key=lambda kv: (kv[1], -USE_GROUPS.index(kv[0])))[0]
            out.append((oid, best, "overture-places", "C")); n_pl += 1
        else:
            out.append((oid, None, None, None))
    con.execute("CREATE OR REPLACE TEMP TABLE u(id VARCHAR, use VARCHAR, use_source VARCHAR, use_confidence VARCHAR)")
    con.executemany("INSERT INTO u VALUES (?, ?, ?, ?)", out)
    tmp = work(scope) / "m3" / "buildings.part"
    con.execute(f"""COPY (SELECT {', '.join('b.' + c for c in keep)}, u.use, u.use_source, u.use_confidence
        FROM '{b}' b JOIN u USING (id) ORDER BY b.work_cell, b.id) TO '{tmp.as_posix()}' (FORMAT parquet, COMPRESSION zstd)""")
    tmp.replace(work(scope) / "m3" / "buildings.parquet")
    cnt = Counter(o[1] for o in out)
    rep["use"] = dict(buildings=len(rows), from_tag=n_tag, from_places=n_pl, none=len(rows) - n_tag - n_pl,
                      places_used=int(len(pl)), places_matched=int(len(set(pi.tolist()))), snap_m=USE_SNAP_M,
                      by_group={k: cnt.get(k, 0) for k in USE_GROUPS})
    print(msg(f"M3b use: {len(rows)} nhà · nhãn {n_tag} · POI {n_pl} · không rõ {len(rows) - n_tag - n_pl}",
              f"M3b use: {len(rows)} buildings · tagged {n_tag} · from POI {n_pl} · unknown {len(rows) - n_tag - n_pl}")
          + f" · {rep['use']['by_group']}", flush=True)


# ---------------------------------------------------------------- công trình công cộng
def place_facility(top, basic):
    return FAC_FROM_PLACE.get(basic or "")


def facilities(con, scope, geom_region, rep):
    shapely.prepare(geom_region)
    polys = []                                      # (kind, geom, name, source, conf, src_id)
    for oid, g, st, cl, nm in con.execute(f"SELECT id, geom, subtype, class, name FROM '{m1(scope, 'landuse')}' ORDER BY id").fetchall():
        k = FAC_FROM_LANDUSE.get(cl) or (FAC_FROM_LANDUSE.get(st) if cl not in FAC_FROM_LANDUSE else None)
        if k:
            polys.append((k, wkb.loads(bytes(g)), nm, "overture-base", "A", oid))
    n_lu = len(polys)
    b = (work(scope) / "m3" / "buildings.parquet").as_posix()
    lu_by_kind = defaultdict(list)
    for p in polys:
        lu_by_kind[p[0]].append(p[1])
    lu_tree = {k: shapely.STRtree(v) for k, v in lu_by_kind.items()}
    fac_of_use = {"education": "education", "health": "health", "religion": "religion", "civic": "civic"}
    n_b = 0
    for oid, g, u, nm in con.execute(f"SELECT id, geom, use, name FROM '{b}' WHERE use_source = 'overture-buildings' ORDER BY id").fetchall():
        k = fac_of_use.get(u)
        if not k:
            continue
        gg = wkb.loads(bytes(g))
        if k in lu_tree and len(lu_tree[k].query(gg.representative_point(), predicate="within")):
            continue                                # đã nằm trong thửa cùng loại
        polys.append((k, gg, nm, "overture-buildings", "A", oid)); n_b += 1
    ptree_kind = defaultdict(list)
    for p in polys:
        ptree_kind[p[0]].append(p[1])
    ptree = {k: shapely.STRtree(v) for k, v in ptree_kind.items()}
    bl = con.execute(f"SELECT id, geom FROM '{b}' ORDER BY id").fetchall()
    btree = shapely.STRtree(shapely.from_wkb([bytes(r[1]) for r in bl]))
    pts, seen = [], set()
    for oid, g, nm, conf, top, basic in con.execute(f"""SELECT id, geom, name, confidence, top, basic FROM '{m1(scope, 'places')}'
            WHERE confidence >= {FAC_PLACE_MIN_CONF} ORDER BY confidence DESC, id""").fetchall():
        k = place_facility(top, basic)
        if not k:
            continue
        p = wkb.loads(bytes(g))
        if k in ptree and len(ptree[k].query(p, predicate="within")):
            continue                                # thửa / nhà cùng loại đã có
        hit = btree.query(p, predicate="within")
        key = (k, int(hit[0])) if len(hit) else None
        if key and key in seen:
            continue                                # nhiều POI cùng loại trong một nhà → một công trình
        if key:
            seen.add(key)
        pts.append((k, p, nm, "overture-places", "C", oid))
    rows = []
    for k, g, nm, src, cf, oid in polys + pts:
        rp = g.representative_point()
        if not geom_region.contains(rp):
            continue
        w, s, e, n = g.bounds
        rows.append((oid, k, nm, src, cf, shapely.to_wkb(g), rp.x, rp.y, (w + e) / 2, (s + n) / 2))
    rows.sort(key=lambda r: r[0])
    write(con, rows, ["id", "kind", "name", "source", "confidence", "geom", "px", "py", "cx", "cy"], work(scope) / "m3" / "facilities.parquet")
    cnt = Counter((r[1], r[3]) for r in rows)
    rep["facilities"] = dict(total=len(rows), landuse=n_lu, buildings=n_b, places=len(pts),
                             by_kind_source={f"{k}|{s}": v for (k, s), v in sorted(cnt.items())})
    print(f"M3b facilities: {len(rows)} " + msg(f"(thửa {n_lu} · nhà {n_b}", f"(land parcels {n_lu} · buildings {n_b}")
          + f" · POI {len(pts)}) · {dict(Counter(r[1] for r in rows))}", flush=True)


# ---------------------------------------------------------------- tán cây
def trees(con, scope, geom_region, rep):
    import rasterio
    from rasterio import features
    from rasterio.windows import from_bounds, Window
    from pyproj import Transformer
    to3857 = Transformer.from_crs(4326, 3857, always_xy=True)
    to4326 = Transformer.from_crs(3857, 4326, always_xy=True)
    b = (work(scope) / "m3" / "buildings.parquet").as_posix()
    w, s, e, n = geom_region.bounds
    cells = []
    for i in range(math.floor(w / FETCH_CELL), math.floor(e / FETCH_CELL) + 1):
        for j in range(math.floor(s / FETCH_CELL), math.floor(n / FETCH_CELL) + 1):
            c = box(i * FETCH_CELL, j * FETCH_CELL, (i + 1) * FETCH_CELL, (j + 1) * FETCH_CELL).intersection(geom_region)
            if c.area > 0:   # ô chỉ chạm mép vùng (vd vùng là đúng một ô) cho giao là đường thẳng → không có điểm ảnh
                cells.append((f"{i}_{j}", c))
    rows, px_tree, px_masked, px_all = [], 0, 0, 0
    parts = []   # a cell can cross the edge of a canopy raster (0.703 deg wide): read every raster it touches
    for cid, c in cells:
        x0, y0, x1, y1 = c.bounds
        covered, used = 0.0, []
        for q in canopy_tiles(c.bounds):
            with rasterio.open(SRC / f"chm_{q}.tif") as r:
                lo, hi = to4326.transform(r.bounds.left, r.bounds.bottom), to4326.transform(r.bounds.right, r.bounds.top)
            p = c.intersection(box(*lo, *hi))
            if p.area > 0:
                parts.append((cid, q, p))
                covered += p.area
            used.append(f"chm_{q}.tif")
        if covered < c.area * (1 - 1e-6):   # never drop trees in silence
            raise SystemExit(msg(
                f"M3b trees {cid}: ảnh tán cây chỉ phủ {covered / c.area:.0%} ô này. "
                f"Xoá {', '.join(used)} trong {SRC} rồi chạy lại đúng lệnh cũ.",
                f"M3b trees {cid}: the canopy images cover only {covered / c.area:.0%} of this cell. "
                f"Delete {', '.join(used)} in {SRC}, then run the same command again."))
    for cid, q, cg in parts:
        x0, y0, x1, y1 = cg.bounds
        with rasterio.open(SRC / f"chm_{q}.tif") as r:
            bx0, by0 = to3857.transform(x0, y0); bx1, by1 = to3857.transform(x1, y1)
            win = from_bounds(bx0, by0, bx1, by1, r.transform).round_offsets().round_lengths()
            a = r.read(1, window=win)
            tf = r.window_transform(win)
        if a.size == 0:   # sliver from floating-point noise on the edge of a --o square: no pixel
            continue
        inside =features.rasterize([(shapely.transform(cg, lambda xy: np.column_stack(to3857.transform(xy[:, 0], xy[:, 1]))), 1)],
                                    out_shape=a.shape, transform=tf, dtype="uint8")
        bl = con.execute(f"""SELECT geom FROM '{b}' WHERE cx BETWEEN {x0 - 0.002} AND {x1 + 0.002} AND cy BETWEEN {y0 - 0.002} AND {y1 + 0.002}""").fetchall()
        bg = shapely.transform(shapely.from_wkb([bytes(x[0]) for x in bl]), lambda xy: np.column_stack(to3857.transform(xy[:, 0], xy[:, 1])))
        roof = features.rasterize(((g, 1) for g in bg), out_shape=a.shape, transform=tf, dtype="uint8") if len(bg) else np.zeros_like(a)
        tree = (a >= TREE_MIN_H) & (inside == 1)
        px_all += int(tree.sum()); px_masked += int((tree & (roof == 1)).sum())
        tree &= roof == 0
        px_tree += int(tree.sum())
        band = np.zeros(a.shape, "uint8")
        for k, t in enumerate(TREE_BANDS, 1):
            band[tree & (a >= t)] = k
        polys = [(shape(g), int(v)) for g, v in features.shapes(band, mask=band > 0, transform=tf, connectivity=4)]
        for g, v in polys:
            g = g.simplify(TREE_SIMPLIFY, preserve_topology=True)
            if g.is_empty or g.area < TREE_MIN_PATCH * 1.04:      # diện tích 3857 ≈ thật × 1/cos²(lat) (≈ 1,04 ở 11°N)
                continue
            gw = shapely.transform(g, lambda xy: np.column_stack(to4326.transform(xy[:, 0], xy[:, 1])))
            gw = shapely.set_precision(gw, 1e-7)
            if gw.is_empty or not gw.is_valid:
                gw = shapely.make_valid(gw)
                gw = shapely.MultiPolygon([p for p in getattr(gw, "geoms", [gw]) if p.geom_type == "Polygon"]) if gw.geom_type != "Polygon" else gw
                if gw.is_empty:
                    continue
            ww, ss, ee, nn = gw.bounds
            rows.append([None, v, shapely.to_wkb(gw), (ww + ee) / 2, (ss + nn) / 2, cid])
        print(msg(f"M3b trees {cid} (raster {q}): {a.shape} px · cây {int(tree.sum())} px · {len(polys)} mảng",
                  f"M3b trees {cid} (raster {q}): {a.shape} px · tree {int(tree.sum())} px · {len(polys)} patches"), flush=True)
    rows.sort(key=lambda r: (r[5], round(r[4], 6), round(r[3], 6), r[1]))
    for k, r in enumerate(rows, 1):
        r[0] = f"t{k:07d}"
    write(con, [tuple(r[:5]) for r in rows], ["id", "band", "geom", "cx", "cy"], work(scope) / "m3" / "trees.parquet")
    # ngày ảnh: CHM_acquisition_date.tif (toàn cầu) đọc cửa sổ vùng
    date = None
    try:
        import rasterio
        from config import CHM_DATE_URL
        with rasterio.open("/vsicurl/" + CHM_DATE_URL) as r:
            bx0, by0 = to3857.transform(w, s); bx1, by1 = to3857.transform(e, n)
            if r.crs.to_epsg() == 4326:
                bx0, by0, bx1, by1 = w, s, e, n
            d = r.read(1, window=from_bounds(bx0, by0, bx1, by1, r.transform), out_shape=(64, 64))
            v = d[d > 0]
            date = dict(values=sorted({int(x) for x in np.unique(v)})[:10], median=int(np.median(v)) if v.size else None, dtype=str(d.dtype))
    except Exception as ex:  # ghi lý do, không chặn
        date = dict(error=str(ex)[:200])
    m2px = 1.1943285669558747 ** 2 * math.cos(math.radians((s + n) / 2)) ** 2
    rep["trees"] = dict(patches=len(rows), by_band=dict(Counter(r[1] for r in rows)), canopy_m2=round(px_tree * m2px),
                        canopy_on_roofs_removed_m2=round(px_masked * m2px), canopy_before_mask_m2=round(px_all * m2px),
                        region_m2=round(shapely.area(shapely.transform(geom_region, lambda xy: np.column_stack(to3857.transform(xy[:, 0], xy[:, 1])))) * math.cos(math.radians((s + n) / 2)) ** 2),
                        acquisition=date)
    print(msg(f"M3b trees: {len(rows)} mảng · tán {rep['trees']['canopy_m2']} m² · bỏ trên mái {rep['trees']['canopy_on_roofs_removed_m2']} m² · ngày ảnh {date}",
              f"M3b trees: {len(rows)} patches · canopy {rep['trees']['canopy_m2']} m² · removed on roofs {rep['trees']['canopy_on_roofs_removed_m2']} m² · imagery date {date}"), flush=True)


# ---------------------------------------------------------------- địa hình
def terrain(con, scope, geom_region, rep):
    import rasterio
    from rasterio.windows import from_bounds
    from scipy import ndimage
    w, s, e, n = geom_region.bounds
    pad = 0.02                                       # khu đất ở rìa vùng vẫn có lưới đủ R 800 m + đệm
    w, s, e, n = w - pad, s - pad, e + pad, n + pad
    tiles = [t for t in dem_tiles(geom_region.bounds, pad) if (SRC / f"dem_{t}.tif").exists()]       # ô toàn biển: Copernicus không có (M1 bỏ qua)
    if not tiles:
        raise SystemExit(msg("M3b terrain: không có ô DEM nào cho vùng (M1 chưa tải?)",
                             "M3b terrain: no DEM tile for this area (has M1 downloaded it?)"))
    if len(tiles) == 1:
        with rasterio.open(SRC / f"dem_{tiles[0]}.tif") as r:
            win = from_bounds(w, s, e, n, r.transform).round_offsets().round_lengths()
            z = r.read(1, window=win).astype("float64")
            tf = r.window_transform(win)
    else:   # vùng (+ đệm) vắt qua đường độ chẵn: ghép các ô 1° (cùng lưới 1″ ở vĩ độ VN)
        from rasterio.merge import merge
        srcs = [rasterio.open(SRC / f"dem_{t}.tif") for t in tiles]
        try:
            zz, tf = merge(srcs, bounds=(w, s, e, n))
        finally:
            for r in srcs:
                r.close()
        z = zz[0].astype("float64")
    ground = ndimage.uniform_filter(ndimage.minimum_filter(z, size=DEM_MIN_WIN, mode="nearest"), size=3, mode="nearest")
    rows = []
    ny, nx = z.shape
    for i in range(ny):
        for j in range(nx):
            x, y = tf * (j + 0.5, i + 0.5)
            rows.append((f"d{i:04d}_{j:04d}", shapely.to_wkb(shapely.Point(round(x, 7), round(y, 7))), round(float(z[i, j]), 1),
                         round(float(ground[i, j]), 1), i, j, round(x, 7), round(y, 7)))
    write(con, rows, ["id", "geom", "z_dsm", "z_ground", "row", "col", "cx", "cy"], work(scope) / "m3" / "terrain.parquet")
    rep["terrain"] = dict(points=len(rows), shape=[ny, nx], step_deg=abs(tf.a), dsm=[round(float(np.percentile(z, p)), 1) for p in (1, 50, 99)],
                          ground=[round(float(np.percentile(ground, p)), 1) for p in (1, 50, 99)], tile=tiles[0])
    print(msg(f"M3b terrain: {ny}×{nx} điểm · DSM p1/50/99 {rep['terrain']['dsm']} · mặt đất ước {rep['terrain']['ground']}",
              f"M3b terrain: {ny}×{nx} points · DSM p1/50/99 {rep['terrain']['dsm']} · estimated ground {rep['terrain']['ground']}"), flush=True)


def main(scope, only=None):
    con = duck()
    geom, _ = region(scope, con)
    rep_f = work(scope) / "m3" / "layers.json"
    rep = json.loads(rep_f.read_text(encoding="utf-8")) if rep_f.exists() else {}
    steps = dict(use=lambda: building_use(con, scope, rep), facilities=lambda: facilities(con, scope, geom, rep),
                 trees=lambda: trees(con, scope, geom, rep), terrain=lambda: terrain(con, scope, geom, rep))
    for k, f in steps.items():
        if only and k not in only:
            continue
        t = time.perf_counter()
        f()
        rep.setdefault("timing_s", {})[k] = round(time.perf_counter() - t, 1)
        rep_f.write_text(json.dumps(rep, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    a = sys.argv[1:]
    main(a[0] if a else "core", a[1:] or None)
