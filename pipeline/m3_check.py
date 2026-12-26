"""M3 · Kiểm hình học, độ phủ, gắn mức tin từng nhà.

Nhà   : hình hợp lệ (sửa bằng make_valid, giữ phần đa giác) · bỏ nhà ngầm và footprint < 2 m² · bỏ trùng (chồng ≥ 80 %
        diện tích nhà lớn — tháp trong khối đế không phải trùng; giữ nhà có số Overture > có ước Google > lớn hơn) · chiều cao + mức tin theo
        (A số Overture · B số tầng Overture × 3,3 m, hoặc ước Google 2.5D và ≥ 30 m² · C còn lại) · bậc Q25 · cờ khả nghi (A < 2,5 m).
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
from config import (FLOOR_H, FLOOR_METHOD, MIN_AREA_B, MIN_EST_HEIGHT, MIN_FOOTPRINT, SUSPECT_A, DUP_OVERLAP, TIER, LEVEL, duck, msg)  # noqa: E402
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
    hr = np.where(np.isfinite(h), np.round(h, 1), np.nan)
    tier = np.digitize(hr, TIER) + 1
    tier = np.where(np.isfinite(hr), tier, 0)
    flag = np.where((conf == "A") & (hr < SUSPECT_A), "A-below-2.5m", None)
    method = np.where(fl, FLOOR_METHOD, np.where(src == "overture-buildings", "source", np.where(src == "google-open-buildings-25d", "gob-2.5d-p90", None)))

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
                            suspect_A=int((flag != None).sum()),  # noqa: E711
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
              f" sửa hình {bb['invalid_fixed']}) · tin {bb['by_confidence']} · có h {bb['with_height']}",
              f"M3 {scope}: buildings {bb['kept']} (dropped duplicate {bb['duplicates_dropped']}, small {bb['dropped_small']}, underground {bb['dropped_underground']},"
              f" repaired shapes {bb['invalid_fixed']}) · confidence {bb['by_confidence']} · with height {bb['with_height']}")
          + f" · {rep['s']}s")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "core")
