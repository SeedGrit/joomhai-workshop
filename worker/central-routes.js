// ทางเข้าหน้าของ Worker กลางเท่านั้น (Worker ของคู่ไม่ใช้ไฟล์นี้ หน้าแรกของคู่ยังเป็นหน้าจับรางวัล index.html)
//   /      → หน้าแรกเวิร์กชอป (workshop.html)    /draw → หน้าจับรางวัล (index.html ไม่แก้สักไบต์)
// ใช้ทั้ง worker/index.js และ tools/serve.mjs ให้ในเครื่องกับของจริงตรงกัน ทุกพาธในตารางนี้ต้องอยู่ใน
// assets.run_worker_first ของ wrangler.jsonc ด้วย (test/central-home.test.js ตรวจ) ไม่อย่างนั้นตัวเสิร์ฟไฟล์นิ่งตอบเองก่อน
//
// rewrite = ขอไฟล์นิ่งที่พาธนี้แทน ตอบ 200 ที่อยู่บนแถบไม่เปลี่ยน
//   ใช้พาธที่ html_handling "auto-trailing-slash" เสิร์ฟตรงโดยไม่ redirect: "/workshop" (ไม่ใช่ "/workshop.html")
//   และ "/" สำหรับ index.html (ขอ "/index.html" จะได้ 307 กลับไป "/")
// redirect = ส่ง 307 ไปที่อยู่หลัก (เก็บ ?query ไว้) แบบเดียวกับที่ html_handling ทำกับ /join/ → /join
export const CENTRAL_ROUTES = Object.freeze({
  "/": { rewrite: "/workshop" },
  "/draw": { rewrite: "/" },
  "/draw/": { redirect: "/draw" },
  "/index": { redirect: "/draw" },
  "/index.html": { redirect: "/draw" },
  "/workshop": { redirect: "/" },
  "/workshop.html": { redirect: "/" },
});

// คืน { rewrite } / { redirect } / null (พาธอื่นทั้งหมด ไม่เกี่ยว)
export function centralRoute(pathname) {
  return Object.hasOwn(CENTRAL_ROUTES, pathname) ? CENTRAL_ROUTES[pathname] : null;
}
