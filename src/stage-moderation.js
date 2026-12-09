// จอเวที: ปุ่มคุมรายชื่อของวิทยากร (ticket 02) ลบชื่อทีละชื่อ และล้างทั้งห้อง (ถามยืนยันก่อนเสมอ)
// อยู่ในกล่อง #stage-moderation ของตัวเอง stage.js เรียก initModeration() ครั้งเดียว และ renderModeration() ทุกครั้งที่สถานะเปลี่ยน
// ชื่อแสดงด้วย textContent เท่านั้น

const $ = (id) => document.getElementById(id);
const TIMEOUT_MS = 8000;
const deadline = (ms) => (typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(ms) : undefined);
const CLEAR_CONFIRM =
  "ล้างทั้งห้อง?\n\nรายชื่อสดและประวัติทั้งหมดจะหาย คนที่เข้าร่วมใหม่เริ่มที่ L001\nย้อนกลับไม่ได้";

let hostKeyOf = () => null;
let onChange = () => {};
let busy = false;

function setMessage(text) {
  $("moderation-message").textContent = text || "";
}

async function send(path, body) {
  const key = hostKeyOf();
  if (!key || busy) return;
  busy = true;
  setMessage("");
  try {
    const res = await fetch(path, {
      method: "POST",
      cache: "no-store",
      signal: deadline(TIMEOUT_MS),
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setMessage(data.error || `ทำไม่สำเร็จ (${res.status})`);
    onChange(data);
  } catch {
    setMessage("เชื่อมต่อไม่ได้ ลองกดอีกครั้ง");
  } finally {
    busy = false;
  }
}

/** สถานะจอเวทีใหม่ (หรือ null เมื่อไม่มีกุญแจวิทยากร: ซ่อนปุ่มทั้งหมด) */
export function renderModeration(state) {
  const box = $("stage-moderation");
  if (!box) return;
  box.hidden = !state;
  if (!state) return $("moderation-list").replaceChildren();
  $("moderation-list").replaceChildren(
    ...state.entries.map((entry) => {
      const li = document.createElement("li");
      li.className = "moderation-item";
      const label = document.createElement("span");
      label.textContent = `${entry.id} ${entry.name}`;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "moderation-remove";
      button.textContent = "ลบ";
      button.setAttribute("aria-label", `ลบ ${entry.id} ${entry.name}`);
      button.addEventListener("click", () => send("api/remove-entry", { id: entry.id }));
      li.append(label, " ", button);
      return li;
    }),
  );
}

/**
 * @param {Object} options
 * @param {() => string|null} options.getHostKey  กุญแจวิทยากรปัจจุบัน
 * @param {(state: Object) => void} options.render  วาดจอเวทีใหม่ด้วยสถานะที่ห้องตอบกลับ
 */
export function initModeration({ getHostKey, render }) {
  hostKeyOf = getHostKey;
  onChange = render;
  $("moderation-clear")?.addEventListener("click", () => {
    if (!window.confirm(CLEAR_CONFIRM)) return;
    send("api/clear-room");
  });
}
