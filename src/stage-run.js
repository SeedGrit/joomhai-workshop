// จอสุ่มของจอเวที (ดีไซน์ YWC21): QR เลื่อนออกทางขวา รายชื่อผู้ร่วมสนุกทั้งหมดขึ้นเป็นตาราง
// ไฮไลต์กระโดดไปมาระหว่างผู้มีสิทธิ์ ค่อย ๆ ชะลอ แล้วหยุดที่ผู้ได้รางวัลราว 5 วินาที
// การวิ่งเป็นแค่การแสดง: ผู้ได้รางวัลถูกเลือกและบันทึกโดย src/stage-draw.js ไว้ก่อนแล้ว
// ลำดับไฮไลต์จบที่หมายเลขของผู้ได้รางวัลเสมอ และกระโดดเฉพาะผู้ที่โค้ดที่ใช้อยู่บอกว่ามีสิทธิ์
// ส่วนบนเป็นฟังก์ชันล้วน (เทสต์ใน Node ได้) ส่วนล่าง playRun วาดลงกล่องผล (#winner)
import { settleWithin } from "./reel.js";

/** เวลาที่ไฮไลต์วิ่งจนหยุดที่ผู้ได้รางวัล (มิลลิวินาที) */
export const RUN_MS = 4800;
/** ค้างที่ผู้ได้รางวัลในตารางก่อนเปลี่ยนเป็นการ์ดประกาศ */
export const RUN_HOLD_MS = 800;
/** เพดานเวลาทั้งหมด เกินนี้ประกาศผลทันทีไม่ว่าอะไรเกิดขึ้น */
export const RUN_LIMIT_MS = 8000;
/** ช่วงห่างระหว่างไฮไลต์: เริ่มเร็ว แล้วชะลอแบบยกกำลัง 3.5 ตามเวลาที่ผ่านไป */
const STEP_FIRST_MS = 90;
const STEP_SLOWDOWN_MS = 520;

// สระบน สระล่าง และวรรณยุกต์ของไทยไม่กินที่ในแนวนอน
const THAI_MARKS = /[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/g;

/** ความกว้างของชื่อเป็นจำนวนตัวที่กินที่ (ใช้ย่อขนาดชื่อยาวให้พอดีจอ) อย่างน้อย 1 */
export function nameWidth(name) {
  return Math.max(1, Array.from(String(name ?? "").replace(THAI_MARKS, "")).length);
}

/**
 * @typedef {{id: string, name: string, eligible: boolean}} DrawCell
 */

/**
 * ช่องในตารางสุ่ม: ผู้ร่วมสนุกทุกคนตามลำดับที่เข้าร่วม ติดป้ายว่าใครมีสิทธิ์ตามโค้ดที่ใช้อยู่
 * ผู้มีสิทธิ์ที่ไม่อยู่ในรายชื่อสด (โค้ดที่วางสร้างขึ้นเอง) ต่อท้าย และมีผู้ได้รางวัลในตารางเสมอ
 * หมายเลขซ้ำเหลือช่องเดียว ชื่อเล่นซ้ำกันได้ (แยกด้วยหมายเลข)
 * @param {{id: string, name: string}[]} entries  รายชื่อสด
 * @param {{id: string, name: string}[]} eligible  ผู้มีสิทธิ์ ณ ตอนสุ่ม
 * @param {{id: string, name: string}} winner
 * @returns {DrawCell[]}
 */
export function drawCells(entries, eligible, winner) {
  const okIds = new Set((Array.isArray(eligible) ? eligible : []).map((p) => String(p?.id)));
  okIds.add(String(winner.id));
  const cells = [];
  const seen = new Set();
  const add = (p) => {
    const id = String(p?.id);
    if (seen.has(id)) return;
    seen.add(id);
    cells.push({ id, name: String(p?.name ?? ""), eligible: okIds.has(id) });
  };
  for (const p of Array.isArray(entries) ? entries : []) add(p);
  for (const p of Array.isArray(eligible) ? eligible : []) add(p);
  add(winner);
  return cells;
}

/**
 * เวลาของไฮไลต์แต่ละครั้ง (ms นับจากเริ่ม) ครั้งสุดท้ายอยู่ที่ประมาณ duration
 * @param {number} duration
 * @returns {number[]}
 */
export function runTimes(duration = RUN_MS) {
  const times = [];
  let t = 0;
  for (;;) {
    times.push(Math.round(t));
    if (t >= duration) break;
    const next = t + STEP_FIRST_MS + STEP_SLOWDOWN_MS * (t / duration) ** 3.5;
    // ครั้งสุดท้ายลงพอดี duration ถ้าช่วงที่เหลือสั้นกว่าครึ่งช่วงปกติ
    t = duration - next < (next - t) / 2 ? duration : next;
  }
  return times;
}

/**
 * ลำดับไฮไลต์: กระโดดเฉพาะช่องของผู้มีสิทธิ์ ช่องติดกันไม่ซ้ำ จบที่ช่องของผู้ได้รางวัลเสมอ
 * (ช่องก่อนสุดท้ายไม่ใช่ผู้ได้รางวัล เห็นชัดว่าขยับมาหยุดที่คนนี้)
 * @param {DrawCell[]} cells
 * @param {string} winnerId
 * @param {{random?: () => number, duration?: number}} [options]  random คืน 0 ≤ x < 1
 * @returns {{index: number, at: number}[]}
 */
export function highlightSteps(cells, winnerId, { random = Math.random, duration = RUN_MS } = {}) {
  const target = cells.findIndex((c) => c.id === String(winnerId));
  if (target < 0) return [];
  const pool = [];
  cells.forEach((c, i) => c.eligible && pool.push(i));
  if (pool.length < 2) return [{ index: target, at: 0 }];
  const pick = () => pool[Math.min(pool.length - 1, Math.max(0, Math.floor(random() * pool.length)))];
  const times = runTimes(duration);
  // สร้างจากท้ายไปหน้า: ช่องสุดท้ายคือผู้ได้รางวัล แต่ละช่องต้องไม่ซ้ำกับช่องถัดไป
  const order = [target];
  for (let i = 1; i < times.length; i++) {
    const next = order[0];
    let index = pick();
    for (let tries = 0; index === next && tries < 8; tries++) index = pick();
    if (index === next) index = pool.find((p) => p !== next);
    order.unshift(index);
  }
  return order.map((index, i) => ({ index, at: times[i] }));
}

/**
 * ขนาดตาราง: จอใหญ่ 6 คอลัมน์ มือถือ 4 คอลัมน์ คนเยอะเพิ่มคอลัมน์ให้แถวไม่ล้นจอ
 * @param {number} count
 * @param {{narrow?: boolean}} [options]
 * @returns {{cols: number, rows: number}}
 */
export function gridShape(count, { narrow = false } = {}) {
  const n = Math.max(1, count);
  const base = narrow ? 4 : 6;
  const maxRows = narrow ? 10 : 7;
  const cols = Math.min(narrow ? 6 : 12, Math.max(base, Math.ceil(n / maxRows)));
  return { cols, rows: Math.ceil(n / cols) };
}

// ---- ส่วนที่แตะ DOM ----

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * วิ่งไฮไลต์ในกล่องผลจนหยุดที่ผู้ได้รางวัล resolve เสมอ (ไม่ reject) ภายใน RUN_LIMIT_MS
 * แท็บถูกซ่อนระหว่างวิ่ง: ข้ามไปที่ผู้ได้รางวัลทันที
 * @param {HTMLElement} box  กล่องผล (#winner)
 * @param {{entries: {id: string, name: string}[], eligible: {id: string, name: string}[], winner: {id: string, name: string}, winners?: {id: string, name: string}[], kind: string}} reveal
 * @param {AbortSignal} signal
 */
export async function playRun(box, { entries, eligible, winner, winners = [winner], kind }, signal) {
  const cells = drawCells(entries, eligible, winner);
  const steps = highlightSteps(cells, winner.id);
  const narrow = typeof matchMedia === "function" && matchMedia("(max-width: 760px)").matches;
  const { cols, rows } = gridShape(cells.length, { narrow });

  const title = el("h2", "draw-title", kind === "rehearsal" ? "กำลังลุ้นรางวัล · รอบซ้อม" : "กำลังลุ้นรางวัล");
  const intro = el("div", "draw-intro");
  const kicker = el("p", "draw-kicker", "เวิร์กชอปจุ่มให้ ");
  kicker.append(el("span", "", "Joomhai"));
  kicker.lastChild.lang = "en";
  intro.append(kicker, title);
  const list = el("ul", "draw-names");
  list.style.setProperty("--cols", String(cols));
  list.style.setProperty("--rows", String(rows));
  const items = cells.map((cell) => {
    const li = el("li", cell.eligible ? "" : "is-out");
    li.title = `${cell.id} ${cell.name}`;
    li.append(el("span", "draw-name", cell.name));
    return li;
  });
  list.append(...items);
  const run = el("div", "draw-run");
  run.append(intro, list);
  box.classList.add("is-running");
  box.setAttribute("aria-busy", "true");
  box.replaceChildren(run);

  let stopListening = () => {};
  const interrupted = new Promise((resolve) => {
    const onChange = () => document.hidden && resolve();
    document.addEventListener("visibilitychange", onChange);
    signal.addEventListener("abort", resolve, { once: true });
    stopListening = () => {
      document.removeEventListener("visibilitychange", onChange);
      signal.removeEventListener("abort", resolve);
    };
  });

  let lit = -1;
  const light = (index) => {
    if (lit >= 0) items[lit].classList.remove("is-lit");
    items[index]?.classList.add("is-lit");
    lit = index;
  };

  let done = false;
  const animate = new Promise((resolve) => {
    // รอให้ตารางเข้ามาก่อน (QR เลื่อนออก) แล้วจึงเริ่มวิ่ง
    const start = performance.now() + 350;
    let next = 0;
    const tick = (now) => {
      if (done) return resolve();
      while (next < steps.length && now - start >= steps[next].at) light(steps[next++].index);
      if (next >= steps.length) return resolve();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  try {
    await settleWithin(Promise.race([animate, interrupted]), RUN_LIMIT_MS);
  } finally {
    done = true;
    stopListening();
  }
  if (!signal.aborted && box.contains(run)) {
    // หยุดที่ผู้ได้รางวัลเสมอ ไม่ว่าจะวิ่งครบหรือถูกตัด
    const winnerIds = new Set(winners.map(({ id }) => String(id)));
    if (lit >= 0) items[lit].classList.remove("is-lit");
    cells.forEach((cell, index) => {
      if (winnerIds.has(cell.id)) items[index].classList.add("is-winner");
    });
    title.textContent = winners.length === 1 ? `ผู้ได้รางวัลคือ ${winner.name}` : `ได้ผู้โชคดีครบ ${winners.length} คนแล้ว`;
    box.removeAttribute("aria-busy");
  }
  if (!signal.aborted && !document.hidden) await wait(RUN_HOLD_MS);
  if (box.contains(run)) box.classList.remove("is-running");
}
