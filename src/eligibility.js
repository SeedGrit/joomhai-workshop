export function eligibleEntries(entries, history) {
  // C1, C3, C7, C11, C12: รวม id ของผู้ได้รางวัลจากทุกรอบใน history ที่ส่งเข้ามา
  const winnerIds = new Set(history.map((round) => round.winnerId));

  // C4: ต้องเป็น "active" ตรงตัว
  // C1, C2, C6: ตัดด้วย id อย่างเดียว ไม่ดู name
  // C5, C8, C9, C10: filter คืนอาร์เรย์ใหม่ เรียงตามเดิม ไม่แก้ข้อมูลขาเข้า
  return entries.filter(
    (entry) => entry.status === "active" && !winnerIds.has(entry.id),
  );
}

