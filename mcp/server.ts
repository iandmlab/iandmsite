// I&M Site MCP server — local, stdio. Claude Code / Claude Desktop start it themselves:
//   node mcp/server.ts            (Node ≥ 22.18 runs the TypeScript directly, like the rest of the repo)
// Env: IANDMSITE_PACK = region pack folder (default data/packs/vn-hcm/v2026.Q4-core) · IANDMSITE_OUT = output folder (default out/mcp).
// No port is opened and nothing is fetched from the network: the pack is read from disk, files are written to the output folder.
// Logs go to stderr only (stdout carries the protocol).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { Session, ToolError, PARAM_DOC, R_MIN, R_MAX, R_STEP } from "./lib.ts";
import { TILES } from "../app/core/index.ts";
import pkg from "../package.json" with { type: "json" };

const S = new Session();
const server = new McpServer(
  { name: "iandmsite", version: pkg.version },
  {
    instructions:
      "I&M Site Analysis: sơ đồ phân tích khu đất từ dữ liệu mở (gói vùng chạy trên máy: Việt Nam, hoặc nơi khác đã dựng gói). Thứ tự: find_site → list_tiles → create_tile / describe_site; " +
      "concept khối: set_proposal rồi create_tile với use_proposal. Mọi tấm do bộ lõi của app vẽ — không tự vẽ, không bịa số: " +
      "chỉ nói số có trong describe_site / create_tile, kèm mức tin (A/B/C/D/U). Khối AI đặt luôn là mức U. " +
      "Tìm theo tên đường thì tâm nằm trên tim đường, không phải lô đất — hỏi toạ độ lô trước khi đặt khối. Hướng gió = hướng gió THỔI TỪ đó tới. " +
      "Site analysis diagrams from open data (Vietnam, or another area with a pack built on this machine); tiles are drawn by the app's core, never by the model.",
  },
);

type Res = { content: { type: "text"; text: string }[]; isError?: boolean };
async function run(f: () => unknown | Promise<unknown>): Promise<Res> {
  try {
    const out = await f();
    return { content: [{ type: "text", text: JSON.stringify(out, null, 1) }] };
  } catch (e: any) {
    const code = e instanceof ToolError ? e.code : "INTERNAL";
    if (!(e instanceof ToolError)) console.error("[iandmsite]", e);
    return { isError: true, content: [{ type: "text", text: JSON.stringify({ error: code, message: e.message ?? String(e), detail: e.detail }, null, 1) }] };
  }
}

const RO = { readOnlyHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const style = z.enum(["paper", "dark"]).optional().describe("paper (mặc định) | dark");
const lang = z.enum(["vi", "en"]).optional().describe("vi (mặc định) | en");
const siteId = z.string().optional().describe("id khu đất từ find_site; bỏ trống = khu đất gần nhất");
const outDir = z.string().optional().describe("thư mục ghi file, đường dẫn tuyệt đối; mặc định out/mcp trong repo");
const pt = z.tuple([z.number(), z.number()]);

server.registerTool("coverage", {
  title: "Vùng có dữ liệu",
  description: "Gói vùng đang có trên máy: tên, khung toạ độ, ranh thật của vùng có dữ liệu (coverage: km², số phường, đa giác), số nhà, mức tin, nguồn + giấy phép, các khu gợi ý (chip), giới hạn phía đông 109,5°E. Gọi khi người dùng hỏi 'có dữ liệu ở đâu'.",
  inputSchema: {}, annotations: RO,
}, () => run(() => S.coverage()));

server.registerTool("find_site", {
  title: "Tìm / cắt khu đất",
  description: `Chọn khu đất tròn bán kính R (hoặc vuông cạnh 2R, frame: square) quanh một điểm và cắt dữ liệu từ gói (như bấm Tạo trong app). Vào: query (tên đường / địa danh / chip, gõ không dấu được) hoặc lat + lon (WGS84), R ${R_MIN}–${R_MAX} m bước ${R_STEP} (mặc định 400); hoặc site_file = file Site context JSON đã có. Ra: site_id, số nhà theo mức tin, cảnh báo (0 nhà trong gói, chạm mép vùng có dữ liệu). Từ chối: ngoài gói (OUTSIDE_PACK), phía đông 109,5°E (EAST_LIMIT), không thấy tên (NOT_FOUND).`,
  inputSchema: {
    query: z.string().optional().describe("tên: 'Bến Thành', 'Nguyễn Huệ', 'Thao Dien'…"),
    lat: z.number().min(-90).max(90).optional(), lon: z.number().min(-180).max(180).optional(),
    r: z.number().int().optional().describe(`bán kính m (khung vuông: nửa cạnh), ${R_MIN}–${R_MAX} bước ${R_STEP}, mặc định 400`),
    frame: z.enum(["circle", "square"]).optional().describe("khung: circle (tròn, mặc định) | square (vuông, cạnh Bắc–Nam / Đông–Tây)"),
    site_file: z.string().optional().describe("đường dẫn tuyệt đối tới *.site-context.json (tải từ app hoặc get_file)"),
  },
  annotations: { ...RO, idempotentHint: true },
}, (a) => run(() => S.findSite(a)));

server.registerTool("list_tiles", {
  title: "Danh sách tấm",
  description: "22 tấm của thư viện: id, tên VI/EN, trạng thái (data = có dữ liệu mở · conditional · no_open_data = VN không có dữ liệu mở, nước khác thì app chưa có nguồn, tấm chỉ ghi lý do), câu hỏi tấm trả lời, tham số chỉnh được và nghĩa từng tham số.",
  inputSchema: {}, annotations: RO,
}, () => run(() => S.listTiles()));

server.registerTool("create_tile", {
  title: "Tạo tấm",
  description: "Vẽ một tấm bằng bộ lõi của app (giống byte tấm app cùng khu đất + tham số) và ghi file SVG. Ra: đường dẫn file, 3 số trả lời của tấm (như panel app). Sửa tấm = gọi lại với params khác (ẩn/hiện nền, nhãn, ngưỡng, mùa gió, ngày/giờ nắng). use_proposal = vẽ kèm Proposal đã đặt.",
  inputSchema: {
    site_id: siteId,
    tile: z.enum(Object.keys(TILES) as [string, ...string[]]).describe("id tấm (xem list_tiles)"),
    style, lang,
    params: z.object({
      threshold_m: z.number().positive().optional().describe(PARAM_DOC.threshold_m),
      season: z.enum(["year", "dry", "wet"]).optional(),
      date: z.enum(["03-21", "06-21", "09-23", "12-21"]).optional(),
      hour: z.number().int().min(7).max(17).optional(),
      compare: z.boolean().optional(), base: z.boolean().optional(), context: z.boolean().optional(), hatch_c: z.boolean().optional(),
      labels: z.enum(["value", "numbered"]).optional(), units: z.enum(["m", "floors"]).optional(),
    }).strict().optional().describe("tham số tấm (list_tiles → params)"),
    use_proposal: z.boolean().optional().describe("vẽ kèm Proposal của khu đất (set_proposal)"),
    out_dir: outDir,
    inline: z.boolean().optional().describe("trả kèm nội dung SVG nếu ≤ 200 KB (mặc định không — tấm thường 100–650 KB)"),
  },
  annotations: WRITE,
}, (a) => run(() => S.createTile(a as any)));

server.registerTool("describe_site", {
  title: "Mô tả khu đất bằng số",
  description: "Số liệu khu đất để trả lời người dùng mà không bịa: 6 số của tấm Tổng quan (giống số in trên tấm) kèm nguồn, cách tính và mức tin A/B/C/D/U; số nhà theo mức tin / bậc cao; gió theo mùa; nguồn + giấy phép; các tấm VN không có dữ liệu mở. use_proposal = số của concept (ranh, tổng sàn, FAR, mật độ, cao nhất, giờ nắng quanh ranh; mức U).",
  inputSchema: { site_id: siteId, lang, use_proposal: z.boolean().optional(), date: z.enum(["03-21", "06-21", "09-23", "12-21"]).optional().describe("ngày tính giờ nắng (Proposal), mặc định 12-21") },
  annotations: RO,
}, (a) => run(() => S.describeSite(a)));

const mass = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/).optional().describe("m1, m2… (tự đặt nếu bỏ trống)"),
  shape: z.enum(["box", "polygon"]).optional().describe("box (mặc định) | polygon (cần footprint)"),
  position: pt.describe("[x, y] mét so với tâm khu đất; x về đông, y về bắc; box: tâm hộp"),
  rotation_deg: z.number().optional().describe("xoay ngược kim đồng hồ quanh position"),
  length_m: z.number().positive().optional().describe("box: dài theo x"), width_m: z.number().positive().optional().describe("box: rộng theo y"),
  footprint: z.array(pt).optional().describe("polygon: các đỉnh [x, y] so với position"),
  floors: z.number().int().min(1).max(200).optional(), height_m: z.number().positive().optional().describe("thay cho floors"),
  base_m: z.number().min(0).optional(), label: z.string().max(60).optional(),
});
server.registerTool("set_proposal", {
  title: "Đặt ranh + khối concept",
  description: "Đặt Proposal (ranh + khối hộp / đa giác đùn) lên khu đất, kiểm theo schema Proposal, thay Proposal cũ. Toạ độ mét quanh tâm khu đất (x đông, y bắc). Mọi khối mang mức tin U; author 'ai' khi AI tự đề xuất vị trí / kích thước, 'user' khi người dùng nói rõ số. Hoặc nạp proposal_file (JSON tải từ app). Ra: tổng sàn (mỗi tầng tính một lần chỗ chồng), FAR, mật độ, cao nhất, số nhà hiện trạng bị ẩn trong ranh.",
  inputSchema: {
    site_id: siteId,
    author: z.enum(["ai", "user"]).optional().describe("ai (mặc định) | user"),
    name: z.string().max(120).optional(),
    boundary: z.array(pt).nullable().optional().describe("ranh: các đỉnh [x, y]; null = chưa có ranh"),
    masses: z.array(mass).max(200).optional(),
    hide_existing_inside: z.boolean().optional().describe("ẩn nhà hiện trạng trong ranh (mặc định bật)"),
    floor_height_m: z.number().min(2).max(10).optional().describe("m / tầng, mặc định 3,3 như app"),
    state: z.enum(["sketch", "locked"]).optional().describe("locked (mặc định) = Chốt khối, tấm tính lại"),
    proposal_file: z.string().optional().describe("đường dẫn tuyệt đối *.proposal.json"),
    clear: z.boolean().optional().describe("xoá Proposal của khu đất"),
  },
  annotations: WRITE,
}, (a) => run(() => S.setProposal(a as any)));

server.registerTool("get_file", {
  title: "Lấy file",
  description: "Ghi file của khu đất ra thư mục: 3dm (khối LOD1 + mặt đất / đường / cây / nước cho Rhino; kèm layer Proposal nếu use_proposal) · svg_all (22 tấm) · site_json (Site context, như nút JSON của app) · proposal_json. Ra: đường dẫn tuyệt đối từng file.",
  inputSchema: { site_id: siteId, kind: z.enum(["3dm", "svg_all", "site_json", "proposal_json"]), style, lang, use_proposal: z.boolean().optional(), out_dir: outDir },
  annotations: WRITE,
}, (a) => run(() => S.getFile(a)));

await server.connect(new StdioServerTransport());
console.error(`[iandmsite] MCP stdio ready · pack ${S.packDir} · out ${S.outDir}`);
