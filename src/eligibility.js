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
  const entryIds = new Set();
  for (const entry of entries) {
    const id = entry.id.trim();
    if (id === "") {
      throw new Error("C3: รหัสผู้ร่วมสนุกว่าง");
    }
    if (entryIds.has(id)) {
      throw new Error(`C3: รหัส ${id} ซ้ำ`);
    }
    entryIds.add(id);
  }

  const roundNumbers = new Set();
  const winnerIds = new Set();
  for (const round of history) {
    const roundNo = String(round.roundNo).trim();
    if (!/^[1-9][0-9]*$/.test(roundNo)) {
      throw new Error(`C5: เลขรอบผิดรูปแบบ (${JSON.stringify(roundNo)})`);
    }
    if (roundNumbers.has(roundNo)) {
      throw new Error(`C5: เลขรอบ ${roundNo} ซ้ำ`);
    }
    roundNumbers.add(roundNo);

    const winnerId = round.winnerId.trim();
    if (!entryIds.has(winnerId)) {
      throw new Error(`C6: ไม่พบรหัสผู้ได้รางวัล ${JSON.stringify(winnerId)} ในรายชื่อ (รอบ ${roundNo})`);
    }
    if (winnerIds.has(winnerId)) {
      throw new Error(`C7: รหัส ${winnerId} ได้รับรางวัลซ้ำ`);
    }
    winnerIds.add(winnerId);
  }

  for (let roundNo = 1; roundNo <= history.length; roundNo += 1) {
    if (!roundNumbers.has(String(roundNo))) {
      throw new Error(`C5: รอบ ${roundNo} ขาดหาย`);
    }
  }

  return entries
    .filter((entry) => entry.status.trim() === "active" && !winnerIds.has(entry.id.trim()))
    .map((entry) => ({ ...entry, id: entry.id.trim() }));
}
