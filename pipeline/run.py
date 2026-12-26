"""Chạy trọn pipeline M1 → M4 cho một phạm vi, đo thời gian từng bước.

  py -3.12 pipeline/run.py core|full [--quarter 2026.Q4]          TP.HCM (khu lõi 24 phường | ranh 2025)
  py -3.12 pipeline/run.py --tinh "Đà Nẵng" [--o 0.1]              cả tỉnh, hoặc một ô o° quanh trung tâm tỉnh
  py -3.12 pipeline/run.py --tam 108.22,16.07 [--o 0.1]            ô o° (mặc định 0,1°) chứa điểm; tỉnh tự tìm theo điểm
  py -3.12 pipeline/run.py --tam 100.489,13.744                    điểm ngoài Việt Nam: ô vuông chứa điểm, không có ranh tỉnh

Tỉnh: ranh Overture divisions (34 tỉnh, sắp xếp hành chính 2025; ODbL, xem DATA-LICENSE.md). Tên gõ có dấu hay không đều
được ("Da Nang", "Thành phố Đà Nẵng"). --o là bội của 0,1° (ô tải M1): 0.1 = 1 ô ≈ 11 × 11 km, 0.2 = 2 × 2 ô …
Phạm vi tỉnh: gói vn-<mã ISO 3166-2>/v<quý>[-e<kinh×10>n<vĩ×10>[k<số ô>]] (vd vn-dn/v2026.Q4-e1082n160), dữ liệu trung
gian ở data/work/<id>[-e…]/ (spec scope.json), múi UTM theo kinh độ (IANDM_EPSG truyền cho các bước).
Ngoài Việt Nam: bán cầu Bắc, từ 0,1°E tới 109,5°E. Gói <mã nước>/v<quý>-e<kinh×10>n<vĩ×10>[k<số ô>] (vd th/v2026.Q4-e1004n137),
vùng = khung ô; giờ trên tấm bóng = giờ chuẩn của nơi đó (không tính giờ mùa hè).
--lang en|vi (hoặc biến môi trường IANDM_LANG): ngôn ngữ của log dựng; mặc định tiếng Việt.
Build log in English: add --lang en, or set IANDM_LANG=en.
Mỗi bước bỏ qua phần đã có trong data/work/<scope>/ (chạy lại tiếp được). Muốn dựng lại từ đầu: xoá data/work/<scope>/.
Kết quả: gói ở data/packs/<id>/<version>/ (chỉ khi qua cổng Schema) + data/work/<scope>/run.json (giây từng bước).
"""
import json, math, os, subprocess, sys, time, unicodedata
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
import config  # noqa: E402
from config import (BOX_LIMIT_MSG, BOX_LIMIT_MSG_EN, DATA, EAST_LIMIT_LON, EAST_LIMIT_MSG, EAST_LIMIT_MSG_EN, FETCH_CELL,  # noqa: E402
                    OPEN_METEO, SEASONS_BOX, msg, utm_epsg)

STEPS = ("m1_fetch", "m2_merge", "m3_check", "m3b_layers", "m4_pack")
ID_ALIAS = {"VN-SG": "vn-hcm"}           # gói TP.HCM có sẵn mang id vn-hcm (mã ISO là VN-SG)


def fold(s):
    s = unicodedata.normalize("NFD", s.replace("đ", "d").replace("Đ", "D"))
    return "".join(c for c in s if not unicodedata.combining(c)).lower().strip()


def short(name):
    for p in ("Thành phố ", "Tỉnh "):
        if name.startswith(p):
            return name[len(p):]
    return name


def regions():
    """34 tỉnh (Overture divisions, đất liền): tên, tên EN, mã, bbox, điểm trung tâm (thủ phủ nếu có). Cache data/work/src/."""
    f = DATA / "work" / "src" / f"vn_regions_{config.OVERTURE_RELEASE}.json"
    if f.exists():
        return json.loads(f.read_text(encoding="utf-8"))
    from config import duck
    con = duck()
    print(msg("Tra danh sách tỉnh (Overture divisions, ~30 s, một lần)…",
              "Looking up the province list (Overture divisions, ~30 s, once)…"), flush=True)
    src = f"read_parquet('{config.OVERTURE}/theme=divisions/type={{}}/*', hive_partitioning=1)"
    areas = con.execute(f"""SELECT region, any_value(names.primary), any_value(names.common['en']),
        min(bbox.xmin), min(bbox.ymin), max(bbox.xmax), max(bbox.ymax) FROM {src.format('division_area')}
        WHERE country = 'VN' AND subtype = 'region' AND class = 'land' GROUP BY region""").fetchall()
    pts = {r: (x, y, cap) for r, x, y, cap in con.execute(f"""SELECT region, ST_X(geometry), ST_Y(geometry), capital_division_ids
        FROM {src.format('division')} WHERE country = 'VN' AND subtype = 'region'""").fetchall()}
    caps = [c[0] for _, _, c in pts.values() if c]
    capxy = dict(con.execute(f"""SELECT id, [ST_X(geometry), ST_Y(geometry)] FROM {src.format('division')}
        WHERE country = 'VN' AND id IN ({",".join(f"'{c}'" for c in caps)})""").fetchall()) if caps else {}
    out = []
    for code, name, en, x0, y0, x1, y1 in sorted(areas, key=lambda r: r[1]):
        x, y, cap = pts.get(code, ((x0 + x1) / 2, (y0 + y1) / 2, None))
        c = capxy.get(cap[0]) if cap else None
        # điểm trung tâm: thủ phủ nếu có và nằm trong bbox tỉnh, không thì điểm nhãn của tỉnh (vài tỉnh nằm ngoài khơi → tâm bbox)
        ok = lambda p: p and x0 <= p[0] <= x1 and y0 <= p[1] <= y1
        center = c if ok(c) else [x, y] if ok([x, y]) else [(x0 + x1) / 2, (y0 + y1) / 2]
        out.append(dict(code=code, name=name, en=en or name, bbox=[x0, y0, x1, y1], center=[round(center[0], 5), round(center[1], 5)]))
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    return out


def find_name(q, regs):
    k = fold(q)
    for p in ("thanh pho ", "tinh ", "tp. ", "tp "):
        k = k.removeprefix(p)
    hit = [r for r in regs if fold(short(r["name"])) == k] or [r for r in regs if k and k in fold(r["name"]) + " " + fold(r["en"])]
    if len(hit) != 1:
        names = ", ".join(msg(short(r["name"]), fold(r["en"]).title().replace(" Province", "")) for r in regs)
        raise SystemExit(msg(f"{'Không thấy' if not hit else 'Nhiều tỉnh khớp'} \"{q}\". Các tỉnh (Overture {config.OVERTURE_RELEASE}): {names}",
                             f"{'No province matches' if not hit else 'Several provinces match'} \"{q}\". Provinces (Overture {config.OVERTURE_RELEASE}): {names}"))
    return hit[0]


def find_point(lon, lat, regs):
    """Tỉnh chứa điểm; None = điểm ở nước khác hoặc xa mọi tỉnh (make_scope dựng ô vuông, box_scope)."""
    from config import duck
    cand = [r for r in regs if r["bbox"][0] <= lon <= r["bbox"][2] and r["bbox"][1] <= lat <= r["bbox"][3]]
    if not cand:
        return None
    codes = ",".join(f"'{r['code']}'" for r in cand)
    hit = duck().execute(f"""SELECT region FROM read_parquet('{config.OVERTURE}/theme=divisions/type=division_area/*', hive_partitioning=1)
        WHERE country = 'VN' AND subtype = 'region' AND class = 'land' AND region IN ({codes})
          AND ST_Contains(geometry, ST_Point({lon}, {lat})) LIMIT 1""").fetchall()
    if not hit:
        if (country_at(lon, lat) or {}).get("code", "VN") != "VN":      # trong bbox một tỉnh nhưng ở nước láng giềng
            return None
        raise SystemExit(msg(f"Điểm {lon}, {lat} không nằm trên đất liền tỉnh nào (biển?)",
                             f"Point {lon}, {lat} is not on the land of any province (sea?)"))
    return next(r for r in cand if r["code"] == hit[0][0])


def country_at(lon, lat):
    """Nước có đất liền chứa điểm (Overture divisions): code ISO 3166-1, tên vi / en; None = biển."""
    from config import duck
    hit = duck().execute(f"""SELECT country, any_value(names.common['vi']), any_value(names.common['en']), any_value(names.primary)
        FROM read_parquet('{config.OVERTURE}/theme=divisions/type=division_area/*', hive_partitioning=1)
        WHERE subtype = 'country' AND class = 'land' AND bbox.xmin <= {lon} AND bbox.xmax >= {lon}
          AND bbox.ymin <= {lat} AND bbox.ymax >= {lat} AND ST_Contains(geometry, ST_Point({lon}, {lat}))
        GROUP BY country ORDER BY country LIMIT 1""").fetchall()
    if not hit:
        return None
    cc, vi, en, primary = hit[0]
    return dict(code=cc, vi=vi or en or primary or cc, en=en or primary or cc)


def standard_offset_min(zone, now_min):
    """Phút lệch UTC theo giờ chuẩn của múi giờ IANA (không tính giờ mùa hè). now_min = phút lệch Open-Meteo trả về: theo
    ngày chạy, có thể là giờ mùa hè; dùng khi bảng múi giờ của duckdb cũ hơn (không khớp tháng 1 lẫn tháng 7)."""
    import duckdb
    year = [int(m) for m in duckdb.execute("""SELECT [(epoch(t AT TIME ZONE $1) - epoch(t)) / 60 FOR t IN
        [TIMESTAMPTZ '2026-01-15 12:00:00+00', TIMESTAMPTZ '2026-07-15 12:00:00+00']]""", [zone]).fetchone()[0]]
    return min(year) if now_min in year else now_min


def clock_at(lon, lat):
    """Múi giờ của điểm: tên IANA (Open-Meteo, timezone=auto) và phút lệch UTC theo giờ chuẩn."""
    import requests
    why = ""
    for k in range(3):
        try:
            r = requests.get(OPEN_METEO, params=dict(latitude=lat, longitude=lon, start_date="2025-01-15", end_date="2025-01-15",
                                                     hourly="wind_speed_10m", timezone="auto"), timeout=60)
            r.raise_for_status()
            d = r.json()
            return d["timezone"], standard_offset_min(d["timezone"], round(d["utc_offset_seconds"] / 60))
        except requests.RequestException as ex:
            why = str(ex)
            time.sleep(5 * (k + 1))
    raise SystemExit(msg(f"Không tra được múi giờ của {lon}, {lat} (Open-Meteo): {why}. Chạy lại lệnh sau ít phút.",
                         f"Could not look up the time zone of {lon}, {lat} (Open-Meteo): {why}. Run the command again in a few minutes."))


def box_scope(lon, lat, o):
    """Ô vuông o° chứa một điểm ngoài Việt Nam: không có ranh tỉnh, vùng = khung ô, cùng lưới 0,1° như phạm vi tỉnh."""
    clip, sfx = grid_cell(lon, lat, o)
    if clip[0] <= 0 or clip[1] <= 0 or clip[0] >= EAST_LIMIT_LON:      # ô sát 0°: đệm địa hình cần ô DEM tây / nam
        raise SystemExit(msg(BOX_LIMIT_MSG, BOX_LIMIT_MSG_EN))
    c = country_at(lon, lat)
    if c is None:
        raise SystemExit(msg(f"Điểm {lon}, {lat} không nằm trên đất liền nước nào (biển?)",
                             f"Point {lon}, {lat} is not on the land of any country (sea?)"))
    if c["code"] == "VN":
        raise SystemExit(msg(f"Điểm {lon}, {lat} ở Việt Nam nhưng không thuộc tỉnh nào trong Overture divisions: dùng --tinh",
                             f"Point {lon}, {lat} is in Vietnam but in no province of Overture divisions: use --tinh"))
    zone, off = clock_at(lon, lat)
    return dict(id=c["code"].lower(), version_suffix=sfx, name=cell_name(c["vi"], c["en"], o, clip), region=c["en"], code=c["code"],
                clip=clip, epsg=utm_epsg((clip[0] + clip[2]) / 2), point=[lon, lat], kind="box", country=c["code"],
                timezone=zone, utc_offset_min=off, seasons=SEASONS_BOX)


def grid_cell(lon, lat, o):
    """Khung k × k ô của lưới 0,1° chứa điểm và hậu tố phiên bản e<kinh×10>n<vĩ×10>[k<số ô>]."""
    k = round(o / FETCH_CELL)
    if k < 1 or abs(k * FETCH_CELL - o) > 1e-9:
        raise SystemExit(msg(f"--o phải là bội của {FETCH_CELL}° (ô tải M1), vd 0.1 hoặc 0.2",
                             f"--o must be a multiple of {FETCH_CELL}° (the M1 download cell), e.g. 0.1 or 0.2"))
    i0 = math.floor(lon / FETCH_CELL) - (k - 1) // 2
    j0 = math.floor(lat / FETCH_CELL) - (k - 1) // 2
    clip = [round(i0 * FETCH_CELL, 4), round(j0 * FETCH_CELL, 4), round((i0 + k) * FETCH_CELL, 4), round((j0 + k) * FETCH_CELL, 4)]
    return clip, f"e{i0}n{j0}" + (f"k{k}" if k > 1 else "")


def cell_name(vi, en, o, clip):
    deg = f"{o:g}"
    return dict(vi=f"{vi}: " + f"ô {deg}° từ {clip[0]:.1f}° Đ, {clip[1]:.1f}° B".replace(".", ","),
                en=f"{en}: {deg}° cell from {clip[0]:.1f}° E, {clip[1]:.1f}° N")


def make_scope(a):
    """--tinh / --tam → data/work/<scope>/scope.json (spec đọc lại ở config.region_spec)."""
    config.use_overture()                          # province list and province of a point
    regs = regions()
    o = float(a[a.index("--o") + 1]) if "--o" in a else (FETCH_CELL if "--tam" in a else None)
    if "--tam" in a:
        lon, lat = (float(v) for v in a[a.index("--tam") + 1].split(","))
        reg = find_point(lon, lat, regs)
        if reg is None:
            return write_scope(box_scope(lon, lat, o))
    else:
        reg = find_name(a[a.index("--tinh") + 1], regs)
        lon, lat = reg["center"]
    pid = ID_ALIAS.get(reg["code"], "vn-" + reg["code"].split("-", 1)[1].lower())
    nm_vi, nm_en = short(reg["name"]), fold(reg["en"]).title().replace(" Province", "")   # "Đà Nẵng" → "Da Nang"
    if o is None:
        clip, sfx = None, None
        name = dict(vi=f"{nm_vi} (ranh 2025)", en=f"{nm_en} (2025 boundary)")
        cx = (reg["bbox"][0] + reg["bbox"][2]) / 2
    else:
        clip, sfx = grid_cell(lon, lat, o)
        if clip[0] >= EAST_LIMIT_LON:
            raise SystemExit(msg(EAST_LIMIT_MSG, EAST_LIMIT_MSG_EN))
        name = cell_name(nm_vi, nm_en, o, clip)
        cx = (clip[0] + clip[2]) / 2
    spec = dict(id=pid, version_suffix=sfx, name=name, region=reg["name"], code=reg["code"], clip=clip, epsg=utm_epsg(cx),
                point=[lon, lat])
    return write_scope(spec)


def write_scope(spec):
    scope = spec["id"] + (f"-{spec['version_suffix']}" if spec["version_suffix"] else "")
    clip, area = spec["clip"], spec["name"]["en"].split(":")[0].split(" (")[0]
    w = DATA / "work" / scope
    w.mkdir(parents=True, exist_ok=True)
    f = w / "scope.json"
    if f.exists():
        old = json.loads(f.read_text(encoding="utf-8"))
        if {k: old.get(k) for k in ("id", "clip", "code", "epsg")} != {k: spec[k] for k in ("id", "clip", "code", "epsg")}:
            raise SystemExit(msg(f"{f} đã có với phạm vi khác: xoá thư mục {w} rồi chạy lại",
                                 f"{f} already describes a different area: delete the folder {w}, then run again"))
    f.write_text(json.dumps(spec, ensure_ascii=False, indent=1), encoding="utf-8")
    clock = f" · {spec['timezone']}, UTC{spec['utc_offset_min'] / 60:+g}" if "timezone" in spec else ""
    print(msg(f"Phạm vi {scope}: {spec['region']} ({spec['code']}) · {'cả tỉnh' if clip is None else f'khung {clip}'} · EPSG {spec['epsg']}{clock}",
              f"Area {scope}: {area} ({spec['code']}) · {'whole province' if clip is None else f'box {clip}'} · EPSG {spec['epsg']}{clock}"), flush=True)
    return scope, spec


def take_lang(a):
    """Remove --lang en|vi from the arguments and hand it to every step through IANDM_LANG."""
    if "--lang" not in a:
        return a
    i = a.index("--lang")
    lang = a[i + 1].lower() if i + 1 < len(a) else ""
    if lang not in ("en", "vi"):
        raise SystemExit("--lang: en | vi")
    os.environ["IANDM_LANG"] = lang
    return a[:i] + a[i + 2:]


def main():
    a = take_lang(sys.argv[1:])
    env = dict(os.environ)
    if "--tinh" in a or "--tam" in a:
        scope, spec = make_scope(a)
        env["IANDM_EPSG"] = str(spec["epsg"])
        drop = {"--tinh", "--tam", "--o"}
        rest = [x for i, x in enumerate(a) if x not in drop and (i == 0 or a[i - 1] not in drop)]
    else:
        scope = a[0] if a and not a[0].startswith("--") else "core"
        rest = [x for x in a if x != scope]
    timing = {}
    t0 = time.perf_counter()
    for step in STEPS:
        t = time.perf_counter()
        r = subprocess.run([sys.executable, "-u", str(HERE / f"{step}.py"), scope] + (rest if step == "m4_pack" else []), env=env)
        timing[step] = round(time.perf_counter() - t, 1)
        if r.returncode:
            print(msg(f"Dừng ở {step} (mã {r.returncode})", f"Stopped at {step} (exit code {r.returncode})"))
            break
    w = DATA / "work" / scope
    (w / "run.json").write_text(json.dumps(timing, indent=1), encoding="utf-8")
    print(msg("Thời gian (s):", "Time (s):"), timing, msg("· tổng", "· total"), round(time.perf_counter() - t0, 1))
    m4 = w / "m4.json"
    if not r.returncode and m4.exists():
        p = json.loads(m4.read_text(encoding="utf-8"))["path"]
        url = f"http://localhost:5178/?pack=/packs/{Path(p).parent.name}/{Path(p).name}"
        print(msg(f"Gói: {p}\nMở app: npm run dev → bấm vào vùng mới trên bản đồ (hoặc {url})",
                  f"Pack: {p}\nOpen the app: npm run dev → click the new area on the map (or {url})"))
    sys.exit(r.returncode)


if __name__ == "__main__":
    main()
