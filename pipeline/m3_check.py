"""M3 · Kiểm hình học, độ phủ, gắn mức tin từng nhà.

Nhà   : hình hợp lệ (sửa bằng make_valid, giữ phần đa giác) · bỏ nhà ngầm và footprint < 2 m² · bỏ trùng (chồng ≥ 80 %
        diện tích nhà lớn — tháp trong khối đế không phải trùng; giữ nhà có số Overture > có ước Google > lớn hơn) · chiều cao + mức tin theo
        (A số Overture · B số tầng Overture × 3,3 m, hoặc ước Google 2.5D và ≥ 30 m² · C còn lại) · bậc Q25 · cờ khả nghi (A < 2,5 m).
        Hình Google đọc < 2 m và không có số nào khác, theo thứ tự: của Microsoft → để trống, cờ "maybe-gone" · ≥ 600 m² → GLO-30 trừ
        mặt đất · còn lại → 5 m. Số điền luôn là mức C.
Độ phủ: theo phường (và quận cũ ở khu lõi): số nhà, % có chiều cao, A/B/C.
Đường / xanh / nước: hình hợp lệ, bỏ rỗng.
Ra    : work/<scope>/m3/{buildings,roads,green,water}.parquet (geom WKB WGS84) · m3/check.json · m3/coverage.csv

Chạy  : py -3.12 pipeline/m3_check.py core|full
"""
import csv, json, sys, time
from collections import defaultdict
from pathlib import Path
import numpy as np
import pyarrow as pa
import shapely
from shapely.geometry import shape

sys.path.insert(0, str(Path(__file__).parent))
from config import (DATA, EPSG, FLOOR_H, FLOOR_METHOD, MIN_AREA_B, MIN_EST_HEIGHT, MIN_FOOTPRINT, SUSPECT_A, DUP_OVERLAP, TIER, LEVEL,
                    GONE_DATASET, GONE_FLAG, GLO30_MIN_AREA, GLO30_PAD, GLO30_GROUND_R, GLO30_GROUND_P, GLO30_METHOD, DEFAULT_H,
                    DEFAULT_METHOD, duck, msg)  # noqa: E402
from m1_fetch import work, region  # noqa: E402
from m2_merge import to_utm  # noqa: E402


def polygonal(g):
    """make_valid có thể trả GeometryCollection: giữ phần đa giác."""
    if g.geom_type in ("Polygon", "MultiPolygon"):
        return g
    parts = [p for p in getattr(g, "geoms", []) if p.geom_type in ("Polygon", "MultiPolygon")]
    return shapely.union_all(parts) if parts else shapely.Polygon()


def fix(geoms):
    bad = ~shapely.is_valid(geoms)
    out = geoms.copy()
    for i in np.where(bad)[0]:
        out[i] = polygonal(shapely.make_valid(geoms[i]))
    return out, int(bad.sum())


def glo30_heights(utm, dem_files, epsg=EPSG):
    """Chiều cao ít nhất của từng hình từ GLO-30: DSM lớn nhất trong hình nới GLO30_PAD (hình không chứa điểm nào: nội suy 4 điểm
    gần nhất) trừ mặt đất (phân vị GLO30_GROUND_P trong GLO30_GROUND_R quanh tâm). NaN khi không có ô DEM."""
    import rasterio
    from pyproj import Transformer
    from rasterio.windows import Window, from_bounds
    out = np.full(len(utm), np.nan)
    to84, toutm = Transformer.from_crs(epsg, 4326, always_xy=True), Transformer.from_crs(4326, epsg, always_xy=True)
    srcs = [rasterio.open(f) for f in dem_files]
    try:
        for i, g in enumerate(utm):
            c = shapely.centroid(g)
            x0, y0, x1, y1 = shapely.union(shapely.buffer(c, GLO30_GROUND_R), shapely.buffer(g, GLO30_PAD)).bounds
            lon, lat = to84.transform([x0, x1, x0, x1], [y0, y0, y1, y1])
            pts = []
            for r in srcs:   # hình sát mép ô 1°: lấy điểm của mọi ô chạm tới
                b = r.bounds
                w, s, e, n = max(min(lon) - 5e-4, b.left), max(min(lat) - 5e-4, b.bottom), min(max(lon) + 5e-4, b.right), min(max(lat) + 5e-4, b.top)
                if w >= e or s >= n:
                    continue
                q = from_bounds(w, s, e, n, r.transform)
                c0, r0 = int(q.col_off), int(q.row_off)
                win = Window(c0, r0, min(r.width - c0, int(q.width) + 2), min(r.height - r0, int(q.height) + 2))
                z, tf = r.read(1, window=win).astype(float), r.window_transform(win)
                rr, cc = np.mgrid[:z.shape[0], :z.shape[1]]
                px, py = toutm.transform((tf.c + (cc + 0.5) * tf.a).ravel(), (tf.f + (rr + 0.5) * tf.e).ravel())
                pts.append(np.column_stack([px, py, z.ravel()]))
            if not pts:
                continue
            p = np.vstack(pts)
            d = np.hypot(p[:, 0] - c.x, p[:, 1] - c.y)
            near = d <= GLO30_GROUND_R
            if not near.any():
                continue
            inside = shapely.contains_xy(shapely.buffer(g, GLO30_PAD), p[:, 0], p[:, 1])
            if inside.any():
                top = p[inside, 2].max()
            else:
                k = np.argsort(d)[:4]
                top = np.average(p[k, 2], weights=1 / np.maximum(d[k], 1))
            out[i] = top - np.percentile(p[near, 2], GLO30_GROUND_P)
    finally:
        for r in srcs:
            r.close()
    return out


def fill_blank(utm, area, dataset, est, h, dem_files, epsg=EPSG):
    """Hình không có số và Google có đọc nhưng < MIN_EST_HEIGHT: lọc rồi mới điền. Trả (gone, glo30, default, h_glo30):
    ba mặt nạ rời nhau + số GLO-30. Hình Google không đọc (est NaN) thì giữ trống như cũ."""
    blank = ~np.isfinite(h) & (est < MIN_EST_HEIGHT)
    gone = blank & np.array([str(d or "").startswith(GONE_DATASET) for d in dataset], bool)
    big = np.where(blank & ~gone & (area >= GLO30_MIN_AREA))[0]
    hg = np.full(len(area), np.nan)
    if len(big):
        hg[big] = glo30_heights(utm[big], dem_files, epsg)
    glo = np.isfinite(hg) & (hg >= MIN_EST_HEIGHT)      # DSM không nhô khỏi mặt đất: coi như không có số, dùng số mặc định
    return gone, glo, blank & ~gone & ~glo, hg


def buildings(scope, con, rep):
    src = (work(scope) / "m2" / "buildings" / "*.parquet").as_posix()
    tb = con.execute(f"SELECT * FROM '{src}' ORDER BY work_cell, id").to_arrow_table()
    n0 = tb.num_rows
    g84 = shapely.from_wkb(tb["geom"].to_numpy(zero_copy_only=False))
    g84, nbad = fix(g84)
    utm = to_utm(g84)
    area = shapely.area(utm)
    under = np.array(tb["is_underground"].fill_null(False).to_pylist(), bool)
    keep = ~shapely.is_empty(g84) & (area >= MIN_FOOTPRINT) & ~under
    drop_small, drop_under = int(((area < MIN_FOOTPRINT) & ~under).sum()), int(under.sum())

    h_src = np.array([x if x else np.nan for x in tb["height"].to_pylist()], float)   # 0 / null = không có số (như B0)
    est = np.array([x if x is not None else np.nan for x in tb["gob_p90"].to_pylist()], float)

    # trùng: phần chồng ≥ 80 % diện tích nhà LỚN hơn (hai bản số hoá cùng một nhà) → bỏ nhà "kém" hơn
    score = np.where(np.isfinite(h_src), 3, np.where(est >= MIN_EST_HEIGHT, 2, 1)) * 1e7 + area
    idx = np.where(keep)[0]
    tree = shapely.STRtree(utm[idx])
    a, b = tree.query(utm[idx], predicate="intersects")
    m = a < b
    dup = 0
    for i, j in zip(idx[a[m]], idx[b[m]]):
        if not (keep[i] and keep[j]):
            continue
        inter = shapely.area(shapely.intersection(utm[i], utm[j]))
        if inter >= DUP_OVERLAP * max(area[i], area[j]):   # cùng cỡ mới là trùng; tháp nằm trong khối đế thì giữ cả hai
            keep[j if score[i] >= score[j] else i] = False
            dup += 1
    sel = np.where(keep)[0]

    # thứ tự: height Overture (A) > num_floors Overture × 3,3 m (B, mọi diện tích — số người ghi, không phải ước ảnh) > Google 2.5D (B nếu ≥ 30 m²)
    nf = np.array([x if x and x > 0 else np.nan for x in tb["num_floors"].to_pylist()], float)
    h_fl = nf * FLOOR_H
    use_fl = ~np.isfinite(h_src) & np.isfinite(h_fl)
    h = np.where(np.isfinite(h_src), h_src, np.where(use_fl, h_fl, np.where(est >= MIN_EST_HEIGHT, est, np.nan)))[sel]
    src = np.where(np.isfinite(h_src) | use_fl, "overture-buildings", np.where(est >= MIN_EST_HEIGHT, "google-open-buildings-25d", None))[sel]
    fl = use_fl[sel]
    ar = area[sel]
    conf = np.where(np.isfinite(h_src[sel]), "A", np.where(fl | ((src == "google-open-buildings-25d") & (ar >= MIN_AREA_B)), "B", "C"))
    gone, glo, dflt, hg = fill_blank(utm[sel], ar, tb["ds"].take(pa.array(sel)).to_pylist(), est[sel], h, sorted((DATA / "work" / "src").glob("dem_*.tif")))
    h = np.where(glo, hg, np.where(dflt, DEFAULT_H, h))
    src = np.where(glo, "copernicus-dem-glo30", src)
    hr = np.where(np.isfinite(h), np.round(h, 1), np.nan)
    tier = np.digitize(hr, TIER) + 1
    tier = np.where(np.isfinite(hr), tier, 0)
    flag = np.where((conf == "A") & (hr < SUSPECT_A), "A-below-2.5m", np.where(gone, GONE_FLAG, None))
    method = np.where(glo, GLO30_METHOD, np.where(dflt, DEFAULT_METHOD, np.where(fl, FLOOR_METHOD, np.where(src == "overture-buildings", "source", np.where(src == "google-open-buildings-25d", "gob-2.5d-p90", None)))))

    pick = lambda c: tb[c].take(pa.array(sel))
    out = pa.table(dict(
        id=pick("id"), geom=pa.array(shapely.to_wkb(g84[sel]), pa.binary()), area_m2=pa.array(np.round(ar, 2)),
        height_m=pa.array(hr, mask=~np.isfinite(hr)), tier=pa.array(tier, pa.int8()).cast(pa.int8()),
        confidence=pa.array(conf), height_source=pa.array(src.tolist(), pa.string()),
        height_method=pa.array(method.tolist(), pa.string()), flag=pa.array(flag.tolist(), pa.string()),
        num_floors=pick("num_floors"), subtype=pick("subtype"), cls=pick("class"), footprint_dataset=pick("ds"),
        name=pick("name"), gob_p90=pick("gob_p90"), gob_px=pick("gob_px"), cx=pick("cx"), cy=pick("cy"), work_cell=pick("work_cell")))
    out = out.set_column(out.schema.get_field_index("tier"), "tier",
                         pa.array([int(t) if t else None for t in tier], pa.int8()))
    (work(scope) / "m3").mkdir(exist_ok=True)
    con.register("t", out)
    con.execute(f"COPY t TO '{(work(scope) / 'm3' / 'buildings.parquet').as_posix()}' (FORMAT parquet)")
    con.unregister("t")
    cc = {k: int((conf == k).sum()) for k in "ABC"}
    rep["buildings"] = dict(fetched=n0, invalid_fixed=nbad, dropped_underground=drop_under, dropped_small=drop_small,
                            valid=int(n0 - drop_under - drop_small), duplicates_dropped=dup, kept=len(sel),
                            with_height=int(np.isfinite(hr).sum()), by_confidence=cc,
                            by_tier={str(k): int((tier == k).sum()) for k in range(1, 6)} | {"none": int((tier == 0).sum())},
                            suspect_A=int((flag == "A-below-2.5m").sum()),
                            blank=dict(maybe_gone=int(gone.sum()), glo30=int(glo.sum()), default_5m=int(dflt.sum()), no_number=int((~np.isfinite(hr) & ~gone).sum())),
                            from_num_floors=int(fl.sum()),
                            num_floors_present=int(pa.compute.sum(pa.compute.is_valid(out["num_floors"])).as_py()),
                            by_footprint_dataset=dict(con.execute(
                                f"SELECT footprint_dataset, count(*) FROM '{(work(scope) / 'm3' / 'buildings.parquet').as_posix()}' GROUP BY 1 ORDER BY 2 DESC").fetchall()))
    return out


def coverage(scope, b, props, rep):
    fc = json.loads((work(scope) / "wards.geojson").read_text(encoding="utf-8"))
    wards = [(f["properties"]["name"], shape(f["geometry"])) for f in fc["features"]]
    table = props.get("wards", {})
    pts = shapely.points(b["cx"].to_numpy(), b["cy"].to_numpy())
    conf = np.array(b["confidence"].to_pylist()); hasn = np.array(b["height_m"].is_valid().to_pylist())
    rows = []
    agg = defaultdict(lambda: np.zeros(5, int))
    for name, g in wards:
        m = shapely.contains(g, pts)
        if not m.any():
            continue
        r = [int(m.sum()), int((m & hasn).sum())] + [int((m & (conf == k)).sum()) for k in "ABC"]
        rows.append([table.get(name, ""), name] + r)
        agg[table.get(name, name)] += r
    with open(work(scope) / "m3" / "coverage.csv", "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f); w.writerow(["quan_cu", "phuong", "nha", "co_chieu_cao", "A", "B", "C"]); w.writerows(rows)
    rep["coverage"] = {k: dict(buildings=int(v[0]), with_height=int(v[1]), ratio=round(v[1] / v[0], 4) if v[0] else None,
                               A=int(v[2]), B=int(v[3]), C=int(v[4])) for k, v in agg.items()}


def lines_areas(scope, con, rep, region_geom):
    shapely.prepare(region_geom)
    for lay in ("roads", "green", "water"):
        d = work(scope) / ("m2" if lay == "roads" else "m1") / lay
        tb = con.execute(f"SELECT * FROM '{(d / '*.parquet').as_posix()}' ORDER BY id").to_arrow_table()
        g = shapely.from_wkb(tb["geom"].to_numpy(zero_copy_only=False))
        bad = ~shapely.is_valid(g)
        if lay != "roads":
            for i in np.where(bad)[0]:
                g[i] = polygonal(shapely.make_valid(g[i]))
        keep = ~shapely.is_empty(g) & (shapely.length(g) > 0) & shapely.intersects(region_geom, g)   # chạm vùng
        tb = tb.set_column(tb.schema.get_field_index("geom"), "geom", pa.array(shapely.to_wkb(g), pa.binary())).filter(pa.array(keep))
        if lay == "roads":
            tb = tb.append_column("level", pa.array([LEVEL.get(c, 5) for c in tb["class"].to_pylist()], pa.int8()))
        con.register("t", tb)
        con.execute(f"COPY t TO '{(work(scope) / 'm3' / f'{lay}.parquet').as_posix()}' (FORMAT parquet)")
        con.unregister("t")
        rep[lay] = dict(fetched=len(g), invalid=int(bad.sum()), kept=int(keep.sum()))


def main(scope):
    t0 = time.perf_counter()
    con = duck()
    geom, props = region(scope, con)
    rep = dict(scope=scope)
    b = buildings(scope, con, rep)
    coverage(scope, b, props, rep)
    lines_areas(scope, con, rep, geom)
    rep["s"] = round(time.perf_counter() - t0, 1)
    (work(scope) / "m3" / "check.json").write_text(json.dumps(rep, indent=1, ensure_ascii=False), encoding="utf-8")
    bb = rep["buildings"]
    print(msg(f"M3 {scope}: nhà {bb['kept']} (bỏ trùng {bb['duplicates_dropped']}, nhỏ {bb['dropped_small']}, ngầm {bb['dropped_underground']},"
              f" sửa hình {bb['invalid_fixed']}) · tin {bb['by_confidence']} · có h {bb['with_height']}"
              f" (tự điền {bb['blank']['default_5m']} nhà 5 m, {bb['blank']['glo30']} nhà GLO-30) · có thể đã mất {bb['blank']['maybe_gone']}",
              f"M3 {scope}: buildings {bb['kept']} (dropped duplicate {bb['duplicates_dropped']}, small {bb['dropped_small']}, underground {bb['dropped_underground']},"
              f" repaired shapes {bb['invalid_fixed']}) · confidence {bb['by_confidence']} · with height {bb['with_height']}"
              f" (filled in: {bb['blank']['default_5m']} at 5 m, {bb['blank']['glo30']} from GLO-30) · may be gone {bb['blank']['maybe_gone']}")
          + f" · {rep['s']}s")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "core")
