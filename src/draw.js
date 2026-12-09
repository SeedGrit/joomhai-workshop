// สุ่มผู้ได้รางวัลจากรายชื่อผู้มีสิทธิ์

const RANGE = 2 ** 32;

function cryptoUint32() {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0];
}

/**
 * สุ่มจำนวนเต็ม 0..n-1 แบบเท่ากันทุกค่า (rejection sampling ตัดเศษที่ทำให้เอียง)
 * @param {number} n
 * @param {() => number} [nextUint32]  แหล่งสุ่ม 32 บิต (เปลี่ยนได้ตอนทดสอบ)
 */
export function cryptoRandomInt(n, nextUint32 = cryptoUint32) {
  if (!Number.isInteger(n) || n <= 0 || n > RANGE) {
    throw new RangeError(`n ต้องเป็นจำนวนเต็ม 1..${RANGE} (ได้ ${n})`);
  }
  const limit = RANGE - (RANGE % n);
  let x;
  do {
    x = nextUint32();
  } while (x >= limit);
  return x % n;
}

/**
 * เลือกผู้ได้รางวัล 1 คน คืน null ถ้าไม่มีผู้มีสิทธิ์
 * @template T
 * @param {T[]} eligible
 * @param {(n: number) => number} [randomInt]  คืนจำนวนเต็ม 0..n-1
 * @returns {T | null}
 */
export function pickWinner(eligible, randomInt = cryptoRandomInt) {
  if (!Array.isArray(eligible) || eligible.length === 0) return null;
  const i = randomInt(eligible.length);
  if (!Number.isInteger(i) || i < 0 || i >= eligible.length) {
    throw new RangeError(`randomInt คืนค่านอกช่วง 0..${eligible.length - 1} (ได้ ${i})`);
  }
  return eligible[i];
}

/** สุ่มโดยไม่นำคนที่ออกแล้วกลับเข้ารายชื่อของรอบนี้ */
export function pickWinners(eligible, count, randomInt = cryptoRandomInt) {
  if (!Number.isInteger(count) || count < 1 || count > eligible.length) return [];
  const pool = [...eligible];
  const winners = [];
  for (let i = 0; i < count; i++) {
    const winner = pickWinner(pool, randomInt);
    winners.push(winner);
    pool.splice(pool.indexOf(winner), 1);
  }
  return winners;
}
