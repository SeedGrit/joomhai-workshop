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
 * @property {string} kind        ประเภทรอบ ในข้อมูลชุดแรกเป็น "real"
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
  // รอบจริง = kind เป็น "real" หรือไม่มี kind (คำศัพท์ในสเปก) รอบซ้อมไม่นับ (C4)
  const isRealRound = (round) => round.kind === undefined || round.kind === "real";

  // รหัสผู้ได้รางวัลจากรอบจริงทุกรอบ ใช้รหัสอย่างเดียว ไม่ใช้ชื่อ (C2, C3)
  // รหัสที่ไม่อยู่ในรายชื่อก็อยู่ในเซตนี้ได้ แต่ไม่ตรงกับใคร จึงไม่มีผล (C7)
  const winnerIds = new Set(history.filter(isRealRound).map((round) => round.winnerId));

  // filter สร้างอาร์เรย์ใหม่ ไม่แก้ entries และคงลำดับเดิมโดยไม่ซ้ำ (C5)
  // ประวัติว่าง -> เซตว่าง -> ทุกคนที่ active มีสิทธิ์ (C6)
  return entries.filter(
    (entry) => entry.status === "active" && !winnerIds.has(entry.id), // C1, C2
  );
}
