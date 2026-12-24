// ทางเข้าของ Worker แบบรีวิว (review.menn.me · wrangler.review.jsonc) แยกจาก Worker กลางโดยสิ้นเชิง
// assets.run_worker_first: true ทุกคำขอผ่านฟังก์ชันนี้ก่อน เสิร์ฟได้เฉพาะรายการในไฟล์นี้ นอกนั้น 404
//   /            → 307 ไป /review
//   /review      แบบรีวิวของผู้ฟัง · /reviews ผลรีวิวของผู้จัด (พิมพ์กุญแจผู้จัดในหน้า หรือ /reviews#key=<HOST_KEY>)
//   /screen      จอรายชื่อและสุ่มของที่ระลึก สำหรับโปรเจกเตอร์ (กุญแจผู้จัดเดียวกัน)
//   ไฟล์ JS/CSS/ฟอนต์/ไอคอน/ภาพที่สามหน้านี้โหลด (test/review-worker.test.js ตรวจว่าครบและไม่เกิน)
//                ทุกหน้าใช้ src/review.css ไฟล์เดียว ไม่โหลด style.css/live.css
//   /api/review /api/review/me /api/reviews /api/screen /api/screen/limit /api/screen/draw /api/screen/draws /api/screen/winners → Durable Object ReviewBox (worker/review-box.js) API อื่นของห้องไม่มีที่นี่
//   /robots.txt  ห้ามเครื่องมือค้นหาทั้งเว็บ
// ทุกคำตอบมี X-Robots-Tag: noindex, nofollow
// ชื่องานบนหน้า: ค่าใน "vars" (EVENT_NAME, EVENT_TITLE) แทนข้อความในแท็กที่มี data-event="name" / "title"
//   ไม่ตั้งค่า = ใช้ข้อความเริ่มต้นใน review.html / reviews.html / screen.html

export const REVIEW_BOX_NAME = "reviews";
export const ROBOTS_TXT = "User-agent: *\nDisallow: /\n";
export const NO_INDEX = "noindex, nofollow";

// หน้า (html_handling "auto-trailing-slash" ของ assets เสิร์ฟ review.html ที่ /review)
export const REVIEW_PAGES = Object.freeze(["/review", "/reviews", "/screen"]);
// ไฟล์ที่หน้าโหลด: <link>/<script>/<img> ใน HTML, import ใน JS, url() ใน CSS
export const REVIEW_FILES = Object.freeze([
  "/favicon.svg",
  "/src/review.css",
  "/src/review.js",
  "/src/review-code.js",
  "/src/nickname.js",
  "/src/reviews-host.js",
  "/src/reviews-csv.js",
  "/src/reviews-auth.js",
  "/src/review-screen.js",
  "/src/review-screen-logic.js",
  "/src/qr.js",
  "/src/vendor/qrcodegen.js",
  "/src/confetti.js",
  // แบบของ Muse สำหรับหน้าผู้ร่วมงาน (review.html และ url() ใน src/review.css)
  "/src/review-assets/SeedLoopless-VF-th-latn.2.woff2",
  "/src/review-assets/VibeVai.svg",
  "/src/review-assets/Meetup.svg",
  "/src/review-assets/star-off.svg",
  "/src/review-assets/star-on.svg",
  "/src/review-assets/gift-green.svg",
  "/src/review-assets/gift.svg",
  "/src/review-assets/celebrate.svg",
  "/src/review-assets/muse.webp",
  "/src/review-assets/matt.webp",
  "/src/review-assets/max.webp",
]);
export const REVIEW_API = Object.freeze([
  "/api/review", "/api/review/me", "/api/reviews",
  "/api/screen", "/api/screen/limit", "/api/screen/draw", "/api/screen/draws", "/api/screen/winners",
]);

const EVENT_VARS = Object.freeze({ name: "EVENT_NAME", title: "EVENT_TITLE" });

/** พาธนี้เป็นไฟล์นิ่งที่ Worker แบบรีวิวยอมเสิร์ฟไหม */
export function isReviewAsset(pathname) {
  return REVIEW_PAGES.includes(pathname) || REVIEW_FILES.includes(pathname);
}

const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** แทนข้อความในแท็ก data-event="name|title" ด้วยค่าจาก env (ค่าว่าง/ไม่ตั้ง = ไม่แตะ) */
export function brandHtml(html, env = {}) {
  return html.replace(/(<([a-z][a-z0-9]*)\b[^>]*\bdata-event="(name|title)"[^>]*>)[^<]*(<\/\2>)/g, (all, open, _tag, field, close) => {
    const value = env[EVENT_VARS[field]];
    return typeof value === "string" && value.trim() ? open + escapeHtml(value.trim()) + close : all;
  });
}

const text = (status, body, headers = {}) =>
  new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", ...headers } });

const notFound = () => text(404, "ไม่พบหน้านี้\n");

function withNoIndex(res) {
  const out = new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers });
  out.headers.set("x-robots-tag", NO_INDEX);
  return out;
}

async function branded(res, env) {
  const headers = new Headers(res.headers);
  // เนื้อหาเปลี่ยนจากไฟล์ต้นฉบับ: ETag/ความยาวเดิมใช้ไม่ได้
  headers.delete("etag");
  headers.delete("content-length");
  return new Response(brandHtml(await res.text(), env), { status: res.status, headers });
}

/**
 * @param {Request} request
 * @param {{ASSETS: {fetch(r: Request): Promise<Response>}, REVIEWS: {getByName(name: string): {fetch(r: Request): Promise<Response>}},
 *   EVENT_NAME?: string, EVENT_TITLE?: string}} env
 */
export async function handleReviewSite(request, env) {
  return withNoIndex(await route(request, env));
}

async function route(request, env) {
  const url = new URL(request.url);
  const { pathname } = url;
  const readOnly = request.method === "GET" || request.method === "HEAD";

  if (REVIEW_API.includes(pathname)) return env.REVIEWS.getByName(REVIEW_BOX_NAME).fetch(request);
  // API อื่นของห้อง (join/state/stage/rounds ...) ไม่มีที่นี่: 404 เป็น JSON แบบเดียวกับ API
  if (pathname.startsWith("/api/")) {
    return new Response(JSON.stringify({ error: "ไม่พบเส้นทางนี้" }), {
      status: 404,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    });
  }
  if (pathname === "/") return new Response(null, { status: 307, headers: { location: `/review${url.search}` } });
  if (pathname === "/robots.txt") {
    if (!readOnly) return text(405, "Method Not Allowed\n", { allow: "GET, HEAD" });
    return text(200, request.method === "HEAD" ? null : ROBOTS_TXT, { "cache-control": "public, max-age=3600" });
  }
  if (!isReviewAsset(pathname)) return notFound();
  if (!readOnly) return text(405, "Method Not Allowed\n", { allow: "GET, HEAD" });

  const res = await env.ASSETS.fetch(request);
  if (REVIEW_PAGES.includes(pathname) && res.status === 200 && request.method === "GET") return branded(res, env);
  return res;
}
