# Data licence and attribution

*Tiếng Việt ở cuối trang.*

The **code** in this repository is MIT ([LICENSE](LICENSE)). The **data** is not: it comes from open datasets, and each layer keeps the licence of its source.

## What this covers

- the sample pack `data/packs/vn-hcm/v2026.Q4-sample/` (and any pack you build with `pipeline/`);
- every file derived from a pack, including the files kept in this repo for tests and examples: `schema/samples/`, `tests/golden/`, `tests/*-expected.json`, `app/assets/mau/`;
- the site files (`site.json`), sheets (SVG) and models (`.3dm`) that the app or the MCP server make for you.

## Layers and their licences

| Layer in the pack | Source | Licence | Attribution to keep |
|---|---|---|---|
| buildings, roads, green, water, facilities, province boundaries (`pipeline/run.py --tinh` / `--tam`) | Overture Maps — buildings, transportation, base, divisions (release 2026-11-18.0; once Overture has removed it, the newest one: the pack's `manifest.json` states which) | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) | © OpenStreetMap contributors (ODbL 1.0) · © Overture Maps Foundation |
| landmarks, building use | Overture Maps — places | [CDLA Permissive 2.0](https://cdla.dev/permissive-2-0/) | © Overture Maps Foundation |
| building heights | Google Open Buildings 2.5D Temporal (2023) | CC BY 4.0 (Google also offers it under ODbL) | Google Open Buildings 2.5D |
| building heights filled in for large footprints without any number | Copernicus DEM GLO-30 | Copernicus DEM licence | as for terrain, below |
| trees | High Resolution Canopy Height Maps, 1 m (Meta & WRI, v6 2024) | CC BY 4.0 | Meta & World Resources Institute, Canopy Height 1 m · source imagery © 2016 Maxar |
| terrain | Copernicus DEM GLO-30 | Copernicus DEM licence | © DLR e.V. 2010–2014, © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the EU and ESA |
| wind | ERA5 reanalysis via Open-Meteo (2016–2025) | CC BY 4.0 | Copernicus ERA5 via Open-Meteo.com |

**Terrain (Copernicus DEM licence, article 6 (c)):** "The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30."

Building footprints reach Overture from OpenStreetMap, Google Open Buildings and Microsoft ML Building Footprints. In the sample pack: Google 14,270 · OpenStreetMap 4,070 · Microsoft 1,504 (column `footprint_dataset`). Overture redistributes all of them under ODbL.

Each pack's `manifest.json` lists its sources, licences and attribution strings, and which layer uses which source. Every sheet the app draws prints the attribution of the sources it used in its footer. A `.3dm` carries it in the document's User Text, and a `site.json` carries it in `sources`.

## What this means for you (not legal advice)

- **Sheets and models** you make (SVG, PNG, PDF, `.3dm`) are *produced works*: use them freely, keep the attribution line.
- **Site files and packs** (`site.json`, `*.parquet`, `manifest.json`) are *derived databases*. If you share them publicly, share them under ODbL 1.0 and keep the attributions.
- The CC BY and Copernicus layers stay under their own licences inside a pack; ODbL does not replace them.
- The app's background map is [OpenFreeMap](https://openfreemap.org) (© OpenMapTiles, data © OpenStreetMap contributors); it is shown in the app only, with some labels and lines hidden (`app/basemap.ts`), and is not part of any pack or output.
- Building a pack calls the free Open-Meteo API. Check [Open-Meteo's terms](https://open-meteo.com/en/terms) before you build packs for commercial work.

---

## Tiếng Việt (tóm tắt)

**Mã nguồn** theo MIT. **Dữ liệu** thì không: mỗi lớp giữ giấy phép của nguồn gốc (bảng trên). Áp dụng cho gói mẫu, mọi gói bạn tự dựng, các file dẫn xuất nằm trong repo (`schema/samples/`, `tests/golden/`, `tests/*-expected.json`, `app/assets/mau/`) và mọi file app / MCP tạo ra cho bạn.

- **Tấm và model** (SVG, PNG, PDF, `.3dm`) là *sản phẩm tạo ra*: dùng thoải mái, giữ dòng ghi nguồn ở chân tấm.
- **File khu đất và gói dữ liệu** (`site.json`, `*.parquet`, `manifest.json`) là *cơ sở dữ liệu dẫn xuất*: nếu chia sẻ công khai thì chia sẻ theo ODbL 1.0, giữ nguyên ghi nguồn.
- Lớp CC BY và Copernicus giữ giấy phép riêng của chúng, ODbL không thay thế.
- Dựng gói dữ liệu có gọi API miễn phí của Open-Meteo. Dùng cho việc thương mại thì đọc [điều khoản Open-Meteo](https://open-meteo.com/en/terms) trước.

Đây không phải tư vấn pháp lý.
