// Interface words, VI / EN (approved word table). Every app string lives here.
// Rule: descriptions are noun phrases (no verbs, no sentences); button labels 1–3 words.
// GROUPS: [icon, [name VI, name EN], tiles: [core id, name VI, name EN, description VI, description EN][]]
// Names and descriptions come from the core (app/core/names.ts) so the sidebar, the tile and the MCP never differ.
import { SHEET_GROUPS } from "../core/names.ts";
const ICONS = ["◎", "▥", "◧", "❦", "☀", "◔"];
export const GROUPS: [string, [string, string], [string, string, string, string, string][]][] = SHEET_GROUPS.map((g, i) =>
  [ICONS[i], g.name, g.tiles.map((t) => [t.id, t.name[0], t.name[1], t.desc[0], t.desc[1]])]);
export const TILE_ROWS = GROUPS.flatMap((g) => g[2]);
// nhãn giao diện: [VI, EN]
export const UI: Record<string, [string, string]> = {
  app_sub: ["Phân tích khu đất", "Site analysis"],
  search: ["Tìm tấm", "Search"],
  sec_an: ["Phân tích", "Analysis"],
  sec_de: ["Thiết kế", "Design"],
  diagram: ["Diagram tách lớp", "Exploded diagram"],
  massing: ["Khối đề xuất", "Proposed massing"],
  new: ["Mới", "New"],
  all: ["Toàn bộ tấm", "All sheets"], all_d: ["Cả bộ tấm trong một màn hình", "Every sheet on one screen"], all_hint: ["Bấm một tấm để mở", "Click a sheet to open it"],
  d_dg: ["Khu đất xếp thành các tấm lớp", "The site as stacked plates"], d_dx: ["Phác khối, chốt, so sánh", "Sketch, lock and compare massing"],
  export_set: ["Xuất bộ tấm", "Export set"],
  dark: ["Chế độ tối", "Dark mode"],
  lang: ["Ngôn ngữ", "Language"],
  change: ["Đổi", "Change"],
  site: ["Lê Lợi, TP.HCM", "Le Loi, HCMC"],
  tiles: ["tấm", "sheets"],
  collapse: ["Thu gọn", "Collapse"], expand: ["Mở rộng", "Expand"],
  prev: ["Tấm trước", "Previous sheet"], next: ["Tấm sau", "Next sheet"],
  // chọn khu đất
  pick_title: ["Chọn khu đất", "Choose a site"],
  pick_sub: ["Bấm lên bản đồ hoặc gõ tên đường, địa danh.", "Click the map or type a street or place name."],
  shape: ["Hình khung", "Frame"], circle: ["Tròn", "Circle"], square: ["Vuông", "Square"],
  radius: ["Bán kính", "Radius"], side: ["Cạnh", "Side"], analyze: ["Phân tích khu đất", "Analyse site"],
  back_set: ["Về bộ tấm đang xem", "Back to the sheets"],
  // panel phân tích
  on_sheet: ["Hiện trên tấm", "Show on sheet"],
  t_hatch: ["Đánh dấu nhà thiếu số liệu", "Mark missing heights"],
  t_base: ["Đường, cây xanh, mặt nước", "Roads, green, water"],
  date: ["Ngày", "Date"],
  add_layer: ["Thêm lớp", "Add layer"],
  test_mass: ["Thử khối", "Test massing"],
  // diagram
  tpl: ["Mẫu", "Template"],
  active: ["Lớp đang dùng", "Active layers"], auto_order: ["tự xếp: khối trên, nền dưới", "auto: massing on top, ground below"],
  avail: ["Lớp có sẵn", "Available layers"], need_lock: ["cần chốt khối", "needs locked massing"],
  by_height: ["theo tầng cao", "by height"],
  layout: ["Bố cục", "Layout"], spacing: ["Khoảng cách lớp", "Layer spacing"], auto: ["Tự động", "Auto"],
  view: ["Hướng nhìn", "View"], sw: ["Tây Nam", "SW"], se: ["Đông Nam", "SE"], orbit: ["Tự xoay", "Orbit"],
  legend: ["Nhãn và chú giải", "Labels and legend"],
  add_set: ["Vào bộ tấm", "Add to set"], export_img: ["Xuất ảnh", "Export image"],
  art_t: ["Lê Lợi, TP.HCM: lớp hiện trạng", "Le Loi, HCMC: existing layers"],
  L_bld: ["Công trình", "Buildings"], L_road: ["Mạng lưới đường", "Street network"],
  L_gw: ["Cây xanh và mặt nước", "Green and water"], L_gr: ["Nền và vị trí khu đất", "Ground and site"],
  lg_ramp: ["thấp tầng → cao tầng", "low-rise → high-rise"],
  lg_site: ["tâm khu đất, vòng R 400 m", "site centre, R 400 m ring"],
  // chọn khu đất: ô tìm, gợi ý, chip quận
  q_ph: ["Lê Lợi, Pasteur, chợ Bến Thành", "Le Loi, Pasteur, Ben Thanh Market"],
  find: ["Tìm", "Search"],
  hint0: ["Bấm vào bản đồ, gõ tên đường / địa danh, hoặc kéo chấm đỏ để dời khu đất.", "Click the map, type a street or place, or drag the red dot to move the site."],
  picked: ["Điểm đã chọn", "Selected point"],
  city: ["TP.HCM", "HCMC"],
  pack: ["Gói", "Pack"],
  out_pack: ["chưa có dữ liệu", "no data"],
  hit_landmark: ["địa danh", "landmark"],
  // thanh bên, xuất
  close: ["Đóng", "Close"],
  // hộp Xuất bộ tấm
  x_sheets: ["Tấm", "Sheets"], x_all: ["Tất cả", "All"], x_cur: ["Tấm đang xem", "Current sheet"], x_none: ["Bỏ chọn", "None"],
  x_nodata: ["Không có dữ liệu mở", "No open data"],
  x_paper: ["giấy", "paper"], x_dark: ["tối", "dark"],
  x_fmt: ["Định dạng", "Format"], x_extra: ["Mô hình và dữ liệu", "Model and data"],
  x_once: ["Một lần tải", "One download"], x_empty: ["Chưa chọn gì", "Nothing selected"],
  dl_3dm: ["Model .3dm", "Model .3dm"], dl_3dm_s: ["khối nhà, đường, cây, nước", "buildings, roads, green, water"],
  dl_json: ["Site JSON", "Site JSON"], dl_json_s: ["dữ liệu đã cắt", "cut data"],
  // bảng phải: công tắc tấm
  th_high: ["Ngưỡng cao tầng", "High-rise threshold"], th_low: ["Ngưỡng thấp tầng", "Low-rise threshold"],
  season: ["Mùa", "Season"], s_year: ["Cả năm", "Year"], s_dry: ["Mùa khô", "Dry season"], s_wet: ["Mùa mưa", "Wet season"],
  t_context: ["Nhà mờ làm nền", "Faded context buildings"],
  t_labels: ["Nhãn", "Labels"], l_value: ["Ghi số", "Values"], l_num: ["Đánh số", "Numbered"],
  t_units: ["Đơn vị nhãn", "Label units"], u_m: ["Mét", "Metres"], u_fl: ["Tầng", "Floors"],
  floors: ["tầng", "floors"],
  // cắt: 5 bước
  st_0: ["Nạp bộ tính", "Loading engine"], st_1: ["Tải + cắt khu đất", "Download and cut"], st_2: ["Tính số tổng quan", "Site figures"],
  st_3: ["Vẽ tấm", "Drawing sheets"], st_4: ["Thu nhỏ chỉ mục", "Thumbnails"],
  load_3dm: ["Nạp rhino3dm (WebAssembly)…", "Loading rhino3dm (WebAssembly)…"],
};
/** Messages with values: {name} is filled in by tf(). */
export const MSG: Record<string, [string, string]> = {
  chip_out: ["{n} nằm ngoài vùng có dữ liệu của gói {v}: tự dựng vùng đó bằng ＋ Thêm vùng khác", "{n} is outside the data area of pack {v}: build it with ＋ Add another area"],
  hit_road: ["đường · cấp {l}", "road · level {l}"],
  on_road: ["Chấm đỏ đang nằm trên tim đường {n} — kéo chấm vào đúng lô đất của bạn (hoặc bấm vào lô) rồi mới Phân tích khu đất.",
    "The red dot is on the centre line of {n}; drag it onto your plot (or click the plot) before Analyse site."],
  not_found: ["Không tìm thấy \"{q}\" trong gói {v}.", "No match for \"{q}\" in pack {v}."],
  fl_hi: ["{v} m · ≥ {n} tầng", "{v} m · ≥ {n} floors"], fl_lo: ["{v} m · ≤ {n} tầng", "{v} m · ≤ {n} floors"],
  cutting: ["Đang cắt trong vòng R {r} m quanh {p} · tấm nào xong hiện tấm đó.", "Cutting R {r} m around {p} · each sheet appears when ready."],
  foot: ["Khu đất {id} · gói {pk} · tải {mb} MB · cắt {ms} ms · {n} tấm {tms} ms", "Site {id} · pack {pk} · {mb} MB downloaded · cut {ms} ms · {n} sheets {tms} ms"],
  foot_geos: [" · nạp GEOS {t} ms", " · GEOS load {t} ms"],
  err_cut: ["Lỗi khi cắt: {e}", "Cut failed: {e}"],
  err_png: ["Lỗi PNG: {e}", "PNG failed: {e}"],
  err_dl: ["Lỗi tải {k}: {e}", "Download failed ({k}): {e}"],
  err_link: ["Link Đề xuất hỏng: {e}", "Broken proposal link: {e}"],
  x_n: ["{n} tấm {f} · {s} · {l}", "{n} {f} sheets · {s} · {l}"],
  x_pro: ["{n} tấm Đề xuất (khối đã chốt)", "{n} proposal sheets (locked massing)"],
  x_note: ["Kiểu tấm và chữ trên tấm theo chế độ đang xem. Đổi ở thanh bên: Chế độ tối, Ngôn ngữ.", "Sheet style and language follow the current view; change them in the sidebar (Dark mode, Language)."],
  x_go_zip: ["Tải 1 file .zip", "Download one .zip"],
  x_go_one: ["Tải {f}", "Download {f}"],
  x_done: ["Đã tải {f} · {n} file · {mb} MB · {ms} ms", "Saved {f} · {n} files · {mb} MB · {ms} ms"],
  zip_ht: [" · chỉ Hiện trạng — Chốt khối để kèm tấm Đề xuất", " · existing only; lock the massing to include proposal sheets"],
};
/** District chips: place names stay Vietnamese in EN except where a word needs translating. */
export const CHIP_EN: Record<string, string> = { "Quận 3 cũ": "Old District 3" };
export const t = (k: string, en: boolean) => UI[k][en ? 1 : 0];
export const tf = (k: string, en: boolean, v: Record<string, string | number> = {}) =>
  MSG[k][en ? 1 : 0].replace(/\{(\w+)\}/g, (_, x) => String(v[x] ?? `{${x}}`));

// Self-build
// Card "No data for this area yet" on the pick screen (B10 session 7): a point outside every pack on this machine.
Object.assign(UI, {
  nd_t: ["Khu này chưa có dữ liệu", "No data for this area yet"],
  nd_t_no: ["Ngoài vùng hỗ trợ", "Outside the supported area"],
  nd_no: ["App không dựng được dữ liệu ở điểm này. Vùng dựng được: đất liền và đảo ven bờ ở bán cầu Bắc, từ 0,1°E tới 109,5°E.",
    "The app cannot build data at this point. It builds land and near-shore islands in the northern hemisphere, from 0.1°E to 109.5°E."],
  nd_no_add: ["Tâm bản đồ đang ở ngoài vùng hỗ trợ. Dời bản đồ tới khu cần thêm: đất liền và đảo ven bờ ở bán cầu Bắc, từ 0,1°E tới 109,5°E.",
    "The map centre is outside the supported area. Move the map to the area you need: land and near-shore islands in the northern hemisphere, from 0.1°E to 109.5°E."],
  nd_1: ["Lần đầu: cài Python 3.12 và thư viện (xem hướng dẫn).", "First time: install Python 3.12 and the libraries (see the guide)."],
  nd_2: ["Trong thư mục app, chạy:", "In the app folder, run:"],
  nd_3: ["Tải lại trang, vùng mới hiện trên bản đồ.", "Reload the page; the new area shows on the map."],
  nd_copy: ["Chép lệnh", "Copy"],
  nd_copied: ["Đã chép lệnh.", "Command copied."],
  nd_copy_err: ["Không chép được, hãy bôi đen lệnh để chép.", "Could not copy; select the command instead."],
  nd_link: ["Xem hướng dẫn chi tiết →", "Read the full guide →"],
  // v0.2.1: areas with data (pick card row + map outline) and the "add another area" guide
  cov_t: ["Vùng có dữ liệu trên máy", "Areas with data on this computer"],
  cov_has: ["có dữ liệu", "has data"],
  cov_view: ["Xem", "View"],
  cov_add: ["Thêm vùng khác", "Add another area"],
  nd_t_add: ["Thêm vùng khác", "Add another area"],
  nd_tinh: ["Hoặc cả một tỉnh ở Việt Nam:", "Or a whole province of Vietnam:"],
  nd_tinh_ph: ["<tên tỉnh>", "<province name>"],
} satisfies Record<string, [string, string]>);
Object.assign(MSG, {
  nd_p: ["Máy này chỉ có dữ liệu {a}. Khu khác bạn tự dựng được, mỗi ô 11 × 11 km mất khoảng {m} phút:",
    "This computer only has data for {a}. You can build other areas yourself, about {m} minutes per 11 × 11 km cell:"],
  out_any: ["Chưa có dữ liệu tại {p}.", "No data at {p}."],
  cov_n: ["{n} vùng", "{n} areas"],
  cov_n1: ["1 vùng", "1 area"],
  cov_wards: ["{n} phường", "{n} wards"],
  nd_p_add: ["Dời bản đồ tới khu cần thêm: lệnh dưới đây lấy tâm bản đồ, dựng ô lưới 11 × 11 km chứa điểm đó, khoảng {m} phút. Khu đất sát mép ô thì xem hướng dẫn.",
    "Move the map to the area you need: the command below takes the map centre and builds the 11 × 11 km grid cell it falls in, about {m} minutes. Site near the edge of the cell? See the guide."],
  pack_open: ["Đang mở gói {v}…", "Opening pack {v}…"],
} satisfies Record<string, [string, string]>);
/** Self-build guide (docs/, VI + EN). */
export const GUIDE_URL = {
  vi: "https://github.com/iandmlab/site-analysis/blob/main/docs/tu-dung-vung.md",
  en: "https://github.com/iandmlab/site-analysis/blob/main/docs/build-your-area.md",
};

// Proposal
// Words of the proposed-massing screen (B10 session 5). Kept as one block at the end of the file (session 3 edits the sheet
// names above). PRO: labels [VI, EN]; {name} is filled in by pf().
export const PRO: Record<string, [string, string]> = {
  name: ["Đề xuất 1", "Proposal 1"], mass: ["Khối", "Mass"], option: ["Khối đề xuất", "Proposed massing"],
  // steps
  s_phac: ["Phác", "Sketch"], s_chot: ["Chốt", "Locked"], s_so: ["So sánh", "Compare"],
  // toolbar: [label, tooltip]
  t_sel: ["Chọn", "Select"], t_ranh: ["Ranh", "Boundary"], t_box: ["Hộp", "Box"], t_poly: ["Đa giác", "Polygon"], t_h: ["Cao độ", "Height"], t_del: ["Xoá", "Delete"],
  tip_sel: ["Chọn khối, kéo để dời · ô vuông co góc · nút tròn xoay (Shift: bước 15°)", "Select a mass, drag to move · squares resize · round knob rotates (Shift: 15° steps)"],
  tip_ranh: ["Bấm từng đỉnh ranh · bấm lại đỉnh đầu, nhấp đúp hoặc Enter để khép", "Click each boundary corner · click the first again, double-click or Enter to close"],
  tip_box: ["Bấm để đặt hộp 30 × 20 m theo cạnh dài của ranh · kéo để vẽ", "Click to place a 30 × 20 m box along the boundary · drag to draw"],
  tip_poly: ["Bấm từng đỉnh khối · bấm lại đỉnh đầu, nhấp đúp hoặc Enter để khép", "Click each corner · click the first again, double-click or Enter to close"],
  tip_h: ["Kéo khối lên / xuống để đổi số tầng", "Drag a mass up or down to change its floors"],
  tip_del: ["Bấm vào khối hoặc ranh để xoá", "Click a mass or the boundary to delete it"],
  tip_geo: ["Nạp ranh từ GeoJSON", "Boundary from GeoJSON"], tip_undo: ["Hoàn tác", "Undo"],
  tip_fit: ["Vừa khung", "Fit view"], tip_home: ["Về hướng nhìn mặc định", "Default view"], tip_swap: ["Đổi mặt bằng ⇄ 3D", "Swap plan ⇄ 3D"],
  plan: ["Mặt bằng · vẽ và sửa", "Plan · draw and edit"], v3d: ["3D · kéo để xoay, chuột phải để lia", "3D · drag to orbit, right-drag to pan"],
  // hints while a tool is on
  h_ranh: ["Bấm từng đỉnh ranh · Enter để khép · Backspace bỏ đỉnh vừa đặt · Esc huỷ", "Click each boundary corner · Enter to close · Backspace removes the last · Esc cancels"],
  h_poly: ["Bấm từng đỉnh khối · Enter để khép · Esc huỷ", "Click each corner · Enter to close · Esc cancels"],
  h_box: ["Bấm để đặt hộp, hoặc kéo để vẽ", "Click to place a box, or drag to draw"],
  h_h: ["Kéo khối lên / xuống: mỗi 8 px một tầng", "Drag a mass up or down: one floor per 8 px"],
  h_del: ["Bấm vào khối hoặc ranh để xoá", "Click a mass or the boundary to delete it"],
  // card, sketch
  sketch: ["Phác khối", "Sketch massing"], sketch_q: ["Vẽ ranh, đặt khối, kéo vị trí. Chưa tính bóng hay nắng.", "Draw the boundary, place masses, move them. No shadow or sun yet."],
  none: ["Chưa có khối.", "No mass yet."], none_ranh: ["Vẽ ranh trước (Ranh) rồi đặt Hộp hoặc Đa giác.", "Draw the boundary first (Boundary), then place a Box or Polygon."],
  none_m: ["Đặt Hộp hoặc Đa giác trong ranh.", "Place a Box or Polygon inside the boundary."],
  f_label: ["Tên", "Name"], f_shape: ["Hình", "Shape"], box: ["Hộp", "Box"], poly: ["Đa giác", "Polygon"],
  f_len: ["Dài (m)", "Length (m)"], f_wid: ["Rộng (m)", "Width (m)"], f_rot: ["Xoay (°)", "Rotation (°)"],
  f_vtx: ["Đỉnh", "Corners"],
  u_fl: ["Tầng", "Floors"], u_m: ["m", "m"],
  del_m: ["Xoá khối", "Delete mass"], del_r: ["Xoá ranh", "Delete boundary"], ranh: ["Ranh", "Boundary"],
  hide: ["Ẩn nhà hiện trạng trong ranh", "Hide existing buildings inside"],
  k_cov: ["mật độ xây dựng", "site coverage"], k_far: ["hệ số SDĐ", "FAR"], k_max: ["cao nhất", "tallest"], k_gfa: ["m² sàn (trừ chồng)", "m² floor area (overlap once)"],
  k_sun: ["giờ nắng TB, vành 60 m", "mean sun hours, 60 m ring"],
  lock: ["Chốt khối → 4 tấm", "Lock massing → 4 sheets"],
  why_ranh: ["Cần ranh để tính hệ số SDĐ, mật độ và giờ nắng quanh ranh.", "A boundary is needed for FAR, coverage and sun hours around it."],
  why_m: ["Đặt ít nhất một khối.", "Place at least one mass."],
  save: ["Lưu .json", "Save .json"], load: ["Nạp .json", "Load .json"], link: ["Chép link", "Copy link"],
  // card, locked
  computing: ["Đang tính", "Computing"], locking: ["Chốt khối…", "Locking massing…"],
  t_of: ["Tấm {i} / 04 · phản ứng với khối", "Sheet {i} / 04 · reacting to the massing"],
  q_over: ["Khối đề xuất lớn cỡ nào so với khu đất?", "How big is the proposed massing against the site?"],
  dl_svg: ["Tải SVG", "Download SVG"], big: ["Xem lớn", "View large"], dl_3dm: [".3dm có khối", ".3dm with massing"],
  dl_shadow: ["Bóng đổ SVG", "Shadows SVG"], edit: ["Sửa khối", "Edit massing"],
  go_cmp: ["So sánh với hiện trạng →", "Compare with existing →"], dl_shadow_go: ["Tải bóng đổ SVG", "Download shadows SVG"], back4: ["← Về 4 tấm", "← Back to 4 sheets"],
  date: ["Ngày", "Date"], hour: ["Giờ", "Hour"],
  big_no: ["Đề xuất · mức tin U", "Proposal · confidence U"],
  // legend
  lg_mass: ["Khối đề xuất (mức tin U)", "Proposed mass (confidence U)"], lg_new: ["Bóng mới của khối", "New shadow of the massing"],
  lg_old: ["Bóng hiện trạng", "Existing shadow"], lg_ranh: ["Ranh", "Boundary"],
  lg_add: ["Bóng mới thêm", "Shadow added"], lg_lost: ["Bóng mất đi", "Shadow removed"], lg_hid: ["Nhà hiện trạng bị thay", "Existing buildings replaced"],
  // compare
  so_t: ["Khối đổi bóng ra sao?", "How does the massing change the shadows?"],
  so_add: ["m² bóng mới thêm", "m² of new shadow"], so_lost: ["m² bóng mất đi", "m² of shadow removed"],
  so_sun: ["giờ nắng TB, vành 60 m quanh ranh", "mean sun hours, 60 m ring around the boundary"],
  so_max: ["cao nhất trong ranh", "tallest inside the boundary"], so_n: ["nhà → khối trong ranh", "buildings → masses inside"],
  sun_up: ["nắng cao {a}° · hướng {z}°", "sun alt {a}° · az {z}°"], sun_down: ["mặt trời đã lặn", "sun has set"],
};
export const PMSG: Record<string, [string, string]> = {
  dims_box: ["hộp {l} × {w} m", "box {l} × {w} m"], dims_poly: ["đa giác {n} đỉnh", "polygon, {n} corners"],
  fl: ["{n} tầng", "{n} floors"], conv_fl: ["= {h} m · {f} m/tầng", "= {h} m · {f} m/floor"], conv_m: ["≈ {n} tầng · {f} m/tầng", "≈ {n} floors · {f} m/floor"],
  hid_n: ["{n} nhà", "{n} buildings"],
  ranh_info: ["{n} đỉnh · kéo ô vuông để sửa, chấm giữa cạnh để thêm đỉnh, kéo nền ranh để dời.", "{n} corners · drag the squares to edit, an edge dot adds a corner, drag inside to move."],
  sum_note: ["Cộng thẳng ra {s} m²; phần khối chồng nhau chỉ tính một lần mỗi tầng.", "Plain sum {s} m²; overlapping masses count once per floor."],
  link_ok: ["Đã chép link ({n} ký tự) — mở lại ra đúng khu đất + khối.", "Link copied ({n} characters): opens the same site and massing."],
  link_err: ["Không chép được link: {e}", "Could not copy the link: {e}"],
  err_3dm: ["Lỗi .3dm: {e}", ".3dm failed: {e}"], err_lock: ["Lỗi khi chốt khối: {e}", "Locking failed: {e}"],
  err_flat: ["Một khối bị dẹt, không có diện tích, vì các góc hút vào nhau. Xoá khối đó, phóng to (lăn chuột) hoặc giữ Alt, rồi vẽ lại.",
    "One mass is flat (it has no area) because its corners snapped together. Delete it, zoom in (mouse wheel) or hold Alt, and draw it again."],
  not_p: ["không phải file Proposal (kind ≠ proposal)", "not a Proposal file (kind ≠ proposal)"],
  other_site: ["Proposal vẽ cho tâm {a} — khác khu đất đang mở; toạ độ giữ nguyên theo mét.", "This Proposal was drawn for centre {a}, not the open site; coordinates kept in metres."],
  loaded: ["Đã nạp {n} khối{r}.", "Loaded {n} masses{r}."], loaded_r: [" + ranh", " + boundary"],
  err_load: ["Lỗi nạp Proposal: {e}", "Could not load the Proposal: {e}"],
  no_poly: ["không có Polygon", "no Polygon"], out_site: ["ranh nằm ngoài khu đất đang mở", "the boundary is outside the open site"],
  geo_ok: ["Đã nạp ranh {n} đỉnh từ {f}{w}.", "Boundary with {n} corners loaded from {f}{w}."],
  err_geo: ["Lỗi nạp GeoJSON: {e}", "Could not load GeoJSON: {e}"],
  timing: ["Tính 4 tấm: {t} s ({each}; chậm nhất {m} s). Sửa khối → quay về Phác, kết quả cũ ẩn đi.", "4 sheets in {t} s ({each}; slowest {m} s). Editing goes back to Sketch and hides these results."],
  hid_note: ["Khối mang nhãn U (người dùng nhập) trên mọi tấm; {n} nhà hiện trạng trong ranh bị ẩn, ghi ở chân tấm.", "Masses carry the label U (user input) on every sheet; {n} existing buildings inside are hidden, noted in the footer."],
  sun_was: ["hiện trạng {v} h", "existing {v} h"], tallest_fl: ["cao nhất · {n} tầng", "tallest · {n} floors"],
  so_q: ["Chỉ vẽ phần khác giữa hiện trạng và đề xuất, mặt đất, cùng giờ ({d} · {h}).", "Only what differs between existing and proposed, on the ground, same time ({d} · {h})."],
  so_at: ["lúc {h}", "at {h}"], so_hid: ["do ẩn {n} nhà cũ", "from {n} hidden buildings"], so_was: ["hiện trạng {v} m", "existing {v} m"],
  so_note: ["Kéo thanh giờ để xem bóng đổi theo giờ{t}. Số m² chỉ đếm mặt đất trong khung R {r} m.", "Drag the hour to see the shadows move{t}. The m² count only ground inside R {r} m."],
  so_t: ["; m² tính lại {s} s", "; m² recomputed in {s} s"],
};
export const pw = (k: string, en: boolean) => PRO[k][en ? 1 : 0];
export const pf = (k: string, en: boolean, v: Record<string, string | number> = {}) =>
  PMSG[k][en ? 1 : 0].replace(/\{(\w+)\}/g, (_, x) => String(v[x] ?? `{${x}}`));

// Diagram
// Words of the exploded diagram (B10 session 6, mock 6d / 6e / 6f). Own block at the end of the file. DG: labels [VI, EN];
// DMSG: sentences with {name} filled in by df(). Layer names of tile layers come from the core (sheetName), not from here.
export const DG: Record<string, [string, string]> = {
  title: ["Diagram tách lớp", "Exploded diagram"], sec: ["Thiết kế", "Design"],
  tpl: ["Mẫu", "Template"], tpl_ex: ["Các lớp hiện trạng", "Existing layers"], tpl_pro: ["Hiện trạng và khối đề xuất", "Existing and proposed"],
  active: ["Lớp đang dùng", "Active layers"], auto_order: ["tự xếp: khối trên, nền dưới", "auto: massing on top, ground below"],
  avail: ["Lớp có sẵn", "Available layers"], need_lock: ["cần chốt khối", "needs locked massing"],
  by_height: ["theo tầng cao", "by height"], one_col: ["một màu", "one colour"],
  layout: ["Bố cục", "Layout"], spacing: ["Khoảng cách lớp", "Layer spacing"], auto: ["Tự động", "Auto"],
  view: ["Hướng nhìn", "View"], sw: ["Tây Nam", "SW"], se: ["Đông Nam", "SE"], orbit: ["Tự xoay", "Orbit"],
  legend: ["Nhãn và chú giải", "Labels and legend"],
  add_set: ["Vào bộ tấm", "Add to set"], in_set: ["Đã vào bộ tấm", "In the set"], export_img: ["Xuất ảnh", "Export image"],
  svg: ["SVG vector", "SVG vector"], svg_s: ["mỗi lớp một nhóm, mở được trong Illustrator, Rhino", "one group per layer, opens in Illustrator, Rhino"],
  png: ["PNG", "PNG"], png_s: ["ảnh 2×, cùng hình với SVG", "2× image, same drawing as the SVG"],
  L_bld: ["Công trình", "Buildings"], L_gr: ["Nền và vị trí khu đất", "Ground and site"],
  lg_ramp: ["thấp tầng → cao tầng", "low-rise → high-rise"], lg_mass: ["khối đề xuất, mức tin U", "proposed masses, confidence U"],
  remove: ["Bỏ lớp", "Remove layer"],
  empty: ["Chưa có lớp nào", "No layers yet"], empty_s: ["Tích một lớp ở bảng phải.", "Tick a layer in the panel."],
  in_dg: ["Đã có trong Diagram", "Already in the diagram"],
  labels_g: ["Nhãn và chú giải", "Labels and legend"], guides_g: ["Đường gióng", "Guides"],
};
export const DMSG: Record<string, [string, string]> = {
  art_t: ["{site}: lớp hiện trạng", "{site}: existing layers"], art_tp: ["{site}: hiện trạng và đề xuất", "{site}: existing and proposed"],
  art_sw: ["Axo hướng Tây Nam · {r}", "Southwest axonometric · {r}"], art_se: ["Axo hướng Đông Nam · {r}", "Southeast axonometric · {r}"],
  art_free: ["Axo xoay tự do · {r}", "Free axonometric · {r}"],
  lg_site: ["tâm khu đất, vòng {r}", "site centre, {r} ring"], lg_site_sq: ["tâm khu đất, khung {r}", "site centre, {r} frame"],
  gap_m: ["{v} m", "{v} m"],
  added: ["Đã thêm “{n}” vào Diagram · {k} lớp", "Added “{n}” to the diagram · {k} layers"],
  set_on: ["Diagram sẽ có trong Xuất bộ tấm ({f}).", "The diagram goes into Export set ({f})."], set_off: ["Đã bỏ Diagram khỏi bộ tấm.", "Diagram removed from the set."],
  saved: ["Đã xuất {f} · {n} lớp · {kb} KB · {ms} ms", "Exported {f} · {n} layers · {kb} KB · {ms} ms"],
  err: ["Lỗi xuất diagram: {e}", "Diagram export failed: {e}"], err_3d: ["Lỗi dựng cảnh 3D: {e}", "3D view failed: {e}"],
  x_dg: ["Diagram tách lớp · {n} lớp · {f}", "Exploded diagram · {n} layers · {f}"],
};
export const dw = (k: string, en: boolean) => DG[k][en ? 1 : 0];
export const df = (k: string, en: boolean, v: Record<string, string | number> = {}) =>
  DMSG[k][en ? 1 : 0].replace(/\{(\w+)\}/g, (_, x) => String(v[x] ?? `{${x}}`));
