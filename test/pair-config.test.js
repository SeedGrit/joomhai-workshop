// ticket 05: ที่อยู่ Worker ของคู่เป็นการตั้งค่าของ Worker กลาง (PAIR_URL_TEMPLATE) ไม่อยู่ใน repo
// ที่อยู่หน้าเข้าร่วมของ QR บนจอเวทีก็เช่นกัน (JOIN_URL ไม่บังคับ)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PAIR_CONFIG_PATH, pairConfigResponse } from "../worker/pair-config.js";
import { startServer } from "../tools/serve.mjs";
import { checkJoinUrl, MAX_JOIN_URL_LENGTH } from "../src/join-url.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const TEMPLATE = "https://{team}.example-sub.workers.dev";
const JOIN = "https://example.org/join";

test("pairConfigResponse: คืนแม่แบบที่ตั้งไว้ หรือ null เมื่อยังไม่ได้ตั้ง ไม่เก็บแคช", async () => {
  assert.equal(PAIR_CONFIG_PATH, "/api/pair-config");
  const set = pairConfigResponse(` ${TEMPLATE} `);
  assert.equal(set.status, 200);
  assert.equal(set.headers.get("cache-control"), "no-store");
  assert.match(set.headers.get("content-type"), /application\/json/);
  assert.deepEqual(await set.json(), { pairUrlTemplate: TEMPLATE, joinUrl: null });
  for (const none of [undefined, "", "   "]) {
    assert.deepEqual(await pairConfigResponse(none).json(), { pairUrlTemplate: null, joinUrl: null });
  }
});

test("เซิร์ฟเวอร์ในเครื่อง: GET /api/pair-config ใช้ค่าที่ส่งให้ startServer (PAIR_URL_TEMPLATE)", async (t) => {
  const withTemplate = await startServer({ root, port: 0, hostKey: "k", pairUrlTemplate: TEMPLATE, log: false });
  t.after(() => new Promise((done) => withTemplate.server.close(done)));
  const res = await fetch(`${withTemplate.url}/api/pair-config`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { pairUrlTemplate: TEMPLATE, joinUrl: null });

  const without = await startServer({ root, port: 0, hostKey: "k", log: false });
  t.after(() => new Promise((done) => without.server.close(done)));
  assert.deepEqual(await (await fetch(`${without.url}/api/pair-config`)).json(), { pairUrlTemplate: null, joinUrl: null });

  const withJoin = await startServer({ root, port: 0, hostKey: "k", joinUrl: JOIN, log: false });
  t.after(() => new Promise((done) => withJoin.server.close(done)));
  assert.deepEqual(await (await fetch(`${withJoin.url}/api/pair-config`)).json(), { pairUrlTemplate: null, joinUrl: JOIN });

  const badJoin = await startServer({ root, port: 0, hostKey: "k", joinUrl: "javascript:alert(1)", log: false });
  t.after(() => new Promise((done) => badJoin.server.close(done)));
  assert.deepEqual(await (await fetch(`${badJoin.url}/api/pair-config`)).json(), { pairUrlTemplate: null, joinUrl: null });
});

test("Worker กลางตอบ /api/pair-config จาก env.PAIR_URL_TEMPLATE และ repo ไม่มีค่าจริง", () => {
  const index = readFileSync(new URL("../worker/index.js", import.meta.url), "utf8");
  assert.match(index, /PAIR_CONFIG_PATH/);
  assert.match(index, /env\.PAIR_URL_TEMPLATE/);
  assert.match(index, /env\.JOIN_URL/);
  // ตอบจากทางเข้าของ Worker ก่อนส่งต่อ /api/* ให้ Durable Object
  assert.ok(index.indexOf("PAIR_CONFIG_PATH &&") < index.indexOf('pathname.startsWith("/api/")'));
  const wrangler = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  assert.doesNotMatch(wrangler, /"vars"\s*:/, "ห้ามใส่ใน vars: deploy แล้วทับค่าที่ผู้ดูแลตั้งไว้");
  const admin = readFileSync(new URL("../docs/admin.md", import.meta.url), "utf8");
  assert.match(admin, /PAIR_URL_TEMPLATE/);
  for (const cmd of [/secret put JOIN_URL/, /secret delete JOIN_URL/, /\/api\/pair-config/]) assert.match(admin, cmd);
});

test("checkJoinUrl: URL เต็ม https:// (http:// เฉพาะ localhost/127.0.0.1) ไม่มีรหัสผ่าน ไม่มี # นอกนั้น null", () => {
  assert.equal(checkJoinUrl(JOIN), JOIN);
  assert.equal(checkJoinUrl(`  ${JOIN}\n`), JOIN);
  assert.equal(checkJoinUrl("https://joomhai-workshop.example-sub.workers.dev/join"), "https://joomhai-workshop.example-sub.workers.dev/join");
  assert.equal(checkJoinUrl("https://example.org/join?from=qr"), "https://example.org/join?from=qr");
  assert.equal(checkJoinUrl("http://localhost:5173/join"), "http://localhost:5173/join");
  assert.equal(checkJoinUrl("http://127.0.0.1:8080/join"), "http://127.0.0.1:8080/join");
  for (const bad of [
    undefined, null, 42, {}, "", "   ",
    "javascript:alert(1)",
    "data:text/html,hi",
    "http://example.org/join",
    "ftp://example.org/join",
    "/join",
    "join",
    "//example.org/join",
    "example.org/join",
    "https://user:pass@example.org/join",
    "https://user@example.org/join",
    "https://example.org/join#x",
    "https://example.org/join#",
    "http://localhost.example.org/join",
    `https://example.org/${"a".repeat(MAX_JOIN_URL_LENGTH)}`,
  ]) {
    assert.equal(checkJoinUrl(bad), null, String(bad));
  }
});

test("pairConfigResponse: joinUrl ผ่าน checkJoinUrl แล้ว pairUrlTemplate คงเดิม", async () => {
  assert.deepEqual(await pairConfigResponse(TEMPLATE, ` ${JOIN} `).json(), { pairUrlTemplate: TEMPLATE, joinUrl: JOIN });
  assert.deepEqual(await pairConfigResponse(undefined, JOIN).json(), { pairUrlTemplate: null, joinUrl: JOIN });
  for (const bad of [undefined, "", "javascript:alert(1)", "http://example.org/join"]) {
    assert.deepEqual(await pairConfigResponse(TEMPLATE, bad).json(), { pairUrlTemplate: TEMPLATE, joinUrl: null }, String(bad));
  }
});

test("จอเวที: วาด QR ด้วย /join ของหน้าเองทันที แล้วใช้ joinUrl ที่ตั้งไว้ (ตรวจด้วย checkJoinUrl อีกชั้น)", () => {
  const stage = readFileSync(new URL("../src/stage.js", import.meta.url), "utf8");
  assert.match(stage, /import \{ checkJoinUrl \} from "\.\/join-url\.js"/);
  assert.match(stage, /new URL\("join", location\.href\)/);
  assert.match(stage, /checkJoinUrl\(.*\.joinUrl\)/);
  assert.match(stage, /function showPublicStage\(\)\s*\{[^}]*showJoinUrl\(ownJoinUrl\(\)\);[^}]*applyConfiguredJoinUrl\(\);/);
  assert.match(stage, /if \(hostKey\) document\.title = .*;\s*else showPublicStage\(\);/);
});
