// จอรอของจอเวที (ดีไซน์ YWC21): ชื่อเล่นล่าสุด 4 คอลัมน์ × 4 แถว ใช้ทั้งจอสาธารณะและจอวิทยากร
// ชื่อใหม่ลอยขึ้นจากด้านล่างทีละชื่อ สลับคอลัมน์ มีประกายสั้น ๆ และดันชื่อเก่าในคอลัมน์เดียวกันขึ้นจนจางหาย
// ส่วนบนเป็นฟังก์ชันล้วน (เทสต์ใน Node ได้) ส่วนล่าง createNameGrid วาดลง <ul> แบบผูกกับหมายเลข:
// ชื่อเดิมใช้ element เดิม จึงไม่เล่นซ้ำทุกรอบถาม ผู้ใช้ที่ตั้งลดการเคลื่อนไหวเห็นชื่อขึ้นทันทีไม่มีประกาย
// ตัวนับ (#count) นับทุกคนเสมอ ตารางนี้แสดงแค่ชื่อล่าสุด
import { nameWidth } from "./stage-run.js";

export const NAME_COLUMNS = 4;
export const NAME_ROWS = 4;
/** ชื่อใหม่ที่เข้ามาพร้อมกันหลายคนขึ้นห่างกันเท่านี้ (ms) */
export const NAME_STEP_MS = 650;
/** ค้างคิวเกินนี้ ข้ามชื่อเก่าในคิวไปเลย (ไม่ให้จอตามหลังห้องนาน) */
export const NAME_BACKLOG_MAX = 6;

/**
 * คอลัมน์ของชื่อหนึ่ง: ตามเลขในหมายเลข (L001 → 0, L002 → 1, ...) ชื่อใหม่จึงสลับคอลัมน์ไปเรื่อย ๆ
 * และไม่ย้ายคอลัมน์เมื่อมีคนถูกลบ หมายเลขที่ไม่มีเลขใช้ลำดับในรายชื่อแทน
 * @param {{id: string}} entry
 * @param {number} index  ลำดับในรายชื่อสด
 * @param {number} columns
 */
export function columnOf(entry, index, columns = NAME_COLUMNS) {
  const digits = /(\d+)\s*$/.exec(String(entry?.id ?? ""));
  const n = digits ? Number(digits[1]) - 1 : index;
  return ((Number.isFinite(n) ? n : index) % columns + columns) % columns;
}

/**
 * @typedef {{id: string, name: string, col: number, pos: number, latest: boolean}} NameSlot
 */

/**
 * ชื่อที่จอรอแสดง: แต่ละคอลัมน์แสดงชื่อล่าสุดของคอลัมน์นั้นไม่เกิน rows ชื่อ pos 0 คือแถวล่างสุด (ใหม่สุดในคอลัมน์)
 * ไม่แก้อาร์เรย์ที่ส่งเข้าไป
 * @param {{id: string, name: string}[]} entries  รายชื่อสดเรียงตามลำดับที่เข้าร่วม
 * @param {{columns?: number, rows?: number}} [options]
 * @returns {NameSlot[]}
 */
export function planNameGrid(entries, { columns = NAME_COLUMNS, rows = NAME_ROWS } = {}) {
  const list = Array.isArray(entries) ? entries : [];
  const depth = new Array(columns).fill(0);
  const slots = [];
  for (let i = list.length - 1; i >= 0; i--) {
    const entry = list[i];
    const col = columnOf(entry, i, columns);
    const pos = depth[col]++;
    if (pos < rows) slots.push({ id: String(entry.id), name: String(entry.name ?? ""), col, pos, latest: i === list.length - 1 });
  }
  return slots;
}

/**
 * ขั้นถัดไปของคิว: รายชื่อที่จอแสดงอยู่ (shown) ตามรายชื่อจริง (target) ทีละชื่อ
 * ชื่อที่ถูกลบหายทันที ชื่อใหม่เพิ่มทีละหนึ่งชื่อตามลำดับที่เข้าร่วม (ค้างเกิน backlog ข้ามชื่อเก่าในคิว)
 * @param {{id: string}[]} shown
 * @param {{id: string}[]} target
 * @param {{backlog?: number}} [options]
 * @returns {{next: {id: string}[], added: string|null, waiting: number}}
 */
export function nextNameStep(shown, target, { backlog = NAME_BACKLOG_MAX } = {}) {
  const shownIds = new Set(shown.map((e) => String(e.id)));
  const pending = target.filter((e) => !shownIds.has(String(e.id)));
  if (pending.length === 0) return { next: target.slice(), added: null, waiting: 0 };
  // คิวยาวเกิน: ชื่อเก่าในคิวขึ้นพร้อมกันโดยไม่เล่นภาพ เหลือเฉพาะชื่อท้าย ๆ ที่ลอยขึ้นทีละชื่อ
  const skip = Math.max(0, pending.length - backlog);
  const take = new Set([...shownIds, ...pending.slice(0, skip + 1).map((e) => String(e.id))]);
  return {
    next: target.filter((e) => take.has(String(e.id))),
    added: String(pending[skip].id),
    waiting: pending.length - skip - 1,
  };
}

// ---- ส่วนที่แตะ DOM ----

/** ชื่อที่ถูกดันออกด้านบนจางหายภายในเวลานี้ แล้วค่อยลบออก */
const LEAVE_MS = 800;
const SPARKLE_MS = 1400;
const SPARKLES = 5;

/**
 * ตัววาดจอรอลง <ul> ตัวเดียวที่ทั้งจอสาธารณะและจอวิทยากรใช้
 * @param {HTMLUListElement} list
 * @param {{columns?: number, rows?: number}} [options]
 */
export function createNameGrid(list, { columns = NAME_COLUMNS, rows = NAME_ROWS } = {}) {
  /** @type {{id: string, name: string}[] | null} */
  let shown = null;
  /** @type {{id: string, name: string}[]} */
  let target = [];
  let timer = 0;
  const reduceMotion = () => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  /** @type {Map<string, HTMLLIElement>} */
  const items = new Map();

  function make(slot) {
    const li = document.createElement("li");
    li.dataset.id = slot.id;
    li.title = `${slot.id} ${slot.name}`;
    // ชื่อยาวตัวเล็กลงหน่อย ยาวกว่าช่องก็ตัดด้วย … (ชื่อเต็มอยู่ใน title)
    if (nameWidth(slot.name) > 7) li.classList.add("is-long");
    const label = document.createElement("span");
    label.className = "guest-name";
    // ชื่อเล่นเป็นข้อความล้วนเสมอ
    label.textContent = slot.name;
    li.append(label);
    return li;
  }

  function sparkle(li) {
    const box = document.createElement("span");
    box.className = "name-sparkles";
    box.setAttribute("aria-hidden", "true");
    for (let i = 0; i < SPARKLES; i++) box.append(document.createElement("i"));
    li.append(box);
    setTimeout(() => box.remove(), SPARKLE_MS);
  }

  function place(li, slot) {
    li.style.setProperty("--col", String(slot.col));
    li.style.setProperty("--pos", String(slot.pos));
    li.dataset.pos = String(slot.pos);
    li.classList.toggle("is-latest", slot.latest);
  }

  /** วาดรายชื่อ entries ลงจอ addedId = ชื่อที่เพิ่งเข้ามา (ลอยขึ้นพร้อมประกาย) */
  function draw(entries, addedId) {
    const plan = planNameGrid(entries, { columns, rows });
    const wanted = new Set(plan.map((s) => s.id));
    const stillHere = new Set(target.map((e) => String(e.id)));
    for (const [id, li] of items) {
      if (wanted.has(id)) continue;
      items.delete(id);
      // ถูกดันออกด้านบน: ลอยขึ้นแล้วจางหาย ถูกลบจากห้อง: หายทันที
      if (addedId && stillHere.has(id) && !reduceMotion()) {
        li.classList.add("is-leaving");
        li.style.setProperty("--pos", String(rows));
        li.setAttribute("aria-hidden", "true");
        setTimeout(() => li.remove(), LEAVE_MS);
      } else li.remove();
    }
    for (const slot of plan) {
      let li = items.get(slot.id);
      if (li) {
        place(li, slot);
        continue;
      }
      li = make(slot);
      items.set(slot.id, li);
      if (slot.id === addedId && !reduceMotion()) {
        // เริ่มใต้แถวล่าง จางอยู่ แล้วสองเฟรมถัดไปค่อยเลื่อนเข้าที่ (transition ใน CSS)
        place(li, slot);
        li.style.setProperty("--pos", "-1.8");
        li.classList.add("is-entering");
        list.append(li);
        sparkle(li);
        const node = li;
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            node.classList.remove("is-entering");
            node.style.setProperty("--pos", node.dataset.pos);
          }),
        );
      } else {
        place(li, slot);
        list.append(li);
      }
    }
  }

  function pump() {
    timer = 0;
    if (!shown) return;
    const { next, added } = nextNameStep(shown, target);
    shown = next;
    draw(shown, added);
    if (added && nextNameStep(shown, target).added) timer = setTimeout(pump, NAME_STEP_MS);
  }

  return {
    /** @param {{id: string, name: string}[]} entries  รายชื่อสดเรียงตามลำดับที่เข้าร่วม */
    render(entries) {
      target = (Array.isArray(entries) ? entries : []).map((e) => ({ id: String(e.id), name: String(e.name ?? "") }));
      // วาดครั้งแรก หรือผู้ใช้ตั้งลดการเคลื่อนไหว: ขึ้นครบทันที ไม่มีภาพเข้า
      if (shown === null || reduceMotion()) {
        clearTimeout(timer);
        timer = 0;
        shown = target;
        draw(shown, null);
        return;
      }
      const targetIds = new Set(target.map((e) => e.id));
      const removed = shown.some((e) => !targetIds.has(e.id));
      if (removed) {
        shown = shown.filter((e) => targetIds.has(e.id));
        draw(shown, null);
      }
      if (!timer && nextNameStep(shown, target).added) pump();
    },
  };
}
