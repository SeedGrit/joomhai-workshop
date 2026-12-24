// จอรายชื่อสำหรับโปรเจกเตอร์ (/screen): QR ไปแบบรีวิว รายชื่อคนที่ส่งแล้ว และปุ่มสุ่มของที่ระลึกของพิธีกร
// กุญแจผู้จัดใช้ร่วมกับ /reviews (src/reviews-auth.js) หน้านี้เรียกเฉพาะ api/screen ซึ่งไม่มีคะแนนหรือข้อความรีวิว
// ตรรกะโพล การซ่อนผลก่อนเฉลย และขนาดรายชื่ออยู่ใน src/review-screen-logic.js ทุกข้อความวาดด้วย textContent
import { launchConfetti } from "./confetti.js";
import { qrMatrix, qrSvgPath } from "./qr.js";
import { AUTH_TEXT, SCREEN_API, browserKeyStore, callReviews, restoreSession, signIn } from "./reviews-auth.js";
import {
  CLOSE_LOCK_MS, REVIEW_URL, SHOWN_LOCK_MS, applyState, createPoller, createPressLock, createWakeLock,
  fitWall, hasWinner, nextReveal, shuffleFrames, unveil, visibleWinners,
} from "./review-screen-logic.js";

const $ = (id) => document.getElementById(id);
const store = browserKeyStore();
const api = (...args) => fetch(...args);
const TIMEOUT_MS = 8000;
const HOLD_MS = 3000; // ผู้โชคดีค้างบนจออย่างน้อยเท่านี้ก่อนเฉลยคนถัดไปที่สุ่มจากอีกจอ
const ANNOUNCE_MS = 15000;
const CONFETTI = ["#DBF47E", "#FFFEF5", "#A8D7C5", "#F2A65A"];
// ขนาดชื่อเป็นส่วนของความสูงจอ (vh) ใหญ่ไปเล็ก จอแคบใช้ขนาดเดียวแล้วเลื่อนเอา
const WALL_SIZES = [6, 5.2, 4.5, 3.9, 3.4, 3, 2.7, 2.4, 2.2];
const wide = matchMedia("(min-width: 900px)");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

let hostKey = null;
let session = 0; // เพิ่มทุกครั้งที่เข้า/ออก คำตอบและภาพเคลื่อนไหวของรอบเก่าถูกทิ้ง
/** @type {import("./review-screen-logic.js").ScreenState | null} */
let state = null;
let drawing = false;
let revealing = false;
const pressLock = createPressLock();
const wakeLock = createWakeLock(() => navigator.wakeLock.request("screen"));

// ---- การ์ดเข้าสู่ระบบ (พฤติกรรมเดียวกับ src/reviews-host.js) ----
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
  $("signin-button-text").textContent = busy ? "กำลังตรวจกุญแจ…" : "เปิดจอรายชื่อ";
}

/** ทิ้งทุกอย่างที่ค้างจากรอบก่อน: โพล การสุ่มที่รอคำตอบ และหน้าเฉลย (ออกจากระบบ หรือเปิดลิงก์ #key= ทับ) */
function endSession() {
  session++;
  poller.stop();
  drawing = false;
  closeReveal();
}

function showSignin(message = "") {
  endSession();
  wakeLock.off();
  hostKey = null;
  state = null;
  render();
  $("screen-live").textContent = "";
  document.body.classList.remove("is-live");
  $("screen-panel").hidden = true;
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
  const result = await signIn(keyInput.value, { fetch: api, store, api: SCREEN_API });
  setBusy(false);
  if (result.ok) {
    keyInput.value = "";
    setSigninError("");
    showScreen(result.key, result.data);
    $("screen-heading").focus();
    return;
  }
  setSigninError(result.message);
  keyInput.focus();
  keyInput.select();
}

function showScreen(key, data, message = "") {
  const interrupted = drawing || !revealBox.hidden;
  endSession();
  hostKey = key;
  state = data ? applyState(null, data) : null;
  $("signin-panel").hidden = true;
  $("loading-note").hidden = true;
  $("screen-panel").hidden = false;
  document.body.classList.add("is-live");
  $("draw-error").textContent = "";
  setNotice(message);
  render();
  if (interrupted) $("screen-heading").focus({ preventScroll: true });
  poller.start();
  wakeLock.on();
}

function signOut() {
  store.clear();
  showSignin("");
}

// ---- รับข้อมูล ----
function setNotice(text) {
  if ($("screen-notice").textContent !== text) $("screen-notice").textContent = text;
}

const poller = createPoller({
  load: () => callReviews(api, hostKey, "GET", { api: SCREEN_API, timeoutMs: TIMEOUT_MS }),
  onResult: (result) => {
    if (result.ok) return accept(result.data);
    if (result.reason === "wrong") return expire();
    setNotice("การเชื่อมต่อหลุด กำลังลองใหม่…");
  },
});

function expire() {
  store.clear();
  showSignin(AUTH_TEXT.expired);
}

/** สถานะใหม่จากโพลหรือคำตอบของการสุ่ม: วาด แล้วเฉลยถ้ามีผู้โชคดีที่จอนี้ยังไม่เคยแสดง */
function accept(data) {
  setNotice("");
  state = applyState(state, data);
  render();
  if (state.fresh.length) announceCount();
  revealStep();
  if (state.hidden.size) playReveals();
}

let announcedAt = -Infinity;
function announceCount() {
  if (revealing || performance.now() - announcedAt < ANNOUNCE_MS) return;
  announcedAt = performance.now();
  $("screen-live").textContent = `ส่งรีวิวแล้ว ${state.count} คน`;
}

// ---- วาดจอ ----
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** ชื่อกับรหัส: ไม่มีชื่อ = รหัสอย่างเดียวขนาดเท่าชื่อ */
function personNodes({ name, code }) {
  if (!name) return [el("span", "rvw-name is-code", code)];
  return [el("span", "rvw-name", name), el("span", "rvw-code", code)];
}

const wall = $("wall");
const wallItems = new Map(); // รหัส → {node, key}
const more = el("li", "rvw-more");
let wallKey = "";

function renderWall() {
  const people = state?.people ?? [];
  const winners = new Map(state ? visibleWinners(state).map((w) => [w.code, w.no]) : []);
  const fresh = new Set(state?.fresh);
  const codes = new Set(people.map((p) => p.code));
  const nodes = people.map((p) => {
    const no = winners.get(p.code);
    const key = JSON.stringify([p.name, no ?? 0]);
    let item = wallItems.get(p.code);
    if (!item) {
      item = { node: el("li", "rvw-person"), key: "" };
      wallItems.set(p.code, item);
      if (fresh.has(p.code)) {
        item.node.classList.add("is-new");
        item.node.addEventListener("animationend", () => item.node.classList.remove("is-new"), { once: true });
      }
    }
    if (item.key !== key) {
      item.key = key;
      item.node.classList.toggle("is-winner", no !== undefined);
      item.node.replaceChildren(...personNodes(p));
      if (no !== undefined) {
        const badge = el("span", "rvw-badge", String(no));
        badge.prepend(el("span", "visually-hidden", "ผู้โชคดีคนที่ "));
        item.node.prepend(badge);
      }
    }
    return item.node;
  });
  for (const [code, { node }] of wallItems) {
    if (codes.has(code)) continue;
    node.remove();
    wallItems.delete(code);
  }
  // คนใหม่ต่อท้ายเสมอ (ลำดับส่งครั้งแรก) จึงไม่ย้ายโหนดเดิม ภาพเคลื่อนไหวที่กำลังเล่นไม่เริ่มใหม่
  if (more.parentNode !== wall) wall.prepend(more);
  for (const node of nodes) if (node.parentNode !== wall) wall.append(node);
  wall.hidden = people.length === 0;
  $("wall-empty").hidden = people.length !== 0;
  const nextKey = JSON.stringify([...people.map((p) => [p.code, p.name]), ...winners.keys()]);
  if (nextKey !== wallKey) {
    wallKey = nextKey;
    fit();
  }
}

/** ย่อชื่อให้ทุกคนอยู่ในการ์ดโดยไม่ต้องเลื่อน เล็กสุดแล้วยังล้น = แสดงคนล่าสุดและ «+ อีก N คน» */
function fit() {
  const people = state?.people ?? [];
  const nodes = people.map((p) => wallItems.get(p.code).node);
  const show = (shown) => {
    const cut = nodes.length - shown;
    nodes.forEach((node, i) => (node.hidden = i < cut));
    more.hidden = cut === 0;
    more.textContent = `+ อีก ${cut} คน`;
  };
  if (!wide.matches) {
    wall.style.removeProperty("--size");
    show(nodes.length);
    return;
  }
  const setSize = (size) => wall.style.setProperty("--size", `${size}vh`);
  const { size, shown } = fitWall({
    total: nodes.length,
    sizes: WALL_SIZES,
    fits: (candidate, count) => {
      setSize(candidate);
      show(count);
      return wall.scrollHeight <= wall.clientHeight;
    },
  });
  setSize(size);
  show(shown);
}

let winnersKey = "";
function renderWinners() {
  const winners = state ? visibleWinners(state) : [];
  const key = JSON.stringify(winners);
  if (key === winnersKey) return;
  winnersKey = key;
  const list = $("winners");
  list.replaceChildren(
    ...winners.map((w) => {
      const li = el("li", "rvw-winner");
      li.append(el("span", "rvw-badge", String(w.no)), ...personNodes(w));
      return li;
    }),
  );
  list.hidden = winners.length === 0;
  $("winners-empty").hidden = winners.length !== 0;
  fitWinners();
}

/** ผู้โชคดีเยอะจนล้นแถบ = ย่อชื่อลง แล้วเลื่อนไปที่คนล่าสุด */
function fitWinners() {
  const list = $("winners");
  list.classList.remove("is-many");
  list.classList.toggle("is-many", list.scrollHeight > list.clientHeight + 1);
  list.scrollTop = list.scrollHeight;
}

let unlockTimer = null;
function renderDraw() {
  const remaining = state?.remaining ?? 0;
  const button = $("draw-button");
  // ล็อกหลังปิดหน้าเฉลย: ใช้ aria-disabled เพื่อให้การกดระหว่างล็อกยังมาถึง draw() และเลื่อนเวลาปลดล็อก
  const locked = pressLock.left();
  button.setAttribute("aria-disabled", String(locked > 0));
  clearTimeout(unlockTimer);
  if (locked > 0) unlockTimer = setTimeout(renderDraw, locked + 1);
  button.disabled = drawing || revealing || remaining === 0;
  button.setAttribute("aria-busy", String(drawing));
  button.textContent = drawing ? "กำลังสุ่ม…" : "สุ่มผู้โชคดี";
  $("draw-left").textContent = !state ? "" : remaining ? `เหลือลุ้นอีก ${remaining} คน` : state.count ? "ได้รางวัลครบทุกคนแล้ว" : "ยังไม่มีคนส่งรีวิว";
}

function render() {
  $("screen-count").textContent = state ? String(state.count) : "–";
  renderWinners();
  renderDraw();
  renderWall();
}

// ---- สุ่ม ----
async function draw() {
  if (drawing || revealing || !state) return;
  if (!pressLock.press()) return renderDraw();
  const mine = session;
  drawing = true;
  $("draw-error").textContent = "";
  renderDraw();
  poller.stop(); // คำตอบโพลที่ถามไว้ก่อนสุ่มต้องไม่ทับผลสุ่ม
  const result = await callReviews(api, hostKey, "POST", {
    api: SCREEN_API, path: "api/screen/draw", body: { after: state.winners.length }, timeoutMs: TIMEOUT_MS,
  });
  if (mine !== session) return;
  drawing = false;
  poller.start();
  if (result.ok) return accept(result.data);
  if (result.reason === "wrong") return expire();
  // คำตอบอาจหายหลังเซิร์ฟเวอร์สุ่มไปแล้ว: โพลรอบหน้าหรือการกดซ้ำจะได้ผู้โชคดีคนเดิม (after) ไม่สุ่มเพิ่ม
  $("draw-error").textContent =
    result.reason === "offline" ? "เชื่อมต่อไม่ได้ กดสุ่มอีกครั้งได้ ผลจะไม่ซ้ำซ้อน" : result.message;
  renderDraw();
  poller.now();
}

// ---- เฉลยผู้โชคดี ----
const revealBox = $("reveal");
let wake = null; // ปลุกการเฉลยที่กำลังรอ (ปิด ออกจากระบบ หรือมีคนถัดไป)
let shown = null; // {winner, at} เมื่อเฉลยแล้ว
let stopConfetti = () => {};

const wait = (ms) =>
  new Promise((resolve) => {
    const timer = ms === null ? null : setTimeout(resolve, ms);
    wake = () => {
      clearTimeout(timer);
      resolve();
    };
  });

/** ชื่อบรรทัดเดียวให้ใหญ่ที่สุดที่พอดีความกว้างจอ */
function fitRevealName() {
  const name = $("reveal-name");
  const box = name.parentElement;
  const base = Math.min(innerHeight * 0.27, 300);
  box.style.fontSize = `${base}px`;
  const ratio = box.clientWidth / Math.max(1, name.offsetWidth);
  if (ratio < 1) box.style.fontSize = `${Math.floor(base * ratio * 0.98)}px`;
}

function showPerson(person) {
  $("reveal-name").textContent = person ? person.name || person.code : "• • •";
  $("reveal-code").textContent = person?.name ? person.code : "";
  fitRevealName();
}

function openReveal(winner) {
  shown = null;
  revealBox.classList.remove("is-shown");
  $("reveal-title").textContent = `กำลังสุ่มผู้โชคดีคนที่ ${winner.no}`;
  $("reveal-close").hidden = true;
  revealBox.hidden = false;
  $("page").inert = true;
  revealBox.focus();
}

function closeReveal() {
  stopConfetti();
  if (!revealBox.hidden) {
    revealBox.hidden = true;
    $("reveal-name").textContent = "";
    $("reveal-code").textContent = "";
    $("page").inert = false;
    pressLock.hold(CLOSE_LOCK_MS); // ปิดด้วยเหตุใดก็ตาม การกดที่ตั้งใจปิดต้องไม่กลายเป็นการสุ่ม
  }
  shown = null;
  wake?.();
}

/** เรียกทุกครั้งที่สถานะเปลี่ยน: ผลที่กำลังแสดงถูกล้างจากที่อื่น = ปิด · มีคนถัดไปและค้างนานพอแล้ว = ไปต่อ */
function revealStep() {
  if (!shown) return;
  const next = nextReveal(state).winner;
  if (!hasWinner(state, shown.winner) || (next && performance.now() - shown.at >= HOLD_MS)) wake?.();
}

async function playReveals() {
  if (revealing) return;
  const mine = session;
  const alive = () => mine === session;
  revealing = true;
  $("draw-error").textContent = "";
  for (;;) {
    const next = nextReveal(state);
    state = next.state;
    render();
    if (!next.winner) break;
    await playReveal(next.winner, alive);
    if (!alive()) break;
  }
  revealing = false;
  if (!alive()) {
    // ออกแล้วเข้าใหม่ระหว่างเฉลย: รอบใหม่เริ่มจากสถานะของตัวเอง
    renderDraw();
    if (state?.hidden.size) playReveals();
    return;
  }
  closeReveal();
  renderDraw();
  $("screen-heading").focus({ preventScroll: true }); // ไม่ใช่ปุ่มสุ่ม: Enter ที่กดย้ำต้องไม่สุ่มคนถัดไป
}

async function playReveal(winner, alive) {
  const gone = () => !alive() || !hasWinner(state, winner);
  openReveal(winner);
  if (!reducedMotion.matches) {
    const won = new Set(state.winners.map((w) => w.code));
    for (const frame of shuffleFrames(state.people.filter((p) => !won.has(p.code)), winner)) {
      showPerson(frame.person);
      await wait(frame.ms);
      if (gone()) return;
    }
  }
  const final = state.winners.find((w) => w.code === winner.code); // ชื่ออาจถูกแก้ระหว่างสลับ
  state = unveil(state, winner);
  shown = { winner, at: performance.now() };
  pressLock.hold(SHOWN_LOCK_MS);
  render();
  $("reveal-title").textContent = `ผู้โชคดีคนที่ ${final.no}`;
  revealBox.classList.add("is-shown");
  showPerson(final);
  $("reveal-close").hidden = false;
  $("reveal-close").focus();
  $("screen-live").textContent = `ผู้โชคดีคนที่ ${final.no} ${final.name ? `${final.name} ` : ""}รหัส ${final.code}`;
  if (!reducedMotion.matches) stopConfetti = launchConfetti({ pieces: 200, colors: CONFETTI });
  const timer = setTimeout(() => alive() && revealStep(), HOLD_MS + 50);
  await wait(null);
  clearTimeout(timer);
  stopConfetti();
}

function dismiss() {
  if (shown && pressLock.press()) wake?.();
}

// ---- เริ่ม ----
const { d, viewSize } = qrSvgPath(qrMatrix(REVIEW_URL));
$("screen-qr").setAttribute("viewBox", `0 0 ${viewSize} ${viewSize}`);
$("screen-qr").firstElementChild.setAttribute("d", d);

$("signin-form").addEventListener("submit", onSignin);
$("signin-reveal").addEventListener("click", () => {
  setReveal(keyInput.type === "password");
  keyInput.focus();
});
$("screen-logout").addEventListener("click", signOut);
$("draw-button").addEventListener("click", draw);
$("reveal-close").addEventListener("click", dismiss);
addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !event.repeat) dismiss();
});
for (const id of ["draw-button", "reveal-close"]) {
  // กดปุ่มบนแป้นค้าง: เบราว์เซอร์ส่ง click ซ้ำเรื่อย ๆ ไม่นับ
  $(id).addEventListener("keydown", (event) => {
    if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
  });
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  poller.now();
  wakeLock.refresh();
});
new ResizeObserver(() => fit()).observe(wall.parentElement);
addEventListener("resize", () => {
  fitWinners();
  if (!revealBox.hidden) fitRevealName();
});
document.fonts?.ready.then(() => {
  fitWinners();
  fit();
});
$("boot-note").remove();
$("loading-note").hidden = false;

async function boot() {
  const result = await restoreSession({ location, history, store, fetch: api, api: SCREEN_API });
  // เว็บที่ไม่มีจอรายชื่อ: อยู่ที่การ์ดเข้าสู่ระบบพร้อมเหตุผล ไม่โพลต่อ (กุญแจที่จำไว้ยังอยู่ /reviews ใช้ต่อได้)
  if (result.view === "signin" || result.message === SCREEN_API.missing) showSignin(result.message);
  else showScreen(result.key, result.data, result.message ?? "");
}

// วางลิงก์ #key=… ในแท็บที่เปิดหน้านี้อยู่แล้ว (เบราว์เซอร์ไม่โหลดหน้าใหม่เมื่อเปลี่ยนแค่ fragment)
addEventListener("hashchange", () => {
  if (new URLSearchParams(location.hash.slice(1)).has("key")) boot();
});
await boot();
