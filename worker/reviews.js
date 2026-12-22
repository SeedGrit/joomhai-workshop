// แบบรีวิว: ผู้ฟังให้คะแนนและความเห็นต่อวิทยากร อ่านได้เฉพาะคนที่ถือกุญแจวิทยากร
//
// สัญญา API (JSON ทั้งหมด)
//   POST   /api/review  {token, rating, liked?, improve?, name?}
//                        → 200 {ok: true, updated} | 400/409/413 {error}
//          หนึ่งเครื่องหนึ่งรีวิว: โทเคนเดิมส่งซ้ำ = เขียนทับรีวิวเดิมของเครื่องนั้น
//   GET    /api/reviews (Authorization: Bearer <กุญแจวิทยากร>)
//                        → 200 {count, average, reviews: {name, rating, liked, improve, at}[]} | 401 {error}
//          ไม่มีโทเคนเครื่องในคำตอบ average = null เมื่อยังไม่มีรีวิว
//   DELETE /api/reviews (กุญแจวิทยากร) ล้างรีวิวทั้งหมด → 200 {count: 0, average: null, reviews: []} | 401 {error}
//
// เก็บใต้คีย์ "reviews" แยกจากสถานะห้อง ("room"): นาฬิกาปลุก 24 ชั่วโมงและปุ่ม "เริ่มใหม่" ของห้องไม่ลบรีวิว
// รีวิวอยู่จนกว่าวิทยากรกดล้างที่หน้า /reviews (หรือเรียก DELETE /api/reviews)
// เขียนผ่าน exclusive ตัวเดียวกับห้อง คำขอจึงอ่าน-แก้-เขียนไม่ทับกัน

import { checkNickname, cleanNickname, countCharacters } from "../src/nickname.js";

export const MAX_REVIEWS = 500;
export const MAX_REVIEW_TEXT = 500;
// เพดาน code unit ต่อช่องข้อความ กันตัวอักษรที่ซ้อนเครื่องหมายจนข้อความยาวผิดปกติ (500 ตัวอักษรไทยทั่วไปไม่ถึง)
const MAX_TEXT_CODE_UNITS = 1000;
const MAX_REVIEW_BODY_BYTES = 16 * 1024;
// เพดานขนาดรีวิวทั้งหมดเมื่อเป็น JSON (UTF-8) เก็บเป็นค่าเดียวใต้คีย์เดียว ให้ต่ำกว่าเพดานค่าต่อคีย์ของ Durable Object มาก
export const MAX_REVIEWS_BYTES = 1024 * 1024;
const REVIEWS_KEY = "reviews";

const MESSAGES = {
  badRating: "กรุณาให้คะแนน 1–5 ดาว",
  tooLongText: `ข้อความยาวได้ไม่เกิน ${MAX_REVIEW_TEXT} ตัวอักษร`,
  notText: "ข้อความต้องเป็นตัวอักษร",
  full: `รับรีวิวครบ ${MAX_REVIEWS} รายการแล้ว ขอบคุณที่สนใจ`,
  storageFull: "พื้นที่เก็บรีวิวเต็มแล้ว ขอบคุณที่สนใจ",
  unauthorized: "ต้องเปิดหน้านี้ด้วยลิงก์วิทยากร (กุญแจไม่มีหรือไม่ถูกต้อง)",
};

// อักขระมองไม่เห็นแบบเดียวกับชื่อเล่น แต่เก็บการขึ้นบรรทัดใหม่ไว้
const INVISIBLE = /[\p{Cf}\p{Cs}\p{Co}\p{DI}]|(?![\n])\p{Cc}/gu;

/** ทำความสะอาดข้อความยาว: ขึ้นบรรทัดใหม่เป็น \n เว้นวรรคแบบอื่นเป็นช่องว่าง ตัดอักขระมองไม่เห็น บรรทัดว่างติดกันไม่เกินหนึ่ง */
export function cleanText(raw) {
  return String(raw)
    .replace(/\r\n?|[\u2028\u2029\v\f\x85]/g, "\n")
    .normalize("NFC")
    .replace(/[^\S\n]/g, " ")
    .replace(INVISIBLE, "")
    .replace(/ +\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** ตรวจช่องข้อความที่ไม่บังคับ: ไม่ส่ง/ว่าง = "" */
function checkText(raw) {
  if (raw === undefined || raw === null) return { ok: true, text: "" };
  if (typeof raw !== "string") return { ok: false, error: MESSAGES.notText };
  if (raw.length > MAX_TEXT_CODE_UNITS * 4) return { ok: false, error: MESSAGES.tooLongText };
  const text = cleanText(raw);
  if (countCharacters(text) > MAX_REVIEW_TEXT || text.length > MAX_TEXT_CODE_UNITS) return { ok: false, error: MESSAGES.tooLongText };
  return { ok: true, text };
}

/** ชื่อเล่นไม่บังคับ: ไม่ส่งหรือมีแต่ช่องว่าง = ไม่ระบุชื่อ ใส่มาแล้วใช้กติกาเดียวกับหน้าเข้าร่วม */
function checkOptionalName(raw) {
  if (raw === undefined || raw === null) return { ok: true, name: "" };
  if (typeof raw === "string" && raw.length <= 1000 && cleanNickname(raw) === "") return { ok: true, name: "" };
  return checkNickname(raw);
}

/**
 * @typedef {Object} StoredReview  รีวิวในที่เก็บ (มีโทเคนเครื่อง ห้ามส่งออก)
 * @property {string} token
 * @property {string} name     ชื่อเล่น หรือ "" = ไม่ระบุ
 * @property {number} rating   1–5
 * @property {string} liked
 * @property {string} improve
 * @property {number} at       เวลาส่งล่าสุด (ms)
 */

/**
 * รับรีวิว (ฟังก์ชันล้วน): คืน {reviews, status, body} โดยไม่แก้รายการเดิม
 * @param {StoredReview[]} reviews
 * @param {{token: string, rating: unknown, liked?: unknown, improve?: unknown, name?: unknown}} input  token ผ่านการตรวจรูปแบบแล้ว
 */
export function submitReview(reviews, { token, rating, liked, improve, name }, at, { maxBytes = MAX_REVIEWS_BYTES } = {}) {
  const reject = (status, error) => ({ reviews, status, body: { error } });
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return reject(400, MESSAGES.badRating);
  const likedChecked = checkText(liked);
  if (!likedChecked.ok) return reject(400, likedChecked.error);
  const improveChecked = checkText(improve);
  if (!improveChecked.ok) return reject(400, improveChecked.error);
  const nameChecked = checkOptionalName(name);
  if (!nameChecked.ok) return reject(400, nameChecked.error);

  const review = { token, name: nameChecked.name, rating, liked: likedChecked.text, improve: improveChecked.text, at };
  const index = reviews.findIndex((r) => r.token === token);
  if (index === -1 && reviews.length >= MAX_REVIEWS) return reject(409, MESSAGES.full);
  const next = index === -1 ? [...reviews, review] : reviews.map((r, i) => (i === index ? review : r));
  if (new TextEncoder().encode(JSON.stringify(next)).length > maxBytes) return reject(409, MESSAGES.storageFull);
  return { reviews: next, status: 200, body: { ok: true, updated: index !== -1 } };
}

/** มุมมองของวิทยากร: เรียงตามเวลาส่งล่าสุด ไม่มีโทเคนเครื่อง */
export function reviewsView(reviews) {
  const list = [...reviews]
    .sort((a, b) => a.at - b.at)
    .map(({ name, rating, liked, improve, at }) => ({ name, rating, liked, improve, at }));
  const average = list.length ? Math.round((list.reduce((sum, r) => sum + r.rating, 0) / list.length) * 100) / 100 : null;
  return { count: list.length, average, reviews: list };
}

/**
 * เส้นทางของแบบรีวิว ใช้ exclusive/isHost และตัวช่วย HTTP ตัวเดียวกับห้อง (worker/room.js)
 * @param {{store: {get(key: string): Promise<any>, put(key: string, value: any): Promise<void>},
 *   exclusive: <T>(fn: () => Promise<T>) => Promise<T>, isHost: (request: Request) => Promise<boolean>,
 *   readJson: Function, json: (status: number, body: any) => Response, now: () => number,
 *   tokenPattern: RegExp, badTokenMessage: string}} deps
 */
export function reviewRoutes({ store, exclusive, isHost, readJson, json, now, tokenPattern, badTokenMessage }) {
  const unauthorized = () => json(401, { error: MESSAGES.unauthorized });
  const load = async () => (await store.get(REVIEWS_KEY)) ?? [];
  const save = (reviews) => store.put(REVIEWS_KEY, reviews);
  return {
    "/api/review": {
      POST: async (request) => {
        const body = await readJson(request, MAX_REVIEW_BODY_BYTES);
        if (body.error) return body.error;
        const { token } = body.value;
        if (typeof token !== "string" || !tokenPattern.test(token)) return json(400, { error: badTokenMessage });
        return exclusive(async () => {
          const reviews = await load();
          const result = submitReview(reviews, body.value, now());
          if (result.reviews !== reviews) await save(result.reviews);
          return json(result.status, result.body);
        });
      },
    },
    "/api/reviews": {
      GET: async (request) => {
        if (!(await isHost(request))) return unauthorized();
        return json(200, reviewsView(await load()));
      },
      DELETE: async (request) => {
        if (!(await isHost(request))) return unauthorized();
        return exclusive(async () => {
          await save([]);
          return json(200, reviewsView([]));
        });
      },
    },
  };
}
