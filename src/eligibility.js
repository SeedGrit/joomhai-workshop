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
  // C3: เทียบด้วยรหัสเท่านั้น ตัดช่องว่างหน้าและหลังแล้วต้องตรงทุกตัวอักษร (ตัวพิมพ์ต่างกันถือว่าคนละรหัส)
  const normalizeId = (id) => (typeof id === "string" ? id.trim() : id);

  // C2, C5, C8: รหัสของผู้ได้รางวัลจากทุกรายการในประวัติ
  // ไม่สนเลขรอบ รางวัล หรือ winnerName และรอบเดียวกันมีผู้ได้รางวัลได้หลายคน
  // C4: รหัสที่ไม่อยู่ในรายชื่อจะไม่ตรงกับใคร จึงไม่มีผลกับผลลัพธ์
  const winnerIds = new Set(history.map((round) => normalizeId(round.winnerId)));

  // C1: มีสิทธิ์เฉพาะสถานะ "active"  C2: ไม่เคยได้รางวัล
  // C6/C7: filter คืนอาร์เรย์ใหม่ของออบเจกต์เดิม เรียงตามลำดับเดิม ไม่แก้ข้อมูลที่รับเข้ามา และคืน [] เมื่อไม่มีใครมีสิทธิ์
  return entries.filter(
    (entry) => entry.status === "active" && !winnerIds.has(normalizeId(entry.id)),
  );
}
