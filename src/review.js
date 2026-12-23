// หน้าแบบรีวิว: ให้คะแนน 1–5 และความเห็นสั้น ๆ ส่งได้เครื่องละหนึ่งรีวิว (ส่งซ้ำ = แทนอันเดิม)
// โทเคนเครื่องเก็บในเบราว์เซอร์ แยกจากโทเคนของหน้าเข้าร่วม รีวิวที่ส่งแล้วจำไว้ในเครื่องเพื่อแก้ไขต่อ
// ข้อความบนหน้าตาม copy.md ของ Muse (handoff 2026-12-22-meetup-review)
import { checkNickname, cleanNickname, countCharacters } from "./nickname.js";

const $ = (id) => document.getElementById(id);
const TOKEN_KEY = "joomhai.reviewToken";
const SENT_KEY = "joomhai.review";
const MAX_TEXT = 500;
const TIMEOUT_MS = 15000;
const deadline = (ms) => (typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(ms) : undefined);

const TEXT = {
  picked: (n) => `เลือกแล้ว ${n} จาก 5 ดาว`,
  needRating: "กรุณาให้คะแนน 1–5 ดาว",
  tooLong: `ข้อความยาวได้ไม่เกิน ${MAX_TEXT} ตัวอักษร`,
  failed: "ส่งรีวิวไม่สำเร็จ ลองอีกครั้ง",
  submit: "ส่งรีวิว",
  save: "บันทึกการแก้ไข",
  sending: "กำลังส่ง…",
};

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

const radios = () => [...document.querySelectorAll('input[name="rating"]')];
const checkedRating = () => Number(document.querySelector('input[name="rating"]:checked')?.value);

// ข้อความผิดพลาดอยู่ใต้ช่องที่ผิด: rating / review-liked / review-improve / review-name · "submit" = เหนือปุ่มส่ง
const ERROR_BOX = { rating: "rating-error", submit: "review-error" };
const errorBox = (field) => $(ERROR_BOX[field] ?? `${field}-error`);
const fieldInputs = (field) => (field === "rating" ? radios() : field === "submit" ? [] : [$(field)]);

function setError(field, text) {
  errorBox(field).textContent = text;
  for (const input of fieldInputs(field)) {
    if (text) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  }
}

function clearErrors() {
  for (const field of ["rating", "review-liked", "review-improve", "review-name", "submit"]) setError(field, "");
}

/** แจ้งใกล้ช่องที่ผิดแล้วพาโฟกัสไปที่ช่องนั้น (คำตอบอื่นยังอยู่ครบ) */
function fail(field, text) {
  setError(field, text);
  const target = field === "rating" ? radios()[0] : field === "submit" ? null : $(field);
  target?.focus();
}

function updateCounter(id) {
  const n = countCharacters($(id).value.trim());
  const counter = $(`${id}-count`);
  counter.textContent = `${n}/${MAX_TEXT}`;
  counter.classList.toggle("is-over", n > MAX_TEXT);
}

// ข้อความใต้ดาว (#rating-hint) คงเดิมเสมอ คะแนนที่เลือกแจ้งเฉพาะโปรแกรมอ่านหน้าจอ (#rating-picked ซ่อนจากจอ)
function updateHint() {
  const n = checkedRating();
  $("rating-picked").textContent = Number.isInteger(n) && n >= 1 ? TEXT.picked(n) : "";
}

let editing = false;
let sending = false;

function setButton() {
  $("review-button-text").textContent = sending ? TEXT.sending : editing ? TEXT.save : TEXT.submit;
  $("review-button").disabled = sending;
  $("review-button").setAttribute("aria-busy", String(sending));
}

function fillForm(review) {
  const radio = document.querySelector(`input[name="rating"][value="${review.rating}"]`);
  if (radio) radio.checked = true;
  $("review-liked").value = review.liked ?? "";
  $("review-improve").value = review.improve ?? "";
  $("review-name").value = review.name ?? "";
  updateCounter("review-liked");
  updateCounter("review-improve");
  updateHint();
}

function showThanks({ focus = false } = {}) {
  $("review-panel").hidden = true;
  $("thanks-panel").hidden = false;
  if (focus) {
    window.scrollTo(0, 0);
    $("thanks-heading").focus({ preventScroll: true });
  }
}

function showForm() {
  $("thanks-panel").hidden = true;
  $("review-panel").hidden = false;
  $("review-edit-note").hidden = !editing;
  setButton();
}

async function submit(event) {
  event.preventDefault();
  if (sending) return; // กันแตะซ้ำระหว่างส่ง
  clearErrors();
  const rating = checkedRating();
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return fail("rating", TEXT.needRating);
  const liked = $("review-liked").value;
  const improve = $("review-improve").value;
  for (const [id, text] of [["review-liked", liked], ["review-improve", improve]]) {
    if (countCharacters(text.trim()) > MAX_TEXT) return fail(id, TEXT.tooLong);
  }
  let name = "";
  if (cleanNickname($("review-name").value) !== "") {
    const checked = checkNickname($("review-name").value);
    if (!checked.ok) return fail("review-name", checked.error);
    name = checked.name;
  }
  sending = true;
  setButton();
  try {
    const review = { rating, liked, improve, name };
    const res = await fetch("api/review", {
      method: "POST",
      signal: deadline(TIMEOUT_MS),
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...review, token: deviceToken() }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.ok !== true) return fail("submit", typeof body.error === "string" && body.error ? body.error : TEXT.failed);
    storage.set(SENT_KEY, JSON.stringify(review));
    editing = false;
    showThanks({ focus: true });
  } catch {
    fail("submit", TEXT.failed);
  } finally {
    sending = false;
    setButton();
  }
}

$("boot-note").remove();
$("review-form").addEventListener("submit", submit);
for (const id of ["review-liked", "review-improve"]) {
  $(id).addEventListener("input", () => {
    updateCounter(id);
    if (countCharacters($(id).value.trim()) <= MAX_TEXT) setError(id, "");
  });
}
$("review-name").addEventListener("input", () => setError("review-name", ""));
for (const radio of radios()) {
  radio.addEventListener("change", () => {
    updateHint();
    setError("rating", "");
  });
}
$("review-edit").addEventListener("click", () => {
  const saved = savedReview();
  if (saved) fillForm(saved);
  editing = true;
  clearErrors();
  showForm();
  window.scrollTo(0, 0);
  (document.querySelector('input[name="rating"]:checked') ?? radios()[0]).focus({ preventScroll: true });
});
const saved = savedReview();
if (saved) {
  fillForm(saved);
  showThanks();
} else showForm();
