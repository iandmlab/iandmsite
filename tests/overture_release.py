# Which Overture release the pipeline reads (pipeline/config.py, use_overture). Releases are removed after about
# 60 days, so a fixed one stops working. No network: the list of published releases is replaced here.
# Run: py -3.12 tests/overture_release.py   (macOS / Linux: python3.12 tests/overture_release.py)
import os, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
os.environ.pop("IANDM_OVERTURE_RELEASE", None)
import config

T = config.OVERTURE_TESTED
NEXT, LAST = "2099-01-20.0", "2099-02-17.0"      # releases published after the tested one
bad = 0


def case(what, expect, live, **kw):
    global bad
    config.overture_live = lambda: live
    try:
        got = config.use_overture(**kw)
        ok = got == expect and config.OVERTURE.endswith(f"/release/{expect}")
    except SystemExit as ex:
        got, ok = f"stopped ({str(ex)[:40]}…)", expect is SystemExit
    bad += not ok
    print(f"{'PASS' if ok else 'FAIL'}  {what:<52} {got}")


case("tested release still published", T, [T, NEXT])
case("tested release removed: newest one", LAST, [NEXT, LAST])
case("list cannot be read (offline): tested", T, [])
case("half-built area stays on its release", NEXT, [NEXT, LAST], recorded=NEXT)
case("half-built area, release removed: stop, no mixing", SystemExit, [NEXT, LAST], recorded=T)
case("area complete, release removed: keep its label", T, [NEXT, LAST], recorded=T, needed=False)
os.environ["IANDM_OVERTURE_RELEASE"] = NEXT
case("IANDM_OVERTURE_RELEASE picks another release", NEXT, [T, NEXT, LAST])
print("all passed" if not bad else f"{bad} failed")
sys.exit(1 if bad else 0)
