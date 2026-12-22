// หน้าแบบรีวิว: ให้คะแนน 1–5 และความเห็นสั้น ๆ ส่งได้เครื่องละหนึ่งรีวิว (ส่งซ้ำ = แทนอันเดิม)
// โทเคนเครื่องเก็บในเบราว์เซอร์ แยกจากโทเคนของหน้าเข้าร่วม รีวิวที่ส่งแล้วจำไว้ในเครื่องเพื่อแก้ไขต่อ
import { checkNickname, cleanNickname, countCharacters } from "./nickname.js";

const $ = (id) => document.getElementById(id);
const TOKEN_KEY = "joomhai.reviewToken";
const SENT_KEY = "joomhai.review";
const MAX_TEXT = 500;
const TIMEOUT_MS = 15000;
const deadline = (ms) => (typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(ms) : undefined);

// localStorage อาจใช้ไม่ได้ (โหมดส่วนตัวบางเบราว์เซอร์) ก็ยังส่งได้ แค่จำไม่ได้หลังปิดหน้า (แบบเดียวกับ src/join.js)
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
};

function newToken() {
  if (crypto.randomUUID) return crypto.randomUUID();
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

function savedReview() {
  try {
    const value = JSON.parse(storage.get(SENT_KEY) ?? "null");
    return value && Number.isInteger(value.rating) ? value : null;
  } catch {
    return null;
  }
}

const showError = (text) => {
  $("review-error").textContent = text;
};

function updateCounter(id) {
  const n = countCharacters($(id).value.trim());
  const counter = $(`${id}-count`);
  counter.textContent = `${n}/${MAX_TEXT}`;
  counter.classList.toggle("is-over", n > MAX_TEXT);
}

function fillForm(review) {
  const radio = document.querySelector(`input[name="rating"][value="${review.rating}"]`);
  if (radio) radio.checked = true;
  $("review-liked").value = review.liked ?? "";
  $("review-improve").value = review.improve ?? "";
  $("review-name").value = review.name ?? "";
  updateCounter("review-liked");
  updateCounter("review-improve");
}

function showThanks() {
  $("review-panel").hidden = true;
  $("thanks-panel").hidden = false;
}

function showForm() {
  $("thanks-panel").hidden = true;
  $("review-panel").hidden = false;
}

async function submit(event) {
  event.preventDefault();
  const rating = Number(document.querySelector('input[name="rating"]:checked')?.value);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return showError("กรุณาให้คะแนน 1–5 ดาว");
  const liked = $("review-liked").value;
  const improve = $("review-improve").value;
  for (const text of [liked, improve]) {
    if (countCharacters(text.trim()) > MAX_TEXT) return showError(`ข้อความยาวได้ไม่เกิน ${MAX_TEXT} ตัวอักษร`);
  }
  let name = "";
  if (cleanNickname($("review-name").value) !== "") {
    const checked = checkNickname($("review-name").value);
    if (!checked.ok) return showError(checked.error);
    name = checked.name;
  }
  showError("");
  const button = $("review-button");
  button.disabled = true;
  try {
    const review = { rating, liked, improve, name };
    const res = await fetch("api/review", {
      method: "POST",
      signal: deadline(TIMEOUT_MS),
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...review, token: deviceToken() }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.ok !== true) return showError(body.error || "ส่งรีวิวไม่สำเร็จ ลองอีกครั้ง");
    storage.set(SENT_KEY, JSON.stringify(review));
    showThanks();
  } catch {
    showError("เชื่อมต่อไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง");
  } finally {
    button.disabled = false;
  }
}

$("boot-note").remove();
$("review-form").addEventListener("submit", submit);
for (const id of ["review-liked", "review-improve"]) $(id).addEventListener("input", () => updateCounter(id));
$("review-edit").addEventListener("click", () => {
  showForm();
  $("review-liked").focus();
});
const saved = savedReview();
if (saved) {
  fillForm(saved);
  showThanks();
} else showForm();
