// วงล้อชื่อ: ส่วนที่เป็นฟังก์ชันล้วน (เทสต์ใน Node ได้) ไม่แตะ DOM
// วงล้อเป็นแค่การแสดง ผู้ได้รางวัลถูกเลือกไว้ก่อนแล้ว ลำดับที่สร้างจบที่ผู้ได้รางวัลเสมอ

/** เวลาที่วงล้อหมุนจนหยุด (มิลลิวินาที) */
export const REEL_MS = 3000;
/** เพดานเวลาของการแสดงผลทั้งหมด เกินนี้ประกาศผลทันทีไม่ว่าอะไรเกิดขึ้น */
export const REVEAL_LIMIT_MS = 4500;
/** จำนวนช่องในวงล้อ (รวมช่องสุดท้ายที่เป็นผู้ได้รางวัล) */
export const REEL_STEPS = 30;

/**
 * เลือกโหมดการแสดงผล
 * - ตั้งค่าลดการเคลื่อนไหว: แสดงทันที ไม่มีวงล้อ ไม่มี confetti
 * - แท็บซ่อนอยู่: แสดงทันที (ไม่มีใครดู และตัวจับเวลาของแท็บที่ซ่อนถูกชะลอ)
 * - ผู้มีสิทธิ์คนเดียว: ไม่ต้องหมุน แต่ยังฉลองได้
 * @param {{reducedMotion?: boolean, hidden?: boolean, nameCount?: number}} input
 * @returns {{mode: "instant" | "reel", reel: boolean, confetti: boolean}}
 */
export function revealMode({ reducedMotion = false, hidden = false, nameCount = 0 } = {}) {
  if (reducedMotion || hidden) return { mode: "instant", reel: false, confetti: false };
  if (nameCount < 2) return { mode: "instant", reel: false, confetti: true };
  return { mode: "reel", reel: true, confetti: true };
}

/**
 * ลำดับชื่อที่วงล้อแสดง จบที่ผู้ได้รางวัลเสมอ ชื่อติดกันไม่ซ้ำ (ถ้ามีชื่อให้เลือกมากกว่าหนึ่งแบบ)
 * @param {string[]} names  ชื่อของผู้มีสิทธิ์ ณ ตอนสุ่ม
 * @param {string} winner  ชื่อผู้ได้รางวัลที่ถูกเลือกไว้แล้ว
 * @param {{random?: () => number, steps?: number}} [options]  random คืน 0 ≤ x < 1
 * @returns {string[]}
 */
export function reelSequence(names, winner, { random = Math.random, steps = REEL_STEPS } = {}) {
  const pool = Array.isArray(names) ? names.filter((n) => typeof n === "string") : [];
  const distinct = new Set(pool);
  if (pool.length < 2 || (distinct.size < 2 && distinct.has(winner))) return [winner];
  const pick = () => pool[Math.min(pool.length - 1, Math.max(0, Math.floor(random() * pool.length)))];
  // สร้างจากท้ายไปหน้า: ช่องสุดท้ายคือผู้ได้รางวัล แต่ละช่องต้องไม่ซ้ำกับช่องถัดไป
  // (ช่องก่อนสุดท้ายจึงไม่ใช่ผู้ได้รางวัล วงล้อเห็นชัดว่าขยับมาหยุดที่ชื่อนี้)
  const seq = [winner];
  for (let i = 1; i < Math.max(2, steps); i++) {
    const next = seq[0];
    let name = pick();
    for (let tries = 0; name === next && tries < 8; tries++) name = pick();
    if (name === next) name = pool.find((n) => n !== next) ?? name;
    seq.unshift(name);
  }
  return seq;
}

// สระบน สระล่าง และวรรณยุกต์ของไทยไม่กินที่ในแนวนอน
const THAI_MARKS = /[ัิ-ฺ็-๎]/g;

/**
 * คลาสขนาดของชื่อ ให้ชื่อยาวยังพอดีจอ: "" | "is-long" | "is-xlong"
 * @param {string} name
 */
export function nameFit(name) {
  const width = Array.from(String(name ?? "").replace(THAI_MARKS, "")).length;
  if (width > 16) return "is-xlong";
  if (width > 12) return "is-long";
  return "";
}

/**
 * รอ promise ไม่เกิน ms มิลลิวินาที: คืน "done" เมื่อจบ (สำเร็จหรือพัง) หรือ "timeout" เมื่อครบเวลา
 * @param {Promise<unknown>} promise
 * @param {number} ms
 * @returns {Promise<"done" | "timeout">}
 */
export function settleWithin(promise, ms) {
  let timer;
  const limit = new Promise((resolve) => {
    timer = setTimeout(() => resolve("timeout"), ms);
  });
  const done = Promise.resolve(promise).then(() => "done", () => "done");
  return Promise.race([done, limit]).finally(() => clearTimeout(timer));
}
