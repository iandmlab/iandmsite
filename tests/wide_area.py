# Areas wider than one raster, up to a whole province (pipeline/run.py --tinh without --o).
# M1 must list every canopy raster M3b opens and every 1 degree terrain tile of the area; M3b terrain must use all of
# them. A tile left out stops the canopy step after hours of download, and leaves a hole of zeros in the terrain.
# No network: downloads are replaced by stubs, terrain tiles are synthetic.
# Run: py -3.12 tests/wide_area.py   (macOS / Linux: python3.12 tests/wide_area.py)
import math, sys, tempfile, urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import duckdb, numpy as np, pyarrow.parquet as pq, rasterio
from shapely.geometry import box
import config, m1_fetch, m3b_layers

bad = 0


def row(ok, what, note=""):
    global bad
    bad += not ok
    print(f"{'PASS' if ok else 'FAIL'}  {what:<52} {note}", flush=True)


def stub(url, target):
    Path(target).write_bytes(b"stub")


urllib.request.urlretrieve = stub
AREA = box(103.9, 18.6, 105.8, 20.0)            # about the size of Nghe An
with tempfile.TemporaryDirectory(prefix="iandm-wide-") as t:
    m1_fetch.DATA = Path(t)
    got = set(m1_fetch.rasters(AREA))

need = set()                                    # what M3b opens: the rasters under the corners of each cell
for _, c in m1_fetch.cells(AREA):
    part = c.intersection(AREA)
    if part.area > 0:
        x0, y0, x1, y1 = part.bounds
        need |= {f"chm_{m1_fetch.quadkey(x, y, config.CHM_ZOOM)}.tif" for x in (x0, x1) for y in (y0, y1)}
row(need <= got, "wide area: every canopy raster is downloaded", f"{len(need & got)}/{len(need)}")
dem = {f"dem_N{y:02d}_00_E{x:03d}_00.tif" for y in (18, 19, 20) for x in (103, 104, 105)}
row(dem <= got, "wide area: every terrain tile is downloaded", f"{len(dem & got)}/{len(dem)}")

# terrain across four tile rows: flat 50 m everywhere, so any other value is a hole
TALL = box(105.5, 12.9, 105.6, 15.1)
with tempfile.TemporaryDirectory(prefix="iandm-dem-") as t:
    t = Path(t)
    src, work = t / "src", t / "work"
    src.mkdir(), (work / "m3").mkdir(parents=True)
    for y in (12, 13, 14, 15):
        with rasterio.open(src / f"dem_N{y:02d}_00_E105_00.tif", "w", driver="GTiff", height=100, width=100, count=1,
                           dtype="float32", crs="EPSG:4326",
                           transform=rasterio.transform.from_origin(105, y + 1, 0.01, 0.01)) as r:
            r.write(np.full((100, 100), 50, "float32"), 1)
    m3b_layers.SRC, m3b_layers.work = src, lambda scope: work
    try:
        m3b_layers.terrain(duckdb.connect(), "test", TALL, {})
        z = np.array(pq.read_table(work / "m3" / "terrain.parquet").column("z_dsm"))
        row(bool((z == 50).all()), "tall area: terrain has no hole", f"{int((z != 50).sum())} of {len(z)} points empty")
    except (Exception, SystemExit) as ex:
        row(False, "tall area: terrain has no hole", f"stopped: {type(ex).__name__}: {str(ex)[:100]}")

print("all passed" if not bad else f"{bad} failed")
sys.exit(1 if bad else 0)
