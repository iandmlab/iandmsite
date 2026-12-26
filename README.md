**English** · [Tiếng Việt](README.vi.md)

# I&M Site Analysis

Pick a site in **Ho Chi Minh City**, as a circle or a square → get a set of **site analysis diagrams** (buildings, height, roads, green, sun, shadow, wind, walking distance…), each stating its data source and confidence level, an **exploded layer diagram** you can export as vector SVG, and a **Rhino .3dm** massing model of the surroundings. Sketch your own massing and four sheets are recomputed with it. Everything runs **on your own computer**, from open data only.

- **Today:** Ho Chi Minh City. The download includes a **sample area of 3 × 3 km around Ben Thanh Market**; any other area you build yourself with one command, in Vietnam or elsewhere in the northern hemisphere from 0.1° E to 109.5° E, see [docs/build-your-area.md](docs/build-your-area.md) (Python, about 10–15 minutes per 11 × 11 km cell).
- **Interface in English or Vietnamese**, light or dark, following your computer the first time.
- **For:** the concept stage of architectural design. **Not a map, not a survey, not for permits.** Read [DISCLAIMER.md](DISCLAIMER.md) before use.
- **AI is optional.** The app is complete on its own: you click, it draws. An AI assistant that supports MCP (Claude, Codex, Gemini…) can drive the same engine by chat, see [Use with AI](#use-with-ai-optional).

![The workspace: sidebar of sheets, the sheet, its panel](docs/img/sheets-en.jpg)

Made at I&M lab.

## Quick start (if you already use Git and Node)

```
git clone https://github.com/iandmlab/site-analysis.git
cd site-analysis
npm install
npm run dev          # → open http://localhost:5178
```

## Step-by-step install

You need a **desktop or laptop computer** (Windows, macOS or Linux) and a desktop browser (Chrome, Edge, Firefox, Safari). Phones and tablets are not supported. About 150 MB of disk space. No programming knowledge is needed: you will type four short commands.

**1. Install Node.js.** Download the **LTS** installer from <https://nodejs.org> and run it, clicking *Next* through the default options. Check it: open a terminal (Windows: press Start, type `cmd`, Enter · macOS: open *Terminal*) and type

```
node -v
```

It must print a version **v22.18 or higher** (v24, v26… are fine). If it says *not recognized*, close the terminal, open a new one, and try again.

**2. Get the code**, either way works:
- with Git: `git clone https://github.com/iandmlab/site-analysis.git`
- without Git: on the GitHub page click **Code → Download ZIP**. On Windows, right-click the ZIP → **Extract All…** (opening the ZIP without extracting does not work). The folder is called `site-analysis-main`; if it contains a second `site-analysis-main` inside, use the inner one: the right folder is the one that contains `package.json`.

**3. Open a terminal in that folder.** Windows: open the folder in File Explorer, click the address bar, type `cmd`, press Enter · macOS: type `cd ` in Terminal, drag the folder onto the window, press Enter.

**4. Install the libraries** (first time only, 1–2 minutes, needs internet):

```
npm install
```

It ends with a line like `added 146 packages` (the number can differ a little). It is fine as long as there is no red `ERR!` line. A notice such as `1 low severity vulnerability` is also fine: on 26 Dec 2026 it was about `hono`, a library installed with the MCP server's SDK, in a part for AWS hosting that this app does not use. Do not run `npm audit fix --force`. Warnings about a newer npm version can be ignored.

**5. Start the app:**

```
npm run dev
```

When it prints `Local: http://localhost:5178/`, open that address in your browser yourself (it does not open by itself). The terminal then looks idle: that is normal, **keep it open** while you use the app, and press `Ctrl + C` in it to stop. If Windows Firewall asks about Node.js the first time, you can choose *Cancel*: the app only talks to your own computer. Next time you only repeat step 3 and step 5.

**Update to a newer version:** `git pull` then `npm install` (or download the ZIP again). Areas you built yourself may need rebuilding: see [After updating the app](docs/build-your-area.md#after-updating-the-app).

## Using the app

![Choose a site: circle or square frame](docs/img/pick-en.jpg)

1. **Choose a site.** The map shows the **sample area: 3 × 3 km around Ben Thanh Market** (about 20,000 buildings), drawn with an orange outline; the map outside it is dimmed. Click a point inside the outline, drag the red dot, or type a street / landmark name (accents optional) and press *Search*. A name search puts the dot on the road's centre line, so drag it onto your plot. Pick the **Frame**: *Circle* (radius 200–800 m) or *Square* (side 400–1,600 m, north up).
2. **Analyse site**: about 1–3 seconds. The workspace has three parts: the **sidebar** (left) lists the 18 sheets in six groups (*Search* or `Ctrl K`, *Collapse* to icons), the **sheet** in the middle, and the **panel** (right) with the sheet's question, three numbers, its sources, confidence grades and options (threshold, season, date, layers). *Change* in the sidebar goes back to the map.
3. **Export set** (sidebar): all sheets, the sheet on screen or none; SVG or PNG; plus the **Rhino .3dm** model (Rhino 7/8, metres) and the **site JSON** (the cut data). One download.
4. **Design → Exploded diagram**: the site as stacked plates, 4 layers by default (ground and site, green and water, streets, buildings) and 7 more to tick (building use, public facilities, high-rise, trees, sun hours, walking, your locked massing). Drag to reorder, view from the SW or SE, orbit in 3D. *Export image* gives a **vector SVG** (one group per layer; opens in Illustrator and Rhino) or a PNG; *Add to set* puts it in the export.
5. **Design → Proposed massing**: *Sketch massing* first: draw a boundary (click points, click the first point again to close) and add masses (box or polygon; drag to move, corner to resize, handle to rotate; set floors), on the plan or in a 3D view you can orbit freely. **Lock massing → 4 sheets** recomputes Site overview, Height, Sun hours and Density with your masses, with shadows by hour; *Compare* shows only what changed. The .3dm then includes the Proposal; *Copy link* gives an address that reopens the same site, frame and masses.
6. **Dark mode** and **VI | EN** at the foot of the sidebar switch the whole workspace and the sheets. The first time, the app follows your computer (light or dark, language); after you switch, it remembers your choice.
7. **A place without data**: a click outside every data pack shows the card *No data for this area yet* with the one command that builds it, see [Build data for another area](#build-data-for-another-area).

![A sheet in dark mode, square frame](docs/img/sheets-dark-square-en.jpg)

*Dark mode, square frame: the sheet follows the mode of the workspace.*

![Exploded diagram](docs/img/diagram-en.jpg)

*Exploded diagram: 4 default layers + 2 ticked (building use, sun hours); export as vector SVG.*

![Proposed massing, locked](docs/img/proposal-en.jpg)

*Proposed massing after Lock: the 4 sheets recomputed with your masses, the numbers, the hour bar.*

![Export set](docs/img/export-en.jpg)

*Export set: sheets, format, model and data in one download.*

![No data for this area yet](docs/img/no-data-en.jpg)

*A point outside the data: the card gives the command to build that area on your computer.*

![The .3dm with a Proposal opened in Rhino 8](docs/img/rhino.jpg)

*The .3dm in Rhino 8: buildings by height tier, ground, roads, green and water as surfaces, the Proposal masses on their own layer.*

**Internet:** needed for `npm install`, for the background map in the site picker (OpenFreeMap) and for the fonts. Cutting the site, the diagrams, the .3dm and the AI server work offline from the data on your disk.

### Troubleshooting

| You see | Do this |
|---|---|
| `'node' is not recognized` / `command not found: node` | Node.js is not installed, or the terminal was open before installing: open a new terminal. |
| `ERR_UNKNOWN_FILE_EXTENSION ".ts"`, or an error about the Node version | Node is older than 22.18: install the current LTS. |
| `npm error enoent … package.json` | The terminal is not in the right folder: go to the folder that contains `package.json` (step 2). |
| `Port 5178 is already in use` | The app is already running in another terminal (use that one), or close it with `Ctrl + C` there. |
| `npm install` fails with network errors | Check the internet connection / proxy, then run it again. |
| "No data at …" and the card *No data for this area yet* | The point is outside the data area. Pick inside the orange outline, or build that area with the command on the card ([guide](docs/build-your-area.md)). *Outside the supported area*: the app cannot build data there, so the card has no command. |
| Some district buttons say "outside pack" and are greyed | Those districts are outside the sample area. |
| The map background is blank | No internet: the background map is online. You can still type a street name and create diagrams. |

## What you get

**18 diagrams** from open data: Site overview · Buildings · Height · High-rise · Low-rise · Building use · Public facilities · Density · City block · Roads · Walking 5/10/15′ · Green & water · Trees · Terrain · Sun hours · Shadows · Wind rose · Data confidence.
Plus **4 sheets without data** (Zoning, Special districts, Cadastral, Plot size: no open data in Vietnam, no source in the app for other countries) that say what to use instead, so the zip holds **22 sheets**.

Each sheet comes in two frames (Circle / Square), two styles (Paper / Dark) and two languages (Vietnamese / English). Every number printed on a sheet is computed from the data in the site file, and every sheet carries its sources, licences and confidence grades:

| Grade | Meaning |
|---|---|
| A | measured in an open source (e.g. building height tagged in Overture / OpenStreetMap) |
| B | estimated from open data (e.g. Google Open Buildings 2.5D height for buildings ≥ 30 m²) |
| C | coarse estimate (e.g. road width assumed by road class, small buildings) |
| D | derived by a tool: rule, model or AI (e.g. ground level filtered from a 30 m surface model) |
| U | user input, unverified (Proposal mode masses) |

Wind directions follow the weather convention: **the direction the wind blows from**.

**.3dm:** one file, metres, Earth anchor at the site centre. Buildings are extruded LOD1 blocks on layers by height tier; ground, roads, green and water are flat surfaces; height, confidence and source are stored as User Text on each object; Proposal masses and boundary on their own layers.

## Use with AI (optional)

The repo contains a small **MCP server** (`mcp/server.ts`). MCP is an open standard that lets an AI assistant call tools on your computer; this one lets the assistant use the same engine as the app. It opens no port and makes no network calls: the assistant asks it to cut a site, make a sheet or a .3dm, and gets back numbers and file paths.

| | Without AI | With AI |
|---|---|---|
| How you work | click in the browser app | ask in words, e.g. *"Height and sun hours for 400 m around Pasteur street, then try a 12-storey 20 × 30 m block and give me the .3dm"* |
| Sheets and .3dm | from the app | the same files from the same core: sheets **byte-identical** to the app's; the .3dm has the same content, but its bytes differ (object IDs are random) |
| Numbers | read on the sheets / panel | the assistant quotes them with source and confidence; it cannot draw sheets itself or invent data |
| Needs | Node.js | Node.js + an AI app that runs **local MCP servers** (below) |
| Where files go | your browser's download folder | `out/mcp/` inside the repo folder |

The app does not need the MCP server, and the MCP server does not need the app to be running.

**Which AI apps work.** Any app that can start a *local* (stdio) MCP server. Tested: **Claude Code** and **OpenAI Codex**. Following their official docs (not tested by us): Claude Desktop, Gemini CLI, Google Antigravity, VS Code (Copilot agent mode), Cursor. **Not possible:** the web versions of ChatGPT, Grok and claude.ai, which only accept servers on the public internet.

**The setting is the same everywhere:** the command `node` with the **full path** of `mcp/server.ts` in your folder. Replace `C:/Users/you/site-analysis` with your folder (Windows: in File Explorer, Shift + right-click the folder → *Copy as path*, then change `\` to `/`).

- **Claude Code** ([install](https://code.claude.com/docs/en/overview)): open a terminal in the repo folder and run `claude`. The included `.mcp.json` starts the server; approve it the first time. Check with `/mcp`: `iandmsite` should be *connected*.
- **Codex** (app or CLI): add to `%USERPROFILE%\.codex\config.toml` (macOS / Linux: `~/.codex/config.toml`):
  ```toml
  [mcp_servers.iandmsite]
  command = "node"
  args = ["C:/Users/you/site-analysis/mcp/server.ts"]
  ```
- **Claude Desktop, Gemini CLI, Antigravity, Cursor:** the same JSON block, in `claude_desktop_config.json` (*Settings → Developer → Edit Config*, then restart Claude Desktop), `~/.gemini/settings.json`, `~/.gemini/config/mcp_config.json`, or `.cursor/mcp.json`:
  ```json
  { "mcpServers": { "iandmsite": { "command": "node", "args": ["C:/Users/you/site-analysis/mcp/server.ts"] } } }
  ```
- **VS Code** (`.vscode/mcp.json`): note the key is `servers`:
  ```json
  { "servers": { "iandmsite": { "type": "stdio", "command": "node", "args": ["C:/Users/you/site-analysis/mcp/server.ts"] } } }
  ```

These apps change often: if a step differs, follow the app's own MCP documentation with the command and path above.

- Environment variables (optional): `IANDMSITE_PACK` (pack folder; default = the full core pack if you built it, else the sample pack) · `IANDMSITE_OUT` (output folder, default `out/mcp/`).
- To ask about an area you built, point `IANDMSITE_PACK` at its **version folder**, the one that contains `manifest.json` (not `data/packs/vn-dn`), with its full path, then restart the server. For example, in the JSON block above (in Claude Code: in `.mcp.json`):
  ```json
  { "mcpServers": { "iandmsite": {
      "command": "node", "args": ["C:/Users/you/site-analysis/mcp/server.ts"],
      "env": { "IANDMSITE_PACK": "C:/Users/you/site-analysis/data/packs/vn-dn/v2026.Q4-e1082n160" } } } }
  ```
- Tip: a street name puts the site centre on the road; give the assistant your plot's coordinates (right-click in Google Maps copies them) before asking it to place masses.

| Tool | Input | Output |
|---|---|---|
| `coverage` | — | packs available: the real outline of the area with data (km², wards), building count, confidence, sources + licences |
| `find_site` | `query` (street / landmark name) or `lat` + `lon`; `r` 200–800 step 50 | `site_id`, buildings by confidence, warnings (empty area, frame crosses the edge of the area with data, centre on a road); a point outside the outline is refused (`OUTSIDE_PACK`) |
| `list_tiles` | — | the 22 sheets, status, the question each answers, parameters |
| `create_tile` | `tile`, `style`, `lang`, `params`, `use_proposal` | SVG file + the sheet's key numbers |
| `describe_site` | `lang`, `use_proposal`, `date` | site-overview numbers with source, method and confidence; wind by season (direction = **blowing from**) |
| `set_proposal` | `boundary`, `masses` | schema check; floor area, FAR, coverage, max height |
| `get_file` | `kind`: `3dm` · `svg_all` · `site_json` · `proposal_json` | absolute file path |

## Build data for another area

**Your own area, step by step: [docs/build-your-area.md](docs/build-your-area.md).** Clicking a place without data in the app shows the command; one 0.1° cell (≈ 11 × 11 km) takes about 10–15 minutes:

```
py -3.12 pipeline/run.py --tam 108.221,16.068          # the grid cell that contains a point (longitude,latitude)
py -3.12 pipeline/run.py --tinh "Đà Nẵng" --o 0.1      # a cell at the centre of a province (2025 names)
py -3.12 pipeline/run.py --tam 108.221,16.068 --lang en   # build log in English (default: Vietnamese)
```

A cell is a fixed square of a 0.1° grid, not a square centred on your point. For a site near its edge, see [the guide](docs/build-your-area.md#2-build).

The rest of this section is for developers; **not needed to use the app**. The sample pack is cut from a pack built by the pipeline. To build the full Ho Chi Minh City core (24 wards, ≈ 134,000 buildings, 28 MB) or adapt it to another area you need **Python 3.12** and an internet connection (Overture Maps on S3, Google Open Buildings, Open-Meteo, Copernicus DEM, Meta canopy height). The commands below are for Windows; on macOS / Linux use `python3.12` instead of `py -3.12`.

```
py -3.12 -m pip install -r pipeline/requirements.txt
py -3.12 pipeline/run.py core                                      # M1 fetch → M2 merge → M3 check → M3b layers → M4 pack (+ release gate)
py -3.12 pipeline/sample_pack.py data/packs/vn-hcm/v2026.Q4-core   # cut a small sample pack from it
```

Steps can run one by one (`pipeline/m1_fetch.py core` …); finished parts in `data/work/` are skipped, so an interrupted run resumes. Areas and source releases are set in `pipeline/config.py`. When a full pack exists, the app and MCP use it automatically instead of the sample. Building packs for commercial work: check [Open-Meteo's terms](https://open-meteo.com/en/terms) first.

Hard limit: the pipeline, the cutter and the app refuse any area **east of 109.5° E** (offshore waters and islands). See the disclaimer.

## For developers

```
npm test             # schemas, every diagram against approved reference output, .3dm, cutter, MCP
```

![System architecture](docs/architecture.png)

| Folder | Contents |
|---|---|
| `schema/` | JSON Schemas for Region pack · Site context · Proposal, validator with semantic checks, samples ([docs/schemas.md](docs/schemas.md), Vietnamese) |
| `pipeline/` | Python pipeline M1–M4, sample-pack cutter, site cutter (Python reference) |
| `app/core/` | shared core: `renderTile(site, options) → SVG`, `export3dm(site) → .3dm`; no I/O, same input → same SVG bytes and same .3dm content |
| `app/cut/` | cut a circular or square site from a pack (TypeScript, GEOS via WebAssembly); `pick.ts`: site id, name search, point inside the pack outline |
| `app/` | web app (Vite + MapLibre GL + PMTiles) |
| `mcp/` | MCP server |
| `tests/` | `npm test` |
| `scripts/` | command-line tools (`render`, `cut`, `export3dm`, `check-pack`) and the scripts that computed the independent reference numbers in `tests/` (shapely, networkx, Ladybug, Rhino) |
| `data/packs/` | region packs; only the sample pack is in git |

Contributing: [CONTRIBUTING.md](CONTRIBUTING.md). Development notes and measurements (Vietnamese): [docs/dev-notes.md](docs/dev-notes.md).

## Licence and data attribution

- **Code:** [MIT](LICENSE). Third-party packages: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
- **Data:** not MIT. Each layer keeps the licence of its source; layers from Overture / OpenStreetMap are under the **Open Database License (ODbL 1.0)**. Full table, and what it means for the sheets, models and site files you make: [DATA-LICENSE.md](DATA-LICENSE.md).

| Source | Licence | Attribution |
|---|---|---|
| Overture Maps: buildings, transportation, base, divisions | ODbL 1.0 | © OpenStreetMap contributors (ODbL 1.0) · © Overture Maps Foundation |
| Overture Maps: places | CDLA Permissive 2.0 | © Overture Maps Foundation |
| Google Open Buildings 2.5D Temporal (2023) | CC BY 4.0 | Google Open Buildings 2.5D |
| High Resolution Canopy Height Maps, 1 m | CC BY 4.0 | Meta & World Resources Institute · source imagery © 2016 Maxar |
| Copernicus DEM GLO-30 | Copernicus DEM licence | © DLR e.V. 2010–2014, © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the EU and ESA |
| ERA5 reanalysis via Open-Meteo (wind 2016–2025) | CC BY 4.0 | Copernicus ERA5 via Open-Meteo.com |

The web app's background map is OpenFreeMap (© OpenMapTiles, data © OpenStreetMap contributors), shown without sea names, ferry routes, state and province names or lines, disputed or maritime borders, and without any third-party label or border in the offshore East Sea; the app labels the Hoang Sa and Truong Sa archipelagos of Viet Nam itself (`app/basemap.ts`). Keep the attribution line printed on each sheet when you reuse it.

## Contact

Questions and bug reports: [GitHub Issues](https://github.com/iandmlab/site-analysis/issues) (English or Vietnamese).
