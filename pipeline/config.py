"""Cấu hình chung cho pipeline M1–M4 (B3). Mọi số giả định nằm ở đây, có lý do kèm theo.

Không chứa đường dẫn máy khác ngoài DATA (gitignored) — gói vùng và dữ liệu trung gian không vào git.
"""
import json, os, re, urllib.request, warnings
from pathlib import Path


def msg(vi, en):
    """Build log text: Vietnamese unless IANDM_LANG=en (run.py --lang sets it for every step)."""
    return en if os.environ.get("IANDM_LANG", "").lower() == "en" else vi

# duckdb 2.x warns on every con.execute(…).to_arrow_table(). The copy it mentions is harmless here, and a dozen of these
# lines in the build log read like errors. Only this one message is silenced.
warnings.filterwarnings("ignore", message="Arrow output on a DB-API result", category=UserWarning)

ROOT = Path(__file__).resolve().parent.parent          # gốc repo iandmsite
DATA = ROOT / "data"                                    # gitignored: work/ (trung gian) + packs/ (gói phát hành local)
SCHEMA_VERSION = "1.0.0"
PIPELINE_VERSION = "b3-m1m4"

# ---- nguồn, phiên bản phát hành (M1 ghi lại; đổi bản = gói mới) ----
# Overture keeps each release for about 60 days (https://docs.overturemaps.org/release-calendar/), so a fixed release
# stops working. The pipeline reads the tested one while it is published, then the newest one. An area that is half
# built stays on its release. IANDM_OVERTURE_RELEASE picks another release for a new area.
OVERTURE_TESTED = "2026-11-18.0"
OVERTURE_LIST = "https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/?list-type=2&prefix=release/&delimiter=/"
OVERTURE_RELEASE = os.environ.get("IANDM_OVERTURE_RELEASE") or OVERTURE_TESTED
OVERTURE = f"s3://overturemaps-us-west-2/release/{OVERTURE_RELEASE}"


def overture_live():
    """Releases on Overture's public storage, oldest first; [] when the list cannot be read (offline)."""
    try:
        with urllib.request.urlopen(OVERTURE_LIST, timeout=30) as r:
            body = r.read().decode("utf-8")
    except OSError:
        return []
    return sorted(re.findall(r"<Prefix>release/(\d{4}-\d{2}-\d{2}\.\d+)/</Prefix>", body))


def use_overture(recorded=None, needed=True):
    """Choose the release and set OVERTURE / OVERTURE_RELEASE. recorded: the release an area already started with;
    needed: something still has to be downloaded from it."""
    global OVERTURE_RELEASE, OVERTURE
    rel = recorded or os.environ.get("IANDM_OVERTURE_RELEASE") or OVERTURE_TESTED
    live = overture_live() if needed else []
    if live and rel not in live:
        if recorded:
            raise SystemExit(msg(
                f"Vùng này đang dựng dở bằng Overture {rel}, bản đó đã bị gỡ (Overture chỉ giữ khoảng 60 ngày). "
                "Xoá thư mục data/work/<vùng> của nó rồi chạy lại đúng lệnh cũ.",
                f"This area is half built with Overture {rel}, and that release has been removed (Overture keeps about 60 days). "
                "Delete its data/work/<area> folder, then run the same command again."))
        print(msg(f"Overture {rel} không còn phát hành (chỉ giữ khoảng 60 ngày): dùng bản mới nhất {live[-1]}.",
                  f"Overture {rel} is no longer published (only about 60 days are kept): using the newest, {live[-1]}."), flush=True)
        rel = live[-1]
    OVERTURE_RELEASE, OVERTURE = rel, f"s3://overturemaps-us-west-2/release/{rel}"
    return rel
GOB_EPOCH = "2023_06_30"                                # Google Open Buildings 2.5D Temporal — năm mới nhất có
GCS = "https://storage.googleapis.com/open-buildings-temporal-data"
GOB_BAND_HEIGHT = 2                                     # band 1 presence · 2 height (m) · 3 fractional count
OPEN_METEO = "https://archive-api.open-meteo.com/v1/archive"
# Hoa gió theo mùa: hai nhóm tháng, khoá dry / wet. Việt Nam: mùa khô / mùa mưa. Ngoài Việt Nam: hai nửa năm; app chỉ ghi
# tháng, không gọi khô / mưa (mùa mưa không suy được từ vĩ độ).
SEASONS_VN = dict(dry=[12, 1, 2, 3, 4], wet=[5, 6, 7, 8, 9, 10, 11])
SEASONS_BOX = dict(dry=[11, 12, 1, 2, 3, 4], wet=[5, 6, 7, 8, 9, 10])
WIND_YEARS = (2016, 2025)                               # 10 năm ERA5 qua Open-Meteo

ODBL = "© OpenStreetMap contributors (ODbL 1.0) · © Overture Maps Foundation"
SOURCES = [
    dict(id="overture-buildings", name="Overture Maps — buildings", release=OVERTURE_RELEASE, license="ODbL-1.0",
         attribution=ODBL, url="https://overturemaps.org"),
    dict(id="overture-transportation", name="Overture Maps — transportation", release=OVERTURE_RELEASE, license="ODbL-1.0",
         attribution=ODBL, url="https://overturemaps.org"),
    dict(id="overture-base", name="Overture Maps — base (land use, water)", release=OVERTURE_RELEASE, license="ODbL-1.0",
         attribution=ODBL, url="https://overturemaps.org"),
    dict(id="overture-divisions", name="Overture Maps — divisions (ranh hành chính 2025)", release=OVERTURE_RELEASE,
         license="ODbL-1.0", attribution=ODBL, url="https://overturemaps.org"),
    dict(id="overture-places", name="Overture Maps — places", release=OVERTURE_RELEASE, license="CDLA-Permissive-2.0",
         attribution="© Overture Maps Foundation (CDLA Permissive 2.0)", url="https://overturemaps.org"),
    dict(id="google-open-buildings-25d", name="Google Open Buildings 2.5D Temporal", release=GOB_EPOCH[:4], license="CC-BY-4.0",
         attribution="Google Open Buildings 2.5D (CC BY 4.0)", url="https://sites.research.google/gr/open-buildings/temporal/"),
    dict(id="meta-canopy-height", name="High Resolution Canopy Height Maps (Meta & WRI, 1 m)", release="v6 (2024)", license="CC-BY-4.0",
         attribution="Meta & World Resources Institute, Canopy Height 1 m (CC BY 4.0) · source imagery © 2016 Maxar",
         url="https://sustainability.atmeta.com/blog/2024/04/22/using-artificial-intelligence-to-map-the-earths-forests/"),
    dict(id="copernicus-dem-glo30", name="Copernicus DEM GLO-30 (DSM, 30 m)", release="2021_1", license="LicenseRef-Copernicus",
         attribution="Copernicus DEM GLO-30 © DLR e.V. 2010–2014, © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the EU and ESA",
         url="https://registry.opendata.aws/copernicus-dem/"),
    dict(id="era5-open-meteo", name="ERA5 reanalysis via Open-Meteo (wind 10 m)", release=f"{WIND_YEARS[0]}-{WIND_YEARS[1]}",
         license="CC-BY-4.0", attribution="Copernicus ERA5 (CC BY 4.0) via Open-Meteo.com", url="https://open-meteo.com"),
]

# ---- lưới ----
# Ô tải (M1): 0,1° ≈ 11 km — mỗi ô một truy vấn S3, chạy lại thì bỏ qua ô đã có (tiếp được khi đứt mạng).
# Ô làm (M2, thứ tự hàng trong GeoParquet): 0,02° ≈ 2,2 km — cửa sổ raster 0,5 m ≈ 4.400² px, vừa RAM.
FETCH_CELL = 0.1
WORK_CELL = 0.02

# ---- vùng ----
# Ranh lấy từ Overture divisions (đã theo sắp xếp hành chính 2025: 34 tỉnh, bỏ cấp quận).
# "core" = 24 phường mới tương ứng 7 quận cũ (Q1, 3, 4, 5, 10, Bình Thạnh, Phú Nhuận) — tên quận cũ để đọc số theo quận.
HCM_REGION = "Thành phố Hồ Chí Minh"
CORE_WARDS = {
    "Q1": ["Sài Gòn", "Tân Định", "Bến Thành", "Cầu Ông Lãnh"],
    "Q3": ["Bàn Cờ", "Xuân Hòa", "Nhiêu Lộc"],
    "Q4": ["Xóm Chiếu", "Khánh Hội", "Vĩnh Hội"],
    "Q5": ["Chợ Quán", "An Đông", "Chợ Lớn"],
    "Q10": ["Vườn Lài", "Diên Hồng", "Hòa Hưng"],
    "Bình Thạnh": ["Gia Định", "Bình Thạnh", "Bình Lợi Trung", "Thạnh Mỹ Tây", "Bình Quới"],
    "Phú Nhuận": ["Đức Nhuận", "Cầu Kiệu", "Phú Nhuận"],
}
REGIONS = {
    "core": dict(id="vn-hcm", version_suffix="core",
                 name={"vi": "TP.HCM — khu lõi (24 phường, 7 quận cũ)", "en": "Ho Chi Minh City — core (24 wards, 7 former districts)"}),
    "full": dict(id="vn-hcm", version_suffix=None,
                 name={"vi": "TP.HCM (ranh 2025)", "en": "Ho Chi Minh City (2025 boundary)"}),
}
EPSG = 32648                                            # UTM 48N cho toàn TP.HCM (106–108° E nằm trong múi 48 + mép 49; Côn Đảo 106,6° E)
# Phạm vi dựng theo tỉnh (run.py --tinh / --tam) ở múi UTM của nó: run.py đặt IANDM_EPSG cho các bước con.
EPSG = int(os.environ.get("IANDM_EPSG") or EPSG)


def utm_epsg(lon):
    """EPSG UTM bắc bán cầu theo kinh độ (VN: 48 tới 108° E, 49 từ 108° E)."""
    return 32600 + int((lon + 180) // 6) + 1

# ---- luật dữ liệu ----
MIN_AREA_B = 30.0                                       # Q24: B = ước Google 2.5D và nhà ≥ 30 m²
FLOOR_H = 3.3                                           # nhà có num_floors mà không có height → cao = số tầng × 3,3 m, mức B
FLOOR_METHOD = "num-floors-x3.3"                        # height_method của các nhà đó (bản TS ở schema/index.ts)
MIN_EST_HEIGHT = 2.0                                    # ước < 2 m coi như không có số (như bản thử nghiệm trước đó)
# Hình không có số nào (không height, không num_floors, Google p90 < MIN_EST_HEIGHT): lọc trước, điền sau; mọi số điền là mức C.
# Đo ở Huế 26.12: 30/61 hình trống là của Microsoft; nhãn ảnh vệ tinh 2026 cho 26 hình đã mất, cả 26 đều trong số đó.
GONE_DATASET = "Microsoft"                              # 1. footprint_dataset bắt đầu bằng chữ này → để trống, cờ GONE_FLAG
GONE_FLAG = "maybe-gone"
GLO30_MIN_AREA = 600.0                                  # 2. từ 600 m²: GLO-30 (DSM lớn nhất trong hình nới GLO30_PAD) − mặt đất; hay thấp hơn thật → "ít nhất"
GLO30_PAD = 10.0
GLO30_GROUND_R = 150.0                                  #    mặt đất = phân vị GLO30_GROUND_P của DSM trong bán kính này quanh tâm hình
GLO30_GROUND_P = 10
GLO30_METHOD = "glo30-dsm-minus-ground"
DEFAULT_H = 5.0                                         # 3. còn lại: 5 m (như openmaptiles)
DEFAULT_METHOD = "default-5m"                           #    số quy ước, không có nguồn → height_source để trống (bản TS của các tên này ở schema/index.ts)
MIN_FOOTPRINT = 2.0                                     # M3: footprint < 2 m² là rác số hoá → loại
SUSPECT_A = 2.5                                         # M3: nhà mức A cao < 2,5 m → cờ "khả nghi"
DUP_OVERLAP = 0.8                                       # M3: phần chồng ≥ 80 % diện tích nhà LỚN → trùng (B3: theo nhà nhỏ thì xoá nhầm khối đế Saigon Centre), giữ nhà có chiều cao/nguồn tốt hơn

TIER = (7, 14, 28, 55)                                  # Q25: bậc 1 < 7 · 2 7–14 · 3 14–28 · 4 28–55 · 5 > 55 m
LEVEL = {"motorway": 1, "trunk": 1, "primary": 1, "secondary": 2, "tertiary": 3,
         "residential": 4, "living_street": 4, "unclassified": 4}  # còn lại: 5

# Giới hạn phía đông (xem DISCLAIMER mục 3): không dựng gói, không cắt
# khu đất ở phía đông kinh tuyến này. Mũi Đôi (cực đông đất liền) ~109,46°E; Hoàng Sa, Trường Sa từ ~111°E → bị loại;
# Phú Quốc, Côn Đảo, Lý Sơn vẫn dùng được. Bản TS chép ở app/cut/cut.ts (EAST_LIMIT_LON), tests/cut.ts bắt lệch.
EAST_LIMIT_LON = 109.5
# Ô ngoài Việt Nam (run.py --tam): bán cầu Bắc, đông kinh tuyến gốc, tây 109,5°E. Tên ô DEM (N.._E..) và UTM bắc dựa vào đó.
BOX_LIMIT_MSG_EN = ("Outside the supported area: outside Vietnam, I&M Site Analysis builds 0.1° cells in the northern hemisphere, "
                    "from 0.1°E to 109.5°E.")
BOX_LIMIT_MSG = ("Ngoài vùng hỗ trợ: ngoài Việt Nam, I&M Site Analysis dựng các ô 0,1° ở bán cầu Bắc, từ 0,1°E tới 109,5°E.")
EAST_LIMIT_MSG_EN = "Outside the supported area: I&M Site Analysis only builds data west of 109.5°E (mainland and near-shore islands)."
EAST_LIMIT_MSG = ("Ngoài vùng hỗ trợ: I&M Site Analysis chỉ dựng dữ liệu phía tây kinh tuyến 109,5°E (đất liền và đảo ven bờ). "
                  + EAST_LIMIT_MSG_EN)

# Bề rộng mặt đường giả định theo cấp (m, cả lòng đường) — dùng khi Overture không có width_rules → mức tin C.
ROAD_WIDTH = {"motorway": 24, "trunk": 24, "primary": 20, "secondary": 14, "tertiary": 10, "residential": 7,
              "living_street": 6, "unclassified": 6, "service": 4, "pedestrian": 4, "track": 3, "crosswalk": 3,
              "footway": 2, "path": 2, "steps": 2, "cycleway": 2, "sidewalk": 2, "bridleway": 2, "unknown": 5}

XANH = ("park", "grass", "garden", "recreation_ground", "pitch", "cemetery", "forest", "meadow", "village_green",
        "nature_reserve", "golf_course", "zoo", "playground", "allotments", "plant_nursery")


def tier(h):
    if h is None:
        return None
    a, b, c, d = TIER
    return 1 if h < a else 2 if h < b else 3 if h < c else 4 if h < d else 5


def region_spec(scope):
    """core / full (TP.HCM, ở REGIONS) hoặc phạm vi tỉnh do run.py --tinh / --tam ghi ở data/work/<scope>/scope.json."""
    if scope in REGIONS:
        return REGIONS[scope]
    f = DATA / "work" / scope / "scope.json"
    if not f.exists():
        raise SystemExit(msg(f"Phạm vi lạ '{scope}': dùng core | full, hoặc tạo bằng  py -3.12 pipeline/run.py --tinh \"<tỉnh>\" [--o 0.1]",
                             f"Unknown area '{scope}': use core | full, or create it with  py -3.12 pipeline/run.py --tinh \"<province>\" [--o 0.1]"))
    spec = json.loads(f.read_text(encoding="utf-8"))
    if spec["epsg"] != EPSG:
        raise SystemExit(msg(
            f"Phạm vi '{scope}' ở EPSG {spec['epsg']} nhưng bước này chạy EPSG {EPSG}: chạy qua pipeline/run.py "
            f"(hoặc đặt IANDM_EPSG={spec['epsg']})",
            f"Area '{scope}' is in EPSG {spec['epsg']} but this step runs in EPSG {EPSG}: run it through pipeline/run.py "
            f"(or set IANDM_EPSG={spec['epsg']})"))
    return spec


def pack_version(scope, quarter="2026.Q4"):
    sfx = region_spec(scope)["version_suffix"]
    return f"v{quarter}" + (f"-{sfx}" if sfx else "")


def duck():
    import duckdb
    con = duckdb.connect()
    con.execute("INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial; SET s3_region='us-west-2'; SET threads=16; SET enable_progress_bar=false;")
    return con


# ---- B5 đợt 2 (Building use · Public facilities · Trees · Terrain) ----
# Places Overture: M1 tải điểm còn hoạt động có confidence ≥ 0,5; M3b chỉ dùng ≥ 0,7 (đo 04.12 khung 1 km Bến Thành:
# 6.621 điểm, 2.065 điểm ≥ 0,7). Ghi chú: POI bẩn (sai vị trí cả km) → mọi thứ suy từ POI là mức C.
PLACE_MIN_FETCH = 0.5
PLACE_MIN_CONF = 0.7
USE_SNAP_M = 5.0                                        # POI ngoài footprint: gắn vào nhà gần nhất trong 5 m (mức C)
# Công năng nhà (tầng trệt): 7 nhóm. Thứ tự = ưu tiên khi hoà phiếu (công cộng trước thương mại trước ở).
USE_GROUPS = ("education", "health", "religion", "civic", "commercial", "industrial", "residential")
# nhãn có sẵn trên nhà (Overture buildings subtype / class, gốc OSM) → nhóm; mức A (thuộc tính có trong nguồn)
USE_FROM_SUBTYPE = {"residential": "residential", "commercial": "commercial", "education": "education", "medical": "health",
                    "religious": "religion", "civic": "civic", "industrial": "industrial", "transportation": "civic",
                    "entertainment": "commercial", "service": "commercial", "agricultural": None, "outbuilding": None, "military": "civic"}
USE_FROM_CLASS = {"house": "residential", "apartments": "residential", "residential": "residential", "terrace": "residential",
                  "detached": "residential", "semidetached_house": "residential", "dormitory": "residential", "bungalow": "residential",
                  "school": "education", "university": "education", "kindergarten": "education", "college": "education",
                  "hospital": "health", "church": "religion", "temple": "religion", "pagoda": "religion", "mosque": "religion",
                  "cathedral": "religion", "chapel": "religion", "shrine": "religion", "monastery": "religion",
                  "civic": "civic", "public": "civic", "government": "civic", "post_office": "civic", "fire_station": "civic",
                  "police": "civic", "train_station": "civic", "transportation": "civic",
                  "commercial": "commercial", "retail": "commercial", "office": "commercial", "hotel": "commercial",
                  "supermarket": "commercial", "warehouse": "industrial", "industrial": "industrial", "factory": "industrial"}
# places (taxonomy.hierarchy[1] = nhóm gốc) → nhóm công năng; mức C (điểm POI rơi trong footprint, đa số phiếu)
USE_FROM_PLACE = {"food_and_drink": "commercial", "shopping": "commercial", "services_and_business": "commercial",
                  "lifestyle_services": "commercial", "lodging": "commercial", "arts_and_entertainment": "commercial",
                  "sports_and_recreation": "commercial", "travel_and_transportation": "civic", "education": "education",
                  "health_care": "health", "community_and_government": "civic", "cultural_and_historic": "religion"}
# Công trình công cộng: loại → (land_use subtype/class, nhóm places gốc). Chợ ở VN là nơi công cộng → theo basic_category.
FACILITY_KINDS = ("education", "health", "religion", "civic", "culture", "market", "sport")
FAC_FROM_LANDUSE = {"education": "education", "medical": "health", "religious": "religion", "military": None,
                    "school": "education", "university": "education", "college": "education", "kindergarten": "education",
                    "hospital": "health", "clinic": "health", "place_of_worship": "religion", "cemetery": None,
                    "stadium": "sport", "sports_centre": "sport", "pitch": None, "marketplace": "market"}
# POI → loại công trình: chỉ loại "nơi công cộng" (bỏ dịch vụ tư: phòng khám nha, gym, trung tâm ngoại ngữ…). Đo 04.12 khu lõi
# (confidence ≥ 0,8): trường tiểu học 1.010, mầm non 842, bệnh viện 464, chùa 321, nhà thờ 185, UBND / cơ quan 134…
FAC_FROM_PLACE = {"preschool": "education", "elementary_school": "education", "middle_school": "education", "high_school": "education",
                  "college_university": "education", "library": "education",
                  "hospital": "health", "primary_care_or_general_clinic": "health", "outpatient_care_facility": "health",
                  "pediatric_clinic": "health",
                  "government_office": "civic", "government_department": "civic", "police_station": "civic", "courthouse": "civic",
                  "community_center": "civic", "fire_station": "civic", "public_plaza": "civic", "post_office": "civic",
                  "buddhist_place_of_worship": "religion", "christian_place_of_worship": "religion", "hindu_place_of_worship": "religion",
                  "muslim_place_of_worship": "religion", "jewish_place_of_worship": "religion",
                  "museum": "culture", "cultural_center": "culture", "monument": "culture", "historic_site": "culture",
                  "theatre_venue": "culture", "art_gallery": "culture",
                  "market": "market", "farmers_market": "market",
                  "stadium_arena": "sport", "sport_field": "sport", "swimming_pool": "sport"}
FAC_PLACE_MIN_CONF = 0.8                                # facility chỉ từ POI rất chắc (vị trí bẩn); thửa / nhà gắn nhãn thì không cần

# Tán cây: Meta CHM 1 m (EPSG:3857, uint8 = mét). Cây = cao ≥ 5 m (định nghĩa cây của FAO); bỏ phần nằm trong
# footprint nhà (mái bị đoán thành tán). Vector hoá theo 3 bậc chiều cao tán, bỏ mảng < TREE_MIN_PATCH m².
CHM_URL = "https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm/{q}.tif"
CHM_DATE_URL = "https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/CHM_acquisition_date.tif"
CHM_ZOOM = 9
TREE_MIN_H = 5
TREE_BANDS = (5, 10, 20)                                # bậc 1: 5–10 m · 2: 10–20 m · 3: ≥ 20 m
TREE_MIN_PATCH = 4.0
TREE_SIMPLIFY = 0.5                                     # m (lưới 1,19 m)

# Địa hình: Copernicus GLO-30 là DSM (có nhà, cây) — đo 04.12 Bến Thành: 3,4–26 m chỉ vì nhà. Mặt đất ước = lọc min
# cửa sổ DEM_MIN_WIN ô (bỏ nhà / cây nhỏ hơn cửa sổ) rồi trung bình 3×3 → mức D (suy bằng quy tắc).
DEM_URL = "https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_{d}_DEM/Copernicus_DSM_COG_10_{d}_DEM.tif"
DEM_MIN_WIN = 5                                         # 5 ô × 30 m = 150 m
