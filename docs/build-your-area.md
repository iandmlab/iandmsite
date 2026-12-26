# Build data for your own area

*Tiếng Việt: [tu-dung-vung.md](tu-dung-vung.md)*

The app ships with data for central Ho Chi Minh City only. When you click a place that has no data, the app shows the card **No data for this area yet** with the command that builds it. This page explains that command. Everything runs on your own computer from open data; nothing is uploaded.

## 1. Install (once)

You already have the app (Node.js; Git is optional, see the [README](../README.md)). Building data also needs **Python 3.12**:

1. Install **Python 3.12**. The download button on python.org gives a newer version, so open the [Python 3.12.10 page](https://www.python.org/downloads/release/python-31210/) instead (the last 3.12 with an installer; later 3.12 releases are source only) and take *Windows installer (64-bit)* or the macOS installer. Windows: tick *Add python.exe to PATH*.
2. Open a terminal in the app folder. If the app is running, this is a **second** terminal window: leave the first one open. Then install the libraries:

```
py -3.12 -m pip install -r pipeline/requirements.txt
```

On macOS / Linux use `python3.12` instead of `py -3.12` everywhere on this page.

## 2. Build

Pick one of these and run it in that terminal, in the app folder. In the app, *＋ Add another area* on the pick card (or a click outside every area) shows the `--tam` command for the map centre (or the clicked point), ready to copy. The map covers the whole world; where the app cannot build data, the card says so and shows no command.

```
py -3.12 pipeline/run.py --tam 108.221,16.068          # the 0.1° grid cell (≈ 11 × 11 km) that contains a point: longitude,latitude
py -3.12 pipeline/run.py --tinh "Đà Nẵng" --o 0.1      # one 0.1° cell at the centre of a province
py -3.12 pipeline/run.py --tinh "Đà Nẵng" --o 0.2      # 2 × 2 cells (≈ 22 × 22 km)
py -3.12 pipeline/run.py --tinh "Đà Nẵng"              # the whole province (large: hours and gigabytes)
```

- `--tam` is what the app card gives you: the point you clicked. The province is found from the point.
- **Outside Vietnam** only `--tam` works, for points on land in the northern hemisphere from 0.1° E to 109.5° E: `--tam 100.489,13.744` builds the cell in Bangkok that contains Wat Arun, as `data/packs/th/v2026.Q4-e1004n137`. The whole square is built, not cut to a border.
- `--tinh` takes a province or city name with or without accents ("Da Nang", "Thành phố Đà Nẵng"). Names follow the 2025 reorganisation (34 provinces). A wrong name prints the full list.
- `--o` is the size of the square in degrees, a multiple of 0.1.
- **Site near the edge of its cell?** `--tam` builds the fixed grid cell the point falls in (cell edges lie on whole tenths of a degree: 108.2, 108.3 …), not a square centred on the point, so a site near an edge is cut off there. Add `--o 0.3` to build that cell and the ring of cells around it (9 cells ≈ 33 × 33 km, a much longer run). `--o 0.2` is smaller but only adds the cells to the east and north. If you already built the single cell, delete its folder in `data/packs/`: where areas overlap, the app opens the smallest one. In Vietnam, only the part inside the point's province is built.

When it ends you see `gate: PASS …` and the folder of the new pack, for example `data/packs/vn-dn/v2026.Q4-e1082n160`.

## 3. Open it in the app

Run `npm run dev` (or reload the page if it is already running). The new area appears on the map with an orange outline and its name, and in the row *Areas with data on this computer* on the pick card (*View ↗* zooms to it); click inside the outline and the app opens that pack. You can also open it directly: `http://localhost:5178/?pack=/packs/vn-dn/v2026.Q4-e1082n160`.

The AI server (MCP) reads one pack at a time and does not switch by itself. To use this area there, set `IANDMSITE_PACK` to the full path of that version folder (the one with `manifest.json`): see [Use with AI](../README.md#use-with-ai-optional).

## After updating the app

Updating does not rebuild the areas you already built. When the [CHANGELOG](../CHANGELOG.md) says to rebuild them (the current one does), delete the old area's two folders, then run the same command again. For the example above they are `data/packs/vn-dn/v2026.Q4-e1082n160` and `data/work/vn-dn-e1082n160`. Keep `data/work/src/`: it holds the large downloads. If you updated by downloading the ZIP again, your areas are still in the old folder.

## Time and size (measured)

One 0.1° cell in Da Nang (`--tam 108.25,15.95`, 6 Dec 2026, 16 threads, fibre connection):

| Step | Time | Download / disk |
|---|---|---|
| Province list (first run only) | ≈ 25 s | — |
| M1 fetch: Overture vectors for 1 cell | ≈ 3.5 min | 15 MB |
| M1 fetch: canopy-height rasters (4 tiles ≈ 78 km each) | ≈ 3 min | 1.6 GB, kept in `data/work/src` |
| M1 fetch: terrain (2 tiles 1°) | ≈ 5 s | 36 MB |
| M2 merge (Google 2.5D heights read over the network, wind) | 86 s | — |
| M3 check + M3b layers | 102 s | — |
| M4 pack + release gate | 5 s | **pack 21.7 MB** |
| **Total** | **≈ 10–11 min** (9 min 10 s measured with one raster tile already on disk) | work files 45 MB |

The cell had 116,474 buildings: confidence A (measured height) 15, B (estimated) 66,200, C 50,259. Opening a 400 m site of this pack in the app downloads ≈ 11 MB and cuts in ≈ 1.3 s.

A second cell close by is faster: the raster tiles (canopy height covers ≈ 78 km, terrain 1°) are shared and kept in `data/work/src/`.

## What the command does

| Step | Does | Kept in |
|---|---|---|
| M1 fetch | province boundary (outside Vietnam: the square), then buildings, roads, green, water, places, land use for each 0.1° cell from Overture Maps; canopy-height and terrain rasters | `data/work/<scope>/m1`, `data/work/src` |
| M2 merge | building heights estimated from Google Open Buildings 2.5D where Overture has none; road widths; wind roses (ERA5, 10 years) | `m2` |
| M3 check | repairs and de-duplicates footprints, sets the confidence level of every height; buildings with no height in any source are flagged *may be gone* (Microsoft footprint, nothing seen by Google in 2023) or filled in at confidence C | `m3` |
| M3b layers | building use, public facilities, trees, terrain | `m3` |
| M4 pack | GeoParquet + map tiles + manifest, then the release gate (schema + checksums) | `data/packs/<id>/<version>` |

An interrupted run continues where it stopped: run the same command again. A pack is never overwritten; to rebuild, delete its folder in `data/packs/` and the matching `data/work/<scope>/`.

## Limits of the sources

- **Overture releases disappear after about 60 days.** The pipeline reads the release it was tested with while it is published, then the newest one, and says so; the pack's `manifest.json` states the release used. An area left half built for that long asks you to delete its `data/work/` folder and run again.
- **Coverage is uneven.** Footprints come from OpenStreetMap, Google and Microsoft through Overture. Big cities are well covered; small towns and rural areas have fewer footprints and very few measured heights, so more buildings carry confidence B (estimated) or C.
- **Heights estimated from Google Open Buildings 2.5D stop at 2023.** Newer buildings have no estimate.
- **Filled-in heights are placeholders.** Where no source has a number, footprints of 600 m² and up take *at least* the Copernicus GLO-30 surface above the ground around them (on a steep slope this includes the slope), the rest take 5 m. Sun, shadow and density use them; every sheet says how many.
- **Tree canopy** (Meta & WRI, 1 m) comes from imagery of 2016 onwards; **terrain** is Copernicus GLO-30, a 30 m surface model that includes buildings and trees (ground level is estimated).
- **Outside Vietnam, heights depend on the place.** Google Open Buildings 2.5D covers Africa, South and South-East Asia and Latin America, with gaps. Where it has no reading (Europe, for example), nothing is filled in: a building with no height in Overture stays empty.
- **Outside Vietnam, the clock and the seasons change.** The Shadows sheet uses the standard time of the place all year, never daylight saving, and says so. The Wind rose sheet offers November to April and May to October instead of Vietnam's dry and wet season. Zoning, Special districts, Cadastral and Plot size have no source outside Vietnam.
- **Wind** is ERA5 on a 0.25° grid (≈ 28 km): one rose stands for a whole district.
- **Landmarks** in the search box are hand-picked for Ho Chi Minh City only; elsewhere search finds road names.
- **East of 109.5° E** (offshore islands) is refused, as everywhere in the app.
- A cell on a province border is cut to the province; build the neighbouring province for the other side.
- Building packs for commercial work: read [Open-Meteo's terms](https://open-meteo.com/en/terms) first. Licences of every source: [DATA-LICENSE.md](../DATA-LICENSE.md).
