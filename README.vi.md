[English](README.md) · **Tiếng Việt**

# I&M Site Analysis

Chọn một khu đất ở **TP.HCM**, khung tròn hoặc vuông → nhận bộ **tấm phân tích khu đất** (nhà, chiều cao, đường, cây xanh, nắng, bóng đổ, gió, đi bộ…), tấm nào cũng ghi rõ nguồn dữ liệu và mức tin cậy, một **diagram tách lớp** xuất được SVG vector, cùng file **.3dm** khối hiện trạng mở trong Rhino. Phác khối của bạn là 4 tấm được tính lại theo khối đó. Chạy hoàn toàn **trên máy của bạn**, chỉ dùng dữ liệu mở.

- **Hiện tại:** TP.HCM. Bản tải về kèm **vùng mẫu 3 × 3 km quanh chợ Bến Thành**; vùng khác bạn tự dựng bằng một lệnh, ở Việt Nam hoặc nơi khác thuộc bán cầu Bắc từ 0,1° đến 109,5° Đông, xem [docs/tu-dung-vung.md](docs/tu-dung-vung.md) (Python, khoảng 10–15 phút cho mỗi ô 11 × 11 km).
- **Giao diện tiếng Việt hoặc tiếng Anh**, sáng hoặc tối, lần đầu theo máy của bạn.
- **Dùng cho:** giai đoạn ý tưởng của thiết kế kiến trúc. **Không phải bản đồ, không phải sản phẩm đo đạc, không dùng cho hồ sơ xin phép.** Đọc [DISCLAIMER.md](DISCLAIMER.md) trước khi dùng.
- **AI không bắt buộc.** App tự đủ: bấm chuột là ra tấm. Trợ lý AI có hỗ trợ MCP (Claude, Codex, Gemini…) có thể điều khiển cùng bộ máy bằng lời, xem [Dùng kèm AI](#dùng-kèm-ai-không-bắt-buộc).

![Bàn làm việc: thanh bên các tấm, tấm, bảng của tấm](docs/img/sheets-vi.jpg)

Làm tại I&M lab.

## Chạy nhanh (nếu bạn đã quen Git và Node)

```
git clone https://github.com/iandmlab/site-analysis.git
cd site-analysis
npm install
npm run dev          # → mở http://localhost:5178
```

## Cài đặt từng bước

Cần **máy tính bàn / laptop** (Windows, macOS hoặc Linux) và trình duyệt máy tính (Chrome, Edge, Firefox, Safari). **Không hỗ trợ điện thoại / máy tính bảng.** Khoảng 150 MB ổ đĩa. Không cần biết lập trình: bạn chỉ gõ 4 lệnh ngắn.

**1. Cài Node.js.** Tải bản **LTS** ở <https://nodejs.org>, chạy file cài, bấm *Next* với các lựa chọn mặc định. Kiểm tra: mở cửa sổ lệnh (Windows: bấm Start, gõ `cmd`, Enter · macOS: mở *Terminal*) rồi gõ

```
node -v
```

Phải ra phiên bản **v22.18 trở lên** (v24, v26… đều được). Báo *not recognized* thì đóng cửa sổ lệnh, mở cái mới rồi thử lại.

**2. Lấy mã nguồn**, một trong hai cách:
- có Git: `git clone https://github.com/iandmlab/site-analysis.git`
- không có Git: trên trang GitHub bấm **Code → Download ZIP**. Trên Windows, chuột phải file ZIP → **Extract All…** (mở ZIP mà không giải nén thì không chạy được). Thư mục tên `site-analysis-main`; nếu bên trong lại có một `site-analysis-main` nữa thì dùng thư mục bên trong: thư mục đúng là thư mục có file `package.json`.

**3. Mở cửa sổ lệnh trong thư mục đó.** Windows: mở thư mục bằng File Explorer, bấm vào thanh địa chỉ, gõ `cmd`, Enter · macOS: gõ `cd ` trong Terminal, kéo thư mục thả vào cửa sổ, Enter.

**4. Cài thư viện** (chỉ lần đầu, 1–2 phút, cần mạng):

```
npm install
```

Kết thúc bằng dòng kiểu `added 146 packages` (số có thể lệch chút). Không có dòng `ERR!` màu đỏ là được. Dòng báo kiểu `1 low severity vulnerability` cũng không sao: ngày 26.12.2026 đó là `hono`, thư viện cài kèm SDK của MCP server, ở phần dành cho máy chủ AWS mà app không dùng. Đừng chạy `npm audit fix --force`. Dòng nhắc "new version of npm" bỏ qua được.

**5. Chạy app:**

```
npm run dev
```

Khi hiện `Local: http://localhost:5178/` thì tự mở địa chỉ đó trong trình duyệt (app không tự bật trình duyệt). Lúc này cửa sổ lệnh đứng yên là bình thường: **giữ nó mở** trong lúc dùng app, bấm `Ctrl + C` trong đó để tắt. Lần đầu nếu Windows Firewall hỏi về Node.js thì có thể bấm *Cancel*: app chỉ nói chuyện với chính máy bạn. Lần sau chỉ cần làm lại bước 3 và 5.

**Cập nhật bản mới:** `git pull` rồi `npm install` (hoặc tải lại ZIP). Vùng bạn tự dựng có thể cần dựng lại: xem [Sau khi cập nhật app](docs/tu-dung-vung.md#sau-khi-cập-nhật-app).

## Dùng app

![Chọn khu đất: khung Tròn hoặc Vuông](docs/img/pick-vi.jpg)

1. **Chọn khu đất.** Bản đồ hiện **vùng mẫu 3 × 3 km quanh chợ Bến Thành** (khoảng 20.000 nhà), vẽ bằng viền cam; ngoài vùng bản đồ tối đi. Bấm một điểm trong viền, kéo chấm đỏ, hoặc gõ tên đường / địa danh (không dấu cũng được) rồi bấm *Tìm*. Tìm theo tên đường thì chấm nằm trên tim đường, nên **kéo chấm vào đúng lô đất của bạn**. Chọn **Hình khung**: *Tròn* (bán kính 200–800 m) hoặc *Vuông* (cạnh 400–1.600 m, trục Bắc lên trên).
2. **Phân tích khu đất:** khoảng 1–3 giây. Bàn làm việc có ba phần: **thanh bên** (trái) liệt kê 18 tấm theo 6 nhóm (*Tìm tấm* hoặc `Ctrl K`, *Thu gọn* còn biểu tượng), **tấm** ở giữa, và **bảng** (phải) ghi câu hỏi tấm trả lời, 3 con số, nguồn, mức tin và tuỳ chọn (ngưỡng, mùa, ngày, lớp nền). *Đổi* ở thanh bên để quay về bản đồ.
3. **Xuất bộ tấm** (thanh bên): tất cả tấm, tấm đang xem hoặc bỏ chọn; SVG hoặc PNG; kèm **model .3dm** (Rhino 7/8, đơn vị mét) và **Site JSON** (dữ liệu đã cắt). Một lần tải.
4. **Thiết kế → Diagram tách lớp:** khu đất thành các tấm xếp chồng, 4 lớp mặc định (nền và vị trí khu đất, cây xanh và mặt nước, mạng lưới đường, công trình) và 7 lớp tích thêm (công năng nhà, công trình công cộng, cao tầng, cây, giờ nắng, đi bộ, khối đã chốt). Kéo để đổi thứ tự, nhìn hướng Tây Nam / Đông Nam, xoay 3D. *Xuất ảnh* ra **SVG vector** (mỗi lớp một nhóm; mở được trong Illustrator và Rhino) hoặc PNG; *Vào bộ tấm* để đưa vào lần xuất.
5. **Thiết kế → Khối đề xuất:** *Phác khối* trước: vẽ ranh (bấm các đỉnh, bấm lại đỉnh đầu để khép) và thêm khối (hộp / đa giác; kéo để dời, kéo góc để đổi cỡ, kéo nút xoay; nhập số tầng), trên mặt bằng hoặc trong khung 3D xoay tự do. **Chốt khối → 4 tấm** tính lại Tổng quan, Chiều cao, Giờ nắng, Mật độ có khối của bạn, kèm bóng đổ theo giờ; *So sánh* chỉ hiện phần thay đổi. Sau khi chốt, .3dm kèm cả Đề xuất; *Chép link* cho đường link mở lại đúng khu đất, khung và khối.
6. **Chế độ tối** và **VI | EN** ở chân thanh bên đổi cả bàn làm việc lẫn chữ trên tấm. Lần đầu app theo máy của bạn (sáng / tối, ngôn ngữ); đổi rồi thì app nhớ lựa chọn.
7. **Chỗ chưa có dữ liệu:** bấm ra ngoài mọi gói dữ liệu sẽ hiện thẻ *Khu này chưa có dữ liệu* kèm đúng một lệnh để dựng khu đó, xem [Dựng dữ liệu cho vùng khác](#dựng-dữ-liệu-cho-vùng-khác).

![Một tấm ở chế độ tối, khung Vuông](docs/img/sheets-dark-square-vi.jpg)

*Chế độ tối, khung Vuông: tấm theo chế độ của bàn làm việc.*

![Diagram tách lớp](docs/img/diagram-vi.jpg)

*Diagram tách lớp: 4 lớp mặc định + 2 lớp tích thêm (công năng, giờ nắng); xuất SVG vector.*

![Khối đề xuất đã chốt](docs/img/proposal-vi.jpg)

*Khối đề xuất sau khi Chốt: 4 tấm tính lại có khối của bạn, các con số, thanh giờ.*

![Xuất bộ tấm](docs/img/export-vi.jpg)

*Xuất bộ tấm: tấm, định dạng, mô hình và dữ liệu trong một lần tải.*

![Khu này chưa có dữ liệu](docs/img/no-data-vi.jpg)

*Điểm ngoài vùng dữ liệu: thẻ ghi lệnh để tự dựng khu đó trên máy bạn.*

![File .3dm có Đề xuất mở trong Rhino 8](docs/img/rhino.jpg)

*File .3dm trong Rhino 8: nhà theo bậc chiều cao; nền, đường, cây xanh, mặt nước là mặt phẳng; khối Đề xuất ở layer riêng.*

**Mạng internet:** cần cho `npm install`, cho nền bản đồ lúc chọn khu đất (OpenFreeMap) và phông chữ. Cắt khu đất, vẽ tấm, xuất .3dm và phần AI chạy không cần mạng, đọc dữ liệu trên máy.

### Gặp lỗi

| Thấy | Làm |
|---|---|
| `'node' is not recognized` / `command not found: node` | Chưa cài Node.js, hoặc cửa sổ lệnh mở từ trước khi cài: mở cửa sổ mới. |
| `ERR_UNKNOWN_FILE_EXTENSION ".ts"`, hoặc lỗi nói về phiên bản Node | Node cũ hơn 22.18: cài bản LTS hiện tại. |
| `npm error enoent … package.json` | Cửa sổ lệnh chưa ở đúng thư mục: vào thư mục có file `package.json` (bước 2). |
| `Port 5178 is already in use` | App đang chạy ở cửa sổ lệnh khác (dùng cửa sổ đó), hoặc tắt nó bằng `Ctrl + C`. |
| `npm install` lỗi mạng | Kiểm tra mạng / proxy rồi chạy lại. |
| "Chưa có dữ liệu tại …" và thẻ *Khu này chưa có dữ liệu* | Điểm nằm ngoài vùng có dữ liệu: chọn trong viền cam, hoặc tự dựng khu đó bằng lệnh trên thẻ ([hướng dẫn](docs/tu-dung-vung.md)). Thẻ *Ngoài vùng hỗ trợ*: app không dựng được dữ liệu ở đó nên không có lệnh. |
| Nút khu vực ghi "ngoài gói", bị mờ | Khu đó nằm ngoài vùng mẫu. |
| Nền bản đồ trắng | Mất mạng: nền bản đồ lấy online. Vẫn gõ tên đường và tạo tấm được. |

## Bạn nhận được gì

**18 tấm** từ dữ liệu mở: Tổng quan · Nền nhà · Chiều cao · Cao tầng · Thấp tầng · Công năng nhà · Công trình công cộng · Mật độ · Ô phố · Đường · Đi bộ 5/10/15′ · Cây xanh & mặt nước · Cây · Địa hình · Giờ nắng · Bóng đổ · Hoa gió · Mức tin dữ liệu.
Thêm **4 tấm chưa có dữ liệu** (Quy hoạch, Khu đặc biệt, Địa chính, Kích thước lô: Việt Nam không có dữ liệu mở, nước khác thì app chưa có nguồn) ghi nên dùng nguồn nào thay, nên file zip có **22 tấm**.

Mỗi tấm có 2 khung (Tròn / Vuông), 2 kiểu nền (Paper / Dark) và 2 ngôn ngữ (Việt / Anh). Mọi con số in trên tấm đều tính từ dữ liệu trong file khu đất; tấm nào cũng ghi nguồn, giấy phép và mức tin:

| Mức | Nghĩa |
|---|---|
| A | có số đo trong nguồn mở (vd chiều cao nhà ghi trong Overture / OpenStreetMap) |
| B | ước từ dữ liệu mở (vd chiều cao Google Open Buildings 2.5D cho nhà ≥ 30 m²) |
| C | ước thô (vd bề rộng đường giả định theo cấp đường, nhà nhỏ) |
| D | do công cụ suy ra: luật, mô hình hay AI (vd cao độ mặt đất lọc từ mô hình bề mặt 30 m) |
| U | người dùng nhập, chưa kiểm (khối ở chế độ Đề xuất) |

Hướng gió theo quy ước khí tượng: **hướng gió thổi tới từ**.

**.3dm:** một file, đơn vị mét, Earth anchor ở tâm khu đất. Nhà là khối LOD1 đùn lên, chia layer theo bậc chiều cao; nền, đường, cây xanh, mặt nước là mặt phẳng; chiều cao, mức tin, nguồn ghi trong User Text của từng đối tượng; khối và ranh Đề xuất nằm ở layer riêng.

## Dùng kèm AI (không bắt buộc)

Repo có một **MCP server** nhỏ (`mcp/server.ts`). MCP là chuẩn mở để trợ lý AI gọi công cụ trên máy bạn; server này cho AI dùng đúng bộ máy mà app dùng. Nó không mở cổng mạng, không gửi dữ liệu đi đâu: AI nhờ nó cắt khu đất, ra tấm, ra .3dm và nhận lại số + đường dẫn file.

| | Không có AI | Có AI |
|---|---|---|
| Cách làm | bấm trong app trên trình duyệt | nhờ bằng lời, vd *"Cho mình tấm Chiều cao và Giờ nắng 400 m quanh đường Pasteur, thử thêm khối 20 × 30 m cao 12 tầng, xuất .3dm"* |
| Tấm và .3dm | tải từ app | cùng bộ file từ cùng bộ lõi: tấm **giống từng byte** với app; .3dm cùng nội dung nhưng khác byte (mã định danh đối tượng sinh ngẫu nhiên) |
| Con số | đọc trên tấm / bảng số | AI trích số kèm nguồn + mức tin; AI không tự vẽ tấm, không bịa dữ liệu |
| Cần có | Node.js | Node.js + một app AI chạy được **MCP server trên máy** (bên dưới) |
| File nằm ở | thư mục Tải xuống của trình duyệt | `out/mcp/` trong thư mục repo |

App không cần MCP server, MCP server cũng không cần app đang chạy.

**App AI nào dùng được.** App nào khởi động được MCP server *trên máy* (stdio). Đã thử: **Claude Code** và **OpenAI Codex**. Theo tài liệu chính thức (chưa thử): Claude Desktop, Gemini CLI, Google Antigravity, VS Code (Copilot chế độ agent), Cursor. **Không dùng được:** bản web của ChatGPT, Grok và claude.ai, vì chúng chỉ nhận server trên internet công khai.

**Cấu hình ở đâu cũng giống nhau:** lệnh `node` với **đường dẫn đầy đủ** tới `mcp/server.ts` trong thư mục của bạn. Thay `C:/Users/you/site-analysis` bằng thư mục của bạn (Windows: trong File Explorer, giữ Shift + chuột phải vào thư mục → *Copy as path*, rồi đổi `\` thành `/`).

- **Claude Code** ([cài đặt](https://code.claude.com/docs/en/overview)): mở cửa sổ lệnh trong thư mục repo, gõ `claude`. File `.mcp.json` có sẵn sẽ bật server; lần đầu bấm đồng ý. Gõ `/mcp` để kiểm: `iandmsite` phải *connected*.
- **Codex** (app hoặc CLI): thêm vào `%USERPROFILE%\.codex\config.toml` (macOS / Linux: `~/.codex/config.toml`):
  ```toml
  [mcp_servers.iandmsite]
  command = "node"
  args = ["C:/Users/you/site-analysis/mcp/server.ts"]
  ```
- **Claude Desktop, Gemini CLI, Antigravity, Cursor:** cùng một đoạn JSON, đặt trong `claude_desktop_config.json` (*Settings → Developer → Edit Config*, rồi khởi động lại Claude Desktop), `~/.gemini/settings.json`, `~/.gemini/config/mcp_config.json`, hoặc `.cursor/mcp.json`:
  ```json
  { "mcpServers": { "iandmsite": { "command": "node", "args": ["C:/Users/you/site-analysis/mcp/server.ts"] } } }
  ```
- **VS Code** (`.vscode/mcp.json`): lưu ý khoá là `servers`:
  ```json
  { "servers": { "iandmsite": { "type": "stdio", "command": "node", "args": ["C:/Users/you/site-analysis/mcp/server.ts"] } } }
  ```

Các app này đổi giao diện thường xuyên: nếu bước nào khác đi, làm theo tài liệu MCP của chính app đó với lệnh và đường dẫn ở trên.

- Biến môi trường (không bắt buộc): `IANDMSITE_PACK` (thư mục gói; mặc định = gói lõi đầy đủ nếu bạn đã dựng, không thì gói mẫu) · `IANDMSITE_OUT` (thư mục ghi file, mặc định `out/mcp/`).
- Muốn hỏi về vùng bạn tự dựng, trỏ `IANDMSITE_PACK` vào **thư mục phiên bản**, tức thư mục có `manifest.json` (không phải `data/packs/vn-dn`), dùng đường dẫn đầy đủ, rồi khởi động lại server. Ví dụ, trong đoạn JSON ở trên (Claude Code: trong `.mcp.json`):
  ```json
  { "mcpServers": { "iandmsite": {
      "command": "node", "args": ["C:/Users/you/site-analysis/mcp/server.ts"],
      "env": { "IANDMSITE_PACK": "C:/Users/you/site-analysis/data/packs/vn-dn/v2026.Q4-e1082n160" } } } }
  ```
- Mẹo: gõ tên đường thì tâm khu đất nằm trên lòng đường; muốn AI đặt khối thì đưa toạ độ lô (chuột phải trên Google Maps để chép toạ độ).

| Công cụ | Đầu vào | Đầu ra |
|---|---|---|
| `coverage` | — | các gói có sẵn: ranh thật của vùng có dữ liệu (km², số phường), số nhà, mức tin, nguồn + giấy phép |
| `find_site` | `query` (tên đường / địa danh) hoặc `lat` + `lon`; `r` 200–800 bước 50 | `site_id`, số nhà theo mức tin, cảnh báo (vùng trống, khung chạm mép vùng có dữ liệu, tâm nằm trên đường); điểm ngoài ranh bị từ chối (`OUTSIDE_PACK`) |
| `list_tiles` | — | 22 tấm, trạng thái, câu hỏi từng tấm trả lời, tham số |
| `create_tile` | `tile`, `style`, `lang`, `params`, `use_proposal` | file SVG + các số chính của tấm |
| `describe_site` | `lang`, `use_proposal`, `date` | số liệu tổng quan kèm nguồn, cách tính, mức tin; gió theo mùa (hướng = **thổi tới từ**) |
| `set_proposal` | `boundary`, `masses` | kiểm khuôn; diện tích sàn, hệ số sử dụng đất, mật độ, chiều cao lớn nhất |
| `get_file` | `kind`: `3dm` · `svg_all` · `site_json` · `proposal_json` | đường dẫn file tuyệt đối |

## Dựng dữ liệu cho vùng khác

**Tự dựng khu của bạn, từng bước: [docs/tu-dung-vung.md](docs/tu-dung-vung.md).** Bấm vào chỗ chưa có dữ liệu trong app sẽ ra lệnh; một ô 0,1° (≈ 11 × 11 km) mất khoảng 10–15 phút:

```
py -3.12 pipeline/run.py --tam 108.221,16.068          # ô lưới chứa điểm (kinh độ,vĩ độ)
py -3.12 pipeline/run.py --tinh "Đà Nẵng" --o 0.1      # một ô ở trung tâm tỉnh (tên theo năm 2025)
py -3.12 pipeline/run.py --tam 108.221,16.068 --lang en   # log dựng bằng tiếng Anh (mặc định: tiếng Việt)
```

Ô là ô vuông cố định của lưới 0,1°, không lấy điểm của bạn làm tâm. Khu đất sát mép ô thì xem [hướng dẫn](docs/tu-dung-vung.md#2-dựng).

Phần còn lại của mục này dành cho người làm phát triển; **dùng app thì không cần**. Gói mẫu được cắt từ một gói do pipeline dựng. Muốn dựng gói lõi TP.HCM đầy đủ (24 phường, ≈ 134.000 nhà, 28 MB) hay chỉnh cho vùng khác thì cần **Python 3.12** và mạng internet (Overture Maps trên S3, Google Open Buildings, Open-Meteo, Copernicus DEM, Meta canopy height). Lệnh dưới đây cho Windows; macOS / Linux thay `py -3.12` bằng `python3.12`.

```
py -3.12 -m pip install -r pipeline/requirements.txt
py -3.12 pipeline/run.py core                                      # M1 tải → M2 ghép → M3 kiểm → M3b lớp → M4 đóng gói (+ cổng phát hành)
py -3.12 pipeline/sample_pack.py data/packs/vn-hcm/v2026.Q4-core   # cắt gói mẫu nhỏ từ gói đó
```

Chạy được từng bước (`pipeline/m1_fetch.py core` …); phần đã xong trong `data/work/` được bỏ qua, nên chạy dở thì chạy lại là tiếp. Vùng và phiên bản nguồn đặt trong `pipeline/config.py`. Khi đã có gói đầy đủ, app và MCP tự dùng nó thay gói mẫu. Dựng gói cho việc thương mại: đọc [điều khoản Open-Meteo](https://open-meteo.com/en/terms) trước.

Giới hạn cứng: pipeline, bộ cắt và app từ chối mọi vùng **phía đông 109,5° Đông** (vùng biển và hải đảo). Xem DISCLAIMER.

## Cho người phát triển

`npm test` kiểm khuôn dữ liệu, mọi tấm so với bản vàng đã duyệt, .3dm, bộ cắt và MCP.

![Sơ đồ hệ thống](docs/architecture.png)

| Thư mục | Nội dung |
|---|---|
| `schema/` | JSON Schema cho Gói vùng · Bối cảnh khu đất · Đề xuất, bộ kiểm có luật ngữ nghĩa, mẫu ([docs/schemas.md](docs/schemas.md)) |
| `pipeline/` | pipeline Python M1–M4, bộ cắt gói mẫu, bộ cắt khu đất (bản Python đối chiếu) |
| `app/core/` | lõi dùng chung: `renderTile(site, options) → SVG`, `export3dm(site) → .3dm`; không I/O, cùng đầu vào → SVG cùng byte, .3dm cùng nội dung |
| `app/cut/` | cắt khu đất tròn hoặc vuông từ gói (TypeScript, GEOS qua WebAssembly); `pick.ts`: mã khu, tìm tên, điểm trong ranh gói |
| `app/` | web app (Vite + MapLibre GL + PMTiles) |
| `mcp/` | MCP server |
| `tests/` | `npm test` |
| `scripts/` | công cụ dòng lệnh (`render`, `cut`, `export3dm`, `check-pack`) và các script tính số đối chiếu độc lập trong `tests/` (shapely, networkx, Ladybug, Rhino) |
| `data/packs/` | các gói vùng; chỉ gói mẫu nằm trong git |

Góp ý mã: [CONTRIBUTING.md](CONTRIBUTING.md). Ghi chú phát triển và số đo: [docs/dev-notes.md](docs/dev-notes.md).

## Giấy phép và ghi nguồn dữ liệu

- **Mã nguồn:** [MIT](LICENSE). Thư viện bên thứ ba: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
- **Dữ liệu:** không theo MIT. Mỗi lớp giữ giấy phép của nguồn; các lớp từ Overture / OpenStreetMap theo **ODbL 1.0**. Bảng đầy đủ và ý nghĩa với tấm, model, file khu đất bạn tạo ra: [DATA-LICENSE.md](DATA-LICENSE.md). 

| Nguồn | Giấy phép | Ghi nguồn |
|---|---|---|
| Overture Maps: buildings, transportation, base, divisions | ODbL 1.0 | © OpenStreetMap contributors (ODbL 1.0) · © Overture Maps Foundation |
| Overture Maps: places | CDLA Permissive 2.0 | © Overture Maps Foundation |
| Google Open Buildings 2.5D Temporal (2023) | CC BY 4.0 | Google Open Buildings 2.5D |
| High Resolution Canopy Height Maps, 1 m | CC BY 4.0 | Meta & World Resources Institute · ảnh gốc © 2016 Maxar |
| Copernicus DEM GLO-30 | Copernicus DEM licence | © DLR e.V. 2010–2014, © Airbus Defence and Space GmbH 2014–2018, cung cấp theo COPERNICUS bởi EU và ESA |
| ERA5 reanalysis qua Open-Meteo (gió 2016–2025) | CC BY 4.0 | Copernicus ERA5 via Open-Meteo.com |

Bản đồ nền của web app là OpenFreeMap (© OpenMapTiles, dữ liệu © OpenStreetMap contributors), khi hiện đã bỏ tên biển, tuyến phà, tên và ranh bang / tỉnh, đường biên có tranh chấp, đường biên trên biển, và mọi nhãn, đường biên của bên thứ ba ở vùng khơi Biển Đông; app tự ghi quần đảo Hoàng Sa và quần đảo Trường Sa của Việt Nam (`app/basemap.ts`). Khi dùng lại tấm, giữ nguyên dòng ghi nguồn in ở chân tấm.

## Liên hệ

Câu hỏi, báo lỗi: [GitHub Issues](https://github.com/iandmlab/site-analysis/issues) (tiếng Việt hoặc tiếng Anh).
