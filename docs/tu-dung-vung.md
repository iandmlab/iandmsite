# Tự dựng dữ liệu cho khu của bạn

*English: [build-your-area.md](build-your-area.md)*

App đi kèm dữ liệu khu trung tâm TP.HCM. Bấm vào chỗ chưa có dữ liệu, app hiện thẻ **Khu này chưa có dữ liệu** kèm lệnh để dựng. Trang này giải thích lệnh đó. Mọi thứ chạy trên máy bạn, từ dữ liệu mở; không gửi gì lên mạng.

## 1. Cài đặt (một lần)

Bạn đã có app (Node.js; Git không bắt buộc, xem [README](../README.vi.md)). Dựng dữ liệu cần thêm **Python 3.12**:

1. Cài **Python 3.12**. Nút tải trên python.org cho bản mới hơn, nên mở [trang Python 3.12.10](https://www.python.org/downloads/release/python-31210/) (bản 3.12 cuối còn file cài; các bản 3.12 sau chỉ có mã nguồn), lấy *Windows installer (64-bit)* hoặc file cài macOS. Windows: tích *Add python.exe to PATH*.
2. Mở cửa sổ lệnh trong thư mục app. Nếu app đang chạy thì đây là cửa sổ **thứ hai**: giữ nguyên cửa sổ đầu. Rồi cài thư viện:

```
py -3.12 -m pip install -r pipeline/requirements.txt
```

macOS / Linux: thay `py -3.12` bằng `python3.12` ở mọi lệnh trong trang này.

## 2. Dựng

Chọn một trong các lệnh sau, chạy trong cửa sổ lệnh đó, ở thư mục app. Trong app, nút *＋ Thêm vùng khác* ở thẻ chọn khu (hoặc bấm ra ngoài mọi vùng) hiện sẵn lệnh `--tam` cho tâm bản đồ (hoặc điểm vừa bấm) để chép. Bản đồ hiện cả thế giới; chỗ app không dựng được dữ liệu thì thẻ báo vậy và không có lệnh.

```
py -3.12 pipeline/run.py --tam 108.221,16.068          # ô lưới 0,1° (≈ 11 × 11 km) chứa điểm: kinh độ,vĩ độ
py -3.12 pipeline/run.py --tinh "Đà Nẵng" --o 0.1      # một ô 0,1° ở trung tâm tỉnh
py -3.12 pipeline/run.py --tinh "Đà Nẵng" --o 0.2      # 2 × 2 ô (≈ 22 × 22 km)
py -3.12 pipeline/run.py --tinh "Đà Nẵng"              # cả tỉnh (lớn: nhiều giờ, nhiều GB)
```

- `--tam` là lệnh thẻ trong app đưa cho bạn: điểm bạn vừa bấm. Tỉnh được tìm theo điểm.
- **Ngoài Việt Nam** chỉ dùng được `--tam`, với điểm trên đất liền ở bán cầu Bắc, từ 0,1° đến 109,5° Đông: `--tam 100.489,13.744` dựng ô ở Bangkok chứa Wat Arun, thành gói `data/packs/th/v2026.Q4-e1004n137`. Cả ô vuông được dựng, không cắt theo ranh nào.
- `--tinh` nhận tên tỉnh, thành phố có dấu hay không dấu ("Da Nang", "Thành phố Đà Nẵng"), theo sắp xếp hành chính 2025 (34 tỉnh). Gõ sai tên thì lệnh in danh sách đầy đủ.
- `--o` là cạnh ô vuông tính bằng độ, bội của 0,1.
- **Khu đất sát mép ô?** `--tam` dựng ô lưới cố định mà điểm rơi vào (mép ô nằm ở các số chẵn một phần mười độ: 108,2, 108,3 …), không phải ô vuông lấy điểm làm tâm, nên khu sát mép sẽ bị cụt ở đó. Thêm `--o 0.3` để dựng ô ấy cùng vòng ô bao quanh (9 ô ≈ 33 × 33 km, chạy lâu hơn nhiều). `--o 0.2` nhỏ hơn nhưng chỉ thêm các ô phía đông và phía bắc. Nếu đã dựng ô đơn thì xoá thư mục của nó trong `data/packs/`: chỗ các vùng chồng nhau, app mở vùng nhỏ nhất. Ở Việt Nam, chỉ phần nằm trong tỉnh của điểm được dựng.

Chạy xong bạn thấy dòng `gate: PASS …` và thư mục gói mới, ví dụ `data/packs/vn-dn/v2026.Q4-e1082n160`.

## 3. Mở trong app

Chạy `npm run dev` (hoặc tải lại trang nếu app đang mở). Vùng mới hiện trên bản đồ với viền cam và tên vùng, và trong ô *Vùng có dữ liệu trên máy* ở thẻ chọn khu (*Xem ↗* để tới vùng); bấm vào trong viền là app mở gói đó. Mở thẳng cũng được: `http://localhost:5178/?pack=/packs/vn-dn/v2026.Q4-e1082n160`.

Server AI (MCP) mỗi lần đọc một gói và không tự đổi. Muốn dùng vùng này ở đó, đặt `IANDMSITE_PACK` là đường dẫn đầy đủ của thư mục phiên bản ấy (thư mục có `manifest.json`): xem [README](../README.vi.md#dùng-kèm-ai-không-bắt-buộc).

## Sau khi cập nhật app

Cập nhật không tự dựng lại các vùng bạn đã dựng. Khi [CHANGELOG](../CHANGELOG.md) bảo dựng lại (bản hiện tại có), xoá hai thư mục của vùng cũ rồi chạy lại đúng lệnh cũ. Với ví dụ ở trên đó là `data/packs/vn-dn/v2026.Q4-e1082n160` và `data/work/vn-dn-e1082n160`. Giữ `data/work/src/`: các file tải nặng nằm ở đó. Nếu bạn cập nhật bằng cách tải lại ZIP thì các vùng vẫn nằm ở thư mục cũ.

## Thời gian và dung lượng (đo thật)

Một ô 0,1° ở Đà Nẵng (`--tam 108.25,15.95`, 06.12.2026, 16 luồng, cáp quang):

| Bước | Thời gian | Tải về / chiếm ổ |
|---|---|---|
| Danh sách tỉnh (chỉ lần đầu) | ≈ 25 s | — |
| M1 tải: dữ liệu vector Overture cho 1 ô | ≈ 3,5 phút | 15 MB |
| M1 tải: raster chiều cao tán (4 ô, mỗi ô ≈ 78 km) | ≈ 3 phút | 1,6 GB, giữ ở `data/work/src` |
| M1 tải: địa hình (2 ô 1°) | ≈ 5 s | 36 MB |
| M2 ghép (đọc chiều cao Google 2.5D qua mạng, gió) | 86 s | — |
| M3 kiểm + M3b lớp | 102 s | — |
| M4 đóng gói + cổng phát hành | 5 s | **gói 21,7 MB** |
| **Tổng** | **≈ 10–11 phút** (đo được 9 phút 10 giây khi đã có sẵn một ô raster) | file trung gian 45 MB |

Ô có 116.474 nhà: mức tin A (chiều cao đo) 15, B (ước) 66.200, C 50.259. Mở một khu đất 400 m của gói này trong app tải ≈ 11 MB, cắt ≈ 1,3 s.

Ô thứ hai ở gần nhanh hơn: ô raster (chiều cao tán phủ ≈ 78 km, địa hình 1°) dùng chung, giữ ở `data/work/src/`.

## Lệnh làm gì

| Bước | Làm | Lưu ở |
|---|---|---|
| M1 tải | ranh tỉnh (ngoài Việt Nam: ô vuông), rồi nhà, đường, cây xanh, mặt nước, địa điểm, sử dụng đất theo từng ô 0,1° từ Overture Maps; raster chiều cao tán, địa hình | `data/work/<phạm vi>/m1`, `data/work/src` |
| M2 ghép | ước chiều cao nhà từ Google Open Buildings 2.5D khi Overture không có; bề rộng đường; hoa gió (ERA5, 10 năm) | `m2` |
| M3 kiểm | sửa hình, bỏ trùng footprint, gán mức tin cho từng chiều cao | `m3` |
| M3b lớp | công năng nhà, công trình công cộng, cây, địa hình | `m3` |
| M4 đóng gói | GeoParquet + ô bản đồ + manifest, rồi cổng phát hành (khuôn dữ liệu + mã băm) | `data/packs/<id>/<phiên bản>` |

Chạy dở (mất mạng, tắt máy) thì chạy lại đúng lệnh cũ là tiếp. Gói không bao giờ bị ghi đè; muốn dựng lại thì xoá thư mục gói trong `data/packs/` và `data/work/<phạm vi>/` tương ứng.

## Giới hạn của nguồn

- **Overture gỡ mỗi bản sau khoảng 60 ngày.** Pipeline đọc bản đã kiểm khi bản đó còn, hết thì lấy bản mới nhất và báo; `manifest.json` của gói ghi bản đã dùng. Vùng bỏ dở lâu như vậy sẽ yêu cầu xoá thư mục `data/work/` của nó rồi chạy lại.
- **Độ phủ không đều.** Footprint lấy từ OpenStreetMap, Google, Microsoft qua Overture. Thành phố lớn phủ tốt; thị trấn, nông thôn ít footprint và rất ít chiều cao đo được, nên nhiều nhà mang mức tin B (ước) hoặc C.
- **Chiều cao ước từ Google Open Buildings 2.5D dừng ở năm 2023.** Nhà mới hơn không có số ước.
- **Tán cây** (Meta & WRI, 1 m) từ ảnh vệ tinh 2016 trở đi; **địa hình** là Copernicus GLO-30, mô hình bề mặt 30 m có cả nhà và cây (cao độ mặt đất là ước).
- **Ngoài Việt Nam, chiều cao tuỳ nơi.** Google Open Buildings 2.5D phủ châu Phi, Nam Á, Đông Nam Á và Mỹ Latinh, có chỗ hổng. Nơi Google không đo (ví dụ châu Âu) thì không tự điền: nhà không có chiều cao trong Overture để trống.
- **Ngoài Việt Nam, giờ và mùa khác đi.** Tấm Bóng đổ dùng giờ chuẩn của nơi đó quanh năm, không tính giờ mùa hè, và ghi rõ trên tấm. Tấm Hoa gió chia tháng 11–4 và tháng 5–10, thay cho mùa khô và mùa mưa của Việt Nam. Quy hoạch, Khu đặc biệt, Địa chính, Kích thước lô chưa có nguồn ngoài Việt Nam.
- **Gió** là ERA5 lưới 0,25° (≈ 28 km): một hoa gió đại diện cho cả một vùng rộng.
- **Địa danh** trong ô tìm kiếm chỉ chọn tay cho TP.HCM; nơi khác tìm được theo tên đường.
- **Phía đông 109,5° Đông** (đảo xa bờ) bị từ chối, như ở mọi phần của app.
- Ô nằm trên ranh tỉnh được cắt theo tỉnh; phía bên kia thì dựng theo tỉnh bên cạnh.
- Dựng gói cho việc thương mại: đọc [điều khoản Open-Meteo](https://open-meteo.com/en/terms) trước. Giấy phép từng nguồn: [DATA-LICENSE.md](../DATA-LICENSE.md).
