// กล่องรีวิว: API แบบรีวิวอย่างเดียว (ไม่มีห้อง รายชื่อสด รอบ หรือจอเวที) สำหรับ Worker แบบรีวิว (wrangler.review.jsonc)
//   POST /api/review, GET/DELETE /api/reviews ตามสัญญาใน worker/reviews.js เส้นทางอื่นได้ 404 JSON
// ใช้ reviewRoutes ตัวเดียวกับห้องของ Worker กลาง และตัวช่วย HTTP ตัวเดียวกันจาก worker/room.js
// บน Cloudflare ใช้ ctx.storage ของ Durable Object ReviewBox (worker/review-worker.js) ตอนเทสต์ใช้ memoryStore()
import { BAD_TOKEN_MESSAGE, TOKEN_PATTERN, hostChecker, json, readJson, routeRequest, serialQueue } from "./room.js";
import { reviewRoutes } from "./reviews.js";

/**
 * @param {Object} options
 * @param {{get(key: string): Promise<any>, put(key: string, value: any): Promise<void>}} options.store
 * @param {string} [options.hostKey]  กุญแจผู้จัด ถ้าว่าง อ่าน/ล้างรีวิวไม่ได้เลย
 * @param {() => number} [options.now]
 */
export function createReviewBox({ store, hostKey = "", now = Date.now }) {
  const routes = reviewRoutes({
    store,
    exclusive: serialQueue(),
    isHost: hostChecker(hostKey),
    readJson,
    json,
    now,
    tokenPattern: TOKEN_PATTERN,
    badTokenMessage: BAD_TOKEN_MESSAGE,
  });
  return {
    /** @param {Request} request */
    fetch: async (request) => routeRequest(routes, request),
  };
}
