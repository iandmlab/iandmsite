# Canopy across raster edges (pipeline/m3b_layers.py, trees).
# The canopy-height rasters are z9 quadkey tiles (0.703125 deg wide). A 0.1 deg cell can cross an edge between
# two of them: every tree on both sides must come out, at the right place, or the step must stop with an error.
# Synthetic rasters and an empty building layer in a temp folder; no network, no data/ needed.
# Run: py -3.12 tests/canopy_seam.py   (macOS / Linux: python3.12 tests/canopy_seam.py)
import math, sys, tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import duckdb, numpy as np, pyarrow as pa, pyarrow.parquet as pq, rasterio, shapely
from pyproj import Transformer
from shapely.geometry import box
import config, m3b_layers
from m1_fetch import quadkey

Z = config.CHM_ZOOM
TILE = 2 * 20037508.342789244 / 2 ** Z          # tile width in EPSG:3857 metres
PX = 4096                                       # pixels per synthetic tile (about 19 m each)
TREE = 200.0                                    # side of one planted square of canopy, metres (3857)
to3857 = Transformer.from_crs(4326, 3857, always_xy=True)
config.CHM_DATE_URL = "http://127.0.0.1:9/no-date.tif"   # acquisition date is optional: keep the test offline

LON = -180 + 410 * 360 / 2 ** Z                 # 108.28125: crosses the Da Nang example cell of the docs
LAT = 15.961329                                 # edge between two tile rows, south of Da Nang


def origin(q):
    x = y = 0
    for ch in q:
        x, y = 2 * x + (int(ch) & 1), 2 * y + (int(ch) >> 1)
    return -20037508.342789244 + x * TILE, 20037508.342789244 - y * TILE


def make_tile(folder, q, squares, width=1.0):
    """squares: (lon, lat) of planted canopy; width < 1 keeps only that western share of the tile (short raster)."""
    left, top = origin(q)
    res = TILE / PX
    a = np.zeros((PX, int(PX * width)), "float32")
    for lon, lat in squares:
        x, y = to3857.transform(lon, lat)
        c0, c1 = round((x - TREE / 2 - left) / res), round((x + TREE / 2 - left) / res)
        r0, r1 = round((top - y - TREE / 2) / res), round((top - y + TREE / 2) / res)
        a[max(r0, 0):max(r1, 0), max(c0, 0):max(c1, 0)] = 12
    with rasterio.open(folder / f"chm_{q}.tif", "w", driver="GTiff", height=a.shape[0], width=a.shape[1], count=1,
                       dtype="float32", crs="EPSG:3857", compress="deflate",
                       transform=rasterio.transform.from_origin(left, top, res, res)) as r:
        r.write(a, 1)


def run(region, squares, short=None, drop=None):
    """→ list of patch centres (lon, lat) written by trees()."""
    with tempfile.TemporaryDirectory(prefix="iandm-canopy-") as t:
        t = Path(t)
        src, work = t / "src", t / "work"
        src.mkdir(), (work / "m3").mkdir(parents=True)
        w, s, e, n = region.bounds
        pad = 0.01
        for q in {quadkey(x, y, Z) for x in (w - pad, e + pad) for y in (s - pad, n + pad)}:
            if q != drop:
                make_tile(src, q, squares, width=0.02 if q == short else 1.0)
        pq.write_table(pa.table({"geom": pa.array([shapely.to_wkb(box(0, 0, 1e-4, 1e-4))], pa.binary()),
                                 "cx": [0.0], "cy": [0.0]}), work / "m3" / "buildings.parquet")
        m3b_layers.SRC, m3b_layers.work = src, lambda scope: work
        m3b_layers.trees(duckdb.connect(), "test", region, {})
        return pq.read_table(work / "m3" / "trees.parquet").to_pydict()


bad = 0


def row(ok, what, note=""):
    global bad
    bad += not ok
    print(f"{'PASS' if ok else 'FAIL'}  {what:<46} {note}", flush=True)


def check(what, region, squares):
    try:
        out = run(region, squares)
    except (Exception, SystemExit) as ex:
        row(False, what, f"stopped: {type(ex).__name__}: {str(ex)[:120]}")
        return
    got = list(zip(out["cx"], out["cy"]))
    off = []                                    # metres from each planted square to the nearest patch
    for lon, lat in squares:
        k = math.cos(math.radians(lat)) * 111320
        off.append(min((math.hypot((x - lon) * k, (y - lat) * 110574) for x, y in got), default=math.inf))
    found = sum(d < 40 for d in off)
    row(found == len(squares) and len(got) == len(squares), what,
        f"{found}/{len(squares)} planted found, {len(got)} patches, worst {max(off):.0f} m")


d = 0.012                                       # planted squares sit this far from the edge
check("east edge, cell centre west of it", box(108.2, 16.0, 108.3, 16.1),
      [(LON - d, 16.05), (LON + d, 16.05)])
check("west edge, cell centre east of it", box(108.27, 16.0, 108.3, 16.1),
      [(LON - 0.006, 16.05), (LON + 0.006, 16.05)])
check("north edge, cell centre south of it", box(108.0, 15.9, 108.1, 16.0),
      [(108.05, LAT - d), (108.05, LAT + d)])
check("corner of four tiles", box(108.2, 15.9, 108.3, 16.0),
      [(x, y) for x in (LON - d, LON + d) for y in (LAT - d, LAT + d)])
check("cell inside one tile", box(108.0, 16.0, 108.1, 16.1), [(108.03, 16.03), (108.07, 16.07)])
check("region ending on the edge (empty sliver)", box(108.2, 16.0, LON + 1e-12, 16.1), [(LON - d, 16.05)])

# A raster that does not cover its part of the cell must stop the step, not drop trees in silence.
for what, kw in (("short raster stops with an error", dict(short=quadkey(108.29, 16.05, Z))),
                 ("missing raster stops with an error", dict(drop=quadkey(108.29, 16.05, Z)))):
    try:
        out = run(box(108.2, 16.0, 108.3, 16.1), [(LON - d, 16.05), (LON + d, 16.05)], **kw)
        row(False, what, f"ran to the end with {len(out['id'])} of 2 patches")
    except (Exception, SystemExit) as ex:
        row(True, what, type(ex).__name__)

print("all passed" if not bad else f"{bad} failed")
sys.exit(1 if bad else 0)
