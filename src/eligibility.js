export function eligibleEntries(entries, history) {
  // เก็บ ID ของผู้ที่เคยได้รับรางวัลแล้ว
  const winnerIds = new Set(
    history.map((round) => round.winnerId)
  );

  // เก็บ ID ที่ตรวจสอบไปแล้ว เพื่อป้องกันรหัสซ้ำ
  const seenIds = new Set();

  return entries.filter((entry) => {
    // C4: ไม่มีรหัสผู้เข้าร่วม ให้ระงับสิทธิ์
    if (!entry.id || !entry.id.trim()) {
      return false;
    }

    // C4: รหัสซ้ำ ให้นับเพียงหนึ่งคน
    if (seenIds.has(entry.id)) {
      return false;
    }

    seenIds.add(entry.id);

    // C2, C3: ผู้ที่เคยได้รับรางวัลแล้วหมดสิทธิ์
    if (winnerIds.has(entry.id)) {
      return false;
    }

    
    // C1: ทุกสถานะมีสิทธิ์ลุ้นรางวัล
    return true;
  });
}