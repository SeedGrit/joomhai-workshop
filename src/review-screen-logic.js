// ตรรกะของจอรายชื่อ (/screen) ที่ไม่แตะ DOM เพื่อให้ทดสอบใน Node ได้ (test/review-screen.test.js)

/** ที่อยู่ใน QR: ตายตัว ไม่ขึ้นกับว่าเปิดจอจากที่ไหน */
export const REVIEW_URL = "https://review.menn.me/review";
export const POLL_MS = 2000;

const winnerKey = (w) => `${w.no}:${w.code}`;

/**
 * @typedef {{code: string, name: string}} Person
 * @typedef {Person & {no: number}} Winner
 * @typedef {Object} ScreenState
 * @property {number} count
 * @property {number} remaining
 * @property {Person[]} people
 * @property {Winner[]} winners     ผู้โชคดีทั้งหมดที่เซิร์ฟเวอร์บอก (จำนวนนี้คือ after ตอนสุ่ม)
 * @property {Set<string>} hidden   ผู้โชคดีที่ยังไม่ได้เฉลยบนจอนี้ ห้ามแสดงที่ไหนเลย
 * @property {string[]} fresh       รหัสของคนที่เพิ่งเข้ามารอบนี้ (ชื่อเด้งเข้า)
 */

/**
 * รับสถานะใหม่จากเซิร์ฟเวอร์ (โพลหรือคำตอบของการสุ่ม) prev = null คือโหลดครั้งแรก: ไม่มีคนใหม่ ไม่เฉลยย้อนหลัง
 * @param {ScreenState | null} prev
 * @returns {ScreenState}
 */
export function applyState(prev, { count, remaining, people, winners }) {
  const known = new Set(prev?.winners.map(winnerKey));
  const seen = new Set(prev?.people.map((p) => p.code));
  const hidden = prev ? winners.map(winnerKey).filter((key) => !known.has(key) || prev.hidden.has(key)) : [];
  return {
    count, remaining, people, winners,
    hidden: new Set(hidden),
    fresh: prev ? people.map((p) => p.code).filter((code) => !seen.has(code)) : [],
  };
}

/** ผู้โชคดีที่แสดงบนจอได้แล้ว */
export const visibleWinners = (state) => state.winners.filter((w) => !state.hidden.has(winnerKey(w)));

export const hasWinner = (state, winner) => state.winners.some((w) => winnerKey(w) === winnerKey(winner));

export function unveil(state, winner) {
  const hidden = new Set(state.hidden);
  hidden.delete(winnerKey(winner));
  return { ...state, hidden };
}

/** คนที่ต้องเฉลยต่อไป: ค้างหลายคน (จอหลุดไปนาน) เฉลยเฉพาะคนล่าสุด คนก่อนหน้าขึ้นรายการเลย */
export function nextReveal(state) {
  const pending = state.winners.filter((w) => state.hidden.has(winnerKey(w)));
  const winner = pending.pop() ?? null;
  return { state: pending.reduce(unveil, state), winner };
}

/**
 * ชื่อที่สลับก่อนเฉลย รวมประมาณ 3 วินาที ช้าลงเรื่อย ๆ ไม่มีผู้โชคดีตัวจริงปน (person = null เมื่อไม่มีคนอื่นให้สลับ)
 * Math.random ใช้แค่ภาพเคลื่อนไหว ผลจริงมาจากเซิร์ฟเวอร์แล้ว
 * @returns {{person: Person | null, ms: number}[]}
 */
export function shuffleFrames(people, winner, { random = Math.random } = {}) {
  const pool = people.filter((p) => p.code !== winner.code);
  const frames = [];
  let last = -1;
  for (let i = 0; i < 19; i++) {
    let index = Math.floor(random() * pool.length);
    if (index === last && pool.length > 1) index = (index + 1) % pool.length;
    last = index;
    frames.push({ person: pool[index] ?? null, ms: Math.round(60 * 1.1 ** i) });
  }
  return frames;
}

/**
 * เลือกขนาดตัวอักษรของรายชื่อ: ใหญ่สุดที่ทุกคนพอดี ถ้าเล็กสุดแล้วยังล้น แสดงเฉพาะคนล่าสุดเท่าที่พอดี
 * @param {{total: number, sizes: number[], fits: (size: number, shown: number) => boolean}} options  sizes เรียงใหญ่ไปเล็ก
 * @returns {{size: number, shown: number}}
 */
export function fitWall({ total, sizes, fits }) {
  if (total === 0) return { size: sizes[0], shown: 0 };
  for (const size of sizes) if (fits(size, total)) return { size, shown: total };
  const size = sizes.at(-1);
  let low = 1;
  let high = Math.max(1, total - 1);
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(size, middle)) low = middle;
    else high = middle - 1;
  }
  return { size, shown: low };
}

/**
 * โพลทีละคำขอ: ตั้งรอบถัดไปเมื่อรอบนี้จบ (สำเร็จหรือไม่ก็ตาม)
 * stop() ทิ้งคำตอบที่ยังไม่กลับมา ใช้ตอนกำลังสุ่ม เพื่อไม่ให้สถานะก่อนสุ่มทับผลสุ่ม
 */
export function createPoller({
  load, onResult, delay = POLL_MS,
  setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (timer) => clearTimeout(timer),
}) {
  let running = false;
  let busy = false;
  let generation = 0;
  let timer = null;

  function schedule() {
    clearTimer(timer);
    timer = running ? setTimer(tick, delay) : null;
  }
  async function tick() {
    if (!running || busy) return; // คำขอที่ค้างอยู่จะตั้งรอบถัดไปเองเมื่อจบ
    clearTimer(timer);
    busy = true;
    const mine = generation;
    try {
      const result = await load();
      if (mine === generation) onResult(result);
    } catch {
      // รอบนี้พลาด รอบหน้าลองใหม่
    } finally {
      busy = false;
      schedule();
    }
  }
  return {
    start() {
      running = true;
      schedule();
    },
    stop() {
      running = false;
      generation++;
      schedule();
    },
    /** โพลเดี๋ยวนี้ ไม่รอรอบ (ถ้าไม่มีคำขอค้างอยู่) */
    now: tick,
  };
}

export const SHOWN_LOCK_MS = 1000; // หลังชื่อผู้โชคดีขึ้น ยังปิดไม่ได้
export const CLOSE_LOCK_MS = 1200; // หลังหน้าเฉลยปิด ยังสุ่มต่อไม่ได้
export const QUIET_MS = 600; // กดระหว่างล็อก ต้องเว้นจังหวะเท่านี้ก่อน

/**
 * กันการกดรัวสุ่มเกิน: ใช้ตัวเดียวกันทั้งปุ่มปิดและปุ่มสุ่ม เพราะการกดรัวไหลจากปุ่มหนึ่งไปอีกปุ่ม
 * กดระหว่างล็อก = ไม่นับ และเลื่อนเวลาปลดล็อกออกไป การกดรัวต่อเนื่องจึงไม่ผ่านแม้พ้นเวลาแล้ว
 */
export function createPressLock({ now = () => performance.now(), quiet = QUIET_MS } = {}) {
  let until = -Infinity;
  const extend = (ms) => (until = Math.max(until, now() + ms));
  return {
    hold: extend,
    /** เวลาที่เหลือก่อนปลดล็อก (ms) */
    left: () => Math.max(0, until - now()),
    /** กดหนึ่งครั้ง: true = ใช้ได้ */
    press() {
      if (now() >= until) return true;
      extend(quiet);
      return false;
    },
  };
}

/**
 * กันจอพักระหว่างเปิดจอ (Screen Wake Lock) เบราว์เซอร์ปล่อยเองเมื่อซ่อนแท็บ จึงต้อง refresh() เมื่อกลับมา
 * @param {() => Promise<any>} request  ขอไม่ได้ (ไม่รองรับ แบตต่ำ) = ข้ามไป จอยังใช้ได้ตามปกติ
 */
export function createWakeLock(request) {
  let wanted = false;
  let pending = false;
  let held = null;

  async function refresh() {
    if (!wanted || pending || held) return;
    pending = true;
    try {
      const lock = await request();
      if (wanted) {
        held = lock;
        lock.addEventListener("release", () => {
          if (held === lock) held = null;
        });
      } else await lock.release();
    } catch {
      // ไม่ได้ก็ไม่เป็นไร
    } finally {
      pending = false;
    }
  }
  return {
    on() {
      wanted = true;
      refresh();
    },
    off() {
      wanted = false;
      held?.release().catch(() => {});
      held = null;
    },
    refresh,
  };
}
