// ตรรกะจอเวทีที่เป็นฟังก์ชันล้วน (เทสต์ใน Node ได้): ผู้ติดมงกุฎ ปุ่มสุ่ม และรอบจำลอง
import { pickWinner, cryptoRandomInt } from "./draw.js";

export const NO_ELIGIBLE_MESSAGE = "ไม่มีผู้มีสิทธิ์ลุ้น จึงจับรางวัลรอบถัดไปไม่ได้";
export const SIMULATED_PRIZE = "จำลอง";

/**
 * หมายเลขที่ต้องติดมงกุฎ: ผู้ได้รางวัลรอบจริงที่ยังอยู่ในผลของโค้ดที่ใช้
 * (ผู้ได้รางวัลที่ไม่อยู่ในรายชื่อแล้วถูกข้ามไปเฉย ๆ)
 * @param {{id: string}[]} eligible
 * @param {{kind: string, winnerId: string}[]} history
 * @returns {Set<string>}
 */
export function crownedIds(eligible, history) {
  const inList = new Set(eligible.map((e) => e?.id));
  const crowned = new Set();
  for (const r of history) if (r.kind === "real" && inList.has(r.winnerId)) crowned.add(r.winnerId);
  return crowned;
}

/** ข้อความแทนชื่อของผู้ได้รางวัลที่ถูกลบจากรายชื่อสดแล้ว (ชื่อที่ถูกลบเพราะไม่เหมาะสมต้องไม่ค้างบนจอ) */
export const REMOVED_LABEL = "(ลบแล้ว)";

/**
 * ผู้ได้รางวัลของรอบหนึ่งที่จะแสดงบนจอ: ชื่อจากประวัติถ้ายังอยู่ในรายชื่อสด ไม่งั้นแสดงแค่หมายเลขกับ "(ลบแล้ว)"
 * @param {{winnerId: string, winnerName: string}} round
 * @param {{id: string}[]} entries  รายชื่อสด
 * @returns {{id: string, name: string, removed: boolean}}
 */
export function winnerOnStage(round, entries) {
  const removed = !entries.some((e) => e?.id === round.winnerId);
  return { id: round.winnerId, name: removed ? REMOVED_LABEL : round.winnerName, removed };
}

/**
 * ปุ่มสุ่มกดได้ไหม และข้อความที่ต้องขึ้น
 * @param {{eligible: unknown[], error?: string | null, busy?: boolean}} input
 * @returns {{canDraw: boolean, message: string}}
 */
export function drawAvailability({ eligible, error = null, busy = false }) {
  if (error) return { canDraw: false, message: error };
  if (eligible.length === 0) return { canDraw: false, message: NO_ELIGIBLE_MESSAGE };
  return { canDraw: !busy, message: "" };
}

/**
 * รอบจำลอง: สุ่มในหน่วยความจำต่อจากประวัติจริง ให้รอบจำลองสะสมเป็นรอบจริง ไม่ส่งอะไรไปที่ห้อง
 * หยุดเองเมื่อไม่มีผู้มีสิทธิ์เหลือ
 * สรุปนับชัยชนะจากรอบจริงในประวัติจริงรวมกับรอบจำลอง (รอบซ้อมไม่นับ)
 *
 * @param {Object} options
 * @param {{id: string, name: string}[]} options.entries  รายชื่อสด
 * @param {Object[]} options.history  ประวัติจริง (ไม่ถูกแก้)
 * @param {(entries: Object[], history: Object[]) => Promise<Object[]> | Object[]} options.eligible  โค้ดที่ใช้อยู่
 * @param {number} [options.rounds]
 * @param {(n: number) => number} [options.randomInt]  ตัวสุ่ม 0..n-1
 * @returns {Promise<{rounds: Object[], repeatWinners: number, maxWins: number, stoppedEarly: boolean}>}
 */
export async function simulateRounds({ entries, history, eligible, rounds = 20, randomInt = cryptoRandomInt }) {
  const all = history.map((r) => ({ ...r }));
  const simulated = [];
  let roundNo = all.reduce((max, r) => Math.max(max, Number(r.roundNo) || 0), 0);
  let stoppedEarly = false;
  for (let i = 0; i < rounds; i++) {
    const list = await eligible(structuredClone(entries), structuredClone(all));
    const winner = pickWinner(list, randomInt);
    if (!winner) {
      stoppedEarly = true;
      break;
    }
    roundNo += 1;
    const round = { roundNo, kind: "real", prize: SIMULATED_PRIZE, winnerId: winner.id, winnerName: winner.name };
    all.push(round);
    simulated.push(round);
  }

  const wins = new Map();
  for (const r of all) if (r.kind === "real") wins.set(r.winnerId, (wins.get(r.winnerId) ?? 0) + 1);
  const counts = [...wins.values()];
  return {
    rounds: simulated,
    repeatWinners: counts.filter((c) => c > 1).length,
    maxWins: counts.length ? Math.max(...counts) : 0,
    stoppedEarly,
  };
}
