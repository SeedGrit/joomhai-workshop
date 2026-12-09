// "โค้ดที่ใช้อยู่" ของจอเวที: ตัวคัดผู้มีสิทธิ์ลุ้นรอบถัดไปจากรายชื่อสดและประวัติจริง
//
// จุดเชื่อมเดียวที่จอเวทีเรียก คือ currentEligible(entries, history) ซึ่งคืน promise เสมอ
// เริ่มต้นเป็นโค้ดเดิม (มีบั๊ก) ชุดเดียวกับคอลัมน์ "โค้ดเดิม" ของเว็บกลาง
// ticket ถัดไปเปลี่ยนเป็นโค้ดของคู่ที่รันในกล่องปิด (ทำงานแบบ async) ด้วย setCodeInUse()
// หมายเหตุ: ห้าม import src/eligibility.js (ไฟล์นั้นคู่ผู้เรียนแก้)
import { eligibleEntries as originalEligible } from "./eligibility.original.js";
import { eligibilityHistory } from "./round.js";

/**
 * @typedef {import("./eligibility.original.js").Entry} Entry
 * @typedef {import("./eligibility.original.js").Round} Round
 *
 * @typedef {Object} EligibilityCode  โค้ดที่ใช้คัดผู้มีสิทธิ์
 * @property {string} label  ป้ายบนจอว่าใช้โค้ดของใคร เช่น "โค้ดเดิม" หรือ "team-07"
 * @property {(entries: Entry[], history: Round[]) => Entry[] | Promise<Entry[]>} eligible
 */

/** @type {EligibilityCode} */
export const ORIGINAL_CODE = Object.freeze({
  label: "โค้ดเดิม",
  eligible: (entries, history) => originalEligible(entries, history),
});

let inUse = ORIGINAL_CODE;

/** @returns {EligibilityCode} */
export function codeInUse() {
  return inUse;
}

/** @param {EligibilityCode} code */
export function setCodeInUse(code) {
  inUse = code;
}

/**
 * ผู้มีสิทธิ์ลุ้นรอบถัดไปตามโค้ดที่ใช้อยู่ (โค้ดได้สำเนาข้อมูล แก้แล้วไม่กระทบของจริง)
 * @param {Entry[]} entries
 * @param {Round[]} history
 * @returns {Promise<Entry[]>}  ถูกปฏิเสธด้วยข้อความไทยเมื่อโค้ดพังหรือคืนค่าผิดรูป
 */
export async function currentEligible(entries, history) {
  const code = inUse;
  let result;
  try {
    result = await code.eligible(structuredClone(entries), structuredClone(eligibilityHistory(history)));
  } catch (e) {
    throw new Error(`${code.label} ทำงานผิดพลาด: ${e && e.message ? e.message : e}`);
  }
  if (!Array.isArray(result)) throw new Error(`${code.label} ต้องคืนค่าเป็นอาร์เรย์`);
  return result;
}
