"""M4 · Đóng gói GeoParquet + PMTiles + manifest, kiểm Schema rồi mới phát hành.

Gói = thư mục bất biến data/packs/<id>/<version>/ :
  buildings.parquet · roads.parquet · green.parquet · water.parquet  GeoParquet 1.x (geometry WGS84, cột bbox),
      hàng xếp theo ô làm 0,02° → app đọc theo khoảng (HTTP range) chỉ các nhóm hàng quanh khu đất
  basemap.pmtiles  vector tiles z12–15 (4 lớp: buildings h/tier/conf · roads · green · water) cho bản đồ chọn khu đất
  wind.json · landmarks.json · gazetteer.json
  manifest.json  theo schema/region-pack.schema.json
Cổng phát hành (điểm kiểm B1, kịch bản 57): ghi vào <version>.staging/ → `node scripts/check-pack.ts` (Ajv + ngữ nghĩa +
sha256/byte từng file) → qua mới đổi tên thành <version>/; hỏng thì giữ staging, báo lỗi, thoát 1. Bản đã có thì không ghi đè.

Chạy: py -3.12 pipeline/m4_pack.py core|full [--quarter 2026.Q4]
"""
import gzip, hashlib, json, math, shutil, subprocess, sys, time, warnings
from datetime import date
from pathlib import Path
import shapely
from shapely.geometry import shape

sys.path.insert(0, str(Path(__file__).parent))
from config import (DATA, ROOT, SCHEMA_VERSION, PIPELINE_VERSION, SOURCES, REGIONS, EPSG, ROAD_WIDTH, pack_version, region_spec, duck, msg)  # noqa: E402
from m1_fetch import work, region  # noqa: E402

ZMIN, ZMAX = 12, 15
E3857 = 20037508.342789244
LAYER_SRC = {"buildings": ["overture-buildings", "google-open-buildings-25d"], "roads": ["overture-transportation"],
             "green": ["overture-base"], "water": ["overture-base"], "landmarks": ["overture-places"], "wind": ["era5-open-meteo"],
             # B5 đợt 2
             "facilities": ["overture-base", "overture-buildings", "overture-places"], "trees": ["meta-canopy-height"],
             "terrain": ["copernicus-dem-glo30"]}
LAYER_SRC["buildings"] = LAYER_SRC["buildings"] + ["overture-places",          # công năng nhà suy từ POI (mức C)
                                                   "copernicus-dem-glo30"]     # chiều cao tự điền của hình lớn (M3); app dựa vào tên này để đọc cột flag
EXTRA = ("facilities", "trees", "terrain")                                      # lớp M3b (m3b_layers.py)
# thuộc tính đưa vào vector tile (tối thiểu cho bản đồ chọn khu đất)
MVT_PROPS = {"buildings": "height_m AS h, tier::INTEGER AS tier, confidence AS conf", "roads": "class, level::INTEGER AS level, name",
             "green": "class", "water": "class"}
PROPN = {"buildings": ["h", "tier", "conf"], "roads": ["class", "level", "name"], "green": ["class"], "water": ["class"]}
MVT_ZMIN = {"buildings": 13, "roads": 12, "green": 12, "water": 12}


def sha(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def coverage(geom, epsg, wards=None):
    """Ranh vùng có dữ liệu cho manifest.extent: GeoJSON (WGS84, simplify ~0,00008° ≈ 9 m, 7 số lẻ) + diện tích km² (đo ở EPSG
    mét, trên ranh gốc) + số phường ghép (nếu có). App / MCP kiểm điểm chọn theo ranh này thay vì bbox."""
    from shapely.geometry import mapping
    from shapely.ops import transform
    from pyproj import Transformer
    # shapely 2.2 deprecates ops.transform (still valid with shapely>=2.0) and the warning prints a local path.
    warnings.filterwarnings("ignore", message=r"The 'shapely\.ops\.transform\(\)' function is deprecated", category=DeprecationWarning)
    simp = shapely.set_precision(geom.simplify(0.00008, preserve_topology=True), 1e-7)
    km2 = transform(Transformer.from_crs(4326, epsg, always_xy=True).transform, geom).area / 1e6
    out = dict(coverage_wgs84=json.loads(json.dumps(mapping(simp))), coverage_km2=round(km2, 2))
    if wards:
        out["coverage_wards"] = wards
    return out


def geoparquet(con, scope, lay, out):
    src = (work(scope) / "m3" / f"{lay}.parquet").as_posix()
    order = "work_cell, id" if lay == "buildings" else "floor(cx / 0.02), floor(cy / 0.02), id"
    drop = "geom, cx, cy" + (", work_cell, gob_p90, gob_px" if lay == "buildings" else ", width_src" if lay == "roads"
                             else ", z_dsm" if lay == "terrain" else "")
    rename = "cls AS class, " if lay == "buildings" else ""
    con.execute(f"""COPY (SELECT * EXCLUDE ({drop}{', cls' if lay == 'buildings' else ''}), {rename}
            ST_GeomFromWKB(geom) AS geometry,
            struct_pack(xmin := ST_XMin(ST_GeomFromWKB(geom)), ymin := ST_YMin(ST_GeomFromWKB(geom)),
                        xmax := ST_XMax(ST_GeomFromWKB(geom)), ymax := ST_YMax(ST_GeomFromWKB(geom))) AS bbox
        FROM '{src}' ORDER BY {order})
        TO '{out.as_posix()}' (FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE 8192)""")
    return con.execute(f"SELECT count(*) FROM '{out.as_posix()}'").fetchone()[0]


def pmtiles(con, scope, out, bounds):
    from pmtiles.writer import Writer
    from pmtiles.tile import zxy_to_tileid, TileType, Compression
    for lay in MVT_PROPS:
        con.execute(f"""CREATE OR REPLACE TEMP TABLE m_{lay} AS SELECT id AS _id, {MVT_PROPS[lay]},
            ST_Transform(ST_GeomFromWKB(geom), 'EPSG:4326', 'EPSG:3857', always_xy := true) AS g
            FROM '{(work(scope) / 'm3' / f'{lay}.parquet').as_posix()}'""")
    tiles = {}
    for z in range(ZMIN, ZMAX + 1):
        n = 2 ** z
        for lay in MVT_PROPS:
            if z < MVT_ZMIN[lay]:
                continue
            filt = "WHERE level <= 3" if (lay == "roads" and z == 12) else ""
            rows = con.execute(f"""
                WITH f AS (SELECT *, ST_XMin(g) x0, ST_XMax(g) x1, ST_YMin(g) y0, ST_YMax(g) y1 FROM m_{lay} {filt}),
                t AS (SELECT f.*, tx, ty FROM f,
                      range(CAST(floor((x0 + {E3857}) / (2 * {E3857}) * {n}) AS BIGINT), CAST(floor((x1 + {E3857}) / (2 * {E3857}) * {n}) AS BIGINT) + 1) r1(tx),
                      range(CAST(floor(({E3857} - y1) / (2 * {E3857}) * {n}) AS BIGINT), CAST(floor(({E3857} - y0) / (2 * {E3857}) * {n}) AS BIGINT) + 1) r2(ty)),
                c AS (SELECT * EXCLUDE (g, x0, x1, y0, y1), ST_AsMVTGeom(g, ST_Extent(ST_TileEnvelope({z}, tx::INTEGER, ty::INTEGER)), 4096, 64, true) AS geometry FROM t)
                SELECT tx, ty, ST_AsMVT(struct_pack(geometry := geometry, {', '.join(f'{p} := {p}' for p in PROPN[lay])}), '{lay}' ORDER BY _id)
                FROM c WHERE geometry IS NOT NULL AND NOT ST_IsEmpty(geometry)
                GROUP BY tx, ty""").fetchall()
            for tx, ty, blob in rows:
                tiles.setdefault((z, tx, ty), []).append(bytes(blob))
    w_, s_, e_, n_ = bounds
    with open(out, "wb") as f:
        wr = Writer(f)
        for (z, x, y) in sorted(tiles, key=lambda k: zxy_to_tileid(*k)):
            wr.write_tile(zxy_to_tileid(z, x, y), gzip.compress(b"".join(tiles[(z, x, y)]), mtime=0))
        wr.finalize(dict(tile_type=TileType.MVT, tile_compression=Compression.GZIP, min_zoom=ZMIN, max_zoom=ZMAX,
                         min_lon_e7=int(w_ * 1e7), min_lat_e7=int(s_ * 1e7), max_lon_e7=int(e_ * 1e7), max_lat_e7=int(n_ * 1e7),
                         center_zoom=14, center_lon_e7=int((w_ + e_) / 2 * 1e7), center_lat_e7=int((s_ + n_) / 2 * 1e7)),
                    dict(name="I&M Site basemap", attribution="© Overture Maps Foundation, OpenStreetMap contributors (ODbL) · Google Open Buildings 2.5D (CC BY 4.0) · Copernicus DEM GLO-30 © DLR, Airbus",
                         vector_layers=[dict(id=k, fields={}, minzoom=MVT_ZMIN[k], maxzoom=ZMAX) for k in MVT_PROPS]))
    return len(tiles)


def gazetteer(con, scope, landmarks):
    rows = con.execute(f"""SELECT name, min(level) lv, count(*) n,
            ST_X(ST_Centroid(ST_Union_Agg(ST_GeomFromWKB(geom)))) x, ST_Y(ST_Centroid(ST_Union_Agg(ST_GeomFromWKB(geom)))) y
        FROM '{(work(scope) / 'm3' / 'roads.parquet').as_posix()}' WHERE name IS NOT NULL GROUP BY name ORDER BY name""").fetchall()
    ent = [dict(kind="road", name=n, level=lv, segments=c, lon=round(x, 6), lat=round(y, 6)) for n, lv, c, x, y in rows]
    ent += [dict(kind="landmark", id=l["id"], name=l["name"]["vi"], name_en=l["name"]["en"], lon=l["lon"], lat=l["lat"]) for l in landmarks]
    return ent


def layers_note(w):
    """Số đo M3b (B5 đợt 2) cho notes manifest."""
    r = json.loads((w / "m3" / "layers.json").read_text(encoding="utf-8"))
    u, fa, tr, te = r["use"], r["facilities"], r["trees"], r["terrain"]
    return (f"Công năng nhà: nhãn Overture {u['from_tag']} (A), suy từ POI ≥ 0,7 trong / cách ≤ {u['snap_m']:g} m {u['from_places']} (C), "
            f"không rõ {u['none']}. Công trình công cộng {fa['total']} (thửa land_use / nhà gắn nhãn A, POI ≥ 0,8 C). "
            f"Tán cây Meta CHM ≥ 5 m: {tr['patches']} mảng, {tr['canopy_m2']} m², đã bỏ {tr['canopy_on_roofs_removed_m2']} m² nằm trong footprint nhà. "
            f"Địa hình: Copernicus GLO-30 (DSM) {te['shape'][0]}×{te['shape'][1]} điểm, z_ground = lọc min 150 m + trung bình 3×3 (mức D).")


def main(scope, quarter):
    t0 = time.perf_counter()
    con = duck()
    geom, props = region(scope, con)
    reg = region_spec(scope); ver = pack_version(scope, quarter)
    final = DATA / "packs" / reg["id"] / ver
    if final.exists():
        sys.exit(msg(f"Gói {reg['id']} {ver} đã phát hành ({final}) — gói bất biến, không ghi đè. Đổi quý/hậu tố để ra bản mới.",
                     f"Pack {reg['id']} {ver} is already published ({final}): packs are never overwritten. Change the quarter or suffix to make a new one."))
    st = final.with_name(ver + ".staging")
    if st.exists():
        shutil.rmtree(st)
    st.mkdir(parents=True)
    timing, files = {}, {}

    t = time.perf_counter()
    counts = {lay: geoparquet(con, scope, lay, st / f"{lay}.parquet") for lay in ("buildings", "roads", "green", "water") + EXTRA}
    timing["geoparquet_s"] = round(time.perf_counter() - t, 1)
    t = time.perf_counter()
    ntile = pmtiles(con, scope, st / "basemap.pmtiles", geom.bounds)
    timing["pmtiles_s"] = round(time.perf_counter() - t, 1)

    lm_f = Path(__file__).parent / "landmarks" / f"{reg['id']}.json"   # địa danh chọn tay; vùng chưa có thì gói không có mục nào
    lm_all = (json.loads(lm_f.read_text(encoding="utf-8")) if lm_f.exists() else
              dict(source="overture-places", note="Chưa có địa danh chọn tay cho vùng này (pipeline/landmarks/<id>.json).", items=[]))
    shapely.prepare(geom)
    lm = [l for l in lm_all["items"] if geom.contains(shapely.Point(l["lon"], l["lat"]))]
    (st / "landmarks.json").write_text(json.dumps(dict(source=lm_all["source"], confidence="C", curated_by="lab", note=lm_all["note"], items=lm),
                                                  ensure_ascii=False, indent=1), encoding="utf-8")
    shutil.copy(work(scope) / "m2" / "wind.json", st / "wind.json")
    gz = gazetteer(con, scope, lm)
    (st / "gazetteer.json").write_text(json.dumps(gz, ensure_ascii=False), encoding="utf-8")

    rep = json.loads((work(scope) / "m3" / "check.json").read_text(encoding="utf-8"))
    fetch = json.loads((work(scope) / "m1" / "fetch.json").read_text(encoding="utf-8"))
    wind = json.loads((st / "wind.json").read_text(encoding="utf-8"))
    f = lambda name, fmt: dict(path=name, format=fmt, bytes=(st / name).stat().st_size, sha256=sha(st / name))
    pm = f("basemap.pmtiles", "pmtiles")
    lic = {s["id"]: s["license"] for s in SOURCES}
    lay = lambda lid, fl, cnt: dict(id=lid, sources=LAYER_SRC[lid], license=sorted({lic[s] for s in LAYER_SRC[lid]}),
                                    feature_count=cnt, files=fl)
    bb = rep["buildings"]; tot = bb["kept"]
    share = lambda k: dict(count=bb["by_confidence"][k], ratio=round(bb["by_confidence"][k] / tot, 4))
    used = {s for v in LAYER_SRC.values() for s in v} | {"overture-divisions"}
    w_, s_, e_, n_ = geom.bounds
    try:
        commit = subprocess.run(["git", "-C", str(ROOT), "rev-parse", "--short", "HEAD"], capture_output=True, text=True).stdout.strip()
    except OSError:
        commit = ""
    bound = "ranh Overture divisions" if reg.get("kind") != "box" else "ô vuông ngoài Việt Nam, không theo ranh tỉnh; Overture"
    man = dict(kind="region-pack", schema_version=SCHEMA_VERSION, id=reg["id"], version=ver, status="release", name=reg["name"],
               built_at=date.today().isoformat(), pipeline=dict(version=PIPELINE_VERSION, **({"commit": commit} if commit else {})),
               extent=dict(bbox_wgs84=[round(w_, 5), round(s_, 5), round(e_, 5), round(n_, 5)], epsg=EPSG,
                           **coverage(geom, EPSG, len(props.get("wards") or {}))),
               sources=[dict(s, release=fetch["release"]) if s["id"].startswith("overture-") else s
                        for s in SOURCES if s["id"] in used],
               layers=[lay("buildings", [f("buildings.parquet", "geoparquet"), pm], counts["buildings"]),
                       lay("roads", [f("roads.parquet", "geoparquet"), pm], counts["roads"]),
                       lay("green", [f("green.parquet", "geoparquet"), pm], counts["green"]),
                       lay("water", [f("water.parquet", "geoparquet"), pm], counts["water"]),
                       *[lay(x, [f(f"{x}.parquet", "geoparquet")], counts[x]) for x in EXTRA],
                       lay("landmarks", [f("landmarks.json", "json")], len(lm)),
                       lay("wind", [f("wind.json", "json")], len(wind["points"]))],
               confidence=dict(scope="buildings", total=tot, A=share("A"), B=share("B"), C=share("C")),
               gazetteer=dict(path="gazetteer.json", entries=len(gz)),
               building_merge=dict(before=bb["valid"], added=0, duplicates_dropped=bb["duplicates_dropped"], after=tot),
               notes=(f"Phạm vi: {reg['name']['vi']} ({bound} {props['release']}). "
                      f"M1 tải {sum(fetch['totals'].values())} phần tử theo ô {fetch['fetch_cell_deg']}°; M3 bỏ {bb['dropped_small']} footprint < 2 m², "
                      f"{bb['dropped_underground']} nhà ngầm (trước 'before'), {bb['duplicates_dropped']} trùng. Bù nhà: Overture đã gộp OSM + Microsoft + "
                      f"Google Open Buildings ({', '.join(f'{k} {v}' for k, v in bb['by_footprint_dataset'].items())}), pipeline không thêm (added 0). "
                      f"Bề rộng đường: width_rules Overture nếu có, còn lại giả định theo cấp ({json.dumps(ROAD_WIDTH)}), mức tin C. "
                      f"Vector tile z{ZMIN}–{ZMAX}: {ntile} ô. " + layers_note(work(scope))))
    if reg.get("kind") == "box":                   # chỉ gói ngoài Việt Nam; gói Việt Nam không có trường này
        man["analysis"] = dict(scope_kind="box", country=reg["country"], timezone=reg["timezone"], utc_offset_min=reg["utc_offset_min"])
    (st / "manifest.json").write_text(json.dumps(man, ensure_ascii=False, indent=2), encoding="utf-8")

    # ---- cổng: Schema + file ----
    r = subprocess.run(["node", str(ROOT / "scripts" / "check-pack.ts"), str(st / "manifest.json")], capture_output=True, text=True, encoding="utf-8")
    print(r.stdout.strip())
    if r.returncode != 0:
        print(r.stderr.strip())
        sys.exit(msg(f"KHÔNG phát hành: gói không qua kiểm (staging giữ ở {st})",
                     f"NOT published: the pack failed the check (staging kept at {st})"))
    st.rename(final)
    timing["total_s"] = round(time.perf_counter() - t0, 1)
    size = {p.name: p.stat().st_size for p in final.iterdir()}
    (work(scope) / "m4.json").write_text(json.dumps(dict(version=ver, path=str(final), timing=timing, bytes=size, tiles=ntile), indent=1), encoding="utf-8")
    print(msg("M4 phát hành", "M4 published") + f" {reg['id']} {ver} → {final} · {sum(size.values()) / 1e6:.1f} MB "
          f"({', '.join(f'{k} {v / 1e6:.1f}' for k, v in size.items())}) · {timing}")


if __name__ == "__main__":
    a = sys.argv[1:]
    q = a[a.index("--quarter") + 1] if "--quarter" in a else "2026.Q4"
    main(a[0] if a and not a[0].startswith("--") else "core", q)
