# Areas outside Vietnam (pipeline/run.py --tam): a square of 0.1 degree cells named after the country, its UTM zone, the
# clock of the place, two half-years for the wind roses. The rules for Vietnam must stay what they were.
# No network: country, time zone and wind come from stubs.
# Run: py -3.12 tests/box_area.py   (macOS / Linux: python3.12 tests/box_area.py)
import json, sys, tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
from shapely.geometry import shape
import config, m1_fetch, m2_merge, run

bad = 0


def row(ok, what, note=""):
    global bad
    bad += not ok
    print(f"{'PASS' if ok else 'FAIL'}  {what:<56} {note}", flush=True)


def stops(f, *text):
    try:
        f()
        return False
    except SystemExit as ex:
        return any(t in str(ex) for t in text)


LAND = {"TH": dict(code="TH", vi="Thái Lan", en="Thailand"), "FR": dict(code="FR", vi="Pháp", en="France"),
        "VN": dict(code="VN", vi="Việt Nam", en="Vietnam")}
real_clock = run.clock_at
run.clock_at = lambda lon, lat: ("Asia/Bangkok", 420) if lon > 90 else ("Europe/Paris", 60)


def at(cc):
    run.country_at = lambda lon, lat: LAND.get(cc)


# ---- the square: id, version suffix, corners, UTM zone, name
at("TH")
s = run.box_scope(100.48893, 13.74375, 0.1)
row((s["id"], s["version_suffix"], s["clip"], s["epsg"]) == ("th", "e1004n137", [100.4, 13.7, 100.5, 13.8], 32647),
    "Bangkok: id, suffix, corners, UTM 47N", f"{s['id']}-{s['version_suffix']} {s['clip']} {s['epsg']}")
row(s["name"] == dict(vi="Thái Lan: ô 0,1° từ 100,4° Đ, 13,7° B", en="Thailand: 0.1° cell from 100.4° E, 13.7° N"), "Bangkok: name", s["name"]["vi"])
at("FR")
p = run.box_scope(2.295, 48.8738, 0.2)
row((p["version_suffix"], p["epsg"], p["timezone"], p["utc_offset_min"]) == ("e22n488k2", 32631, "Europe/Paris", 60),
    "Paris, 2 x 2 cells: suffix, UTM 31N, clock", f"{p['version_suffix']} {p['epsg']} UTC{p['utc_offset_min'] / 60:+g}")

# ---- limits, refused before any download
limit = (config.BOX_LIMIT_MSG, config.BOX_LIMIT_MSG_EN)
for what, lon, lat in (("London, west of 0", -0.12, 51.5), ("first cell east of 0", 0.05, 47.5), ("Bali, southern hemisphere", 115.2, -8.6),
                       ("Nairobi, southern hemisphere", 36.8, -1.3), ("Tokyo, east of 109.5", 139.7, 35.7), ("Hoang Sa", 112.33, 16.83)):
    row(stops(lambda: run.box_scope(lon, lat, 0.1), *limit), f"refused: {what}")
at(None)
row(stops(lambda: run.box_scope(100.5, 10.0, 0.1), "biển", "sea"), "refused: open sea")
at("VN")
row(stops(lambda: run.box_scope(105.0, 10.0, 0.1), "--tinh"), "refused: Vietnam without a province")

# ---- standard time: summer time never counts, half hours stay, a newer rule than duckdb's table wins
got = [run.standard_offset_min(z, now) for z, now in
       (("Europe/Paris", 60), ("Europe/Paris", 120), ("Asia/Kolkata", 330), ("Asia/Bangkok", 420), ("Asia/Almaty", 999))]
row(got == [60, 60, 330, 420, 999], "standard time from the time zone name", str(got))

# ---- Vietnam: same grid, same name, none of the new fields
clip, sfx = run.grid_cell(108.221, 16.068, 0.1)
nm = run.cell_name("Đà Nẵng", "Da Nang", 0.1, clip)
row((sfx, clip, nm["vi"]) == ("e1082n160", [108.2, 16.0, 108.3, 16.1], "Đà Nẵng: ô 0,1° từ 108,2° Đ, 16,0° B"), "Da Nang cell as before", nm["vi"])
row(config.SEASONS_VN == dict(dry=[12, 1, 2, 3, 4], wet=[5, 6, 7, 8, 9, 10, 11]), "Vietnam seasons as before")


# ---- M1 takes the whole square; M2 asks the wind in the clock of the place and counts its months
class Wind:
    asked = []

    def raise_for_status(self): pass

    def json(self):                                   # one hour a month, speed = month number
        t = [f"2020-{m:02d}-15T00:00" for m in range(1, 13)]
        return dict(hourly=dict(time=t, wind_speed_10m=list(range(1, 13)), wind_direction_10m=[90] * 12))


def get(url, params, timeout):
    Wind.asked.append(params["timezone"])
    return Wind()


m2_merge.requests.get = get
vn = dict(id="vn-dn", version_suffix="e1082n160", name=nm, region="Đà Nẵng", code="VN-DN", clip=clip, epsg=32649, point=[108.2, 16.0])
with tempfile.TemporaryDirectory(prefix="iandm-box-") as t:
    for spec, months in ((s, config.SEASONS_BOX), (vn, config.SEASONS_VN)):
        w = Path(t) / spec["id"]
        (w / "m2").mkdir(parents=True)
        for m in (m1_fetch, m2_merge):
            m.region_spec = lambda scope, spec=spec: spec
            m.work = lambda scope, w=w: w
        if spec is s:
            geom, props = m1_fetch.region_tinh("x", None, w / "region.geojson")
            saved = shape(json.loads((w / "region.geojson").read_text(encoding="utf-8"))["geometry"])
            row(list(geom.bounds) == s["clip"] and saved.equals(geom) and props["wards_total"] == 0, "M1: area = the square, no wards")
        m2_merge.wind("x", geom, {})
        d = json.loads((w / "m2" / "wind.json").read_text(encoding="utf-8"))
        mean = {k: d["points"][0]["roses"][k]["mean_speed"] for k in ("dry", "wet")}
        want = {k: round(sum(v) / len(v), 2) for k, v in months.items()}
        row(d["seasons"] == months and mean == want, f"M2 wind {spec['id']}: months counted = months written", str(mean))
row(set(Wind.asked) == {"Asia/Bangkok"}, "M2 wind: clock of the place, Vietnam unchanged", str(sorted(set(Wind.asked))))

print("all passed" if not bad else f"{bad} failed")
sys.exit(1 if bad else 0)
