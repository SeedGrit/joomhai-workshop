// ตรรกะของจอรายชื่อ (/screen) ที่ไม่แตะ DOM เพื่อให้ทดสอบใน Node ได้ (test/review-screen.test.js)

/** ที่อยู่ใน QR: ตายตัว ไม่ขึ้นกับว่าเปิดจอจากที่ไหน */
export const REVIEW_URL = "https://review.menn.me/review";
export const POLL_MS = 2000;

/** ข้อความแทนชื่อของผู้โชคดีที่ไม่มีชื่อให้แสดง แยกเป็นสองวรรคสำหรับขึ้นบรรทัดใหม่ในหน้าเฉลย */
export const UNNAMED_WINNER = Object.freeze(["ผู้ร่วมรีวิว", "ที่ไม่ได้แสดงชื่อ"]);
export const winnerName = (winner) => winner.name || UNNAMED_WINNER.join("");

/** เพดานจำนวนผู้โชคดี เท่ากับจำนวนรีวิวที่รับได้ (MAX_REVIEWS ใน worker/reviews.js) */
export const MAX_LIMIT = 500;
/** ข้อความของจำนวนผู้โชคดี เซิร์ฟเวอร์ (worker/review-screen.js) ใช้ชุดเดียวกัน */
export const LIMIT_TEXT = Object.freeze({
  invalid: `ใส่จำนวนเต็ม 1–${MAX_LIMIT} หรือเว้นว่างไว้ถ้าไม่จำกัด`,
  low: (won) => `สุ่มไปแล้ว ${won} คน ตั้งต่ำกว่านี้ไม่ได้`,
  full: (limit) => `ครบ ${limit} คนตามที่ตั้งไว้แล้ว เพิ่มจำนวนแล้วสุ่มต่อได้`,
  unsaved: "กด «บันทึก» จำนวนผู้โชคดีก่อนสุ่ม",
  offline: "เชื่อมต่อไม่ได้ กด «บันทึก» อีกครั้ง",
  failed: "บันทึกจำนวนไม่สำเร็จ ลองอีกครั้ง",
});

/**
 * อ่านช่องจำนวนผู้โชคดี: ว่าง = null (ไม่จำกัด) รับเลขไทยและเลขอารบิก
 * @returns {{ok: true, limit: number | null} | {ok: false, error: string}}
 */
export function parseLimit(text) {
  const digits = text.trim().replace(/[๐-๙]/g, (c) => String(c.charCodeAt(0) - 0x0e50));
  if (digits === "") return { ok: true, limit: null };
  const limit = /^\d+$/.test(digits) ? Number(digits) : 0;
  return limit >= 1 && limit <= MAX_LIMIT ? { ok: true, limit } : { ok: false, error: LIMIT_TEXT.invalid };
}

/** ข้อความในช่องยังไม่ได้บันทึกไหม (เทียบเป็นตัวเลข ไม่ใช่รูปที่พิมพ์) */
export function isLimitDraft(text, saved) {
  const parsed = parseLimit(text);
  return !parsed.ok || parsed.limit !== saved;
}

/**
 * ข้อความที่ควรอยู่ในช่อง เมื่อ saved คือค่าที่บันทึกไว้ตอนนี้ (อาจเพิ่งเปลี่ยนจากอีกจอ)
 * from = ค่าที่บันทึกไว้ตอนเริ่มพิมพ์ undefined = ยังไม่ได้พิมพ์ จึงตามเซิร์ฟเวอร์เสมอ
 * พิมพ์แล้วและโฟกัสยังอยู่ = ไม่ทับ แม้บังเอิญเท่าค่าที่บันทึก («1» ระหว่างพิมพ์ «15») · ออกจากช่องแล้ว = คงไว้เฉพาะที่แก้จริง
 */
export function limitText(text, { from, saved, focused }) {
  if (from !== undefined && (focused || (isLimitDraft(text, from) && isLimitDraft(text, saved)))) return text;
  return saved === null ? "" : String(saved);
}

const winnerKey = (w) => `${w.no}:${w.id}`;

/**
 * @typedef {{id: number, name: string}} Person  id ไว้แยกคนเท่านั้น ห้ามแสดงบนจอ
 * @typedef {Person & {no: number}} Winner       name = "" เมื่อไม่มีชื่อให้แสดง
 * @typedef {Object} ScreenState
 * @property {number} count         ทุกคนที่ส่งรีวิว รวมคนที่ไม่ได้แสดงชื่อ
 * @property {number} remaining
 * @property {Person[]} people      เฉพาะคนที่มีชื่อให้แสดง
 * @property {Winner[]} winners     ผู้โชคดีทั้งหมดที่เซิร์ฟเวอร์บอก (จำนวนนี้คือ after ตอนสุ่ม)
 * @property {number | null} limit  จำนวนผู้โชคดีที่ตั้งไว้ null = ไม่จำกัด
 * @property {Set<string>} hidden   ผู้โชคดีที่ยังไม่ได้เฉลยบนจอนี้ ห้ามแสดงที่ไหนเลย
 * @property {number[]} fresh       id ของชื่อที่เพิ่งขึ้นจอรอบนี้ (ชื่อเด้งเข้า)
 * @property {boolean} reset        รีวิวชุดก่อนถูกล้าง id ถูกใช้ซ้ำกับคนใหม่ ห้ามเอาของเดิมมาปน
 */

/**
 * รับสถานะใหม่จากเซิร์ฟเวอร์ (โพลหรือคำตอบของการสุ่ม) prev = null คือโหลดครั้งแรก: ไม่มีคนใหม่ ไม่เฉลยย้อนหลัง
 * @param {ScreenState | null} prev
 * @returns {ScreenState}
 */
export function applyState(prev, { count, remaining, people, winners, limit = null }) {
  // รีวิวลบทีละรายการไม่ได้ จำนวนลดลง = ล้างทั้งหมดแล้วเริ่มใหม่
  const reset = prev !== null && count < prev.count;
  const old = reset ? null : prev;
  const known = new Set(old?.winners.map(winnerKey));
  const seen = new Set(old?.people.map((p) => p.id));
  const hidden = prev ? winners.map(winnerKey).filter((key) => !known.has(key) || old.hidden.has(key)) : [];
  return {
    count, remaining, people, winners, limit, reset,
    hidden: new Set(hidden),
    fresh: prev ? people.map((p) => p.id).filter((id) => !seen.has(id)) : [],
  };
}

/** ผู้โชคดีที่แสดงบนจอได้แล้ว */
export const visibleWinners = (state) => state.winners.filter((w) => !state.hidden.has(winnerKey(w)));

/** สุ่มครบจำนวนที่ตั้งไว้แล้ว (นับคนที่ยังไม่เฉลยด้วย ใช้ปิดปุ่ม) */
export const isFull = (state) => state.limit !== null && state.winners.length >= state.limit;

/** ข้อความใต้ปุ่มสุ่ม แยกเป็นวรรค นับเฉพาะคนที่เฉลยบนจอนี้แล้ว จึงไม่บอกผลก่อนเฉลย */
export function progressText(state) {
  if (!state) return [];
  const { count, remaining, limit } = state; // remaining ลดตั้งแต่ก่อนเฉลย ห้ามใช้บอกว่าครบทุกคน
  if (!count) return ["ยังไม่มีคนส่งรีวิว"];
  const won = visibleWinners(state).length;
  const everyone = won >= count ? ["ได้รางวัลครบทุกคนแล้ว"] : [];
  if (limit === null) return won < count ? [`เหลือลุ้นอีก ${count - won} คน`] : everyone;
  if (won < limit) return [...everyone, `ได้แล้ว ${won} จาก ${limit} คน`];
  return [`ครบ ${limit} คนแล้ว`, ...(remaining ? ["เพิ่มจำนวนแล้วสุ่มต่อได้"] : everyone)];
}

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
  const pool = people.filter((p) => p.id !== winner.id);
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
