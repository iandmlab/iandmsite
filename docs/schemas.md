# Ba khuôn dữ liệu (schema 1.x)

Luật ranh giới: giữa các vùng của hệ thống dữ liệu **chỉ đi qua 3 khuôn này**. File nguồn: `schema/*.schema.json`; mẫu: `schema/samples/`.

## 1 · Region pack — `region-pack.schema.json`
Manifest của một gói vùng bất biến (`data/packs/<vùng>/<phiên bản>/`), do pipeline M4 ghi. Gói không qua schema thì không phát hành (điểm kiểm B1).

| Trường | Ý nghĩa |
|---|---|
| `id`, `version` | vùng (`vn-hcm`) + phiên bản theo quý `v2026.Q4` (hậu tố tuỳ chọn, vd `-sample`) |
| `status` | `sample` (mẫu kiểm, không phục vụ người dùng) / `release` |
| `sources[]` | mỗi nguồn: tên, bản phát hành đã đọc, giấy phép SPDX (danh sách cho phép, không có NC), dòng ghi nguồn in ở chân tấm |
| `layers[]` | lớp dữ liệu → nguồn góp vào, giấy phép (phải khớp nguồn), số phần tử, file (+ sha256) |
| `confidence` | tỉ lệ nhà A/B/C (D nếu công cụ ước) trên toàn gói; tổng = total, ratio = count/total (điểm kiểm B2) |
| `building_merge` | số nhà trước/sau khi bù Open Buildings, số trùng bị loại (điểm kiểm B4) |
| `gazetteer` | chỉ mục tên đường / địa danh để tìm kiếm |
| `analysis` (chỉ gói ngoài Việt Nam) | `scope_kind = box` (vùng là ô vuông, không theo tỉnh), `country` (ISO 3166-1), `timezone` (tên IANA), `utc_offset_min` = phút lệch UTC theo **giờ chuẩn**, không tính giờ mùa hè. Không có trường này = Việt Nam, UTC+7. Ở gói này `dry` / `wet` trong `wind.json` là hai nửa năm (tháng 11–4, 5–10), không phải mùa khô / mưa |
| `extent` | `bbox_wgs84` [tây, nam, đông, bắc], `epsg` (UTM dùng cho toạ độ mét); tuỳ chọn `coverage_wgs84` = **ranh thật của vùng có dữ liệu** (GeoJSON Polygon / MultiPolygon, rút gọn ≈ 9 m), `coverage_km2`, `coverage_wards` (số phường ghép). Ranh phải nằm trong bbox (luật ngữ nghĩa). App và MCP chỉ nhận tâm khu đất **trong ranh**; gói không có ranh thì dùng bbox |

## 2 · Site context model — `site-context.schema.json`
Mọi thứ biết về một khu đất, cắt từ Region pack quanh một tâm (M6). Đầu vào của bộ tính, thư viện tấm, xuất file và MCP.

| Trường | Ý nghĩa |
|---|---|
| `anchor` | tâm lat/lon + EPSG + toạ độ gốc → đổi mét cục bộ về bản đồ |
| `frame` | khung `circle` / `square` (R = nửa cạnh) / `rect` / `polygon` (ranh User vẽ, mức U) + vùng đệm |
| `place` (chỉ khu ngoài Việt Nam) | `country`, `timezone`, `utc_offset_min` chép từ `analysis` của gói; tấm bóng đổ, hoa gió và bốn tấm không có dữ liệu đọc trường này |
| `buildings[]` | footprint, diện tích, chiều cao (null = không có số), bậc 1–5 theo tầng, mức tin A/B/C/D, nguồn footprint + nguồn chiều cao + cách lấy, `in_frame` |
| `roads[]` | cấp OSM/Overture (`class`), `level` 1–5 dùng cho nhãn/nét, tên (null nếu không có) |
| `green[]`, `water[]` | đa giác + loại |
| `road_area` (tuỳ chọn) | mặt đường: đường tim × bề rộng giả định theo cấp, hợp lại, cắt trong khung + đệm; ghi bảng bề rộng, mức tin C (dữ liệu không có bề rộng thật). Pipeline sinh, .3dm dùng làm mặt phẳng Roads |
| `landmarks[]` | địa danh **lab chọn tay** (không lấy thẳng POI), tên VI/EN, vị trí, mức tin |
| `summary` | số in trên tấm (nhà trong khung, có chiều cao, theo mức tin, theo bậc, đường có tên); máy kiểm khớp danh sách (điểm kiểm A3) |

Luật mức tin nhà, máy kiểm: **A** chiều cao có số trong nguồn (`height_method = source`) · **B** ước (Google 2.5D) và nhà ≥ 30 m² · **C** nhà < 30 m², không có số, hoặc số tự điền · **D** công cụ ước, phải ghi cách ước. **U** không có ở nhà hiện trạng.

Nhà không có số nào (không `height`, không `num_floors`, Google 2.5D năm 2023 đọc dưới 2 m) được lọc rồi mới điền, theo thứ tự (`pipeline/m3_check.py`, `fill_blank`):

1. footprint chỉ có ở Microsoft: để trống, `flag = maybe-gone` (có thể đã mất);
2. từ 600 m²: `height_method = glo30-dsm-minus-ground`, mặt cao nhất của Copernicus GLO-30 trong hình (nới 10 m) trừ mặt đất quanh đó 150 m, đọc là "ít nhất"; ra dưới 2 m thì theo mục 3;
3. còn lại: `height_method = default-5m`, 5 m quy ước, `height_source` trống.

Số tự điền luôn là mức C, không tính vào "cao nhất"; nắng, bóng đổ, mật độ có dùng và tờ ghi rõ bao nhiêu nhà. Gói dựng trước bước này không có các giá trị trên và vẫn mở như cũ.

Bậc chiều cao (Q25): 1 < 7 m · 2 7–14 · 3 14–28 · 4 28–55 · 5 > 55 m.

## 3 · Proposal — `proposal.schema.json`
Concept của User (hoặc AI qua MCP): một ranh đa giác + khối cơ bản. Mọi thứ là mức **U**.

| Trường | Ý nghĩa |
|---|---|
| `state` | `sketch` = Phác (nền đơn giản, không tính) · `locked` = Chốt khối (tính tấm phản ứng). Sửa khi đã chốt → về `sketch` |
| `author` | `user` / `ai` (+ tên tool, bắt buộc với AI) |
| `boundary` | ranh đa giác, mét cục bộ; null = chưa vẽ |
| `hide_existing_inside` | ẩn nhà hiện trạng trong ranh (mặc định bật) |
| `floor_height_m` | đổi tầng ↔ chiều cao (mặc định 3,5 m) |
| `masses[]` | `box`: dài (trục x cục bộ) × rộng (trục y), tâm tại `position` · `polygon`: footprint toạ độ tương đối `position` · cả hai: `rotation_deg` (ngược kim đồng hồ), `floors` hoặc `height_m` (ít nhất một), `base_m` cao độ chân |

Khối được phép chồng trên mặt bằng. Diện tích sàn cho A3b = Σ(diện tích × số tầng), không trừ phần chồng (số tính tay ở `tests/a3b-expected.json`, có ghi cả diện tích hợp để B6 quyết nếu cần).

## Mẫu Bến Thành
Mẫu Site context đầu tiên, chuyển từ một bản thử trước (ngoài repo) bằng `pipeline/convert_sample.py`. Tâm 10.7725 N 106.698 E, khung tròn R 400 m, vùng đệm 40 m.
- 1.067 nhà trong R 440 m (A 7 · B 807 · C 253); **trong khung R 400 m: 935 nhà** (A 6 · B 721 · C 208), 904 có chiều cao.
- 352 đoạn đường, 162 đoạn gắn được tên (khớp ≥ 80 % chiều dài với 49 đường có tên); 35 vùng xanh, 4 mặt nước.
- 4 địa danh chọn tạm từ Overture places (mức C, **chưa duyệt danh sách**).
- 3 Proposal cho A3b: `p1-box` (1 hộp, 12 000 m² sàn), `p2-overlap` (2 khối chồng, 24 000), `p3-polygon` (chữ L xoay 30°, nhập chiều cao 31,5 m → 9 tầng, 8 100).
