// Worker แบบรีวิว (review.menn.me) แยกจาก Worker กลาง: config อยู่ใน wrangler.review.jsonc
// deploy: npx --yes wrangler@4.171.0 deploy -c wrangler.review.jsonc (ดู docs/admin.md หัวข้อ "Worker แบบรีวิว")
// กุญแจผู้จัดเป็น secret ของ Worker นี้: npx --yes wrangler@4.171.0 secret put HOST_KEY -c wrangler.review.jsonc
// เส้นทางทั้งหมดอยู่ใน worker/review-site.js ส่วน API รีวิวอยู่ใน worker/review-box.js + worker/reviews.js
import { DurableObject } from "cloudflare:workers";
import { createReviewBox } from "./review-box.js";
import { handleReviewSite } from "./review-site.js";

// Durable Object แบบ SQLite ตัวเดียวชื่อ "reviews" เก็บรีวิวทั้งหมดของงาน (คีย์ "reviews" ใน ctx.storage)
// และจำนวนผู้โชคดีที่ผู้จัดตั้งไว้ (คีย์ "drawLimit")
export class ReviewBox extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.box = createReviewBox({ store: ctx.storage, hostKey: env.HOST_KEY ?? "", now: Date.now });
  }

  fetch(request) {
    return this.box.fetch(request);
  }
}

export default {
  fetch(request, env) {
    return handleReviewSite(request, env);
  },
};
