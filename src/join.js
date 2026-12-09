// หน้าเข้าร่วม: พิมพ์ชื่อเล่น กดเข้าร่วม แล้วได้หมายเลข (โทเคนเครื่องเก็บในเบราว์เซอร์ เปิดซ้ำได้หมายเลขเดิม)
import { checkNickname } from "./nickname.js";

const $ = (id) => document.getElementById(id);
const TOKEN_KEY = "joomhai.deviceToken";
const JOINED_KEY = "joomhai.joined";

// localStorage อาจใช้ไม่ได้ (เช่นโหมดส่วนตัวบางเบราว์เซอร์) ก็ยังเข้าร่วมได้ แค่จำไม่ได้หลังปิดหน้า
// ค่าที่เขียนลง localStorage ไม่สำเร็จ (เช่นที่เก็บเต็ม) อยู่ใน memory และต้องอ่านจาก memory ก่อน ไม่งั้นได้โทเคนใหม่ทุกครั้งที่กดซ้ำ
const memory = new Map();
const storage = {
  get(key) {
    if (memory.has(key)) return memory.get(key);
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, value);
      memory.delete(key);
    } catch {
      memory.set(key, value);
    }
  },
  remove(key) {
    memory.delete(key);
    try {
      localStorage.removeItem(key);
    } catch {}
  },
};

// เน็ตมือถือที่ค้าง: ตัดคำขอเมื่อเกินเวลา ให้ผู้เรียนกดใหม่ได้ (เบราว์เซอร์เก่าที่ไม่มี AbortSignal.timeout รอได้ตามปกติ)
const JOIN_TIMEOUT_MS = 15000;
const deadline = (ms) => (typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(ms) : undefined);

function newToken() {
  if (crypto.randomUUID) return crypto.randomUUID();
  // crypto.randomUUID ใช้ได้เฉพาะ https/localhost
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function deviceToken() {
  let token = storage.get(TOKEN_KEY);
  if (!token || !/^[A-Za-z0-9_-]{16,64}$/.test(token)) {
    token = newToken();
    storage.set(TOKEN_KEY, token);
  }
  return token;
}

function savedEntry() {
  try {
    const value = JSON.parse(storage.get(JOINED_KEY) ?? "null");
    return value && typeof value.id === "string" && typeof value.name === "string" ? value : null;
  } catch {
    return null;
  }
}

function showDone(entry) {
  $("join-panel").hidden = true;
  $("done-panel").hidden = false;
  // textContent เสมอ ชื่อไม่มีทางถูกตีความเป็น HTML
  $("done-id").textContent = entry.id;
  $("done-name").textContent = entry.name;
}

function showForm() {
  $("done-panel").hidden = true;
  $("join-panel").hidden = false;
}

function showError(text) {
  $("join-error").textContent = text;
}

async function refreshCount() {
  try {
    const res = await fetch("api/state", { cache: "no-store", signal: deadline(JOIN_TIMEOUT_MS) });
    if (!res.ok) return;
    const { count } = await res.json();
    // ตัวเลขสีทอง (ข้อความล้วน ไม่ใช้ HTML)
    const number = document.createElement("strong");
    number.textContent = String(count);
    $("join-count").replaceChildren("ตอนนี้มีผู้ร่วมสนุก ", number, " คน");
  } catch {
    // ไม่เป็นไร ตัวนับเป็นแค่ข้อมูลเสริม
  }
}

async function submit(event) {
  event.preventDefault();
  const checked = checkNickname($("nickname").value);
  if (!checked.ok) return showError(checked.error);
  showError("");
  const button = $("join-button");
  button.disabled = true;
  try {
    const res = await fetch("api/join", {
      method: "POST",
      signal: deadline(JOIN_TIMEOUT_MS),
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: checked.name, token: deviceToken() }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || typeof body.id !== "string") return showError(body.error || "เข้าร่วมไม่สำเร็จ ลองอีกครั้ง");
    storage.set(JOINED_KEY, JSON.stringify({ id: body.id, name: body.name }));
    showDone(body);
    refreshCount();
  } catch {
    showError("เชื่อมต่อไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง");
  } finally {
    button.disabled = false;
  }
}

// วิทยากรลบชื่อหรือล้างห้องไปแล้ว (หรือครบ 24 ชั่วโมง): ลืมหมายเลขเดิม แล้วให้เข้าร่วมใหม่ได้ (ได้หมายเลขใหม่)
// ถามไม่สำเร็จ (เน็ตหลุด) ก็คงหมายเลขเดิมไว้
async function checkStillJoined() {
  try {
    const res = await fetch("api/my-entry", {
      method: "POST",
      signal: deadline(JOIN_TIMEOUT_MS),
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: deviceToken() }),
    });
    if (res.status !== 404) return;
    storage.remove(JOINED_KEY);
    showForm();
    showError("ชื่อของคุณไม่อยู่บนจอแล้ว เข้าร่วมใหม่ได้");
  } catch {}
}

$("boot-note").remove();
$("join-form").addEventListener("submit", submit);
const saved = savedEntry();
if (saved) {
  showDone(saved);
  checkStillJoined();
} else showForm();
refreshCount();
