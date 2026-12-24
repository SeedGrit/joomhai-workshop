// จอรายชื่อของ Worker แบบรีวิว (/screen): ชื่อเล่นของคนที่ส่งรีวิวขึ้นจอ และสุ่มผู้รับของที่ระลึก
// มีเฉพาะที่ worker/review-box.js ห้องของ Worker กลาง (worker/room.js) ไม่มีเส้นทางเหล่านี้
//
// สัญญา API (JSON ทั้งหมด)
//   POST   /api/review/me    {token} → 200 {found: true, code} | 200 {found: false} | 400/413 {error}
//          หน้าแบบรีวิวถามรหัสของเครื่องตัวเอง ไม่คืนอย่างอื่น
//   เส้นทางที่เหลือต้องมี Authorization: Bearer <กุญแจผู้จัด> ไม่มีหรือผิด → 401 {error}
//   GET    /api/screen       → 200 {count, remaining, people: {code, name}[], winners: {no, code, name}[]}
//          people เรียงตามการส่งครั้งแรก (รวมผู้โชคดี) name = "" เมื่อไม่มีชื่อหรือการส่งล่าสุดไม่มี showName
//   POST   /api/screen/draw  {after: จำนวนผู้โชคดีที่จอรู้อยู่} → สุ่มหนึ่งคน 200 {...แบบ GET, drawn: true}
//          after ไม่ตรงกับจำนวนจริง (กดซ้ำ ลองใหม่ หรือสองจอ) → ไม่สุ่ม 200 {...สถานะปัจจุบัน, drawn: false}
//          body ผิด → 400 {error} · ไม่เหลือใครให้สุ่ม → 409 {error}
//   DELETE /api/screen/draws → ลบเฉพาะผลสุ่ม รีวิวและรหัสอยู่ครบ 200 {...แบบ GET}
// ไม่มีคะแนน ข้อความ เวลา หรือโทเคนเครื่องในคำตอบใดเลย และการสุ่มไม่ดูคะแนน
//
// ทุกอย่างอยู่ในอาร์เรย์ "reviews" เดียวกับ worker/reviews.js เขียนผ่าน exclusive ตัวเดียวกัน
// รีวิวรุ่นเก่าที่ไม่มีรหัสได้รหัสเมื่อเส้นทางใดในไฟล์นี้ถูกเรียกครั้งแรก

import { cryptoRandomInt, pickWinner } from "../src/draw.js";
import { REVIEWS_KEY, UNAUTHORIZED_MESSAGE, ensureCodes } from "./reviews.js";

const MAX_BODY_BYTES = 1024;

const MESSAGES = {
  badAfter: "ต้องส่งจำนวนผู้โชคดีที่จอแสดงอยู่ (after) เป็นจำนวนเต็มตั้งแต่ 0",
  nobody: "ยังไม่มีคนส่งรีวิวให้สุ่ม",
  allDrawn: "ทุกคนที่ส่งรีวิวได้รางวัลครบแล้ว",
};

const hasWon = (r) => Number.isInteger(r.drawNo);
const person = (r) => ({ code: r.code, name: r.showName === true ? r.name : "" });

/** สิ่งที่จอเห็น: เลือกช่องที่ส่งออกทีละช่อง ห้ามกระจายทั้งรีวิว */
export function screenView(reviews) {
  const winners = reviews.filter(hasWon).sort((a, b) => a.drawNo - b.drawNo);
  return {
    count: reviews.length,
    remaining: reviews.length - winners.length,
    people: reviews.map(person),
    winners: winners.map((r) => ({ no: r.drawNo, ...person(r) })),
  };
}

/**
 * สุ่มหนึ่งคนจากคนที่ยังไม่ได้รางวัล โอกาสเท่ากันทุกคน (ฟังก์ชันล้วน) คืนรายการใหม่ หรือ null ถ้าไม่เหลือใคร
 * @param {import("./reviews.js").StoredReview[]} reviews
 * @param {(n: number) => number} [randomInt]
 */
export function drawNext(reviews, randomInt = cryptoRandomInt) {
  const eligible = reviews.filter((r) => !hasWon(r));
  const winner = pickWinner(eligible, randomInt);
  if (!winner) return null;
  const drawNo = reviews.length - eligible.length + 1;
  return reviews.map((r) => (r === winner ? { ...r, drawNo } : r));
}

/** ลบเฉพาะผลสุ่ม */
export function clearDraws(reviews) {
  return reviews.map(({ drawNo, ...rest }) => rest);
}

/** @param {object} deps  ชุดเดียวกับ reviewRoutes (exclusive ต้องเป็นตัวเดียวกัน) และ randomInt */
export function screenRoutes({ store, exclusive, isHost, readJson, json, tokenPattern, badTokenMessage, randomInt = cryptoRandomInt }) {
  const save = (reviews) => store.put(REVIEWS_KEY, reviews);
  /** อ่านรีวิวโดยเติมรหัสที่ขาด (บันทึกครั้งเดียว) ต้องเรียกใน exclusive */
  const load = async () => {
    const stored = (await store.get(REVIEWS_KEY)) ?? [];
    const reviews = ensureCodes(stored);
    if (reviews !== stored) await save(reviews);
    return reviews;
  };
  // ตรวจกุญแจก่อนอ่าน body เสมอ
  const hostOnly = (handler) => async (request) =>
    (await isHost(request)) ? handler(request) : json(401, { error: UNAUTHORIZED_MESSAGE });

  return {
    "/api/review/me": {
      POST: async (request) => {
        const body = await readJson(request, MAX_BODY_BYTES);
        if (body.error) return body.error;
        const { token } = body.value;
        if (typeof token !== "string" || !tokenPattern.test(token)) return json(400, { error: badTokenMessage });
        return exclusive(async () => {
          const mine = (await load()).find((r) => r.token === token);
          return json(200, mine ? { found: true, code: mine.code } : { found: false });
        });
      },
    },
    "/api/screen": {
      GET: hostOnly(() => exclusive(async () => json(200, screenView(await load())))),
    },
    "/api/screen/draw": {
      POST: hostOnly(async (request) => {
        const body = await readJson(request, MAX_BODY_BYTES);
        if (body.error) return body.error;
        const { after } = body.value;
        if (!Number.isInteger(after) || after < 0) return json(400, { error: MESSAGES.badAfter });
        return exclusive(async () => {
          const reviews = await load();
          // ตรวจ after ก่อน 409: ลองใหม่หลังคำตอบของคนสุดท้ายหาย ต้องได้ผลนั้น ไม่ใช่ข้อผิดพลาด
          if (after !== reviews.filter(hasWon).length) return json(200, { ...screenView(reviews), drawn: false });
          const next = drawNext(reviews, randomInt);
          if (!next) return json(409, { error: reviews.length ? MESSAGES.allDrawn : MESSAGES.nobody });
          await save(next);
          return json(200, { ...screenView(next), drawn: true });
        });
      }),
    },
    "/api/screen/draws": {
      DELETE: hostOnly(() =>
        exclusive(async () => {
          const next = clearDraws(await load());
          await save(next);
          return json(200, screenView(next));
        }),
      ),
    },
  };
}
