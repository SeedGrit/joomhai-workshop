// ถามรหัสยืนยันของเครื่องนี้ให้หน้าขอบคุณ (/review) แยกจาก DOM เพื่อให้ทดสอบใน Node ได้ (test/review-screen.test.js)

export const CODE_RETRY_MS = 10000;

/**
 * ถามจนได้คำตอบหนึ่งครั้งแล้วหยุด ทีละคำขอ ยังไม่มีรหัสให้แสดง = ลองใหม่เองทุก CODE_RETRY_MS
 * มีรหัสที่จำไว้แล้วแต่ถามพลาด = ลองใหม่เมื่อหน้าเรียก now() (เน็ตกลับมา หรือกลับมาที่แท็บ)
 * @param {Object} options
 * @param {() => Promise<any>} options.ask         คำตอบจากเซิร์ฟเวอร์ null หรือ error = ยังไม่รู้
 * @param {(answer: any) => void} options.onAnswer  ไม่ถูกเรียกเมื่อหน้าขอบคุณไม่ได้แสดงอยู่ (กำลังแก้ไข) หรือสั่ง stop() ไปแล้ว
 * @param {() => boolean} options.shown             หน้าขอบคุณแสดงอยู่
 * @param {() => boolean} options.awake             แท็บนี้มองเห็นอยู่
 * @param {() => boolean} options.hasCode           มีรหัสให้แสดงแล้ว
 */
export function createCodeAsker({
  ask, onAnswer, shown, awake, hasCode, delay = CODE_RETRY_MS,
  setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (timer) => clearTimeout(timer),
}) {
  let wanted = false;
  let busy = false;
  let generation = 0;
  let timer = null;

  function schedule() {
    clearTimer(timer);
    timer = wanted && !hasCode() ? setTimer(run, delay) : null;
  }
  async function run() {
    if (!wanted || busy) return; // คำขอที่ค้างอยู่จะตั้งรอบถัดไปเองเมื่อจบ
    if (!shown() || !awake()) return schedule();
    clearTimer(timer);
    busy = true;
    const mine = generation;
    let answer = null;
    try {
      answer = await ask();
    } catch {
      // ยังไม่รู้ ลองใหม่รอบหน้า
    }
    busy = false;
    if (answer && mine === generation && shown()) {
      wanted = false;
      onAnswer(answer);
    }
    schedule();
  }
  return {
    start() {
      wanted = true;
      run();
    },
    /** หยุดและทิ้งคำตอบที่ยังไม่กลับมา */
    stop() {
      wanted = false;
      generation++;
      schedule();
    },
    now: run,
  };
}
