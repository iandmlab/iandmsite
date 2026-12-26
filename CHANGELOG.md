# Changelog

## v0.3.0 — 2026-12-26

You can now build an area outside Vietnam with the same one command, and the site picker map shows the whole world. Packs and sheets for areas in Vietnam, and the shipped Ben Thanh sample, are unchanged.

- **Areas outside Vietnam:** `pipeline/run.py --tam lon,lat` now also builds a 0.1° cell in another country, on land in the northern hemisphere from 0.1° E to 109.5° E. There, Shadows uses the standard time of the place (no daylight saving), Wind rose is split by months (Nov–Apr, May–Oct) instead of dry and wet season, and the four sheets without data no longer say "in Vietnam". Where Google Open Buildings 2.5D has no reading, buildings without a height stay empty. Areas in Vietnam are unchanged.

- **The site picker map shows the whole world** instead of Vietnam only, so an area built abroad can be reached and opened from the map. The background map is filtered before it is shown: no sea names, no ferry routes, no state or province names or lines, no disputed or maritime borders, country names only for UN member and observer states, and no third-party label or border in the offshore East Sea. Hoang Sa and Truong Sa are labelled as archipelagos of Viet Nam at every zoom. If the map style cannot be loaded, the background stays blank. Where the app cannot build data, the card says *Outside the supported area* and gives no command. What can be built is unchanged.

## v0.2.3 — 2026-12-26

Buildings with no height in the open data are now sorted and filled in when you build an area, and one margin fix on the English Sun hours sheet. The shipped Ben Thanh sample is unchanged.

- **Buildings with no height in any source** (no height, no floor count, Google 2.5D sees nothing in 2023) are now sorted before anything is filled in: Microsoft-only footprints stay empty and read *may be gone*; footprints of 600 m² and up take a minimum height from Copernicus GLO-30; the rest take 5 m. Filled-in heights are confidence C, never count as the tallest, and every sheet that uses heights says how many there are. Applies to packs built from now on: rebuild an area to get it. The shipped Ben Thanh sample is unchanged.
- **Sun hours, English sheet:** the first note line no longer runs past the right margin; its last sentence (*Sun above the horizon*) moves to the second line. The wording is the same.

## v0.2.2 — 2026-12-26

Fixes for building data for your own area (`pipeline/`), a clearer guide for a first build, and small fixes in Proposed massing. The shipped Ben Thanh sample is unchanged.

- The project is now called **I&M Site Analysis** and lives at <https://github.com/iandmlab/site-analysis>. Technical names are unchanged (the `iandmsite` MCP server, `IANDMSITE_PACK`, `IANDMSITE_OUT`), so existing installs keep working.
- **Rebuild areas you built before this fix.** A 0.1° cell crossing an edge of the canopy-height rasters lost trees, or had them placed kilometres from where they stand, without any message. Delete the area's folders in `data/packs/` and `data/work/` and run the same command again (the downloads in `data/work/src/` are kept).
- Fixed: builds that stopped on a fresh install (duckdb 2.x, missing `scipy`, a sliver with no pixel).
- Fixed: whole-province builds read only the rasters and terrain tiles at the four corners of the province.
- When Overture removes the release the pipeline was tested with, it reads the newest one and says so.
- The exported `.3dm` is now in Rhino 7 format: it was version 8, which Rhino 7 cannot open.
- Guide (`docs/build-your-area.md`): `--tam` builds the 0.1° grid cell that contains the point, and what to do when the site is near the edge of that cell; run the build in a second terminal window; Python 3.12.10; an example `IANDMSITE_PACK`; what to do with your own areas after updating the app.
- Build log in English with `--lang en` or `IANDM_LANG=en`. The duckdb and shapely warnings no longer fill the log.
- After **Lock massing**, every sheet footer counts the buildings the sheet draws, not the existing site.
- Proposed massing: the text column of *View large* shows again; the Lock button stays in view on short windows; the corner 3D view no longer takes drawing clicks; a flat mass says in plain words why it cannot be locked and what to do.
- Zoning sheet: says what was found, instead of claiming that no open data can exist.
- `LICENSE` names I&M Lab as the copyright holder. `DATA-LICENSE.md` carries the liability sentence required by the Copernicus DEM licence, article 6 (c).

## v0.2.1 — 2026-12-06

Faster to find a sheet, easier to pick and snap on the Proposal plan, roof levels on hover, and a clear map of where there is data.

### Pick a site
- **Areas with data shown by their real outline:** each area on this computer is drawn by its own boundary (the shipped Ben Thanh sample: 8.4 km² of its 3 × 3 km box; the HCMC core pack: its 24 wards, 52.4 km²), not its bounding box; outside it the map is dimmed (dark mode) or faded (light mode).
- A click outside every outline now opens the card **No data for this area yet** with the build command, instead of cutting an empty site (e.g. with the core pack, Tân Thuận, Thủ Thiêm and Thảo Điền lie inside the old box but outside the 24 wards). The district chips outside the outline lock themselves.
- New row **Areas with data on this computer** under the chips: name, km², wards, **View ↗** (fits the map to the area) and **＋ Add another area** (the build guide, with a command for the map centre or a whole province).
- The no-data card has a close button and moves beside the pick card when there is no room below it.

### Workspace
- **All sheets** board: the sheets pinned up in two rows with their group number; a click opens the sheet.
- The sidebar highlight slides to the item under the pointer; when the sidebar is collapsed, the item name floats beside its icon.

### Proposal mode
- Orange next-step button on every step (Sketch → Lock → Compare), label centred.
- Grouped toolbar: Select | Boundary | Box, Polygon, Height | Delete, then undo and view buttons.
- **Picking on the plan:** a press takes the nearest handle within 12 px (vertices, corners and the rotation knob before edge midpoints); an edit starts only after 4 px of movement, so a click never moves anything; the grabbed point keeps its offset to the pointer; the handle a press would take lights up on hover.
- **Snap** while drawing and dragging, in plan and 3D: to a vertex within 12 px (square), else to an edge within 8 px (diamond). Hold `Alt` to draw freely.
- **Roof levels on hover:** in 3D, the roof under the pointer lights up with a label — a proposed mass ("Tower · 20 floors / roof +66.0 m") or an existing building ("Existing building / roof +20.5 m · ~6 floors"); on the plan, a mass under the pointer gets a light outline and the same label. Sketch step, Select and Height tools only; hidden while orbiting.

### Exploded diagram
- Layers order themselves: massing on top, ground below (by tier, then catalogue order), whatever order they are ticked in.

### Developers
- Region pack manifest: optional `extent.coverage_wgs84` (GeoJSON Polygon / MultiPolygon, WGS84, simplified ~9 m), `extent.coverage_km2`, `extent.coverage_wards`; the semantic check keeps the outline inside `bbox_wgs84`. `pipeline/m4_pack.py` writes them from the region boundary, `pipeline/sample_pack.py` from box ∩ source outline. Packs without an outline fall back to the bbox.
- `insideExtent` (`app/cut/pick.ts`) tests the outline; the app, `/packs/index.json` and the MCP server (`find_site` → `OUTSIDE_PACK`, `coverage`, the frame-edge warning) all use it.
- `scripts/do_bat_diem.py` measures picking and snapping in the browser (hit rate at 6–10 px off a handle: 0–58 % before, 100 % after).

## v0.2.0 — 2026-12-06

A new workspace, a square site frame, exploded diagrams and a rebuilt Proposal mode.

### Workspace
- Three zones: a glass sidebar with the 18 sheets in six groups (search with `Ctrl K`, collapse to icons with tooltips), the sheet in the middle, and a panel with the sheet's question, numbers, sources and options.
- Dark mode and VI | EN at the foot of the sidebar switch the whole interface and the sheets, without reloading. The first visit follows the computer (`prefers-color-scheme`, `navigator.language`); a choice is remembered.
- Every interface string lives in one file (`app/ui/chu.ts`), in Vietnamese and English.
- Text contrast checked automatically on every screen (WCAG 4.5:1, 3:1 for large text), no Vietnamese left in English.
- Export set dialog: all sheets, the current sheet or none; SVG or PNG; with the .3dm model and the site JSON; one download.

### Sheets
- Sheet names follow the approved word table, shared by the interface, the sheets and the MCP server.
- Sheet labels in sentence case, no letter-spacing (geometry unchanged, byte for byte; golden files rewritten for the text only).

### Square frame
- Circle or Square on the site card. A square site is cut the same way in Python (`pipeline/cut_site.py`) and TypeScript (`app/cut/`), north up; all 22 sheets, the .3dm and the MCP server accept it; square golden files added.
- The Proposal link keeps the frame (`&frame=square`).

### Exploded diagram (new)
- The site as stacked plates: 4 default layers (ground and site, green and water, streets, buildings) and 7 more to tick (building use, public facilities, high-rise, trees, sun hours, walking, locked massing).
- Drag to reorder, SW / SE view, 3D orbit (three.js 0.170).
- Export as vector SVG (one group per layer, no raster; imports into Rhino 8 and Illustrator) or PNG; can join the export set.

### Proposal mode
- One toolbar, plan and a free-orbit 3D view (three.js 0.170), readable shadows; still Sketch → Lock.
- Lock massing recomputes 4 sheets (Site overview, Height, Sun hours, Density), with shadows by hour and Compare.

### Other areas
- Build any area of Vietnam with one command: `pipeline/run.py --tinh "<province>"` or `--tam <lon>,<lat>` (one 0.1° cell, about 10–15 minutes); guide in English and Vietnamese (`docs/build-your-area.md`, `docs/tu-dung-vung.md`).
- The app opens every pack on the machine; a point outside all packs shows the card "No data for this area yet" with the command.

### Developers
- Dev server port from `IANDM_PORT`; browser checks follow `IANDM_URL`; pre-bundle cache per checkout (works from git worktrees).
- New browser checks: `scripts/b10_ui_check.py` (contrast + EN on every screen), `scripts/b8_walk.py` extended (square frame, Proposal link reopened byte for byte, diagram SVG, VI → EN half way, no-data card), `scripts/diagram_rhino.sh` (Rhino 8 import of the diagram SVG).
- New dependency: three 0.170.0 (MIT).

## v0.1.0

First public release: Ho Chi Minh City sample pack, 18 + 4 sheets (Paper / Dark, VI / EN), .3dm export, Proposal mode, MCP server.
