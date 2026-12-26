"""M2 · Ghép chiều cao vào nhà, bề rộng vào đường, tính sẵn wind rose.

Nhà   : footprint Overture (M1) → UTM 48N → diện tích; ước chiều cao = p90 điểm ảnh Google Open Buildings 2.5D
        (band height, 0,5 m) nằm trong footprint — cùng cách với bản thử nghiệm trước đó. Đọc raster theo ô làm
        0,02°; nhà chồng nhau tính riêng từng nhà để điểm ảnh chung được đếm cho cả hai (như bản thử nghiệm trước đó).
        "Bù nhà": Overture đã gộp OSM + Microsoft + Google Open Buildings → không thêm nguồn; ghi số theo nguồn.
Đường : bề rộng = width_rules của Overture (thường từ thẻ OSM width) nếu có và hợp lý (1–60 m), còn lại giả định theo cấp.
Gió   : ERA5 giờ 10 năm qua Open-Meteo tại tâm các ô 0,25° chạm vùng → hoa gió 16 hướng × 5 cấp tốc độ, cả năm + 2 mùa.

Ra    : work/<scope>/m2/buildings/<ô>.parquet · m2/roads/<ô>.parquet · m2/wind.json · m2/merge.json (số đo)
Chạy  : py -3.12 pipeline/m2_merge.py core|full
"""
import json, math, os, re, sys, time
from pathlib import Path
import numpy as np
import pyarrow as pa
import requests
import shapely
from shapely import wkb
from pyproj import Transformer

sys.path.insert(0, str(Path(__file__).parent))
from config import (EPSG, GCS, GOB_EPOCH, GOB_BAND_HEIGHT, WORK_CELL, ROAD_WIDTH, OPEN_METEO, SEASONS_VN, WIND_YEARS, duck, msg, region_spec)  # noqa: E402
from m1_fetch import work, region  # noqa: E402

os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
os.environ.setdefault("CPL_VSIL_CURL_ALLOWED_EXTENSIONS", ".tif")
os.environ.setdefault("GDAL_HTTP_MULTIRANGE", "YES")
os.environ.setdefault("GDAL_HTTP_MERGE_CONSECUTIVE_RANGES", "YES")
import rasterio  # noqa: E402
from rasterio.features import rasterize  # noqa: E402
from rasterio.transform import from_origin  # noqa: E402
from rasterio.windows import from_bounds  # noqa: E402

TF = Transformer.from_crs(4326, EPSG, always_xy=True)
PX = 0.5


def to_utm(geoms):
    return shapely.transform(geoms, lambda xy: np.column_stack(TF.transform(xy[:, 0], xy[:, 1])))


# ---------------- Google 2.5D: danh mục tile ----------------
def gob_tiles(scope):
    """[(url, (x0, y0, x1, y1))] mọi tile EPSG (múi UTM của phạm vi) của năm GOB_EPOCH (manifest cache ở data/work/gob/)."""
    cache = work(scope).parent / "gob"; cache.mkdir(exist_ok=True)
    idx = cache / f"tiles_{EPSG}_{GOB_EPOCH}.json"
    if idx.exists():
        return [(u, tuple(b)) for u, b in json.loads(idx.read_text())]
    keys, marker = [], ""
    while True:   # danh sách GCS trả tối đa 1.000 khoá một trang (đo 06.12: 1.174 manifest; EPSG 32649 có cả ở trang 2)
        ls = requests.get(f"{GCS}/", params=dict(prefix="v1/manifests/", delimiter="/", marker=marker), timeout=60).text
        page = re.findall(r"<Key>([^<]+)</Key>", ls)
        keys += [k for k in page if f"EPSG_{EPSG}_{GOB_EPOCH}" in k]
        if "<IsTruncated>true</IsTruncated>" not in ls or not page:
            break
        marker = page[-1]
    out = []
    for k in keys:
        m = requests.get(f"{GCS}/{k}", timeout=120).json()
        pre = m["uriPrefix"].replace("gs://open-buildings-temporal-data/", "")
        for ts in m["tilesets"]:
            for s in ts["sources"]:
                a, d = s["affineTransform"], s["dimensions"]
                x0, y1 = a["translateX"], a["translateY"]
                out.append((f"/vsicurl/{GCS}/{pre}{s['uris'][0]}", (x0, y1 + a["scaleY"] * d["height"], x0 + a["scaleX"] * d["width"], y1)))
    idx.write_text(json.dumps(out))
    return out


def read_height(tiles, bounds):
    """Mảng chiều cao (nan = không có) trên lưới 0,5 m phủ bounds; ghép nhiều tile: tile phủ nhiều điểm hợp lệ nhất trước."""
    x0, y0 = math.floor(bounds[0] / PX) * PX, math.floor(bounds[1] / PX) * PX
    x1, y1 = math.ceil(bounds[2] / PX) * PX, math.ceil(bounds[3] / PX) * PX
    W, Hh = int(round((x1 - x0) / PX)), int(round((y1 - y0) / PX))
    tr = from_origin(x0, y1, PX, PX)
    parts = []
    for url, (a, b, c, d) in tiles:
        ix0, iy0, ix1, iy1 = max(a, x0), max(b, y0), min(c, x1), min(d, y1)
        if ix0 >= ix1 or iy0 >= iy1:
            continue
        with rasterio.open(url) as src:
            w = from_bounds(ix0, iy0, ix1, iy1, src.transform).round_offsets().round_lengths()
            arr = src.read(GOB_BAND_HEIGHT, window=w).astype(np.float32)
            wt = src.window_transform(w)
        col, row = int(round((wt.c - x0) / PX)), int(round((y1 - wt.f) / PX))
        arr[arr < 0] = np.nan
        parts.append((np.isfinite(arr).sum(), row, col, arr))
    H = np.full((Hh, W), np.nan, np.float32)
    for _, row, col, arr in sorted(parts, key=lambda p: -p[0]):
        h, w_ = arr.shape
        sub = H[row:row + h, col:col + w_]
        m = np.isnan(sub)
        sub[m] = arr[:sub.shape[0], :sub.shape[1]][m]
    return H, tr, len(parts)


def p90_by_label(lab, H):
    """{nhãn: (p90, số điểm)} — p90 nội suy tuyến tính như np.percentile."""
    m = (lab > 0) & np.isfinite(H)
    L, V = lab[m], H[m]
    if not len(L):
        return {}
    o = np.lexsort((V, L)); L, V = L[o], V[o]
    u, st, ct = np.unique(L, return_index=True, return_counts=True)
    pos = (ct - 1) * 0.9; lo = np.floor(pos).astype(int); hi = np.minimum(lo + 1, ct - 1)
    val = V[st + lo] + (V[st + hi] - V[st + lo]) * (pos - lo)
    return {int(k): (float(v), int(c)) for k, v, c in zip(u, val, ct)}


def estimate(utm, tiles):
    """p90 + số điểm ảnh cho từng footprint UTM (mảng shapely)."""
    H, tr, ntile = read_height(tiles, shapely.total_bounds(utm))
    lab = rasterize(((g, i + 1) for i, g in enumerate(utm)), out_shape=H.shape, transform=tr, fill=0, dtype="int32")
    res = p90_by_label(lab, H)
    est = np.full(len(utm), np.nan); npx = np.zeros(len(utm), int)
    for k, (v, c) in res.items():
        est[k - 1], npx[k - 1] = v, c
    # nhà chồng nhau: điểm ảnh chung bị nhãn sau đè → tính riêng (rasterize từng nhà)
    tree = shapely.STRtree(utm)
    a, b = tree.query(utm, predicate="intersects")
    pair = a != b
    ov = set()
    for i, j in zip(a[pair], b[pair]):
        if shapely.area(shapely.intersection(utm[i], utm[j])) > 0.01:
            ov.add(int(i))
    X0, Y1 = tr.c, tr.f
    for i in ov:
        g = utm[i]
        a0, b0, a1, b1 = g.bounds
        c0, c1 = max(int((a0 - X0) // PX) - 1, 0), min(int((a1 - X0) // PX) + 2, H.shape[1])
        r0, r1 = max(int((Y1 - b1) // PX) - 1, 0), min(int((Y1 - b0) // PX) + 2, H.shape[0])
        sub = H[r0:r1, c0:c1]
        m = rasterize([(g, 1)], out_shape=sub.shape, transform=from_origin(X0 + c0 * PX, Y1 - r0 * PX, PX, PX),
                      fill=0, dtype="uint8").astype(bool)
        v = sub[m]; v = v[np.isfinite(v)]
        est[i], npx[i] = (float(np.percentile(v, 90)), len(v)) if len(v) else (np.nan, 0)
    return est, npx, ntile, len(ov)


# ---------------- nhà ----------------
def buildings(scope, geom, tiles, con, log):
    src_dir, out_dir = work(scope) / "m1" / "buildings", work(scope) / "m2" / "buildings"
    out_dir.mkdir(parents=True, exist_ok=True)
    shapely.prepare(geom)
    for f in sorted(src_dir.glob("*.parquet")):
        fo = out_dir / f.name
        if fo.exists():
            continue
        t = time.perf_counter()
        tb = con.execute(f"SELECT * FROM '{f.as_posix()}'").to_arrow_table()
        inside = shapely.contains_xy(geom, tb["cx"].to_numpy(), tb["cy"].to_numpy())
        tb = tb.filter(pa.array(inside))
        n = tb.num_rows
        if n == 0:   # ô chỉ chạm vùng (vd ô cắt theo ranh tỉnh): file rỗng nhưng đủ cột như ô có nhà, M3 đọc gộp theo glob
            tb = (tb.append_column("area_m2", pa.array([], pa.float64())).append_column("work_cell", pa.array([], pa.int64()))
                    .append_column("gob_p90", pa.array([], pa.float64())).append_column("gob_px", pa.array([], pa.int64())))
            con.register("t", tb)
            con.execute(f"COPY (SELECT * FROM t) TO '{fo.as_posix()}' (FORMAT parquet)")
            con.unregister("t")
            continue
        g84 = shapely.from_wkb(tb["geom"].to_numpy(zero_copy_only=False))
        utm = to_utm(g84)
        area = shapely.area(utm)
        cx, cy = tb["cx"].to_numpy(), tb["cy"].to_numpy()
        wc = np.floor(cx / WORK_CELL).astype(int) * 1000 + np.floor(cy / WORK_CELL).astype(int)
        est = np.full(n, np.nan); npx = np.zeros(n, int); nov = 0; nt = 0
        for c in np.unique(wc):
            ii = np.where(wc == c)[0]
            e, p, k, o = estimate(utm[ii], tiles)
            est[ii], npx[ii] = e, p; nov += o; nt += k
        tb = (tb.append_column("area_m2", pa.array(area)).append_column("work_cell", pa.array(wc))
                .append_column("gob_p90", pa.array(est, mask=np.isnan(est))).append_column("gob_px", pa.array(npx)))
        con.register("t", tb)
        con.execute(f"COPY (SELECT * FROM t ORDER BY work_cell, id) TO '{fo.as_posix()}' (FORMAT parquet)")
        con.unregister("t")
        log.setdefault("buildings", {})[f.stem] = dict(n=n, with_px=int((npx > 0).sum()), overlap_recomputed=nov,
                                                       raster_reads=nt, s=round(time.perf_counter() - t, 1))
        print(msg(f"M2 nhà {f.stem}: {n} · có điểm ảnh {(npx > 0).sum()} · chồng {nov}",
                  f"M2 buildings {f.stem}: {n} · with raster pixels {(npx > 0).sum()} · overlapping {nov}")
              + f" · {time.perf_counter() - t:.0f}s", flush=True)


# ---------------- đường ----------------
def roads(scope, geom, con, log):
    src_dir, out_dir = work(scope) / "m1" / "roads", work(scope) / "m2" / "roads"
    out_dir.mkdir(parents=True, exist_ok=True)
    case = " ".join(f"WHEN '{k}' THEN {v}" for k, v in ROAD_WIDTH.items())
    for f in sorted(src_dir.glob("*.parquet")):
        fo = out_dir / f.name
        if fo.exists():
            continue
        con.execute(f"""COPY (SELECT id, geom, coalesce(class, 'unknown') AS class, subclass, name, cx, cy,
                CASE WHEN width_src BETWEEN 1 AND 60 THEN width_src ELSE CASE coalesce(class, 'unknown') {case} ELSE 5 END END AS width_m,
                CASE WHEN width_src BETWEEN 1 AND 60 THEN 'overture-width' ELSE 'assumed-by-class' END AS width_source,
                width_src
            FROM '{f.as_posix()}' ORDER BY id) TO '{fo.as_posix()}' (FORMAT parquet)""")
    r = con.execute(f"SELECT width_source, count(*) FROM '{(out_dir / '*.parquet').as_posix()}' GROUP BY 1").fetchall()
    log["roads"] = dict(r)
    print(msg("M2 đường", "M2 roads") + f": {dict(r)}")


# ---------------- gió ----------------
def wind(scope, geom, log):
    f = work(scope) / "m2" / "wind.json"
    if f.exists():
        return
    G = 0.25
    w, s, e, n = geom.bounds
    pts = []
    for i in range(math.floor(w / G), math.floor(e / G) + 1):
        for j in range(math.floor(s / G), math.floor(n / G) + 1):
            c = shapely.box(i * G, j * G, (i + 1) * G, (j + 1) * G)
            if c.intersects(geom):
                p = c.intersection(geom).representative_point()
                pts.append((round(p.x, 3), round(p.y, 3)))
    dirs = 16; bins = [0, 2, 4, 6, 8, 1e9]
    spec = region_spec(scope)                      # ô ngoài Việt Nam: múi giờ và nhóm tháng của nơi đó
    zone, seasons = spec.get("timezone", "Asia/Bangkok"), spec.get("seasons", SEASONS_VN)
    out = []
    for lon, lat in pts:
        t = time.perf_counter()
        r = requests.get(OPEN_METEO, params=dict(latitude=lat, longitude=lon, start_date=f"{WIND_YEARS[0]}-01-01",
                                                  end_date=f"{WIND_YEARS[1]}-12-31", hourly="wind_speed_10m,wind_direction_10m",
                                                  wind_speed_unit="ms", timezone=zone), timeout=300)
        r.raise_for_status(); h = r.json()["hourly"]
        sp = np.array([x if x is not None else np.nan for x in h["wind_speed_10m"]], float)
        di = np.array([x if x is not None else np.nan for x in h["wind_direction_10m"]], float)
        mo = np.array([int(x[5:7]) for x in h["time"]])
        ok = np.isfinite(sp) & np.isfinite(di)
        roses = {}
        for name, months in (("year", range(1, 13)), ("dry", seasons["dry"]), ("wet", seasons["wet"])):
            m = ok & np.isin(mo, list(months))
            calm = m & (sp < 0.5)
            mm = m & ~calm
            sec = np.floor(((di[mm] + 360 / dirs / 2) % 360) / (360 / dirs)).astype(int)
            spb = np.digitize(sp[mm], bins[1:-1])
            tab = np.zeros((dirs, len(bins) - 1), int)
            np.add.at(tab, (sec, spb), 1)
            tot = int(m.sum())
            roses[name] = dict(hours=tot, calm_ratio=round(calm.sum() / tot, 4), mean_speed=round(float(np.nanmean(sp[m])), 2),
                               freq=(tab / tot).round(5).tolist())
        out.append(dict(lon=lon, lat=lat, cell_deg=G, roses=roses))
        print(msg("M2 gió", "M2 wind") + f" {lon},{lat}: {time.perf_counter() - t:.0f}s", flush=True)
    doc = dict(source="era5-open-meteo", years=list(WIND_YEARS), height_m=10, directions=dirs,
               direction_convention="from, clockwise from north, sector 0 centred on N",
               speed_bins_ms=bins[:-1], calm_below_ms=0.5, seasons=seasons,
               points=out)
    f.write_text(json.dumps(doc), encoding="utf-8")
    log["wind_points"] = len(out)


def main(scope):
    t0 = time.perf_counter()
    con = duck()
    geom, _ = region(scope, con)
    (work(scope) / "m2").mkdir(parents=True, exist_ok=True)
    lf = work(scope) / "m2" / "merge.json"
    log = json.loads(lf.read_text()) if lf.exists() else {}
    tiles = gob_tiles(scope)
    w, s, e, n = geom.bounds
    bx = shapely.box(*TF.transform(w, s), *TF.transform(e, n))
    tiles = [t for t in tiles if shapely.box(*t[1]).intersects(bx)]
    log["gob_tiles_touching"] = len(tiles)
    timing = {}
    t = time.perf_counter(); buildings(scope, geom, tiles, con, log); timing["buildings_s"] = round(time.perf_counter() - t, 1)
    t = time.perf_counter(); roads(scope, geom, con, log); timing["roads_s"] = round(time.perf_counter() - t, 1)
    t = time.perf_counter(); wind(scope, geom, log); timing["wind_s"] = round(time.perf_counter() - t, 1)
    log.setdefault("runs", []).append(dict(timing, total_s=round(time.perf_counter() - t0, 1)))
    lf.write_text(json.dumps(log, indent=1), encoding="utf-8")
    print(f"M2 {scope}: {timing} · {time.perf_counter() - t0:.0f}s")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "core")
