// จอรายชื่อของ Worker แบบรีวิว (/screen): ชื่อเล่นของคนที่ส่งรีวิวขึ้นจอ และสุ่มผู้รับของที่ระลึก
// มีเฉพาะที่ worker/review-box.js ห้องของ Worker กลาง (worker/room.js) ไม่มีเส้นทางเหล่านี้
//
// สัญญา API (JSON ทั้งหมด)
//   POST   /api/review/me    {token} → 200 {found: true, code} | 200 {found: false} | 400/413 {error}
//          หน้าแบบรีวิวถามรหัสของเครื่องตัวเอง ไม่คืนอย่างอื่น
//   เส้นทางที่เหลือต้องมี Authorization: Bearer <กุญแจผู้จัด> ไม่มีหรือผิด → 401 {error}
//   GET    /api/screen       → 200 {count, remaining, people: {id, name}[], winners: {no, id, name}[], limit}
//          people = เฉพาะคนที่มีชื่อและยินยอมให้ขึ้นจอ (การส่งล่าสุดมี showName) เรียงตามการส่งครั้งแรก รวมผู้โชคดี
//          count และ remaining นับทุกคน ผู้โชคดีที่ไม่มีชื่อให้แสดงได้ name = ""
//          id = ลำดับในที่เก็บ (1..n คงเดิมจนกว่าจะล้างรีวิว) ให้หน้าใช้แยกคน ห้ามแสดงบนจอ · GET นี้ไม่เขียนที่เก็บ
//          limit = จำนวนผู้โชคดีที่ผู้จัดตั้งไว้ null = ไม่จำกัด (ค่าเริ่มต้น)
//   PUT    /api/screen/limit {limit: จำนวนเต็ม 1..500 | null} → ตั้งจำนวนผู้โชคดี 200 {...แบบ GET}
//          มากกว่าจำนวนคนที่ส่งรีวิวได้ · ค่าผิดหรือไม่ส่ง → 400 {error} · ต่ำกว่าจำนวนที่สุ่มไปแล้ว → 409 {error}
//   POST   /api/screen/draw  {after: จำนวนผู้โชคดีที่จอรู้อยู่} → สุ่มหนึ่งคน 200 {...แบบ GET, drawn: true}
//          after ไม่ตรงกับจำนวนจริง (กดซ้ำ ลองใหม่ หรือสองจอ) → ไม่สุ่ม 200 {...สถานะปัจจุบัน, drawn: false}
//          body ผิด → 400 {error} · ครบ limit แล้ว หรือไม่เหลือใครให้สุ่ม → 409 {error} (ตรวจหลัง after)
//   DELETE /api/screen/draws → ลบเฉพาะผลสุ่ม รีวิว รหัส และ limit อยู่ครบ 200 {...แบบ GET}
//   GET    /api/screen/winners → 200 {winners: {no, name, code}[]} เรียงตามการสุ่ม
//          ให้หน้าส่วนตัว /reviews เทียบรหัสกับหน้าขอบคุณของผู้โชคดี จอ /screen ไม่เรียกและไม่เคยได้รหัส
// ไม่มีคะแนน ข้อความ เวลา หรือโทเคนเครื่องในคำตอบใดเลย และการสุ่มไม่ดูคะแนน
//
// ผลสุ่มอยู่ในอาร์เรย์ "reviews" เดียวกับ worker/reviews.js เขียนผ่าน exclusive ตัวเดียวกัน
// limit อยู่คีย์แยก "drawLimit" เขียนเฉพาะ PUT /api/screen/limit ล้างผลสุ่มหรือล้างรีวิวทั้งหมดไม่ล้างค่านี้
// รีวิวรุ่นเก่าที่ไม่มีรหัสได้รหัสเมื่อต้องใช้: เจ้าของถาม (/api/review/me) หรือมีการสุ่ม

import { cryptoRandomInt, pickWinner } from "../src/draw.js";
import { LIMIT_TEXT } from "../src/review-screen-logic.js";
import { MAX_REVIEWS, REVIEWS_KEY, UNAUTHORIZED_MESSAGE, ensureCodes } from "./reviews.js";

const MAX_BODY_BYTES = 1024;
export const LIMIT_KEY = "drawLimit";

const MESSAGES = {
  badAfter: "ต้องส่งจำนวนผู้โชคดีที่จอแสดงอยู่ (after) เป็นจำนวนเต็มตั้งแต่ 0",
  nobody: "ยังไม่มีคนส่งรีวิวให้สุ่ม",
  allDrawn: "ทุกคนที่ส่งรีวิวได้รางวัลครบแล้ว",
};

const hasWon = (r) => Number.isInteger(r.drawNo);
/** ชื่อที่แสดงได้: เฉพาะเมื่อการส่งล่าสุดยินยอม ชื่อในรีวิวรุ่นเก่าจึงไม่หลุดออกไป */
const shownName = (r) => (r.showName === true ? r.name : "");
const byDrawNo = (a, b) => a.drawNo - b.drawNo;

/** สิ่งที่จอเห็น: เลือกช่องที่ส่งออกทีละช่อง ห้ามกระจายทั้งรีวิว */
export function screenView(reviews, limit = null) {
  const ids = new Map(reviews.map((r, i) => [r, i + 1]));
  const person = (r) => ({ id: ids.get(r), name: shownName(r) });
  const winners = reviews.filter(hasWon).sort(byDrawNo);
  return {
    count: reviews.length,
    remaining: reviews.length - winners.length,
    people: reviews.filter(shownName).map(person),
    winners: winners.map((r) => ({ no: r.drawNo, ...person(r) })),
    limit,
  };
}

/** สิ่งที่ผู้จัดเห็นใน /reviews: ที่เดียวที่ชื่อกับรหัสของผู้โชคดีอยู่ด้วยกัน */
export function winnersView(reviews) {
  const winners = reviews.filter(hasWon).sort(byDrawNo);
  return { winners: winners.map((r) => ({ no: r.drawNo, name: shownName(r), code: r.code })) };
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
  const load = async () => (await store.get(REVIEWS_KEY)) ?? [];
  const loadLimit = async () => (await store.get(LIMIT_KEY)) ?? null;
  /** อ่านรีวิว ถ้าคนที่ needs เลือกยังไม่มีรหัส เติมให้ครบแล้วบันทึกครั้งเดียว ต้องเรียกใน exclusive */
  const loadWithCodes = async (needs) => {
    const reviews = await load();
    if (!reviews.some((r) => needs(r) && !r.code)) return reviews;
    const filled = ensureCodes(reviews);
    await save(filled);
    return filled;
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
          const isMine = (r) => r.token === token;
          const mine = (await loadWithCodes(isMine)).find(isMine);
          return json(200, mine ? { found: true, code: mine.code } : { found: false });
        });
      },
    },
    "/api/screen": {
      GET: hostOnly(() => exclusive(async () => json(200, screenView(await load(), await loadLimit())))),
    },
    "/api/screen/limit": {
      PUT: hostOnly(async (request) => {
        const body = await readJson(request, MAX_BODY_BYTES);
        if (body.error) return body.error;
        const { limit } = body.value;
        if (limit !== null && !(Number.isInteger(limit) && limit >= 1 && limit <= MAX_REVIEWS)) return json(400, { error: LIMIT_TEXT.invalid });
        return exclusive(async () => {
          const reviews = await load();
          const won = reviews.filter(hasWon).length;
          if (limit !== null && limit < won) return json(409, { error: LIMIT_TEXT.low(won) });
          await store.put(LIMIT_KEY, limit);
          return json(200, screenView(reviews, limit));
        });
      }),
    },
    "/api/screen/draw": {
      POST: hostOnly(async (request) => {
        const body = await readJson(request, MAX_BODY_BYTES);
        if (body.error) return body.error;
        const { after } = body.value;
        if (!Number.isInteger(after) || after < 0) return json(400, { error: MESSAGES.badAfter });
        return exclusive(async () => {
          const reviews = await load();
          const limit = await loadLimit();
          const won = reviews.filter(hasWon).length;
          // ตรวจ after ก่อน 409: ลองใหม่หลังคำตอบของคนสุดท้ายหาย ต้องได้ผลนั้น ไม่ใช่ข้อผิดพลาด
          if (after !== won) return json(200, { ...screenView(reviews, limit), drawn: false });
          if (limit !== null && won >= limit) return json(409, { error: LIMIT_TEXT.full(limit) });
          const next = drawNext(ensureCodes(reviews), randomInt); // ผู้โชคดีมีรหัสเสมอ บันทึกพร้อมผลสุ่ม
          if (!next) return json(409, { error: reviews.length ? MESSAGES.allDrawn : MESSAGES.nobody });
          await save(next);
          return json(200, { ...screenView(next, limit), drawn: true });
        });
      }),
    },
    "/api/screen/draws": {
      DELETE: hostOnly(() =>
        exclusive(async () => {
          const next = clearDraws(await load());
          await save(next);
          return json(200, screenView(next, await loadLimit()));
        }),
      ),
    },
    "/api/screen/winners": {
      GET: hostOnly(() => exclusive(async () => json(200, winnersView(await loadWithCodes(hasWon))))),
    },
  };
}
