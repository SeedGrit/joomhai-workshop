// ทดสอบการคุมรายชื่อของวิทยากร (ลบชื่อ ล้างทั้งห้อง) และการลบอัตโนมัติ 24 ชั่วโมง
// ผ่านตัวรับคำขอ HTTP ของห้อง กับที่เก็บในหน่วยความจำ และนาฬิกาที่ส่งเข้าไป
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRoom, memoryStore } from "../worker/room.js";

const HOST_KEY = "test-host-key-1234";
const TOKEN_A = "token-aaaaaaaaaaaaaaaa";
const TOKEN_B = "token-bbbbbbbbbbbbbbbb";
const TOKEN_C = "token-cccccccccccccccc";
const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const START = Date.UTC(2026, 11, 10, 6, 0, 0);

function setup() {
  let clock = START;
  const store = memoryStore();
  const room = createRoom({ store, hostKey: HOST_KEY, now: () => clock });
  const call = async (method, path, { body, headers = {} } = {}) => {
    const init = { method, headers: { ...headers } };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
      init.headers["content-type"] = "application/json";
    }
    const res = await room.fetch(new Request(`http://room.test${path}`, init));
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {}
    return { status: res.status, json, text };
  };
  const auth = (key) => (key === null ? {} : { authorization: `Bearer ${key}` });
  const join = (name, token) => call("POST", "/api/join", { body: { name, token } });
  const count = async () => (await call("GET", "/api/state")).json.count;
  const stage = async () => (await call("GET", "/api/stage", { headers: auth(HOST_KEY) })).json;
  const ids = async () => (await stage()).entries.map((e) => e.id);
  const remove = (id, key = HOST_KEY) => call("POST", "/api/remove-entry", { body: { id }, headers: auth(key) });
  const clear = (key = HOST_KEY) => call("POST", "/api/clear-room", { headers: auth(key) });
  const myEntry = (token) => call("POST", "/api/my-entry", { body: { token } });
  const joinThree = async () => {
    await join("มะลิ", TOKEN_A);
    await join("กุหลาบ", TOKEN_B);
    await join("ดาวเรือง", TOKEN_C);
  };
  return {
    room, store, call, join, count, stage, ids, remove, clear, myEntry, joinThree,
    tick: (ms) => (clock += ms),
    now: () => clock,
  };
}

// ---- ลบชื่อทีละชื่อ ----

test("ลบ L002 ด้วยกุญแจถูก: หายจากจอเวที จำนวนลด หมายเลขอื่นไม่เปลี่ยน", async () => {
  const { joinThree, remove, stage, count } = setup();
  await joinThree();
  const before = await stage();
  const r = await remove("L002");
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.entries, [
    { id: "L001", name: "มะลิ", status: "active" },
    { id: "L003", name: "ดาวเรือง", status: "active" },
  ]);
  assert.equal(r.json.count, 2);
  assert.ok(!r.text.includes("token-"), "ห้ามมีโทเคนเครื่องในคำตอบ");
  const after = await stage();
  assert.deepEqual(after.entries, r.json.entries);
  assert.ok(after.version > before.version, "รุ่นต้องเพิ่มให้จอเวทีวาดใหม่");
  assert.equal(await count(), 2);
});

test("ลบชื่อและล้างห้อง: สถานะสาธารณะ (จอ QR ไม่มีกุญแจ) เห็นผลทันที", async () => {
  const { joinThree, remove, clear, call } = setup();
  await joinThree();
  const pub = async () => (await call("GET", "/api/state")).json;
  assert.deepEqual((await pub()).entries.map((e) => e.id), ["L001", "L002", "L003"]);
  await remove("L002");
  assert.deepEqual(await pub(), {
    count: 2,
    entries: [
      { id: "L001", name: "มะลิ" },
      { id: "L003", name: "ดาวเรือง" },
    ],
  });
  await clear();
  assert.deepEqual(await pub(), { count: 0, entries: [] });
});

test("ลบโดยไม่มีกุญแจ หรือกุญแจผิด → 401 ไม่มีอะไรหาย", async () => {
  const { joinThree, remove, ids } = setup();
  await joinThree();
  for (const key of [null, "", "wrong", `${HOST_KEY}x`]) {
    const r = await remove("L002", key);
    assert.equal(r.status, 401, `กุญแจ ${JSON.stringify(key)}`);
    assert.match(r.json.error, /[ก-๙]/);
  }
  assert.deepEqual(await ids(), ["L001", "L002", "L003"]);
});

test("ลบหมายเลขที่ไม่มี → 404 ข้อความไทย ไม่มีอะไรหาย", async () => {
  const { joinThree, remove, ids, stage } = setup();
  await joinThree();
  const v = (await stage()).version;
  const r = await remove("L009");
  assert.equal(r.status, 404);
  assert.match(r.json.error, /[ก-๙]/);
  assert.deepEqual(await ids(), ["L001", "L002", "L003"]);
  assert.equal((await stage()).version, v);
  // ลบซ้ำหมายเลขที่ลบไปแล้วก็ 404
  assert.equal((await remove("L002")).status, 200);
  assert.equal((await remove("L002")).status, 404);
});

test("ลบโดยไม่ส่งหมายเลข หรือหมายเลขผิดรูป → 400 ข้อความไทย", async () => {
  const { joinThree, call, ids } = setup();
  await joinThree();
  for (const body of [{}, { id: 2 }, { id: "" }, { id: "x".repeat(50) }]) {
    const r = await call("POST", "/api/remove-entry", { body, headers: { authorization: `Bearer ${HOST_KEY}` } });
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.match(r.json.error, /[ก-๙]/);
  }
  assert.deepEqual(await ids(), ["L001", "L002", "L003"]);
});

test("เครื่องของชื่อที่ถูกลบเข้าร่วมใหม่ → ได้หมายเลขใหม่ ไม่ใช้หมายเลขเดิมซ้ำ", async () => {
  const { joinThree, remove, join, ids } = setup();
  await joinThree();
  await remove("L002");
  const again = await join("กุหลาบใหม่", TOKEN_B);
  assert.equal(again.status, 200);
  assert.deepEqual(again.json, { id: "L004", name: "กุหลาบใหม่" });
  assert.deepEqual(await ids(), ["L001", "L003", "L004"]);
});

test("หน้าเข้าร่วมถามได้ว่าเครื่องนี้ยังอยู่ในรายชื่อสดไหม (ถูกลบแล้ว → 404 เข้าร่วมใหม่ได้)", async () => {
  const { joinThree, remove, myEntry } = setup();
  await joinThree();
  const mine = await myEntry(TOKEN_B);
  assert.equal(mine.status, 200);
  assert.deepEqual(mine.json, { id: "L002", name: "กุหลาบ" });
  await remove("L002");
  const gone = await myEntry(TOKEN_B);
  assert.equal(gone.status, 404);
  assert.match(gone.json.error, /[ก-๙]/);
  assert.equal((await myEntry("token-never-joined-xxxx")).status, 404);
  assert.equal((await myEntry("short")).status, 400);
});

// ---- ล้างทั้งห้อง ----

test("ล้างทั้งห้อง: จำนวน 0 ประวัติว่าง การเข้าร่วมครั้งถัดไปเริ่มที่ L001 และรุ่นยังเพิ่มต่อ", async () => {
  const { store, joinThree, clear, stage, count, join } = setup();
  await joinThree();
  // ใส่ประวัติหนึ่งรอบไว้ในห้อง (ticket 03 เป็นคนบันทึกรอบ)
  const saved = await store.get("room");
  await store.put("room", { ...saved, history: [{ id: "R1", kind: "real", winnerId: "L001" }] });
  const before = await stage();
  assert.equal(before.history.length, 1);

  const r = await clear();
  assert.equal(r.status, 200);
  assert.equal(r.json.count, 0);
  assert.deepEqual(r.json.entries, []);
  assert.deepEqual(r.json.history, []);
  assert.ok(r.json.version > before.version, "ห้ามรีเซ็ตรุ่นกลับเป็น 0");
  assert.equal(await count(), 0);
  assert.deepEqual((await stage()).history, []);

  const next = await join("ใหม่", TOKEN_A);
  assert.deepEqual(next.json, { id: "L001", name: "ใหม่" });
  assert.ok((await stage()).version > r.json.version);
});

test("ล้างทั้งห้องโดยไม่มีกุญแจ หรือกุญแจผิด → 401 ไม่มีอะไรหาย", async () => {
  const { joinThree, clear, count } = setup();
  await joinThree();
  assert.equal((await clear(null)).status, 401);
  assert.equal((await clear("wrong")).status, 401);
  assert.equal(await count(), 3);
});

test("ลบชื่อและล้างห้องต้องใช้ POST", async () => {
  const { call } = setup();
  assert.equal((await call("GET", "/api/remove-entry")).status, 405);
  assert.equal((await call("GET", "/api/clear-room")).status, 405);
  assert.equal((await call("GET", "/api/my-entry")).status, 405);
});

// ---- ลบอัตโนมัติ 24 ชั่วโมง ----

test("นาฬิกาถึง 23:59 ชั่วโมงหลังเข้าร่วมครั้งแรก → ข้อมูลยังอยู่; ถึง 24:00 → ห้องว่าง", async () => {
  const { joinThree, tick, count, stage } = setup();
  await joinThree(); // เข้าร่วมครั้งแรกที่ START
  tick(23 * HOUR + 59 * MINUTE);
  assert.equal(await count(), 3);
  assert.equal((await stage()).entries.length, 3);
  tick(MINUTE);
  assert.equal(await count(), 0);
  const s = await stage();
  assert.deepEqual(s.entries, []);
  assert.deepEqual(s.history, []);
});

test("เข้าร่วมครั้งแรกตั้งนาฬิกาปลุกที่ 24 ชั่วโมง คนถัดไปไม่เลื่อนนาฬิกา", async () => {
  const { store, join, tick } = setup();
  assert.equal(await store.getAlarm(), null);
  await join("มะลิ", TOKEN_A);
  assert.equal(await store.getAlarm(), START + 24 * HOUR);
  tick(5 * HOUR);
  await join("กุหลาบ", TOKEN_B);
  assert.equal(await store.getAlarm(), START + 24 * HOUR);
});

test("นาฬิกาปลุกดังตอนครบ 24 ชั่วโมง → ลบรายชื่อและโทเคนออกจากที่เก็บจริง", async () => {
  const { room, store, joinThree, tick } = setup();
  await joinThree();
  tick(23 * HOUR + 59 * MINUTE);
  assert.equal(await room.alarmIfDue(), false, "ยังไม่ถึงเวลา");
  assert.equal((await store.get("room")).entries.length, 3);
  tick(MINUTE);
  assert.equal(await room.alarmIfDue(), true);
  const raw = await store.get("room");
  assert.deepEqual(raw.entries, []);
  assert.deepEqual(raw.history, []);
  assert.equal(raw.firstJoinAt, null);
  assert.ok(!JSON.stringify(raw).includes("token-"), "ต้องไม่มีโทเคนเครื่องค้างในที่เก็บ");
  assert.equal(await store.getAlarm(), null);
});

test("หลังลบอัตโนมัติ การเข้าร่วมครั้งใหม่ได้ L001 และตั้งนาฬิกา 24 ชั่วโมงรอบใหม่", async () => {
  const { room, store, joinThree, join, tick, now, count, stage } = setup();
  await joinThree();
  const vBefore = (await stage()).version;
  tick(24 * HOUR);
  await room.alarmIfDue();
  assert.ok((await stage()).version > vBefore, "รุ่นต้องเพิ่มต่อ ไม่รีเซ็ต");
  tick(2 * HOUR);
  const secondStart = now();
  const r = await join("รอบสอง", TOKEN_A);
  assert.deepEqual(r.json, { id: "L001", name: "รอบสอง" });
  assert.equal(await store.getAlarm(), secondStart + 24 * HOUR);
  tick(23 * HOUR + 59 * MINUTE);
  assert.equal(await count(), 1);
  tick(MINUTE);
  assert.equal(await count(), 0);
});

test("ถ้านาฬิกาปลุกไม่ดัง การเข้าร่วมหลังครบ 24 ชั่วโมงยังเริ่มห้องใหม่ที่ L001", async () => {
  const { joinThree, join, tick, store, now, stage } = setup();
  await joinThree();
  tick(30 * HOUR);
  const r = await join("มาสาย", TOKEN_A);
  assert.deepEqual(r.json, { id: "L001", name: "มาสาย" });
  assert.deepEqual((await stage()).entries.map((e) => e.name), ["มาสาย"]);
  assert.equal(await store.getAlarm(), now() + 24 * HOUR);
});

test("ล้างทั้งห้องยกเลิกนาฬิกาปลุก คนแรกหลังล้างตั้งนาฬิการอบใหม่", async () => {
  const { store, joinThree, clear, join, tick, now } = setup();
  await joinThree();
  await clear();
  assert.equal(await store.getAlarm(), null);
  tick(3 * HOUR);
  await join("ใหม่", TOKEN_A);
  assert.equal(await store.getAlarm(), now() + 24 * HOUR);
});

test("นาฬิกาปลุกดังก่อนเวลา (เช่นค้างจากห้องก่อนล้าง) → ไม่ลบอะไร และตั้งใหม่ตามเวลาของห้องปัจจุบัน", async () => {
  const { room, store, joinThree, tick, count } = setup();
  await joinThree();
  tick(HOUR);
  await room.alarm();
  assert.equal(await count(), 3);
  assert.equal(await store.getAlarm(), START + 24 * HOUR);
});

// ---- หน้าเว็บ ----

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

test("หน้าเข้าร่วม: ข้อความสั้นใต้ปุ่มครบสองเรื่อง ไม่มีช่องติ๊ก และมี \"ดูผลที่จอหน้าห้อง\"", () => {
  const html = read("join.html");
  const afterButton = html.split('id="join-button"')[1];
  assert.ok(afterButton, "หาปุ่มเข้าร่วมไม่เจอ");
  const form = afterButton.split("</form>")[0];
  assert.match(form, /จับรางวัลในคาบนี้เท่านั้น/);
  assert.match(form, /24 ชั่วโมง/);
  assert.doesNotMatch(html, /type="checkbox"/);
  const done = html.split('id="done-panel"')[1].split("</section>")[0];
  assert.match(done, /ดูผลที่จอหน้าห้อง/);
});

test("หน้าควบคุม: เริ่มใหม่ถามยืนยันก่อนล้างทั้งห้อง ส่วนคุมรายชื่อแสดงชื่อด้วย textContent", () => {
  assert.match(read("stage.html"), /id="stage-moderation"/);
  assert.match(read("stage.html"), /id="btn-reset">เริ่มใหม่/);
  const js = read("src/stage-moderation.js");
  assert.match(read("src/stage-draw.js"), /if \(!confirm\([^\n]+\)\) return;[^}]*api\("POST", undefined, "clear-room"\)/);
  assert.doesNotMatch(js, /innerHTML|insertAdjacentHTML|outerHTML/);
  assert.match(read("src/stage.js"), /from "\.\/stage-moderation\.js"/);
});
