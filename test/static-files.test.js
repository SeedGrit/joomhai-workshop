// ทดสอบว่าไฟล์ที่ไม่ใช่หน้าเว็บไม่ถูกเสิร์ฟ: กติกา .assetsignore ของ Worker กลาง และเซิร์ฟเวอร์ในเครื่องที่ใช้กติกาเดียวกัน
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadAssetsIgnore } from "../tools/assets-ignore.mjs";
import { startServer } from "../tools/serve.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const HOST_KEY = "serve-test-key-123";

const FORBIDDEN = [
  "_solution/eligibility.js",
  "docs/class-plan.md",
  "docs/adr/0001-own-small-worker-for-live-names.md",
  "test/room.test.js",
  "tools/serve.mjs",
  "worker/room.js",
  "worker/index.js",
  "package.json",
  "README.md",
  "CONTEXT.md",
  "LICENSE",
  "wrangler.jsonc",
  ".assetsignore",
  ".gitignore",
  ".git/config",
  ".github/workflows/deploy.yml",
  ".dev.vars",
  ".env",
  "node_modules/x/index.js",
];
const SERVED = [
  "index.html",
  "runner.html",
  "join.html",
  "stage.html",
  "src/eligibility.js",
  "src/app.js",
  "src/style.css",
  "src/nickname.js",
  "src/qr.js",
  "src/vendor/qrcodegen.js",
  "cases/example.json",
  "404.html",
  "favicon.svg",
  "src/not-found.css",
  "workshop.html",
  "src/workshop-home.css",
  "src/workshop-files.js",
  "present.html",
  "presentation/present.js",
  "presentation/motion.html",
  "presentation/poster-festival.webp",
];

test(".assetsignore: ไฟล์ที่ไม่ใช่หน้าเว็บถูกตัดออก ไฟล์หน้าเว็บยังอยู่", () => {
  const ignored = loadAssetsIgnore(root);
  for (const path of FORBIDDEN) assert.equal(ignored(path), true, `ต้องไม่ถูกเสิร์ฟ: ${path}`);
  for (const path of SERVED) assert.equal(ignored(path), false, `ต้องเสิร์ฟได้: ${path}`);
});

test(".assetsignore: ไฟล์จริงทุกไฟล์ใน repo ที่ไม่ถูกตัด ต้องเป็นไฟล์หน้าเว็บ", () => {
  const ignored = loadAssetsIgnore(root);
  // รายการที่อนุญาต (ไม่ใช่รายการห้าม): ไฟล์หรือโฟลเดอร์ใหม่ที่ไม่ใช่หน้าเว็บจะทำให้เทสต์นี้ล้ม จนกว่าจะเพิ่มใน .assetsignore
  const WEB = /^[^/]+\.html$|^favicon\.svg$|^(src|cases|presentation)\//;
  const isWeb = (rel) => WEB.test(rel) && !/(^|\/)\./.test(rel);
  const walk = (dir) =>
    readdirSync(join(root, dir), { withFileTypes: true }).flatMap((d) => {
      const rel = dir ? `${dir}/${d.name}` : d.name;
      if (ignored(rel)) return [];
      return d.isDirectory() ? walk(rel) : [rel];
    });
  const leaked = walk("").filter((rel) => !isWeb(rel));
  assert.deepEqual(leaked, []);
});

test("ตัวอ่าน .assetsignore ปฏิเสธรูปแบบที่ยังไม่รองรับ แทนที่จะเดาความหมาย", () => {
  assert.throws(() => loadAssetsIgnore(root, "!keep.md\n"), /รองรับ/);
  assert.throws(() => loadAssetsIgnore(root, "docs/**\n"), /รองรับ/);
});

// ---- เซิร์ฟเวอร์ในเครื่อง ----
let server;
let base;
before(async () => {
  ({ server, url: base } = await startServer({ root, port: 0, host: "127.0.0.1", hostKey: HOST_KEY, log: false }));
});
after(() => new Promise((done) => server.close(done)));

// หน้าไม่พบหน้าแบบเดียวกับ assets.not_found_handling "404-page" ของ Worker กลาง/Worker ของคู่
const NOT_FOUND_PAGE = readFileSync(join(root, "404.html"), "utf8");

test("เซิร์ฟเวอร์ในเครื่อง: ขอไฟล์ที่ไม่ใช่หน้าเว็บ → 404 ได้หน้า 404.html ไม่ได้เนื้อหาไฟล์", async () => {
  for (const path of ["_solution/eligibility.js", "docs/class-plan.md", "docs/admin.md", "test/room.test.js", "package.json", "tools/serve.mjs", "worker/room.js", "README.md", ".gitignore", ".git/config", ".assetsignore", "docs/", "%2e%2e/etc/passwd"]) {
    const res = await fetch(`${base}/${path}`);
    const text = await res.text();
    assert.equal(res.status, 404, path);
    assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8", path);
    assert.equal(text, NOT_FOUND_PAGE, `${path} ต้องได้หน้า 404 ไม่ใช่เนื้อหาไฟล์`);
  }
});

test("เซิร์ฟเวอร์ในเครื่อง: พาธที่ไม่มี → หน้า 404.html สถานะ 404 ส่วน /api/* ที่ไม่มียังตอบ JSON 404", async () => {
  for (const path of ["/nope", "/a/b/c", "/nope/", "/src/nope.js", "/cases/nope.json", "/index.html/x"]) {
    const res = await fetch(`${base}${path}`);
    assert.equal(res.status, 404, path);
    assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8", path);
    assert.equal(await res.text(), NOT_FOUND_PAGE, path);
  }
  const head = await fetch(`${base}/a/b/c`, { method: "HEAD" });
  assert.equal(head.status, 404);
  assert.equal(head.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(await head.text(), "");
  const post = await fetch(`${base}/nope`, { method: "POST", body: "x" });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("allow"), "GET, HEAD");
  await post.arrayBuffer();
  const api = await fetch(`${base}/api/nope`);
  assert.equal(api.status, 404);
  assert.match(api.headers.get("content-type"), /^application\/json/);
  assert.equal(typeof (await api.json()).error, "string");
  // เปิดหน้า 404 ตรง ๆ ได้ และไอคอนแท็บเสิร์ฟเป็น SVG
  for (const path of ["/404", "/404.html"]) {
    const res = await fetch(`${base}${path}`);
    assert.equal(res.status, 200, path);
    assert.equal(await res.text(), NOT_FOUND_PAGE, path);
  }
  const icon = await fetch(`${base}/favicon.svg`);
  assert.equal(icon.status, 200);
  assert.equal(icon.headers.get("content-type"), "image/svg+xml");
  assert.match(await icon.text(), /^<svg /);
});

test("เซิร์ฟเวอร์ในเครื่อง: หน้าเดิมและหน้าใหม่เปิดได้ /join ใช้แทน /join.html ได้", async () => {
  for (const path of ["", "index.html", "runner.html", "join.html", "stage.html", "src/eligibility.js", "cases/example.json", "join", "stage"]) {
    const res = await fetch(`${base}/${path}`);
    assert.equal(res.status, 200, path);
    await res.arrayBuffer();
  }
  const join = await (await fetch(`${base}/join`)).text();
  assert.match(join, /เข้าร่วมลุ้นรางวัล/);
});

test("เซิร์ฟเวอร์ในเครื่อง: API ของห้องใช้ได้ (เข้าร่วม สถานะ จอเวทีด้วยกุญแจ)", async () => {
  const joined = await fetch(`${base}/api/join`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "มะลิ", token: "serve-token-aaaaaaaaaa" }),
  });
  assert.equal(joined.status, 200);
  assert.deepEqual(await joined.json(), { id: "L001", name: "มะลิ" });
  assert.deepEqual(await (await fetch(`${base}/api/state`)).json(), { count: 1, entries: [{ id: "L001", name: "มะลิ" }] });
  assert.equal((await fetch(`${base}/api/stage`)).status, 401);
  const stage = await fetch(`${base}/api/stage`, { headers: { authorization: `Bearer ${HOST_KEY}` } });
  assert.deepEqual((await stage.json()).entries, [{ id: "L001", name: "มะลิ", status: "active" }]);
  const big = await fetch(`${base}/api/join`, { method: "POST", body: "x".repeat(10000) });
  assert.equal(big.status, 413);
});

// ส่ง path ดิบไปถึงเซิร์ฟเวอร์ (fetch จัดรูป ".." ให้ก่อนส่ง จึงทดสอบการกันออกนอกรากไม่ได้)
function rawGet(base, path) {
  const { hostname, port } = new URL(base);
  return new Promise((done, fail) => {
    const req = request({ hostname, port, path, method: "GET" }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (text += c));
      res.on("end", () => done({ status: res.statusCode, text }));
    });
    req.on("error", fail);
    req.end();
  });
}

test("เซิร์ฟเวอร์ในเครื่อง: ไม่เสิร์ฟไฟล์นอกราก ทั้ง path ดิบที่มี .. และ symlink ที่ชี้ออกนอกราก", async () => {
  const box = realpathSync(mkdtempSync(join(tmpdir(), "serve-root-")));
  const SECRET = "outside-secret-content";
  try {
    writeFileSync(join(box, "outside.txt"), SECRET);
    const fixture = join(box, "site");
    mkdirSync(join(fixture, "src"), { recursive: true });
    copyFileSync(join(root, ".assetsignore"), join(fixture, ".assetsignore"));
    writeFileSync(join(fixture, "index.html"), "<p>ok</p>");
    symlinkSync(join(box, "outside.txt"), join(fixture, "src", "leak.txt"));
    const local = await startServer({ root: fixture, port: 0, host: "127.0.0.1", log: false });
    try {
      // Worker กลางเสิร์ฟ index.html ที่ /draw (/index.html redirect ไปที่นั่น worker/central-routes.js)
      assert.equal((await rawGet(local.url, "/draw")).status, 200);
      for (const path of ["/src/leak.txt", "/../outside.txt", "/src/../../outside.txt", "/%2e%2e/outside.txt", "/..%2foutside.txt", "/src%2f..%2f..%2foutside.txt"]) {
        const res = await rawGet(local.url, path);
        assert.notEqual(res.status, 200, path);
        assert.ok(!res.text.includes(SECRET), `${path} ต้องไม่มีเนื้อหาไฟล์นอกราก`);
      }
    } finally {
      await new Promise((done) => local.server.close(done));
    }
  } finally {
    rmSync(box, { recursive: true, force: true });
  }
});
