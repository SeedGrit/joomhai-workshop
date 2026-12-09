// อย่าแก้ไฟล์นี้ — สำเนาโค้ดเดิมก่อนแก้ หน้า runner ใช้เป็นคอลัมน์ "โค้ดเดิม"
// ให้แก้ที่ src/eligibility.js แทน

/**
 * ใครมีสิทธิ์ลุ้นรอบถัดไป
 *
 * รูปแบบข้อมูล
 *
 * @typedef {Object} Entry  ผู้ลงทะเบียน 1 คน
 * @property {string} id      รหัส เช่น "P001" (ไม่ซ้ำกัน)
 * @property {string} name    ชื่อเล่น เช่น "บอส"
 * @property {"active" | "withdrawn"} status  "active" = ลงทะเบียนอยู่, "withdrawn" = ถอนตัวแล้ว
 *
 * @typedef {Object} Round  รอบที่จับไปแล้ว 1 รอบ
 * @property {number} roundNo     ลำดับรอบ เริ่มที่ 1
 * @property {"rehearsal" | "real"} kind  "rehearsal" = รอบซ้อม, "real" = รอบจริง
 * @property {string} prize       ชื่อรางวัล
 * @property {string} winnerId    id ของผู้ได้รางวัลรอบนั้น
 * @property {string} winnerName  ชื่อของผู้ได้รางวัลรอบนั้น
 */

/**
 * คืนรายชื่อผู้มีสิทธิ์ลุ้นรอบถัดไป
 *
 * @param {Entry[]} entries  รายชื่อทั้งหมด
 * @param {Round[]} history  รอบที่จับไปแล้ว เรียงจากรอบแรก
 * @returns {Entry[]}  ผู้มีสิทธิ์ (เป็นส่วนหนึ่งของ entries เรียงตามลำดับเดิม)
 */
export function eligibleEntries(entries, history) {
  return entries.filter((entry) => entry.status === "active");
}
