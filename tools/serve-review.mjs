// เซิร์ฟเวอร์ในเครื่องของ Worker แบบรีวิว: node tools/serve-review.mjs  (PORT=5174 / HOST_KEY=... / EVENT_NAME=... / EVENT_TITLE=...)
// ใช้ทางเข้าเดียวกับ Worker จริง (worker/review-site.js) ไฟล์นิ่งอ่านจาก repo ตามกติกา .assetsignore
// และ API รีวิวด้วยที่เก็บในหน่วยความจำ (worker/review-box.js) ไม่ได้ตั้ง HOST_KEY = ใช้ "dev-host-key" (เปิดที่ localhost เท่านั้น)
import { createServer } from "node:http";
import { readFile, realpath, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadAssetsIgnore } from "./assets-ignore.mjs";
import { memoryStore } from "../worker/room.js";
import { createReviewBox } from "../worker/review-box.js";
import { handleReviewSite } from "../worker/review-site.js";

const DEV_HOST_KEY = "dev-host-key";
const MAX_BODY = 64 * 1024;
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".webp": "image/webp",
};

/**
 * แทน binding ASSETS ของ Worker: /review → review.html แบบ html_handling "auto-trailing-slash" (ส่วนที่ใช้ที่นี่)
 * ไฟล์ที่ .assetsignore ตัดหรือไม่มีอยู่ = 404 (not_found_handling "none")
 */
export async function fileAssets(rootDir) {
  const root = await realpath(rootDir);
  const ignored = loadAssetsIgnore(root);
  return {
    async fetch(request) {
      let pathname = decodeURIComponent(new URL(request.url).pathname);
      if (!extname(pathname)) pathname += ".html";
      const rel = pathname.slice(1);
      const file = resolve(root, rel);
      if (!file.startsWith(root + sep) || ignored(rel)) return new Response(null, { status: 404 });
      const info = await stat(file).catch(() => null);
      if (!info?.isFile()) return new Response(null, { status: 404 });
      const body = await readFile(file);
      const headers = {
        "content-type": TYPES[extname(file)] ?? "application/octet-stream",
        etag: `"${createHash("sha1").update(body).digest("hex")}"`,
        "cache-control": "public, max-age=0, must-revalidate",
      };
      return new Response(request.method === "HEAD" ? null : body, { status: 200, headers });
    },
  };
}

/** env แบบเดียวกับ Worker จริง: ASSETS จากดิสก์ REVIEWS.getByName() คืนกล่องรีวิวในหน่วยความจำกล่องเดียว */
export async function reviewEnv({ root = fileURLToPath(new URL("..", import.meta.url)), hostKey = "", now = Date.now, vars = {} } = {}) {
  const box = createReviewBox({ store: memoryStore(), hostKey, now });
  return { ...vars, ASSETS: await fileAssets(root), REVIEWS: { getByName: () => box } };
}

function readBody(req) {
  return new Promise((done, fail) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size <= MAX_BODY) chunks.push(c);
    });
    req.on("end", () => done(size > MAX_BODY ? null : Buffer.concat(chunks)));
    req.on("error", fail);
  });
}

export async function startReviewServer({ port = 5174, host = "127.0.0.1", hostKey = DEV_HOST_KEY, vars = {}, log = true } = {}) {
  const env = await reviewEnv({ hostKey, vars });
  const server = createServer(async (req, res) => {
    try {
      const body = req.method === "GET" || req.method === "HEAD" ? undefined : await readBody(req);
      if (body === null) {
        res.writeHead(413, { "content-type": "application/json; charset=utf-8", connection: "close" });
        return res.end(JSON.stringify({ error: "ข้อมูลที่ส่งมายาวเกินไป" }));
      }
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
      const response = await handleReviewSite(new Request(new URL(req.url, `http://${req.headers.host ?? "localhost"}`), { method: req.method, headers, body }), env);
      const out = Buffer.from(await response.arrayBuffer());
      res.writeHead(response.status, { ...Object.fromEntries(response.headers), "content-length": out.length });
      res.end(req.method === "HEAD" ? undefined : out);
    } catch {
      if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      res.end("Internal Server Error");
    }
  });
  await new Promise((done, fail) => {
    server.once("error", fail);
    server.listen(port, host, done);
  });
  const url = `http://${host.includes(":") ? `[${host}]` : host}:${server.address().port}`;
  if (log) {
    console.log(`แบบรีวิว: ${url}/review  ผลรีวิว (ลิงก์ผู้จัด): ${url}/reviews#key=${encodeURIComponent(hostKey)}  จอรายชื่อ: ${url}/screen  กด Ctrl+C เพื่อหยุด`);
  }
  return { server, url };
}

// รันตรงด้วย node tools/serve-review.mjs (เปิดที่ 127.0.0.1 เท่านั้น)
if (process.argv[1] && import.meta.url === pathToFileURL(await realpath(process.argv[1])).href) {
  const vars = Object.fromEntries(["EVENT_NAME", "EVENT_TITLE"].filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
  await startReviewServer({ port: Number(process.env.PORT) || 5174, hostKey: process.env.HOST_KEY || DEV_HOST_KEY, vars });
}
