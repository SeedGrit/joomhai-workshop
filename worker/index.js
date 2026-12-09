// Worker กลาง: ไฟล์นิ่งทุกหน้า + API ของห้อง (ห้อง = Durable Object ตัวเดียวชื่อ "room")
// การตั้งค่าอยู่ใน wrangler.jsonc: /api/* และพาธหน้าใน worker/central-routes.js ที่รัน Worker ก่อน (run_worker_first) นอกนั้นเสิร์ฟไฟล์นิ่งตรง
// กุญแจวิทยากรเป็น secret ของ Worker ชื่อ HOST_KEY (npx wrangler secret put HOST_KEY) ไม่อยู่ใน repo
import { DurableObject } from "cloudflare:workers";
import { createRoom } from "./room.js";
import { PAIR_CONFIG_PATH, pairConfigResponse } from "./pair-config.js";
import { centralRoute } from "./central-routes.js";

const ROOM_NAME = "room";

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // ctx.storage (KV API ของ Durable Object แบบ SQLite) มี get/put ตามที่ห้องต้องการอยู่แล้ว
    this.room = createRoom({ store: ctx.storage, hostKey: env.HOST_KEY ?? "", now: Date.now });
  }

  fetch(request) {
    return this.room.fetch(request);
  }

  // นาฬิกาปลุกของ Durable Object (ticket 02): ห้องตั้งปลุกไว้ 24 ชั่วโมงหลังเข้าร่วมครั้งแรก
  // ด้วย ctx.storage.setAlarm() พอถึงเวลา runtime เรียกเมธอดนี้ แล้วห้องลบรายชื่อสดและประวัติ
  alarm() {
    return this.room.alarm();
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    // ticket 05: แม่แบบที่อยู่ Worker ของคู่ (PAIR_URL_TEMPLATE) และที่อยู่หน้าเข้าร่วมของ QR (JOIN_URL) ดู docs/admin.md
    // ตอบที่นี่ ไม่ผ่าน Durable Object
    if (pathname === PAIR_CONFIG_PATH && request.method === "GET") {
      return pairConfigResponse(env.PAIR_URL_TEMPLATE, env.JOIN_URL);
    }
    if (pathname.startsWith("/api/")) return env.ROOM.getByName(ROOM_NAME).fetch(request);
    // หน้าแรกเวิร์กชอปที่ / และหน้าจับรางวัลที่ /draw (ตารางใน worker/central-routes.js)
    const route = centralRoute(pathname);
    if (route?.redirect) return new Response(null, { status: 307, headers: { location: route.redirect + url.search } });
    if (route?.rewrite) {
      // ขอไฟล์นิ่งอีกพาธด้วยคำขอเดิม (method header เดิม) ตอบ 200 ที่อยู่บนแถบไม่เปลี่ยน
      url.pathname = route.rewrite;
      return env.ASSETS.fetch(new Request(url, request));
    }
    // ไม่ตรงกับไฟล์นิ่งใด: ให้ตัวเสิร์ฟไฟล์นิ่งตอบ (404.html พร้อม HTTP 404 ตาม not_found_handling "404-page")
    return env.ASSETS.fetch(request);
  },
};
