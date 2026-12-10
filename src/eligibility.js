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
 * @returns {Entry[]}  ผู้มีสิทธิ์ เรียงตาม id จากน้อยไปมาก
 */
export function eligibleEntries(entries, history) {
  // C10 — รหัสซ้ำในรายชื่อ (ละเมิด A1): หยุดประมวลผล ไม่เดาว่าจะเก็บตัวไหน
  const seenIds = new Set();
  for (const entry of entries) {
    if (seenIds.has(entry.id)) {
      throw new Error(`รหัสซ้ำในรายชื่อ: "${entry.id}" (ละเมิด A1) — หยุดประมวลผล [C10]`);
    }
    seenIds.add(entry.id);
  }

  // C5 — normalize ก่อนจับคู่: trim หัว-ท้าย แล้วเทียบตรงตัว (case-sensitive)
  const entryIds = new Set(entries.map((entry) => entry.id.trim()));

  // สร้างชุดรหัสที่ตัดสิทธิ์จากประวัติ
  const winnerIds = new Set();
  const historySeen = new Set();
  for (const round of history) {
    const winnerId = round.winnerId.trim(); // C2 + C5 — จับคู่ด้วยรหัสเท่านั้น
    // C9 — ประวัติมีรหัสไม่พบในรายชื่อ: ข้าม + log + จดถามผู้จัด
    if (!entryIds.has(winnerId)) {
      console.warn(`[C9] ประวัติมีรหัส "${round.winnerId}" ที่ไม่พบในรายชื่อ — ข้ามรายการนี้ (จดถามผู้จัด)`);
      continue;
    }
    // C12 — รหัสเดียวซ้ำหลายรอบ (ละเมิด A4): ตัดตามปกติ + จด anomaly
    if (historySeen.has(winnerId)) {
      console.warn(`[C12] ประวัติมีรหัส "${round.winnerId}" ซ้ำหลายรอบ — ตัดสิทธิ์ตามปกติ (จด anomaly ถามผู้จัด)`);
    }
    historySeen.add(winnerId);
    winnerIds.add(winnerId); // C3 — ปรากฏ ≥ 1 ครั้ง = หมดสิทธิ์ถาวร
  }

  // C1 — มีสิทธิ์ก็ต่อเมื่อครบ AND: อยู่ในรายชื่อ + สถานะผ่านเกณฑ์ + ไม่เคยได้รางวัล
  const eligible = entries.filter(
    (entry) =>
      // C4 — ผ่านเฉพาะ "active"; C11 — สถานะว่าง/ค่านอกเหนือถูกตัดออกโดยปริยาย
      entry.status === "active" &&
      // C3 — รหัสไม่เคยปรากฏในประวัติ
      !winnerIds.has(entry.id.trim()),
  );

  // C6 — ผลลัพธ์เป็น entry เดิม (มี id + name + status ครบ)
  // C7 — เรียงตาม id จากน้อยไปมาก (reproducible); C8 — ว่างได้ ไม่ใช่ error
  // .sort แก้เฉพาะอาร์เรย์ใหม่จาก filter ไม่แตะ entries ที่รับเข้ามา
  return eligible.sort((a, b) => {
    const ida = a.id.trim();
    const idb = b.id.trim();
    return ida < idb ? -1 : ida > idb ? 1 : 0;
  });
}
