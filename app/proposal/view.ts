// Proposal mode (flow and screen): Phác (sketch, no calculation) → Chốt (4 reaction tiles + sun / shadows at
// one clock time) → So sánh (only what differs). One glass toolbar for every edit; the plan (2D, editor.ts) and the 3D
// view (scene3d.ts, three.js) show the same document — one full-bleed, the other in the corner, ⇄ swaps them.
// The glass card on the right holds the steps, the selected mass, the numbers and the results. Words: app/ui/chu.ts (Proposal).
import proj4 from "proj4";
import { renderTile, applyProposal, proposalStats, sunAt, shadowDiff, sunAround, TILE_INFO, type TileId, type Params } from "../core/index.ts";
import { T as TXT } from "../core/i18n.ts";
import { tileNumbers, question } from "../sheet-info.ts";
import { isFilled } from "../core/parts.ts";
import { pw, pf } from "../ui/chu.ts";
import { Editor, newProposal, type Tool } from "./editor.ts";
import type { Scene3D } from "./scene3d.ts";
import "./proposal.css";

type Pt = [number, number];
type Style = "paper" | "dark";
type Lang = "vi" | "en";
export const PRO_TILES: TileId[] = ["overview", "height", "sun", "density"];
const DATES: [string, string][] = [["03-21", "21/3"], ["06-21", "21/6"], ["09-23", "23/9"], ["12-21", "21/12"]];
const esc = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
// toolbar: tool, icon, label key, tooltip key, shortcut
// icons: the boundary is a dashed outline (a line on the ground), the two mass tools are solid (volumes)
const SV = (d: string) => `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">${d}</svg>`;
const IC_RANH = SV('<path d="M8 2.2l5.4 3.9-2 6.4H4.6l-2-6.4z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2.2 1.7"/>');
const IC_BOX = SV('<rect x="2.5" y="4" width="11" height="8" rx="1" fill="currentColor"/>');
const IC_POLY = SV('<path d="M8 2l5.2 3v6L8 14l-5.2-3V5z" fill="currentColor"/>');
const TOOLS: [Tool, string, string, string][] = [["sel", "↖", "t_sel", "V"], ["ranh", IC_RANH, "t_ranh", "R"], ["box", IC_BOX, "t_box", "B"], ["poly", IC_POLY, "t_poly", "P"], ["h", "↕", "t_h", "H"], ["del", "✕", "t_del", "X"]];
/** a divider after these tools: Select | Boundary | Box · Polygon · Height | Delete */
const SEP_AFTER = new Set<Tool>(["sel", "ranh", "h"]);
const TIP: Record<Tool, string> = { sel: "tip_sel", ranh: "tip_ranh", box: "tip_box", poly: "tip_poly", h: "tip_h", del: "tip_del" };
const HINT: Partial<Record<Tool, string>> = { ranh: "h_ranh", poly: "h_poly", box: "h_box", h: "h_h", del: "h_del" };

export type ProHost = {
  site: any; style: () => Style; lang: () => Lang;
  save: (data: BlobPart, type: string, file: string) => void;
  say: (msg: string, err?: boolean) => void;
  big: (svg: string, side: string) => void;
  make3dm: (p: any) => Promise<Uint8Array>;
  link: (p: any) => Promise<string>;
};

export class ProposalView {
  ed: Editor; s3: Scene3D | null = null; p: any;
  step: "phac" | "chot" = "phac"; cmp = false; date = "12-21"; hour = 15; cur: TileId = "overview";
  /** which view is full-bleed: the 3D model (default, as the approved layout 2c) or the plan */
  big: "3d" | "2d" = "3d";
  /** results of the last Chốt (cleared on any edit) */
  res: null | { key: string; ms: Record<string, number>; total: number; sa: { before: number; after: number } | null; stats: any; applied: any } = null;
  numsMs = 0;
  private svgs = new Map<string, string>(); private thumbs = new Map<string, string>();
  private diffT = 0; diff: null | { added_m2: number; lost_m2: number; ms: number } = null;
  private hist: string[] = []; private histT = 0;
  constructor(private root: HTMLElement, public h: ProHost, p?: any) {
    this.p = p ?? newProposal(h.site, this.w("name"));
    root.innerHTML = `
      <div class="pe-v" id="pe-3"><span class="pe-vt" data-k="v3d"></span></div>
      <div class="pe-v" id="pe-2"><div class="pe-canvas" id="pe-canvas"></div><span class="pe-vt" data-k="plan"></span></div>
      <button class="glass pe-swap" id="pe-swap">⇄</button>
      <div class="glass pe-tb" id="pe-tools" role="toolbar"></div>
      <div class="pe-hint" id="pe-hint" hidden></div>
      <div class="glass pe-sun" id="pe-sun" hidden></div>
      <div class="glass pe-card" id="pe-col"></div>
      <input type="file" id="pe-file" accept=".geojson,.json,application/geo+json,application/json" hidden>
      <input type="file" id="pe-json" accept=".json,application/json" hidden>`;
    this.ed = new Editor(this.$("pe-canvas"), h.site, this.p, {
      style: h.style(), onChange: (w) => this.onEd(w),
      words: () => ({ fl: this.en ? "F" : "T", mass: this.w("mass"), floors: this.en ? "floors" : "tầng", roof: this.en ? "roof" : "mái", existing: this.en ? "Existing building" : "Nhà hiện trạng", en: this.en }),
      pad: () => this.pad2d(),
      tight: () => this.big === "3d",
    });
    this.$<HTMLInputElement>("pe-file").addEventListener("change", (e) => this.loadGeoJSON((e.target as HTMLInputElement).files?.[0]));
    this.$<HTMLInputElement>("pe-json").addEventListener("change", (e) => this.loadJSON((e.target as HTMLInputElement).files?.[0]));
    this.$("pe-swap").addEventListener("click", () => this.swap());
    this.layout();
    this.drawAll();
    this.snap();
    // three.js only loads when the Proposal mode opens (its own chunk)
    import("./scene3d.ts").then(({ Scene3D }) => {
      if (!this.root.isConnected) return;
      this.s3 = new Scene3D(this.$("pe-3"), h.site, this.ed, h.style() === "dark", () => (this.big === "3d" ? this.zonePad() : [0, 28, 0, 0]));
      this.s3.update();
      if (this.step === "chot") this.applySun();
    }).catch((e) => { console.error(e); this.h.say(String(e?.message ?? e), true); });
  }
  private $<E extends HTMLElement = HTMLElement>(id: string) { return this.root.querySelector(`#${id}`) as E; }
  private get en() { return this.h.lang() === "en"; }
  private w(k: string) { return pw(k, this.en); }
  private f(k: string, v: Record<string, string | number> = {}) { return pf(k, this.en, v); }
  private n0 = (x: number) => Math.round(x).toLocaleString(this.en ? "en-US" : "vi-VN");
  private n1 = (x: number, d = 1) => x.toLocaleString(this.en ? "en-US" : "vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d });
  dispose() { this.s3?.dispose(); this.s3 = null; clearTimeout(this.diffT); }

  // ---------- views: one full-bleed, one in the corner ----------
  /** Free area of the full-bleed plan: sidebar on the left, card on the right, toolbar on top. */
  private pad2d(): [number, number, number, number] {
    return this.big === "3d" ? [8, 36, 8, 8] : this.zonePad();
  }
  private zonePad(): [number, number, number, number] {
    const cs = getComputedStyle(document.documentElement), m = parseFloat(cs.getPropertyValue("--m")) || 24, sb = parseFloat(cs.getPropertyValue("--sbw")) || 272;
    return [2 * m + sb, m + 56, m + 320 + m, m + (this.step === "chot" ? 64 : 0)];
  }
  private layout() {
    this.$("pe-3").className = `pe-v ${this.big === "3d" ? "big" : "pip"}`;
    this.$("pe-2").className = `pe-v ${this.big === "2d" ? "big" : "pip"}`;
    this.root.dataset.big = this.big;
  }
  swap() { this.big = this.big === "3d" ? "2d" : "3d"; this.layout(); requestAnimationFrame(() => { this.ed.fit(); this.s3?.relayout(); this.s3?.fit(); }); }

  // ---------- editor events ----------
  private onEd(w: "geom" | "sel" | "tool" | "view" | "draft") {
    if (w === "geom") {
      if (this.step !== "phac") return;
      if (this.res) this.res = null; // any edit drops the old results (spec: back to Phác, hide results)
      this.updateNums(); this.s3?.update(); this.snapSoon();
      return;
    }
    if (w === "draft" || w === "sel") this.s3?.update();
    if (w === "tool") this.drawTools();
    if (w === "sel" || w === "tool") this.drawCol();
  }
  drawAll() { this.drawTools(); this.drawSun(); this.drawCol(); this.paintWords(); }
  setStyle() { this.ed.setStyle(this.h.style()); this.s3?.setDark(this.h.style() === "dark"); if (this.step === "chot") this.drawCol(); }
  setLang() { this.drawAll(); this.ed.req(); }
  private paintWords() {
    this.root.querySelectorAll<HTMLElement>(".pe-vt").forEach((e) => (e.textContent = this.w(e.dataset.k!)));
    const sw = this.$("pe-swap"); sw.title = ""; sw.dataset.tip = `${this.w("tip_swap")} · 2 / 3`; sw.setAttribute("aria-label", this.w("tip_swap"));
  }

  // ---------- toolbar (one set for both views) ----------
  private drawTools() {
    const tl = this.$("pe-tools"), on = this.step === "phac" ? this.ed.tool : "";
    const b = (a: string, ic: string, tip: string, label = "", cls = "") => `<button class="${cls}" ${a} data-tip="${esc(tip)}" aria-label="${esc(tip)}"><b>${ic}</b>${label ? `<span>${esc(label)}</span>` : ""}</button>`;
    tl.innerHTML = TOOLS.map(([t, ic, k, key]) => b(`data-t="${t}"`, ic, `${this.w(TIP[t])} · ${key}`, this.w(k), t === on ? "on" : "") + (SEP_AFTER.has(t) ? "<i></i>" : "")).join("")
      + `<i></i>` + b('data-a="undo"', "↶", `${this.w("tip_undo")} · Ctrl Z`) + b('data-a="geojson"', "⇪", this.w("tip_geo"))
      + `<i></i>` + b('data-a="fit"', "⤢", `${this.w("tip_fit")} · F`) + b('data-a="home"', "⌂", `${this.w("tip_home")} · 0`);
    tl.querySelectorAll<HTMLButtonElement>("button").forEach((x) => x.addEventListener("click", () => {
      if (x.dataset.t) return this.useTool(x.dataset.t as Tool);
      this.act(x.dataset.a!);
    }));
    const hint = this.$("pe-hint"), hk = this.step === "phac" ? HINT[this.ed.tool] : undefined;
    hint.hidden = !hk; hint.textContent = hk ? this.w(hk) : "";
  }
  /** Picking a tool while locked = editing: back to Phác first (results hidden). */
  useTool(t: Tool) { if (this.step !== "phac") this.back(); this.ed.setTool(t); }

  // ---------- sun bar (locked only) ----------
  private drawSun() {
    const el = this.$("pe-sun");
    el.hidden = this.step !== "chot";
    if (el.hidden) return;
    el.innerHTML = `<span class="seg4" id="pe-date" role="group" aria-label="${this.w("date")}">${DATES.map(([k, l]) => `<button data-d="${k}" class="${k === this.date ? "on" : ""}">${l}</button>`).join("")}</span>
      <input type="range" id="pe-hour" min="7" max="17" step="1" value="${this.hour}" aria-label="${this.w("hour")}"><b class="mono" id="pe-hv">${String(this.hour).padStart(2, "0")}:00</b>`;
    el.querySelectorAll<HTMLButtonElement>("[data-d]").forEach((b) => b.addEventListener("click", () => this.setDate(b.dataset.d!)));
    const hr = el.querySelector<HTMLInputElement>("#pe-hour")!;
    hr.addEventListener("input", () => { this.hour = Number(hr.value); this.$("pe-hv").textContent = `${String(this.hour).padStart(2, "0")}:00`; this.applySun(); });
    hr.addEventListener("change", () => this.diffSoon());
  }

  // ---------- card ----------
  private steps() {
    const n = this.step === "phac" ? 1 : this.cmp ? 3 : 2;
    return `<div class="pe-steps" role="tablist">${["s_phac", "s_chot", "s_so"].map((k, i) => `<button class="pe-stp ${i + 1 === n ? "on" : ""}" data-s="${i + 1}" ${i > 0 && this.step === "phac" && !this.canLock() ? "disabled" : ""}><i>${i + 1 < n ? "✓" : i + 1}</i>${this.w(k)}</button>`).join("")}</div>`;
  }
  private drawCol() {
    const col = this.$("pe-col");
    col.innerHTML = this.steps() + (this.step === "phac" ? this.colPhac() : this.cmp ? this.colSo() : this.colChot());
    this.wireCol(col);
  }
  private massRow(m: any) {
    const fh = this.p.floor_height_m, h = m.height_m ?? m.floors * fh, on = m.id === this.ed.sel;
    const dims = m.shape === "box" ? this.f("dims_box", { l: this.n1(m.length_m), w: this.n1(m.width_m) }) : this.f("dims_poly", { n: m.footprint.coordinates[0].length - 1 });
    return `<button class="mrow ${on ? "on" : ""}" data-sel="${m.id}" title="${esc(dims)}"><span class="sw2" style="opacity:${on ? 1 : 0.55}"></span><span class="nm">${esc(m.label ?? m.id)}</span><span class="mono mut">${this.n1(h)} m</span></button>`;
  }
  private colPhac() {
    const p = this.p, m = this.ed.mass, fh = p.floor_height_m;
    let prm = "";
    if (m) {
      const isBox = m.shape === "box", h = m.height_m ?? m.floors * fh, byFl = m.floors != null;
      prm = `<div class="prm">
        <label class="w2"><small>${this.w("f_label")}</small><input data-f="label" value="${esc(m.label ?? "")}" maxlength="60"></label>
        <div class="w2"><small>${this.w("f_shape")}</small><span class="sg"><button data-shape="box" class="${isBox ? "on" : ""}">${this.w("box")}</button><button data-shape="polygon" class="${isBox ? "" : "on"}">${this.w("poly")}</button></span></div>
        ${isBox ? `<label><small>${this.w("f_len")}</small><input data-f="length_m" type="number" min="2" max="1000" step="0.5" value="${m.length_m}"></label><label><small>${this.w("f_wid")}</small><input data-f="width_m" type="number" min="2" max="1000" step="0.5" value="${m.width_m}"></label>`
          : `<div class="w2"><small>${this.w("f_vtx")}</small><b class="mono">${m.footprint.coordinates[0].length - 1}</b></div>`}
        <label><small>${this.w("f_rot")}</small><input data-f="rotation_deg" type="number" min="-180" max="180" step="1" value="${Math.round(m.rotation_deg * 10) / 10}"></label>
        <label><small><span class="sg sm"><button data-hu="fl" class="${byFl ? "on" : ""}">${this.w("u_fl")}</button><button data-hu="m" class="${byFl ? "" : "on"}">${this.w("u_m")}</button></span></small><input data-f="${byFl ? "floors" : "height_m"}" type="number" min="1" max="${byFl ? 200 : 700}" step="${byFl ? 1 : 0.1}" value="${byFl ? m.floors : h}"></label>
        <div class="w2 mut" data-o="hconv">${byFl ? this.f("conv_fl", { h: this.n1(h), f: this.n1(fh) }) : this.f("conv_m", { n: Math.max(1, Math.round(h / fh)), f: this.n1(fh) })}</div>
        <div class="w2 mut"><span data-o="area">—</span> · <button class="lnk2" data-a="del-m">${this.w("del_m")}</button></div></div>`;
    } else if (this.ed.sel === "@ranh" && p.boundary) {
      prm = `<p class="note">${this.f("ranh_info", { n: p.boundary.coordinates[0].length - 1 })} <button class="lnk2" data-a="del-r">${this.w("del_r")}</button></p>`;
    }
    const title = m ? esc(m.label ?? m.id) : this.w("sketch");
    return `<div class="lab">${this.w("option")} · ${esc(p.name ?? "")}</div><h2>${title}</h2>${m ? "" : `<p class="q">${this.w("sketch_q")}</p>`}
      <div class="ml">${p.masses.map((x: any) => this.massRow(x)).join("") || `<p class="note">${this.w("none")} ${p.boundary ? this.w("none_m") : this.w("none_ranh")}</p>`}
        ${p.boundary ? `<button class="mrow ${this.ed.sel === "@ranh" ? "on" : ""}" data-sel="@ranh"><span class="sw2 rb"></span><span class="nm">${this.w("ranh")}</span><span class="mono mut" data-o="ra">—</span></button>` : ""}</div>${prm}
      <label class="op"><span>${this.w("hide")} · <b data-o="nh"></b></span><input type="checkbox" class="tg" data-a="hide" ${p.hide_existing_inside ? "checked" : ""}></label>
      <div class="met" data-o="kv"></div><p class="note" data-o="note"></p>
      <div class="pe-lock"><button class="go" data-a="lock" ${this.canLock() ? "" : "disabled"}>${this.w("lock")}</button>
      <p class="note" data-o="why"></p></div>
      <div class="act3"><button data-a="save-json">${this.w("save")}</button><button data-a="load-json">${this.w("load")}</button><button data-a="link">${this.w("link")}</button></div>`;
  }
  private hiddenCount() { return this.p.boundary && this.p.hide_existing_inside ? applyProposal(this.h.site, { ...this.p, masses: [] }).proposal.hidden.length : 0; }
  private canLock() { return !!this.p.boundary && this.p.masses.length > 0; }
  /** Live numbers while sketching (geometry only). */
  private updateNums() {
    const col = this.$("pe-col");
    if (this.step !== "phac") return;
    const t0 = performance.now(), q = (k: string) => col.querySelector<HTMLElement>(`[data-o="${k}"]`);
    const st = proposalStats(this.p), cov = st.coverage != null ? `${this.n1(st.coverage * 100)} %` : "—";
    const kv = q("kv");
    if (kv) kv.innerHTML = `<div><b>${cov}</b><small>${this.w("k_cov")}</small></div><div><b>${st.far != null ? this.n1(st.far, 2) : "—"}</b><small>${this.w("k_far")}</small></div>
      <div><b>${this.n1(st.max_h)} m</b><small>${this.w("k_max")}</small></div><div><b>${this.n0(st.gfa_m2)}</b><small>${this.w("k_gfa")}</small></div>`;
    const note = q("note");
    if (note) note.textContent = Math.round(st.gfa_sum_m2) !== Math.round(st.gfa_m2) ? this.f("sum_note", { s: this.n0(st.gfa_sum_m2) }) : "";
    const nh = q("nh"); if (nh) nh.textContent = this.f("hid_n", { n: this.hiddenCount() });
    const ra = q("ra"); if (ra) ra.textContent = st.boundary_m2 != null ? `${this.n0(st.boundary_m2)} m²` : "—";
    const m = this.ed.mass;
    if (m) {
      const info = st.masses.find((x) => x.id === m.id), ar = q("area");
      if (ar && info) ar.textContent = `${this.n0(info.area_m2)} m²`;
      col.querySelectorAll<HTMLInputElement>("input[data-f]").forEach((i) => { if (document.activeElement !== i && i.dataset.f !== "label") i.value = String(i.dataset.f === "rotation_deg" ? Math.round(m.rotation_deg * 10) / 10 : m[i.dataset.f!]); });
      const fh = this.p.floor_height_m, h = m.height_m ?? m.floors * fh, hc = q("hconv");
      if (hc) hc.textContent = m.floors != null ? this.f("conv_fl", { h: this.n1(h), f: this.n1(fh) }) : this.f("conv_m", { n: Math.max(1, Math.round(h / fh)), f: this.n1(fh) });
    }
    col.querySelectorAll<HTMLElement>(".ml [data-sel]").forEach((r) => { const x = this.p.masses.find((z: any) => z.id === r.dataset.sel); if (x) { r.outerHTML = this.massRow(x); } });
    col.querySelectorAll<HTMLElement>(".ml [data-sel]").forEach((r) => (r.onclick = () => this.ed.select(r.dataset.sel!)));
    const lock = col.querySelector<HTMLButtonElement>('[data-a="lock"]');
    if (lock) lock.disabled = !this.canLock();
    const why = q("why");
    if (why) why.textContent = this.canLock() ? "" : !this.p.boundary ? this.w("why_ranh") : this.w("why_m");
    this.numsMs = performance.now() - t0;
  }
  private wireCol(col: HTMLElement) {
    col.querySelectorAll<HTMLButtonElement>(".pe-stp").forEach((b) => b.addEventListener("click", () => {
      const s = Number(b.dataset.s);
      if (s === 1) return this.back();
      if (this.step === "phac") return void (this.canLock() && this.lock().then(() => s === 3 && this.step === "chot" && this.setCmp(true)));
      this.setCmp(s === 3);
    }));
    col.querySelectorAll<HTMLElement>("[data-sel]").forEach((r) => (r.onclick = () => this.ed.select(r.dataset.sel!)));
    col.querySelectorAll<HTMLButtonElement>("button[data-a], input[data-a]").forEach((b) => {
      const a = b.dataset.a!;
      if (a === "hide") return b.addEventListener("change", () => { this.p.hide_existing_inside = (b as HTMLInputElement).checked; this.ed.changed(); });
      b.addEventListener("click", () => this.act(a));
    });
    col.querySelectorAll<HTMLButtonElement>("[data-shape]").forEach((b) => b.addEventListener("click", () => { const m = this.ed.mass; if (m) { this.ed.convert(m, b.dataset.shape as any); this.drawCol(); } }));
    col.querySelectorAll<HTMLButtonElement>("[data-hu]").forEach((b) => b.addEventListener("click", (e) => {
      e.preventDefault();
      const m = this.ed.mass, fh = this.p.floor_height_m;
      if (!m) return;
      if (b.dataset.hu === "m" && m.floors != null) { m.height_m = Math.round(m.floors * fh * 10) / 10; delete m.floors; }
      if (b.dataset.hu === "fl" && m.height_m != null) { m.floors = Math.max(1, Math.round(m.height_m / fh)); delete m.height_m; }
      this.ed.changed(); this.drawCol();
    }));
    col.querySelectorAll<HTMLInputElement>("input[data-f]").forEach((i) => i.addEventListener("input", () => {
      const m = this.ed.mass, f = i.dataset.f!;
      if (!m) return;
      if (f === "label") { m.label = i.value.slice(0, 60); this.ed.changed(); return; }
      const v = Number(i.value);
      if (!Number.isFinite(v) || i.value === "") return;
      const lim: Record<string, [number, number]> = { length_m: [0.5, 1000], width_m: [0.5, 1000], rotation_deg: [-360, 360], floors: [1, 200], height_m: [0.5, 700] };
      const [lo, hi] = lim[f];
      m[f] = f === "floors" ? Math.round(Math.min(hi, Math.max(lo, v))) : Math.min(hi, Math.max(lo, v));
      this.ed.changed();
    }));
    if (this.step === "phac") this.updateNums();
    col.querySelectorAll<HTMLElement>("[data-tile]").forEach((t) => t.addEventListener("click", () => { this.cur = t.dataset.tile as TileId; this.drawCol(); }));
  }
  private async act(a: string) {
    const p = this.p;
    if (a === "del-m") this.ed.remove();
    if (a === "del-r") this.ed.remove("@ranh");
    if (a === "lock") await this.lock();
    if (a === "edit") this.back();
    if (a === "cmp") this.setCmp(true);
    if (a === "back4") this.setCmp(false);
    if (a === "undo") this.undo();
    if (a === "geojson") this.$<HTMLInputElement>("pe-file").click();
    if (a === "fit") { if (this.big === "3d") this.s3?.fit(); else this.ed.fit(); }
    if (a === "home") { this.s3?.home(); this.ed.fit(); }
    if (a === "save-json") this.h.save(JSON.stringify(this.doc(), null, 1), "application/json", `${this.h.site.id}__${p.id}.proposal.json`);
    if (a === "load-json") this.$<HTMLInputElement>("pe-json").click();
    if (a === "link") {
      try { const u = await this.h.link(this.doc()); await navigator.clipboard.writeText(u); this.h.say(this.f("link_ok", { n: u.length })); history.replaceState(null, "", u); }
      catch (e: any) { this.h.say(this.f("link_err", { e: e.message ?? e }), true); }
    }
    if (a === "svg") this.h.save(this.svgOf(this.cur), "image/svg+xml", `${this.h.site.id}__${p.id}__${this.cur}__${this.h.style()}__${this.h.lang()}.svg`);
    if (a === "shadow-svg") this.h.save(this.svgOf("shadow"), "image/svg+xml", `${this.h.site.id}__${p.id}__shadow-${this.date}-${this.hour}h${this.cmp ? "-so-sanh" : ""}__${this.h.style()}__${this.h.lang()}.svg`);
    if (a === "big") this.h.big(this.svgOf(this.cur), `<div class="lbi"><div class="no">${this.w("big_no")}</div><h2>${esc(this.title(this.cur))}</h2><p class="q">${esc(question(this.cur, this.h.lang()) ?? "")}</p></div>`);
    if (a === "3dm") {
      try { const b = await this.h.make3dm(this.doc()); this.h.save(b, "application/octet-stream", `${this.h.site.id}__${p.id}.3dm`); }
      catch (e: any) { console.error(e); this.h.say(this.f("err_3dm", { e: e.message ?? e }), true); }
    }
  }
  /** The Proposal as saved / sent to the core (state follows the step). */
  doc() { return { ...JSON.parse(JSON.stringify(this.p)), state: this.step === "chot" ? "locked" : "sketch" }; }
  private title(id: TileId) {
    const t = TXT[this.h.lang()] as any, s: string = t[`${id}.title_p`] ?? t[`${id}.title`] ?? id;
    return s.replace("{d}", DATES.find((d) => d[0] === this.date)![1]).replace("{t}", `${String(this.hour).padStart(2, "0")}:00`);
  }

  // ---------- undo: snapshots of boundary + masses after each edit settles ----------
  private state() { return JSON.stringify({ b: this.p.boundary, m: this.p.masses, h: this.p.hide_existing_inside }); }
  private snap() { const s = this.state(); if (this.hist[this.hist.length - 1] !== s) this.hist.push(s); if (this.hist.length > 60) this.hist.shift(); }
  private snapSoon() { clearTimeout(this.histT); this.histT = window.setTimeout(() => this.snap(), 350); }
  undo() {
    clearTimeout(this.histT); this.snap();
    if (this.hist.length < 2) return;
    this.hist.pop();
    const o = JSON.parse(this.hist[this.hist.length - 1]);
    if (this.step !== "phac") this.back();
    this.p.boundary = o.b; this.p.masses = o.m; this.p.hide_existing_inside = o.h;
    if (this.ed.sel && this.ed.sel !== "@ranh" && !this.ed.mass) this.ed.sel = null;
    this.ed.changed(); this.drawCol(); clearTimeout(this.histT);
  }

  // ---------- load ----------
  private async loadJSON(f?: File) {
    if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (d.kind !== "proposal") throw new Error(this.f("not_p"));
      const a = d.anchor?.center, b = this.h.site.anchor.center;
      if (a && (Math.abs(a.lat - b.lat) > 1e-4 || Math.abs(a.lon - b.lon) > 1e-4)) this.h.say(this.f("other_site", { a: `${a.lat}, ${a.lon}` }), true);
      this.load(d);
      this.h.say(this.f("loaded", { n: d.masses?.length ?? 0, r: d.boundary ? this.f("loaded_r") : "" }));
    } catch (e: any) { this.h.say(this.f("err_load", { e: e.message ?? e }), true); }
    finally { this.$<HTMLInputElement>("pe-json").value = ""; }
  }
  load(d: any) {
    this.p = { ...newProposal(this.h.site, this.w("name")), ...d, anchor: this.h.site.anchor, site_context: this.h.site.id, state: "sketch" };
    this.ed.p = this.p; this.res = null; this.step = "phac"; this.cmp = false;
    this.ed.setView("phac"); this.ed.select(null); this.ed.fit(); this.s3?.setSun(null); this.s3?.update(); this.s3?.home();
    this.hist = []; this.snap(); this.drawAll();
    if (d.state === "locked" && this.canLock()) void this.lock();
  }
  private async loadGeoJSON(f?: File) {
    if (!f) return;
    try {
      const g = JSON.parse(await f.text());
      const geoms: any[] = g.type === "FeatureCollection" ? g.features.map((x: any) => x.geometry) : g.type === "Feature" ? [g.geometry] : [g];
      const poly = geoms.find((x) => x?.type === "Polygon" || x?.type === "MultiPolygon");
      if (!poly) throw new Error(this.f("no_poly"));
      let ring: Pt[] = poly.type === "Polygon" ? poly.coordinates[0] : poly.coordinates[0][0];
      const { epsg, origin } = this.h.site.anchor.crs;
      const wgs = ring.every(([x, y]) => Math.abs(x) <= 180 && Math.abs(y) <= 90);
      if (wgs) {
        const zone = epsg - 32600;
        const tf = proj4("EPSG:4326", `+proj=utm +zone=${zone} +datum=WGS84 +units=m +no_defs`);
        ring = ring.map((q) => { const [x, y] = tf.forward([q[0], q[1]]); return [x - origin[0], y - origin[1]] as Pt; });
      } else if (Math.abs(ring[0][0]) > 1e4) ring = ring.map((q) => [q[0] - origin[0], q[1] - origin[1]] as Pt); // projected in the site's UTM zone
      const R = this.h.site.frame.radius_m;
      if (!ring.some(([x, y]) => Math.hypot(x, y) < R * 1.5)) throw new Error(this.f("out_site"));
      const pts = ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring;
      if (this.step !== "phac") this.back();
      this.ed.setBoundary(pts); this.ed.fit(); this.s3?.fit();
      this.h.say(this.f("geo_ok", { n: pts.length, f: f.name, w: wgs ? " (WGS84 → UTM)" : "" }));
    } catch (e: any) { this.h.say(this.f("err_geo", { e: e.message ?? e }), true); }
    finally { this.$<HTMLInputElement>("pe-file").value = ""; }
  }

  /** Keys: tool shortcuts (V R B P H X), F fit, 0 default view, 2 / 3 big view, Ctrl Z undo; while sketching Delete removes
   *  the selection, Esc cancels a draft / clears the selection, Enter closes a draft. */
  onKey(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey) { if (e.key.toLowerCase() === "z") { e.preventDefault(); this.undo(); } return; }
    const k = e.key.toLowerCase(), t = TOOLS.find((x) => x[3].toLowerCase() === k);
    if (t) return this.useTool(t[0]);
    if (k === "f") return void this.act("fit");
    if (k === "0") return void this.act("home");
    if ((k === "2" && this.big === "3d") || (k === "3" && this.big === "2d")) return this.swap();
    if (this.step !== "phac") return;
    if (e.key === "Escape") { if (!this.ed.cancelDraft()) this.ed.select(null); }
    else if (e.key === "Enter") this.ed.finishDraft();
    else if (e.key === "Backspace" && this.ed.undoPoint()) e.preventDefault();
    else if ((e.key === "Delete" || e.key === "Backspace") && this.ed.sel) { e.preventDefault(); this.ed.remove(); }
  }

  // ---------- Chốt khối ----------
  private key(id: TileId) {
    const prm = this.params(id);
    return `${id}|${this.h.style()}|${this.h.lang()}|${JSON.stringify(prm)}|${JSON.stringify(this.p.masses)}|${JSON.stringify(this.p.boundary)}|${this.p.hide_existing_inside}`;
  }
  private params(id: TileId): Params {
    if (id === "overview" || id === "sun") return { date: this.date } as Params;
    if (id === "shadow") return { date: this.date, hour: this.hour, compare: this.cmp } as Params;
    return {};
  }
  svgOf(id: TileId): string {
    const k = this.key(id);
    let s = this.svgs.get(k);
    if (!s) {
      const t = performance.now();
      s = renderTile(this.h.site, { tile: id, style: this.h.style(), lang: this.h.lang(), params: this.params(id), proposal: this.doc() });
      if (this.res) this.res.ms[id] = Math.round(performance.now() - t);
      this.svgs.set(k, s);
      if (this.svgs.size > 60) this.svgs.delete(this.svgs.keys().next().value!);
    }
    return s;
  }
  private thumb(id: TileId) {
    const k = this.key(id), hit = this.thumbs.get(k);
    if (hit) return hit;
    const u = URL.createObjectURL(new Blob([this.svgOf(id)], { type: "image/svg+xml" }));
    this.thumbs.set(k, u);
    return u;
  }
  async lock() {
    if (!this.canLock()) return;
    const col = this.$("pe-col"), t0 = performance.now();
    this.ed.cancelDraft();
    this.step = "chot"; this.cmp = false; this.cur = "overview";
    this.res = { key: JSON.stringify(this.p), ms: {}, total: 0, sa: null, stats: null, applied: null };
    col.innerHTML = `${this.steps()}<div class="lab">${this.w("computing")}</div><h2>${this.w("locking")}</h2><div class="pe-prog" id="pe-prog"></div>`;
    this.ed.setView("chot"); this.applySun(); this.drawTools(); this.drawSun();
    try {
      const applied = applyProposal(this.h.site, this.doc());
      this.res.applied = applied; this.res.stats = applied.proposal.stats;
      for (let i = 0; i < PRO_TILES.length; i++) {
        const prog = this.$("pe-prog");
        if (prog) prog.innerHTML = PRO_TILES.map((id, k) => `<div class="${k < i ? "ok" : k === i ? "now" : ""}">${k < i ? "✓" : k + 1} · ${esc(this.title(id))}${this.res!.ms[id] != null ? ` <span class="mono mut">${this.n1(this.res!.ms[id] / 1000)} s</span>` : ""}</div>`).join("");
        await frame();
        if (!this.res) return; // edited meanwhile
        this.svgOf(PRO_TILES[i]);
      }
      const ts = performance.now();
      this.res.sa = sunAround(this.h.site, applied, this.date);
      this.res.ms.sunAround = Math.round(performance.now() - ts);
      this.res.total = Math.round(performance.now() - t0);
      console.info("[chot]", JSON.stringify(this.res.ms), `total ${this.res.total} ms`);
      PRO_TILES.forEach((id) => this.thumb(id));
      this.drawCol();
    } catch (e: any) {
      console.error(e);
      // a polygon whose corners snapped together: say what happened and what to do, not the schema's words
      const flat = String(e.message ?? e).includes("footprint has zero area");
      this.h.say(flat ? this.f("err_flat") : this.f("err_lock", { e: e.message ?? e }), true);
      this.back();
    }
  }
  back() {
    if (this.step === "phac") return;
    this.step = "phac"; this.cmp = false; this.res = null; this.diff = null;
    this.ed.setView("phac"); this.s3?.setSun(null); this.drawAll(); this.ed.req();
  }
  private applySun() {
    const s = sunAt(this.h.site, this.date, this.hour * 60);
    this.ed.setSun(s.vec, s.alt > 0);
    this.s3?.setSun(s.alt > 0 ? s.vec : null);
    const b = this.root.querySelector('[data-o="sunline"]');
    if (b) b.textContent = this.sunLine();
    if (this.cmp) this.diffSoon();
  }
  private sunLine() {
    const s = sunAt(this.h.site, this.date, this.hour * 60), dl = DATES.find((d) => d[0] === this.date)![1], hh = `${String(this.hour).padStart(2, "0")}:00`;
    return `${dl} · ${hh} · ${s.alt > 0 ? this.w("sun_up").replace("{a}", String(Math.round(s.alt))).replace("{z}", String(Math.round(s.az))) : this.w("sun_down")}`;
  }
  private setDate(d: string) {
    this.date = d; this.drawSun(); this.applySun();
    if (this.res) { const t = performance.now(); this.res.sa = sunAround(this.h.site, this.res.applied, d); this.res.ms.sunAround = Math.round(performance.now() - t); }
    this.drawCol();
  }
  private setCmp(on: boolean) {
    this.cmp = on; this.diff = null;
    this.ed.setView(on ? "so" : "chot"); this.drawCol();
    if (on) this.diffSoon(0);
  }
  /** m² of shadow added / lost on the ground (core shadowDiff, 1 m cells) — after the hour stops moving. */
  private diffSoon(ms = 120) {
    clearTimeout(this.diffT);
    if (!this.cmp || !this.res) return;
    this.diffT = window.setTimeout(() => {
      const s = sunAt(this.h.site, this.date, this.hour * 60), t = performance.now();
      const d = s.alt > 0 ? shadowDiff(this.h.site, this.res!.applied, s.vec) : { added_m2: 0, lost_m2: 0 };
      this.diff = { added_m2: d.added_m2, lost_m2: d.lost_m2, ms: Math.round(performance.now() - t) };
      this.drawCol();
    }, ms);
  }
  private legend() {
    const nh = this.res?.applied?.proposal.hidden.length ?? 0, d = this.diff;
    const it = (sw: string, k: string, x = "") => `<span><i style="${sw}"></i>${this.w(k)}${x}</span>`;
    return `<div class="pe-leg">${this.cmp
      ? it("background:var(--acc);opacity:.85", "lg_add", d ? ` · ${this.n0(d.added_m2)} m²` : "") + it("background:var(--lost);opacity:.8", "lg_lost", d ? ` · ${this.n0(d.lost_m2)} m²` : "") + it("border:1.5px dashed var(--gl-mut)", "lg_hid", ` · ${nh}`)
      : it("background:var(--acc)", "lg_mass") + `<span><i class="hatch"></i>${this.w("lg_new")}</span>` + it("background:#8b857a;opacity:.45", "lg_old") + it("border:1.5px dashed var(--acc)", "lg_ranh")}</div>`;
  }
  private colChot() {
    const r = this.res!;
    if (!r?.stats) return `<div class="lab">${this.w("computing")}</div><h2>${this.w("locking")}</h2>`;
    const st = r.stats, i = PRO_TILES.indexOf(this.cur), dl = DATES.find((d) => d[0] === this.date)![1], L = this.h.lang();
    let kv = "";
    if (this.cur === "overview") {
      kv = `<div><b>${st.coverage != null ? this.n1(st.coverage * 100) + " %" : "—"}</b><small>${this.w("k_cov")}</small></div><div><b>${st.far != null ? this.n1(st.far, 2) : "—"}</b><small>${this.w("k_far")}</small></div>
        <div><b>${this.n1(st.max_h)} m</b><small>${this.f("tallest_fl", { n: Math.max(...st.masses.map((m: any) => m.floors)) })}</small></div>
        <div><b>${r.sa ? this.n1(r.sa.after) + " h" : "—"}</b><small>${this.w("k_sun")} · ${dl}</small>${r.sa ? `<em class="d">${this.f("sun_was", { v: this.n1(r.sa.before) })}</em>` : ""}</div>`;
    } else kv = tileNumbers(r.applied, this.cur, this.params(this.cur), L).slice(0, 4).map((x) => `<div><b>${esc(x.v)}${x.sub ? ` <em>${esc(x.sub)}</em>` : ""}</b><small>${esc(x.k)}</small></div>`).join("");
    const th = PRO_TILES.map((id, k) => `<button class="th ${id === this.cur ? "on" : ""}" data-tile="${id}" title="${esc(TILE_INFO[id].name[L])}"><img src="${this.thumb(id)}" alt=""><span class="c">${String(k + 1).padStart(2, "0")} ${esc(TILE_INFO[id].name[L])}</span></button>`).join("");
    const tiles = PRO_TILES.map((id) => r.ms[id]).filter((x) => x != null) as number[];
    const q = this.cur === "overview" ? this.w("q_over") : question(this.cur, L) ?? "";
    return `<div class="lab">${this.w("t_of").replace("{i}", String(i + 1).padStart(2, "0"))}</div><h2>${esc(this.title(this.cur))}</h2><p class="q">${esc(q)} <span class="u">U</span></p>
      <div class="thumbs">${th}</div>
      <div class="met">${kv}</div>
      <button class="go" data-a="cmp">${this.w("go_cmp")}</button>
      <div class="act3"><button data-a="svg">${this.w("dl_svg")}</button><button data-a="big">${this.w("big")}</button><button data-a="3dm">${this.w("dl_3dm")}</button></div>
      <div class="act3"><button data-a="shadow-svg">${this.w("dl_shadow")}</button><button data-a="link">${this.w("link")}</button><button data-a="edit">${this.w("edit")}</button></div>
      <p class="note mono" data-o="sunline">${esc(this.sunLine())}</p>${this.legend()}
      <p class="note">${this.f("timing", { t: this.n1(r.total / 1000), each: PRO_TILES.map((id) => `${TILE_INFO[id].name[L]} ${this.n1((r.ms[id] ?? 0) / 1000)} s`).join(" · "), m: this.n1(Math.max(...tiles) / 1000) })} ${this.f("hid_note", { n: r.applied.proposal.hidden.length })}</p>`;
  }
  private colSo() {
    const r = this.res!, d = this.diff, st = r.stats, dl = DATES.find((x) => x[0] === this.date)![1], hh = `${String(this.hour).padStart(2, "0")}:00`;
    const hid = r.applied.proposal.hidden_buildings ?? [];
    const oldMax = hid.reduce((a: number, b: any) => Math.max(a, isFilled(b) ? 0 : b.height_m ?? 0), 0);
    const up = sunAt(this.h.site, this.date, this.hour * 60).alt > 0;
    return `<div class="lab">${this.w("s_so")}</div><h2>${this.w("so_t")}</h2><p class="q">${this.f("so_q", { d: dl, h: hh })}</p>
      <div class="big2"><div class="add"><b>${!up ? "—" : d ? "+" + this.n0(d.added_m2) : "…"}</b><small>${this.w("so_add")} ${this.f("so_at", { h: hh })}</small></div><div class="lost"><b>${!up ? "—" : d ? "−" + this.n0(d.lost_m2) : "…"}</b><small>${this.w("so_lost")} (${this.f("so_hid", { n: hid.length })})</small></div></div>
      <div class="met"><div><b>${r.sa ? `${this.n1(r.sa.before)} → ${this.n1(r.sa.after)}` : "—"}</b><small>${this.w("so_sun")}</small></div><div><b>${this.n1(st.max_h)} m</b><small>${this.w("so_max")} · ${this.f("so_was", { v: this.n1(oldMax) })}</small></div><div><b>${hid.length} → ${st.masses.length}</b><small>${this.w("so_n")}</small></div></div>
      <button class="go" data-a="shadow-svg">${this.w("dl_shadow_go")}</button>
      <div class="act3"><button data-a="back4">${this.w("back4")}</button><button data-a="edit">${this.w("edit")}</button></div>
      <p class="note mono" data-o="sunline">${esc(this.sunLine())}</p>${this.legend()}
      <p class="note">${this.f("so_note", { t: d ? this.f("so_t", { s: this.n1(d.ms / 1000) }) : "", r: this.h.site.frame.radius_m })}</p>`;
  }
}
