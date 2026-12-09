// ตรรกะจอเวทีที่เป็นฟังก์ชันล้วน (เทสต์ใน Node ได้): ผู้ติดมงกุฎ ปุ่มสุ่ม และรอบจำลอง
import { pickWinners, cryptoRandomInt } from "./draw.js";
import { makeRound, roundWinners } from "./round.js";

export const NO_ELIGIBLE_MESSAGE = "ไม่มีผู้มีสิทธิ์ลุ้น จึงจับรางวัลรอบถัดไปไม่ได้";
export const SIMULATED_PRIZE = "จำลอง";
export const SIM_ROUNDS = 20;

export function winStats(winnerIdsByDraw) {
  const wins = new Map();
  for (const ids of winnerIdsByDraw) {
    for (const id of ids) wins.set(id, (wins.get(id) ?? 0) + 1);
  }
  const counts = [...wins.values()];
  return {
    repeatWinners: counts.filter((count) => count > 1).length,
    maxWins: counts.length ? Math.max(...counts) : 0,
  };
}

/**
 * หมายเลขที่ต้องติดมงกุฎ: ผู้ได้รางวัลรอบจริงที่ยังอยู่ในผลของโค้ดที่ใช้
 * (ผู้ได้รางวัลที่ไม่อยู่ในรายชื่อแล้วถูกข้ามไปเฉย ๆ)
 * @param {{id: string}[]} eligible
 * @param {Object[]} history
 * @returns {Set<string>}
 */
export function crownedIds(eligible, history) {
  const inList = new Set(eligible.map((e) => e?.id));
  const crowned = new Set();
  for (const round of history) {
    if (round.kind !== "real") continue;
    for (const { id } of roundWinners(round)) if (inList.has(id)) crowned.add(id);
  }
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

export function winnersOnStage(round, entries) {
  return roundWinners(round).map(({ id, name }) => winnerOnStage({ winnerId: id, winnerName: name }, entries));
}

/** เทียบสิทธิ์ด้วยหมายเลข ใช้หนึ่งรายการต่อคนและใช้ชื่อจากห้องเสมอ */
export function eligiblePeople(entries, allowed) {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  return [...new Set(allowed.map((entry) => entry?.id))].map((id) => byId.get(id)).filter(Boolean);
}

/**
 * ปุ่มสุ่มกดได้ไหม และข้อความที่ต้องขึ้น
 * @param {{eligible: unknown[], error?: string | null, busy?: boolean, count?: number}} input
 * @returns {{canDraw: boolean, message: string}}
 */
export function drawAvailability({ eligible, error = null, busy = false, count = 1 }) {
  if (error) return { canDraw: false, message: error };
  if (eligible.length === 0) return { canDraw: false, message: NO_ELIGIBLE_MESSAGE };
  if (!Number.isInteger(count) || count < 1) return { canDraw: false, message: "ใส่จำนวนผู้ได้รางวัลเป็นจำนวนเต็มตั้งแต่ 1 ขึ้นไป" };
  if (count > eligible.length) return { canDraw: false, message: `รอบนี้มีผู้มีสิทธิ์เพียง ${eligible.length} คน กรุณาลดจำนวนผู้ได้รางวัล` };
  return { canDraw: !busy, message: "" };
}

/**
 * รอบจำลอง: สุ่มในหน่วยความจำต่อจากประวัติจริง ให้รอบจำลองสะสมเป็นรอบจริง ไม่ส่งอะไรไปที่ห้อง
 * หยุดเองเมื่อผู้มีสิทธิ์เหลือไม่พอตามจำนวนที่จะสุ่ม
 * สรุปนับชัยชนะจากรอบจริงในประวัติจริงรวมกับรอบจำลอง (รอบซ้อมไม่นับ)
 *
 * @param {Object} options
 * @param {{id: string, name: string}[]} options.entries  รายชื่อสด
 * @param {Object[]} options.history  ประวัติจริง (ไม่ถูกแก้)
 * @param {(entries: Object[], history: Object[]) => Promise<Object[]> | Object[]} options.eligible  โค้ดที่ใช้อยู่
 * @param {number} [options.rounds]
 * @param {number} [options.count]
 * @param {(n: number) => number} [options.randomInt]  ตัวสุ่ม 0..n-1
 * @returns {Promise<{rounds: Object[], repeatWinners: number, maxWins: number, stoppedEarly: boolean}>}
 */
export async function simulateRounds({ entries, history, eligible, rounds = SIM_ROUNDS, count = 1, randomInt = cryptoRandomInt }) {
  const all = history.map((r) => ({ ...r }));
  const simulated = [];
  let roundNo = all.reduce((max, r) => Math.max(max, Number(r.roundNo) || 0), 0);
  let stoppedEarly = false;
  for (let i = 0; i < rounds; i++) {
    const list = eligiblePeople(entries, await eligible(structuredClone(entries), structuredClone(all)));
    const winners = pickWinners(list, count, randomInt);
    if (winners.length === 0) {
      stoppedEarly = true;
      break;
    }
    roundNo += 1;
    const round = makeRound(roundNo, "real", SIMULATED_PRIZE, winners);
    all.push(round);
    simulated.push(round);
  }

  const winnerIdsByDraw = all.filter(({ kind }) => kind === "real").map((round) => roundWinners(round).map(({ id }) => id));
  return {
    rounds: simulated,
    ...winStats(winnerIdsByDraw),
    stoppedEarly,
  };
}
