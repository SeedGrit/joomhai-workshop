// จอเวที สภาพ "รอ": QR ไปหน้าเข้าร่วม ตัวนับ และชื่อล่าสุด ถามสถานะซ้ำทุก 2 วินาที
// จอสาธารณะเห็นชื่อเล่นสดและประกาศผล ส่วนปุ่มควบคุมต้องใช้ลิงก์วิทยากร
// ลิงก์วิทยากรคือ /stage#key=<กุญแจวิทยากร> (fragment ไม่ถูกส่งไปเซิร์ฟเวอร์และไม่อยู่ใน QR)
import { qrMatrix, qrSvgPath } from "./qr.js";
import { initModeration, renderModeration } from "./stage-moderation.js";
import { initDraw } from "./stage-draw.js";
import { initPairCode } from "./stage-pair-code.js";
import { createNameGrid } from "./stage-names.js";
import { initStageReveal } from "./stage-reveal.js";
import { checkJoinUrl } from "./join-url.js";

const $ = (id) => document.getElementById(id);
const POLL_MS = 2000;
const KEY_STORAGE = "joomhai.hostKey";
const SVG_NS = "http://www.w3.org/2000/svg";
// คำขอที่ค้าง (ไม่ตอบหรือ body ไม่จบ) ต้องไม่หยุดการถามซ้ำ: ตัดทิ้งแล้วขึ้นป้ายขาดการเชื่อมต่อ
const POLL_TIMEOUT_MS = 8000;
const deadline = (ms) => (typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(ms) : undefined);

/** อ่านกุญแจจาก #key=... แล้วลบออกจากแถบที่อยู่ (จอเวทีขึ้นโปรเจกเตอร์) เก็บไว้ในแท็บนี้เท่านั้น */
function takeHostKey() {
  const fromHash = new URLSearchParams(location.hash.slice(1)).get("key");
  if (fromHash) {
    try {
      sessionStorage.setItem(KEY_STORAGE, fromHash);
    } catch {}
    history.replaceState(null, "", location.pathname + location.search);
    return fromHash;
  }
  try {
    return sessionStorage.getItem(KEY_STORAGE);
  } catch {
    return null;
  }
}

// /join ของที่อยู่หน้านี้เอง: ใช้วาด QR ทันที และเป็นทางสำรองเมื่อไม่ได้ตั้ง JOIN_URL หรืออ่านการตั้งค่าไม่ได้
function ownJoinUrl() {
  return new URL("join", location.href).href;
}

let shownJoinUrl = null;

/** วาด QR และข้อความใต้ QR ใหม่เฉพาะเมื่อที่อยู่เปลี่ยน (ค่าเท่าเดิมไม่วาดซ้ำ จึงไม่กะพริบ) */
function showJoinUrl(url) {
  if (url === shownJoinUrl) return;
  try {
    renderQr(url);
    shownJoinUrl = url;
  } catch {
    // เข้ารหัสไม่ได้ (ไม่ควรเกิดหลัง checkJoinUrl) ใช้ที่อยู่ของหน้าเอง ห้ามปล่อย QR ว่าง
    if (url !== ownJoinUrl()) showJoinUrl(ownJoinUrl());
  }
}

// JOIN_URL ของ Worker กลาง (ผ่าน /api/pair-config ไม่ส่งกุญแจวิทยากร) ถ้าตั้งไว้และถูกรูปแบบ QR ชี้ไปที่นั่น
// อ่านไม่สำเร็จหรือค่าไม่ถูกรูปแบบ: คง QR ของที่อยู่หน้าเองไว้
async function applyConfiguredJoinUrl() {
  try {
    const res = await fetch("api/pair-config", { cache: "no-store", signal: deadline(POLL_TIMEOUT_MS) });
    if (!res.ok) return;
    const configured = checkJoinUrl((await res.json())?.joinUrl);
    if (configured) showJoinUrl(configured);
  } catch {}
}

function renderQr(text) {
  const { d, viewSize } = qrSvgPath(qrMatrix(text));
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${viewSize} ${viewSize}`);
  svg.setAttribute("shape-rendering", "crispEdges");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `QR ไปหน้าเข้าร่วม ${text}`);
  const bg = document.createElementNS(SVG_NS, "rect");
  bg.setAttribute("width", "100%");
  bg.setAttribute("height", "100%");
  bg.setAttribute("fill", "#fff");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", d);
  path.setAttribute("fill", "#000");
  svg.append(bg, path);
  $("qr").replaceChildren(svg);
  // ใต้ QR: โดเมนหนึ่งบรรทัด แล้ว /join สีทองอีกบรรทัด (ข้อความล้วน)
  const shown = text.replace(/^https?:\/\//, "");
  const cut = shown.lastIndexOf("/");
  const tail = document.createElement("strong");
  tail.textContent = shown.slice(cut);
  $("join-url").replaceChildren(shown.slice(0, cut), tail);
}

function setNote(text) {
  $("stage-note").hidden = !text;
  $("stage-note").textContent = text || "";
}

let lastVersion = null;
// ชื่อล่าสุด 4×4: ตัววาดเดียวกันทั้งจอสาธารณะและจอวิทยากร เฉพาะชื่อใหม่ลอยขึ้น (src/stage-names.js)
const nameGrid = createNameGrid($("names"));

function renderStage(state) {
  // คำตอบที่เก่ากว่าที่วาดไปแล้ว (ถามซ้ำที่ออกก่อนกดลบชื่อหรือล้างห้อง) ห้ามวาดทับ ชื่อที่ลบแล้วจะโผล่กลับ
  if (lastVersion !== null && state.version < lastVersion) return;
  $("count").textContent = String(state.count);
  $("host-count").textContent = String(state.count);
  if (state.version === lastVersion) return;
  lastVersion = state.version;
  renderModeration(state);
}

const stageReveal = initStageReveal($("winner"));

/** จอสาธารณะถามทีละครั้งตามลำดับ จึงไม่ต้องเช็กรุ่น */
function renderPublic(state) {
  const entries = Array.isArray(state.entries) ? state.entries : [];
  $("count").textContent = String(state.count);
  nameGrid.render(entries);
  stageReveal.update(state.reveal, entries);
}

let hostKey = takeHostKey();
function showPublicStage() {
  document.title = "จอเวที — สแกนเพื่อลุ้นรางวัล";
  showJoinUrl(ownJoinUrl());
  $("stage-show").hidden = false;
  applyConfiguredJoinUrl();
}

function renderHost(state) {
  renderStage(state);
  draw.update(state);
  if (state.version === lastVersion) pairCode.update(state);
}

// ticket 03: แผงสุ่ม ผู้มีสิทธิ์ ประวัติ และรอบจำลอง
const draw = initDraw({
  getHostKey: () => hostKey,
  onRoomChange: renderHost,
  onRoomReset: () => pairCode.reset(),
});
// ticket 05: ใช้โค้ดของ team-NN หรือโค้ดที่วาง (ไม่ได้รับกุญแจวิทยากร)
const pairCode = initPairCode({ refresh: () => draw.refresh() });

async function poll() {
  try {
    if (hostKey) {
      const res = await fetch("api/stage", {
        cache: "no-store",
        headers: { authorization: `Bearer ${hostKey}` },
        signal: deadline(POLL_TIMEOUT_MS),
      });
      if (res.status === 401) {
        hostKey = null;
        try {
          sessionStorage.removeItem(KEY_STORAGE);
        } catch {}
        setNote("กุญแจวิทยากรไม่ถูกต้อง เปิดจอเวทีด้วยลิงก์วิทยากรอีกครั้งเพื่อใช้ปุ่มควบคุม");
        lastVersion = null;
        renderModeration(null);
        draw.hide();
        showPublicStage();
        return poll();
      }
      if (!res.ok) throw new Error(String(res.status));
      renderHost(await res.json());
    } else {
      const res = await fetch("api/state", { cache: "no-store", signal: deadline(POLL_TIMEOUT_MS) });
      if (!res.ok) throw new Error(String(res.status));
      renderPublic(await res.json());
    }
    $("stage-connection").textContent = "";
  } catch {
    // คงภาพล่าสุดไว้
    $("stage-connection").textContent = "ขาดการเชื่อมต่อ กำลังลองใหม่";
  }
}

async function loop() {
  await poll();
  setTimeout(loop, POLL_MS);
}

$("boot-note").remove();
if (hostKey) document.title = "หน้าควบคุมการจับรางวัล — จุ่มให้";
else showPublicStage();
initModeration({
  getHostKey: () => hostKey,
  render: renderHost,
});
loop();
