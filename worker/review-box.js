// กล่องรีวิว: API แบบรีวิวและจอรายชื่อ (ไม่มีห้อง รายชื่อสด รอบ หรือจอเวที) สำหรับ Worker แบบรีวิว (wrangler.review.jsonc)
//   POST /api/review, GET/DELETE /api/reviews ตามสัญญาใน worker/reviews.js
//   POST /api/review/me, GET /api/screen, PUT /api/screen/limit, POST /api/screen/draw, DELETE /api/screen/draws,
//   GET /api/screen/winners ตาม worker/review-screen.js
//   เส้นทางอื่นได้ 404 JSON
// ใช้ reviewRoutes ตัวเดียวกับห้องของ Worker กลาง และตัวช่วย HTTP ตัวเดียวกันจาก worker/room.js
// บน Cloudflare ใช้ ctx.storage ของ Durable Object ReviewBox (worker/review-worker.js) ตอนเทสต์ใช้ memoryStore()
import { BAD_TOKEN_MESSAGE, TOKEN_PATTERN, hostChecker, json, readJson, routeRequest, serialQueue } from "./room.js";
import { reviewRoutes } from "./reviews.js";
import { screenRoutes } from "./review-screen.js";

/**
 * @param {Object} options
 * @param {{get(key: string): Promise<any>, put(key: string, value: any): Promise<void>}} options.store
 * @param {string} [options.hostKey]  กุญแจผู้จัด ถ้าว่าง อ่าน/ล้างรีวิวและใช้จอรายชื่อไม่ได้เลย
 * @param {() => number} [options.now]
 * @param {(n: number) => number} [options.randomInt]  แหล่งสุ่มผู้โชคดี (เปลี่ยนได้ตอนทดสอบ)
 */
export function createReviewBox({ store, hostKey = "", now = Date.now, randomInt }) {
  const deps = {
    store,
    exclusive: serialQueue(), // คิวเดียวกันทั้งส่งรีวิวและสุ่ม
    isHost: hostChecker(hostKey),
    readJson,
    json,
    now,
    tokenPattern: TOKEN_PATTERN,
    badTokenMessage: BAD_TOKEN_MESSAGE,
  };
  const routes = { ...reviewRoutes(deps), ...screenRoutes({ ...deps, randomInt }) };
  return {
    /** @param {Request} request */
    fetch: async (request) => routeRequest(routes, request),
  };
}
