// ทดสอบห้อง (รายชื่อสด) ผ่านตัวรับคำขอ HTTP กับที่เก็บในหน่วยความจำ และนาฬิกาที่ส่งเข้าไป
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoom, memoryStore } from "../worker/room.js";

const HOST_KEY = "test-host-key-1234";
const TOKEN_A = "token-aaaaaaaaaaaaaaaa";
const TOKEN_B = "token-bbbbbbbbbbbbbbbb";

function setup() {
  let clock = Date.UTC(2026, 11, 10, 6, 0, 0);
  const room = createRoom({ store: memoryStore(), hostKey: HOST_KEY, now: () => clock });
  const call = async (method, path, { body, rawBody, headers = {} } = {}) => {
    const init = { method, headers: { ...headers } };
    if (rawBody !== undefined) init.body = rawBody;
    else if (body !== undefined) {
      init.body = JSON.stringify(body);
      init.headers["content-type"] = "application/json";
    }
    const res = await room.fetch(new Request(`http://room.test${path}`, init));
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {}
    return { status: res.status, json, text, headers: res.headers };
  };
  const join = (name, token) => call("POST", "/api/join", { body: { name, token } });
  const count = async () => (await call("GET", "/api/state")).json.count;
  const stage = (key = HOST_KEY) =>
    call("GET", "/api/stage", { headers: key === null ? {} : { authorization: `Bearer ${key}` } });
  return { call, join, count, stage, tick: (ms) => (clock += ms) };
}

test("เข้าร่วม: ตัดช่องว่างหัวท้าย ได้หมายเลข L001", async () => {
  const { join, count } = setup();
  const r = await join("  มะลิ  ", TOKEN_A);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { id: "L001", name: "มะลิ" });
  assert.equal(await count(), 1);
});

test("หนึ่งเครื่องหนึ่งชื่อ: โทเคนเดิมได้รายการเดิมกลับ ไม่เปลี่ยนชื่อ จำนวนไม่เพิ่ม", async () => {
  const { join, count } = setup();
  await join("มะลิ", TOKEN_A);
  const again = await join("กุหลาบ", TOKEN_A);
  assert.equal(again.status, 200);
  assert.deepEqual(again.json, { id: "L001", name: "มะลิ" });
  assert.equal(await count(), 1);
});

test("ชื่อซ้ำจากเครื่องอื่นรับได้ และได้หมายเลขใหม่", async () => {
  const { join, count } = setup();
  await join("มะลิ", TOKEN_A);
  const b = await join("มะลิ", TOKEN_B);
  assert.equal(b.status, 200);
  assert.deepEqual(b.json, { id: "L002", name: "มะลิ" });
  assert.equal(await count(), 2);
});

test("ชื่อผิดกติกา: ว่าง ช่องว่างล้วน 21 ตัวอักษร เลข 13 หลัก → 400 ข้อความไทย จำนวนไม่เปลี่ยน", async () => {
  const { join, count } = setup();
  await join("มะลิ", TOKEN_A);
  const bad = [
    "",
    "     ",
    "ก".repeat(21),
    "1234567890123",
    "๑๒๓๔๕๖๗๘๙๐๑๒๓",
    "1-2345-67890-12-3",
    // ตัวเลขเต็มความกว้าง (แป้นพิมพ์ญี่ปุ่น/จีนบนมือถือ) ก็คือเลข 13 หลัก
    "１２３４５６７８９０１２３",
  ];
  for (const [i, name] of bad.entries()) {
    const r = await join(name, `token-bad-${i}-xxxxxxxxxx`);
    assert.equal(r.status, 400, `ควรปฏิเสธ ${JSON.stringify(name)}`);
    assert.match(r.json.error, /[ก-๙]/, "ข้อความต้องเป็นภาษาไทย");
  }
  assert.equal(await count(), 1);
});

test("ชื่อ 20 ตัวอักษรพอดี และชื่อที่มีสระวรรณยุกต์ซ้อน → รับ", async () => {
  const { join } = setup();
  const twenty = "ก".repeat(20);
  assert.deepEqual((await join(twenty, TOKEN_A)).json, { id: "L001", name: twenty });
  // "กิ่" = ก + สระอิ + ไม้เอก นับเป็น 1 ตัวอักษร: 20 ตัวคือ 60 code unit
  const stacked = "กิ่".repeat(20);
  const r = await join(stacked, TOKEN_B);
  assert.equal(r.status, 200);
  assert.equal(r.json.name, stacked);
  const thai = await join("น้ำผึ้ง", "token-cccccccccccccccc");
  assert.equal(thai.json.name, "น้ำผึ้ง");
});

test("อักขระควบคุมและ zero-width ถูกตัดก่อนนับความยาว", async () => {
  const { join } = setup();
  const r = await join("​มะ‍ลิ\u0007﻿", TOKEN_A);
  assert.equal(r.status, 200);
  assert.equal(r.json.name, "มะลิ");
  // 20 ตัวอักษรจริง + zero-width แทรกทุกตัว ยังรับ
  const padded = Array.from({ length: 20 }, () => "ข​").join("");
  const p = await join(padded, TOKEN_B);
  assert.equal(p.status, 200);
  assert.equal(p.json.name, "ข".repeat(20));
  // เหลือแต่อักขระมองไม่เห็น = ชื่อว่าง
  const empty = await join("​‌⁠", "token-cccccccccccccccc");
  assert.equal(empty.status, 400);
  // อักขระที่ Unicode กำหนดให้มองไม่เห็น (Default_Ignorable) แม้เป็นเครื่องหมายผสม เช่น U+034F
  const graphemeJoinerOnly = await join("͏͏", "token-dddddddddddddddd");
  assert.equal(graphemeJoinerOnly.status, 400);
  const hiddenId = await join("1234567890123͏", "token-eeeeeeeeeeeeeeee");
  assert.equal(hiddenId.status, 400, "เลข 13 หลักที่มีอักขระมองไม่เห็นต่อท้ายต้องถูกปฏิเสธ");
});

test("ชื่อทำ Unicode เป็นรูปมาตรฐาน (NFC) และรวมช่องว่างกลางชื่อ", async () => {
  const { join } = setup();
  const r = await join("José   ตัว\tเล็ก", TOKEN_A);
  assert.equal(r.json.name, "José ตัว เล็ก");
});

test("ไม่มีโทเคนเครื่อง หรือ body ไม่ใช่ JSON → 400", async () => {
  const { call, join, count } = setup();
  const noToken = await call("POST", "/api/join", { body: { name: "มะลิ" } });
  assert.equal(noToken.status, 400);
  assert.match(noToken.json.error, /[ก-๙]/);
  assert.equal((await join("มะลิ", "")).status, 400);
  assert.equal((await join("มะลิ", "สั้น")).status, 400);
  assert.equal((await join("มะลิ", 12345678901234567890)).status, 400);
  const notJson = await call("POST", "/api/join", { rawBody: "name=มะลิ", headers: { "content-type": "text/plain" } });
  assert.equal(notJson.status, 400);
  assert.match(notJson.json.error, /[ก-๙]/);
  const arrayBody = await call("POST", "/api/join", { body: ["มะลิ", TOKEN_A] });
  assert.equal(arrayBody.status, 400);
  const nameNotString = await call("POST", "/api/join", { body: { name: 42, token: TOKEN_A } });
  assert.equal(nameNotString.status, 400);
  assert.equal(await count(), 0);
});

test("body ใหญ่เกินไป → 413 จำนวนไม่เปลี่ยน", async () => {
  const { call, count } = setup();
  const r = await call("POST", "/api/join", { body: { name: "มะลิ", token: TOKEN_A, pad: "x".repeat(5000) } });
  assert.equal(r.status, 413);
  assert.equal(await count(), 0);
});

test("body ส่งแบบสตรีมไม่บอกขนาดและไม่จบ → 413 โดยไม่อ่านจนหมด", { timeout: 2000 }, async () => {
  const room = createRoom({ store: memoryStore(), hostKey: HOST_KEY, now: () => 0 });
  let pulled = 0;
  const endless = new ReadableStream({
    pull(controller) {
      pulled += 1024;
      controller.enqueue(new Uint8Array(1024).fill(0x20));
    },
  });
  const res = await room.fetch(new Request("http://room.test/api/join", { method: "POST", body: endless, duplex: "half" }));
  assert.equal(res.status, 413);
  assert.ok(pulled < 64 * 1024, `อ่านไป ${pulled} ไบต์`);
});

test("เพดาน 200: รายการที่ 201 ถูกปฏิเสธด้วยข้อความไทย แต่เครื่องที่เข้าร่วมแล้วยังได้รายการเดิม", async () => {
  const { join, count } = setup();
  for (let i = 1; i <= 200; i++) {
    const r = await join(`คน${i}`, `token-${String(i).padStart(16, "0")}`);
    assert.equal(r.status, 200);
  }
  assert.equal(await count(), 200);
  const last = await join("คนที่201", "token-overflow-xxxxxxxxxx");
  assert.equal(last.status, 409);
  assert.match(last.json.error, /[ก-๙]/);
  assert.match(last.json.error, /200/);
  assert.equal(await count(), 200);
  const existing = await join("อะไรก็ได้", `token-${String(200).padStart(16, "0")}`);
  assert.deepEqual(existing.json, { id: "L200", name: "คน200" });
});

test("สถานะสาธารณะ: จำนวนและชื่อเล่นสด {id, name} เรียงตามหมายเลข ไม่มีโทเคนหรือเวลาเข้าร่วม", async () => {
  const { call, join } = setup();
  await join("มะลิ", TOKEN_A);
  await join("กุหลาบ", TOKEN_B);
  const r = await call("GET", "/api/state");
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, {
    count: 2,
    entries: [
      { id: "L001", name: "มะลิ" },
      { id: "L002", name: "กุหลาบ" },
    ],
  });
  for (const entry of r.json.entries) assert.deepEqual(Object.keys(entry).sort(), ["id", "name"]);
  assert.ok(!r.text.includes(TOKEN_A) && !r.text.includes(TOKEN_B), "ห้ามมีโทเคนเครื่องในคำตอบสาธารณะ");
  assert.ok(!r.text.includes("joinedAt") && !r.text.includes("token"), "ห้ามมีเวลาเข้าร่วมหรือช่องโทเคน");
});

test("สถานะสาธารณะ: ห้องว่าง → จำนวน 0 รายชื่อว่าง", async () => {
  const { call } = setup();
  assert.deepEqual((await call("GET", "/api/state")).json, { count: 0, entries: [] });
});

test("สถานะจอเวที: ไม่มีกุญแจ / กุญแจผิด → 401 ไม่มีรายชื่อในคำตอบ", async () => {
  const { join, stage, call } = setup();
  await join("มะลิ", TOKEN_A);
  for (const key of [null, "", "wrong", `${HOST_KEY}x`, HOST_KEY.slice(0, -1)]) {
    const r = await stage(key);
    assert.equal(r.status, 401, `กุญแจ ${JSON.stringify(key)}`);
    assert.match(r.json.error, /[ก-๙]/);
    assert.ok(!r.text.includes("มะลิ") && !r.text.includes("L001"));
  }
  const wrongScheme = await call("GET", "/api/stage", { headers: { authorization: HOST_KEY } });
  assert.equal(wrongScheme.status, 401);
});

test("สถานะจอเวทีกุญแจถูก: รายชื่อเรียงตามหมายเลข รูปเดียวกับ Entry ไม่มีโทเคนเครื่อง", async () => {
  const { join, stage, tick } = setup();
  await join("มะลิ", TOKEN_A);
  tick(1000);
  await join("<b>x</b>", TOKEN_B);
  tick(1000);
  await join("มะลิ", "token-cccccccccccccccc");
  const r = await stage();
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.entries, [
    { id: "L001", name: "มะลิ", status: "active" },
    { id: "L002", name: "<b>x</b>", status: "active" },
    { id: "L003", name: "มะลิ", status: "active" },
  ]);
  assert.equal(r.json.count, 3);
  assert.deepEqual(r.json.history, []);
  assert.equal(typeof r.json.version, "number");
  assert.ok(!r.text.includes("token-"), "ห้ามมีโทเคนเครื่องในคำตอบ");
});

test("รุ่นของสถานะเพิ่มเมื่อมีคนเข้าร่วมใหม่ และไม่เพิ่มเมื่อเครื่องเดิมเข้าร่วมซ้ำ", async () => {
  const { join, stage } = setup();
  const v0 = (await stage()).json.version;
  await join("มะลิ", TOKEN_A);
  const v1 = (await stage()).json.version;
  assert.ok(v1 > v0);
  await join("มะลิ", TOKEN_A);
  assert.equal((await stage()).json.version, v1);
});

test("ไม่ได้ตั้งกุญแจวิทยากรที่เซิร์ฟเวอร์ → จอเวทีเปิดไม่ได้เลย", async () => {
  const room = createRoom({ store: memoryStore(), hostKey: "", now: () => 0 });
  const res = await room.fetch(new Request("http://room.test/api/stage", { headers: { authorization: "Bearer " } }));
  assert.equal(res.status, 401);
});

test("เข้าร่วมพร้อมกันหลายคำขอ: หมายเลขไม่ซ้ำ ไม่หาย", async () => {
  const { join, count, stage } = setup();
  const results = await Promise.all(
    Array.from({ length: 30 }, (_, i) => join(`คน${i}`, `token-par-${String(i).padStart(12, "0")}`)),
  );
  const ids = results.map((r) => r.json.id);
  assert.equal(new Set(ids).size, 30);
  assert.equal(await count(), 30);
  assert.equal((await stage()).json.entries.length, 30);
});

test("เส้นทางและเมธอดที่ไม่มี: 404 / 405 เป็น JSON", async () => {
  const { call } = setup();
  assert.equal((await call("GET", "/api/join")).status, 405);
  assert.equal((await call("POST", "/api/state")).status, 405);
  const missing = await call("GET", "/api/nothing");
  assert.equal(missing.status, 404);
  assert.match(missing.headers.get("content-type"), /application\/json/);
});

test("คำตอบไม่ถูกแคช", async () => {
  const { call } = setup();
  const r = await call("GET", "/api/state");
  assert.match(r.headers.get("cache-control"), /no-store/);
});
