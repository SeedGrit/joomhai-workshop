// หน้าผลรีวิวของผู้จัด (/reviews): เข้าด้วยลิงก์ /reviews#key=<HOST_KEY> หรือพิมพ์กุญแจในการ์ด «กุญแจผู้จัด»
// การตรวจและจำกุญแจอยู่ใน src/reviews-auth.js (localStorage ของเบราว์เซอร์นี้ · «ออกจากระบบ» ลบทิ้ง)
// กุญแจส่งเฉพาะใน header Authorization ไม่ใส่ใน query ไม่พิมพ์ลง console ทุกข้อความของรีวิววาดด้วย textContent
import { formatTime, reviewsCsv } from "./reviews-csv.js";
import { AUTH_TEXT, SCREEN_API, WINNERS_API, browserKeyStore, callReviews, restoreSession, signIn } from "./reviews-auth.js";

const $ = (id) => document.getElementById(id);
const store = browserKeyStore();
const api = (...args) => fetch(...args);
const EMPTY = Object.freeze({ count: 0, average: null, reviews: [] });

let hostKey = null;
let session = 0; // เพิ่มทุกครั้งที่เข้า/ออก คำตอบของรอบเก่าถูกทิ้ง
let winnersRequest = 0; // เพิ่มทุกครั้งที่ถามผู้โชคดีหรือเข้า/ออก วาดเฉพาะคำตอบล่าสุด
let current = EMPTY;

// ---- การ์ดเข้าสู่ระบบ ----
const keyInput = $("signin-key");

function setSigninError(text) {
  $("signin-error").textContent = text;
  if (text) keyInput.setAttribute("aria-invalid", "true");
  else keyInput.removeAttribute("aria-invalid");
}

function setReveal(on) {
  keyInput.type = on ? "text" : "password";
  $("signin-reveal").setAttribute("aria-pressed", String(on));
}

function setBusy(busy) {
  $("signin-button").disabled = busy;
  $("signin-button-text").textContent = busy ? "กำลังตรวจกุญแจ…" : "เข้าดูผลรีวิว";
}

function showSignin(message = "") {
  session++;
  hideWinners();
  hostKey = null;
  current = EMPTY;
  $("reviews-body").replaceChildren();
  $("results-panel").hidden = true;
  $("loading-note").hidden = true;
  $("signin-panel").hidden = false;
  keyInput.value = "";
  setReveal(false);
  setSigninError(message);
  keyInput.focus();
}

async function onSignin(event) {
  event.preventDefault();
  if ($("signin-button").disabled) return;
  setBusy(true);
  const result = await signIn(keyInput.value, { fetch: api, store });
  setBusy(false);
  if (result.ok) {
    hostKey = result.key;
    keyInput.value = "";
    setSigninError("");
    showResults(result.data);
    $("results-heading").focus();
    return;
  }
  setSigninError(result.message);
  keyInput.focus();
  keyInput.select();
}

// ---- ผลรีวิว ----
const showError = (text) => {
  $("reviews-error").textContent = text;
  $("reviews-done").textContent = "";
};

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

function reviewItem(r) {
  const li = el("li", "rvs-item");
  const head = el("div", "rvs-item-head");
  const who = el("p", r.name ? "rvs-name" : "rvs-name is-anon", r.name || "(ไม่ระบุชื่อ)");
  const score = el("p", "rvs-score");
  const starsText = el("span", "rvs-stars", "★".repeat(r.rating) + "☆".repeat(5 - r.rating));
  starsText.setAttribute("aria-hidden", "true");
  score.append(starsText, el("span", "visually-hidden", `${r.rating} จาก 5 ดาว`));
  head.append(who, score);
  li.append(head, el("p", "rvs-time", formatTime(r.at)));
  for (const [title, text] of [["ชอบอะไร", r.liked], ["อยากให้ปรับอะไร", r.improve]]) {
    if (!text) continue;
    const block = el("div", "rvs-quote");
    block.append(el("p", "rvs-quote-title", title), el("p", "rvs-quote-text", text));
    li.append(block);
  }
  if (!r.liked && !r.improve) li.append(el("p", "rvs-only-stars", "ให้ดาวอย่างเดียว"));
  return li;
}

function renderDistribution(reviews) {
  const total = reviews.length;
  const rows = [5, 4, 3, 2, 1].map((n) => {
    const count = reviews.filter((r) => r.rating === n).length;
    const li = el("li");
    const bar = el("span", "rvs-dist-bar");
    bar.setAttribute("aria-hidden", "true");
    const fill = el("i");
    fill.style.width = total ? `${(count / total) * 100}%` : "0";
    bar.append(fill);
    li.append(el("span", "rvs-dist-label", `${n} ดาว`), bar, el("span", "rvs-dist-count", String(count)));
    return li;
  });
  $("reviews-dist").replaceChildren(...rows);
}

function render(data) {
  current = data;
  $("reviews-count").textContent = String(data.count);
  $("reviews-average").textContent = data.average === null ? "–" : data.average.toFixed(2);
  renderDistribution(data.reviews);
  // ล่าสุดขึ้นก่อน (API เรียงจากเก่าไปใหม่ CSV คงลำดับของ API)
  const items = [...data.reviews].reverse().map(reviewItem);
  $("reviews-body").replaceChildren(...items);
  $("reviews-body").hidden = items.length === 0;
  $("reviews-empty").hidden = items.length !== 0;
  $("reviews-download").disabled = items.length === 0;
  $("reviews-clear").disabled = items.length === 0;
}

function showResults(data, message = "") {
  $("signin-panel").hidden = true;
  $("loading-note").hidden = true;
  $("results-panel").hidden = false;
  session++;
  hideWinners();
  render(data ?? EMPTY);
  showError(message);
  if (data) loadWinners(); // data = null: เซิร์ฟเวอร์ยังไม่ได้ยืนยันกุญแจ
}

async function run(method) {
  const mine = session;
  const result = await callReviews(api, hostKey, method);
  if (mine !== session) return;
  if (result.ok) {
    render(result.data);
    showError("");
    if (method === "DELETE" && !$("winners-card").hidden) renderWinners([]);
    loadWinners();
    return;
  }
  showFailure(result);
  if (!$("winners-card").hidden) loadWinners(); // พลาดอีก = การ์ดแจ้งเอง ไม่ค้างผู้โชคดีชุดเก่า
}

function showFailure(result) {
  if (result.reason === "wrong") {
    store.clear();
    showSignin(AUTH_TEXT.expired);
    return;
  }
  showError(result.message);
}

// ---- ผู้โชคดี (รหัสไว้เทียบกับหน้าขอบคุณ) ----
function hideWinners() {
  winnersRequest++;
  $("winners-list").replaceChildren();
  $("winners-card").hidden = true;
}

/** winners = null: โหลดไม่สำเร็จ ไม่ค้างรายการเก่าไว้ให้เข้าใจผิด */
function renderWinners(winners, error = "") {
  $("winners-list").replaceChildren(
    ...(winners ?? []).map((w) => {
      const li = el("li", "rvs-winner");
      const name = el("span", w.name ? "rvs-name" : "rvs-name is-anon", w.name || "ไม่ได้แสดงชื่อ");
      li.append(el("span", "rvs-winner-no", `${w.no}.`), name, el("span", "rvs-winner-code", w.code));
      return li;
    }),
  );
  $("winners-empty").hidden = winners?.length !== 0;
  $("winners-error").textContent = error;
  $("winners-card").hidden = false;
}

/** แยกจากรายการรีวิว: พลาดก็แจ้งแค่ในการ์ดนี้ เว็บที่ไม่มีการสุ่ม (404) ไม่มีการ์ด */
async function loadWinners() {
  const mine = ++winnersRequest;
  const result = await callReviews(api, hostKey, "GET", { api: WINNERS_API });
  if (mine !== winnersRequest) return;
  if (result.ok) renderWinners(result.data.winners);
  else if (result.reason === "missing") hideWinners();
  else renderWinners(null, result.message);
}

function download() {
  const blob = new Blob([reviewsCsv(current.reviews)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `reviews-${formatTime(Date.now()).slice(0, 10)}.csv`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function clearAll() {
  if (!confirm(`ล้างรีวิวทั้งหมด ${current.count} รายการ? ลบแล้วกู้คืนไม่ได้ (ดาวน์โหลด CSV เก็บไว้ก่อนได้)`)) return;
  return run("DELETE");
}

// ผลสุ่มของที่ระลึกบนจอรายชื่อ (/screen) มีเฉพาะ Worker แบบรีวิว บน Worker กลางได้ข้อความว่าใช้ไม่ได้ที่นี่
async function resetDraws() {
  if (!confirm("ล้างผลสุ่มผู้โชคดีทั้งหมด? รีวิวและรหัสยังอยู่ครบ ทุกคนกลับมามีสิทธิ์ลุ้นใหม่")) return;
  const mine = session;
  const result = await callReviews(api, hostKey, "DELETE", { api: SCREEN_API, path: "api/screen/draws" });
  if (mine !== session) return;
  if (!result.ok) return showFailure(result);
  showError("");
  $("reviews-done").textContent = "ล้างผลสุ่มแล้ว";
  loadWinners();
}

function signOut() {
  store.clear();
  showSignin("");
}

$("signin-form").addEventListener("submit", onSignin);
$("signin-reveal").addEventListener("click", () => {
  setReveal(keyInput.type === "password");
  keyInput.focus();
});
$("reviews-refresh").addEventListener("click", () => run("GET"));
$("reviews-download").addEventListener("click", download);
$("reviews-clear").addEventListener("click", clearAll);
$("reviews-reset-draws").addEventListener("click", resetDraws);
$("reviews-logout").addEventListener("click", signOut);
$("boot-note").remove();
$("loading-note").hidden = false;

async function boot() {
  const result = await restoreSession({ location, history, store, fetch: api });
  if (result.view === "signin") showSignin(result.message);
  else {
    hostKey = result.key;
    showResults(result.data, result.message ?? "");
  }
}

// วางลิงก์ #key=… ในแท็บที่เปิดหน้านี้อยู่แล้ว (เบราว์เซอร์ไม่โหลดหน้าใหม่เมื่อเปลี่ยนแค่ fragment)
addEventListener("hashchange", () => {
  if (new URLSearchParams(location.hash.slice(1)).has("key")) boot();
});
await boot();
