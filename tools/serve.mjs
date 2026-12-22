// เซิร์ฟเวอร์ในเครื่อง: node tools/serve.mjs  (PORT=8080 / HOST=0.0.0.0 / HOST_KEY=... เปลี่ยนได้)
// PAIR_URL_TEMPLATE=http://127.0.0.1:9000/{team} ชี้ "ใช้โค้ดของ team-NN" บนจอเวทีไปที่เซิร์ฟเวอร์จำลอง (ticket 05)
// JOIN_URL=https://<โดเมน>/join ให้ QR บนจอเวทีชี้ไปที่อยู่นี้แทน /join ของเซิร์ฟเวอร์นี้ (ไม่ตั้ง = เหมือนเดิม)
// เสิร์ฟไฟล์นิ่งตามกติกาเดียวกับ Worker กลาง (.assetsignore) และ API ของห้องด้วยที่เก็บในหน่วยความจำ
import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadAssetsIgnore } from "./assets-ignore.mjs";
import { createRoom, memoryStore } from "../worker/room.js";
import { PAIR_CONFIG_PATH, pairConfigResponse } from "../worker/pair-config.js";
import { centralRoute } from "../worker/central-routes.js";

// กุญแจวิทยากรสำหรับพัฒนาในเครื่องเท่านั้น: ใช้เมื่อไม่ได้ตั้ง HOST_KEY และเปิดที่ localhost
export const DEV_HOST_KEY = "dev-host-key";
// เพดานหยาบของเซิร์ฟเวอร์ในเครื่อง ห้องตัดสินเพดานจริงของแต่ละเส้นทางเอง (แบบรีวิวรับได้ถึง 16 KB)
const MAX_API_BODY = 64 * 1024;
const ALARM_CHECK_MS = 60 * 1000;

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

const isLoopback = (host) => ["127.0.0.1", "localhost", "::1"].includes(host);

function send(res, code, text, headers = {}) {
  res.writeHead(code, { "content-type": "text/plain; charset=utf-8", ...headers });
  res.end(text);
}

// หน้าไม่พบหน้าแบบเดียวกับ assets.not_found_handling "404-page" ของ Worker: เนื้อหา 404.html ที่ราก พร้อมสถานะ 404
// ใช้กับทุกพาธที่ไม่เสิร์ฟ รวมไฟล์ซ่อนและไฟล์ที่ .assetsignore ตัด (ได้หน้าเดียวกัน ไม่ได้เนื้อหาไฟล์) อ่านใหม่ทุกครั้ง แก้แล้วเห็นทันที
// ไม่มี 404.html (เช่นรากจำลองในเทสต์) ตอบข้อความสั้น "Not Found" แบบเดิม
async function sendNotFound(root, req, res) {
  let page;
  try {
    page = await readFile(join(root, "404.html"));
  } catch {
    return send(res, 404, req.method === "HEAD" ? "" : "Not Found");
  }
  res.writeHead(404, {
    "content-type": TYPES[".html"],
    "content-length": page.length,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(req.method === "HEAD" ? undefined : page);
}

async function statOrNull(path) {
  try {
    return await stat(path);
  } catch {
    return null;
  }
}

async function resolveFile(root, ignored, pathname) {
  // กันไฟล์ซ่อน, .., null byte, backslash และไฟล์ที่ไม่ใช่หน้าเว็บ
  if (pathname.includes("\0") || pathname.includes("\\")) return { code: 400 };
  if (pathname.split("/").some((seg) => seg.startsWith("."))) return { code: 404 };
  if (pathname.endsWith("/")) pathname += "index.html";
  // /join → join.html แบบเดียวกับ html_handling "auto-trailing-slash" ของ Workers
  if (!extname(pathname) && !(await statOrNull(resolve(root, `.${pathname}`)))) pathname += ".html";
  if (ignored(pathname.slice(1))) return { code: 404 };

  let file;
  try {
    file = await realpath(resolve(root, `.${pathname}`));
  } catch {
    return { code: 404 };
  }
  if (!file.startsWith(root + sep)) return { code: 404 };
  const rel = file.slice(root.length + 1).split(sep).join("/");
  const info = await stat(file);
  if (ignored(info.isDirectory() ? `${rel}/` : rel)) return { code: 404 };
  if (info.isDirectory()) return { code: 301, location: `${pathname}/` };
  if (!info.isFile()) return { code: 404 };
  return { code: 200, file, size: info.size };
}

function readBody(req, limit) {
  return new Promise((done, fail) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        done(null);
        req.resume();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => done(size > limit ? null : Buffer.concat(chunks)));
    req.on("error", fail);
  });
}

async function handleApi(room, req, res) {
  let body;
  if (req.method !== "GET" && req.method !== "HEAD") {
    body = await readBody(req, MAX_API_BODY);
    if (body === null) {
      return send(res, 413, JSON.stringify({ error: "ข้อมูลที่ส่งมายาวเกินไป" }), {
        "content-type": "application/json; charset=utf-8",
        connection: "close",
      });
    }
  }
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
  const request = new Request(new URL(req.url, "http://localhost"), { method: req.method, headers, body });
  const response = await room.fetch(request);
  const out = Buffer.from(await response.arrayBuffer());
  res.writeHead(response.status, { ...Object.fromEntries(response.headers), "content-length": out.length });
  res.end(req.method === "HEAD" ? undefined : out);
}

/**
 * เปิดเซิร์ฟเวอร์
 * @returns {Promise<{ server: import("node:http").Server, url: string, hostKey: string }>}
 */
export async function startServer({
  root = fileURLToPath(new URL("..", import.meta.url)),
  port = 5173,
  host = "127.0.0.1",
  hostKey,
  pairUrlTemplate,
  joinUrl,
  now = Date.now,
  log = true,
} = {}) {
  root = await realpath(root);
  const ignored = loadAssetsIgnore(root);
  const room = createRoom({ store: memoryStore(), hostKey, now });
  // แทนนาฬิกาปลุกของ Durable Object: ตรวจทุกนาทีว่าครบ 24 ชั่วโมงหรือยัง (คำขอที่เข้ามาก็เห็นห้องว่างทันทีอยู่แล้ว)
  const alarmTimer = setInterval(() => room.alarmIfDue().catch(() => {}), ALARM_CHECK_MS);
  alarmTimer.unref();

  const server = createServer(async (req, res) => {
    try {
      let pathname;
      let target;
      try {
        target = new URL(req.url, "http://localhost");
        pathname = decodeURIComponent(target.pathname);
      } catch {
        return send(res, 400, "Bad Request");
      }
      if (pathname === PAIR_CONFIG_PATH && req.method === "GET") {
        const response = pairConfigResponse(pairUrlTemplate, joinUrl);
        res.writeHead(response.status, Object.fromEntries(response.headers));
        return res.end(await response.text());
      }
      if (pathname.startsWith("/api/")) return await handleApi(room, req, res);
      if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Method Not Allowed", { allow: "GET, HEAD" });

      // /draw เป็นหน้าซ้อมด้วยรายชื่อสมมติสำหรับรันในเครื่อง
      const route = target.pathname === "/draw" ? { rewrite: "/" } : centralRoute(target.pathname);
      if (route?.redirect) return send(res, 307, "", { location: route.redirect + target.search });
      if (route?.rewrite) pathname = route.rewrite;

      const found = await resolveFile(root, ignored, pathname);
      if (found.code === 301) return send(res, 301, "", { location: found.location });
      if (found.code === 404) return await sendNotFound(root, req, res);
      if (found.code !== 200) return send(res, found.code, "Bad Request");
      res.writeHead(200, {
        "content-type": TYPES[extname(found.file).toLowerCase()] ?? "application/octet-stream",
        "content-length": found.size,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      });
      if (req.method === "HEAD") return res.end();
      createReadStream(found.file).on("error", () => res.destroy()).pipe(res);
    } catch {
      if (!res.headersSent) send(res, 500, "Internal Server Error");
      else res.destroy();
    }
  });

  server.on("close", () => clearInterval(alarmTimer));
  await new Promise((done, fail) => {
    server.once("error", fail);
    server.listen(port, host, done);
  });
  const shown = host === "0.0.0.0" || host === "::" ? "localhost" : host.includes(":") ? `[${host}]` : host;
  const url = `http://${shown}:${server.address().port}`;
  if (log) {
    console.log(`เปิดเบราว์เซอร์ที่ ${url}/  (หน้าจับรางวัล: /draw  หน้ารันเคส: /runner)  กด Ctrl+C เพื่อหยุด`);
    console.log(`หน้าเข้าร่วม: ${url}/join`);
    console.log(`จอเวที (ลิงก์วิทยากร): ${url}/stage#key=${encodeURIComponent(hostKey ?? "")}`);
    console.log(`แบบรีวิว: ${url}/review  ผลรีวิว (ลิงก์วิทยากร): ${url}/reviews#key=${encodeURIComponent(hostKey ?? "")}`);
  }
  return { server, url, hostKey };
}

// รันตรงด้วย node tools/serve.mjs
if (process.argv[1] && import.meta.url === pathToFileURL(await realpath(process.argv[1])).href) {
  const port = Number(process.env.PORT) || 5173;
  const host = process.env.HOST || "127.0.0.1";
  let hostKey = process.env.HOST_KEY;
  if (!hostKey) {
    if (isLoopback(host)) {
      hostKey = DEV_HOST_KEY;
      console.log(`ไม่ได้ตั้ง HOST_KEY: ใช้กุญแจวิทยากรสำหรับพัฒนาในเครื่อง "${DEV_HOST_KEY}" (ใช้ได้เฉพาะ localhost)`);
    } else {
      hostKey = randomBytes(18).toString("base64url");
      console.log("ไม่ได้ตั้ง HOST_KEY และเปิดให้เครื่องอื่นเข้าได้: สุ่มกุญแจวิทยากรใหม่สำหรับรอบนี้ (ดูลิงก์จอเวทีด้านล่าง)");
    }
  }
  await startServer({ port, host, hostKey, pairUrlTemplate: process.env.PAIR_URL_TEMPLATE, joinUrl: process.env.JOIN_URL });
}
