# Blank buildings in pipeline/m3_check.py fill_blank(): filtered first, then filled in, in this order:
# Microsoft footprint -> left empty, flagged; 600 m2 and up -> GLO-30 surface minus ground; the rest -> 5 m.
# Synthetic terrain tiles in a temp folder; no network, no data/ needed.
# Run: py -3.12 tests/fill_heights.py   (macOS / Linux: python3.12 tests/fill_heights.py)
import re, sys, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))
import numpy as np, rasterio, shapely
from pyproj import Transformer
from rasterio.transform import from_origin
import config
from m3_check import fill_blank

bad = 0


def row(ok, what, note=""):
    global bad
    bad += not ok
    print(f"{'PASS' if ok else 'FAIL'}  {what:<44} {note}")


EPSG, STEP = 32648, 1 / 3600
utm = Transformer.from_crs(4326, EPSG, always_xy=True)
blk = lambda lon, lat, w, d: shapely.box(*(np.array(utm.transform(lon, lat) * 2) + [-w / 2, -d / 2, w / 2, d / 2]))
EDGE = 107.0                                      # two terrain tiles meet here
geoms = {
    "big": blk(107.003, 16.503, 60, 60), "edge": blk(EDGE, 16.507, 60, 60), "flat": blk(107.007, 16.507, 40, 40),
    "ms_big": blk(107.003, 16.503, 60, 60), "small": blk(107.005, 16.501, 10, 10), "ms_small": blk(107.006, 16.501, 10, 10),
    "just_under": blk(107.003, 16.503, 24.4, 24.5), "google": blk(107.003, 16.503, 60, 60), "floors": blk(107.003, 16.503, 60, 60),
    "unseen": blk(107.003, 16.503, 60, 60),
}
names = list(geoms); g = np.array(list(geoms.values()), object); area = shapely.area(g)
ds = ["OpenStreetMap", "Google Open Buildings", None, "Microsoft ML Buildings", "OpenStreetMap", "Microsoft ML Buildings",
      "OpenStreetMap", "Microsoft ML Buildings", "Microsoft ML Buildings", "Microsoft ML Buildings"]
est = np.array([0, 1.9, 0, 0, 0.5, 0, 0, 6, 0, np.nan])
h = np.array([np.nan] * 7 + [6, 9.9, np.nan])

with tempfile.TemporaryDirectory() as tmp:
    files = []
    for lon0 in (EDGE - 0.02, EDGE):              # ground 8 m, tops of the blocks 20 m ("big") and 14 m ("edge", west tile only)
        n = 72
        z = np.full((n, n), 8.0)
        cc, rr = np.meshgrid(np.arange(n), np.arange(n))
        px, py = utm.transform(lon0 + (cc + 0.5) * STEP, 16.52 - (rr + 0.5) * STEP)
        z[shapely.contains_xy(geoms["big"], px, py)] = 20
        if lon0 < EDGE:
            z[shapely.contains_xy(geoms["edge"], px, py)] = 14
        files.append(Path(tmp) / f"dem_{lon0:.2f}.tif")
        with rasterio.open(files[-1], "w", driver="GTiff", height=n, width=n, count=1, dtype="float32", crs="EPSG:4326",
                           transform=from_origin(lon0, 16.52, STEP, STEP)) as r:
            r.write(z.astype("float32"), 1)
    gone, glo, dflt, hg = fill_blank(g, area, ds, est, h, files, EPSG)
    nodem = fill_blank(g, area, ds, est, h, [], EPSG)

got = {n: "gone" if gone[i] else f"glo {hg[i]:.1f}" if glo[i] else "5 m" if dflt[i] else "as is" for i, n in enumerate(names)}
want = dict(big="glo 12.0", edge="glo 6.0", flat="5 m", ms_big="gone", small="5 m", ms_small="gone", just_under="5 m",
            google="as is", floors="as is", unseen="as is")
for n in names:
    row(got[n] == want[n], n, f"{area[names.index(n)]:.0f} m2: {got[n]}")
row(not (gone & glo | gone & dflt | glo & dflt).any(), "one rule per building")
row(not nodem[1].any() and nodem[2][names.index("big")], "no terrain tile (sea): default height")
ts = (ROOT / "schema" / "index.ts").read_text(encoding="utf-8")
for k in ("GLO30_METHOD", "DEFAULT_METHOD", "GLO30_MIN_AREA", "GONE_FLAG"):
    m = re.search(rf"const {k} = \"?([^\";]+)", ts)
    row(bool(m) and m[1] == (f"{getattr(config, k):g}" if k == "GLO30_MIN_AREA" else getattr(config, k)), f"{k} = schema/index.ts", str(getattr(config, k)))
print("all passed" if not bad else f"{bad} FAILED")
sys.exit(bool(bad))
