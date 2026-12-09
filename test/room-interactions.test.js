// ทดสอบจุดที่ ticket 02 (ลบชื่อ ล้างห้อง ลบอัตโนมัติ) กับ ticket 03 (บันทึกรอบ ล้างประวัติ) ชนกัน (review 02-03)
// ผ่านตัวรับคำขอ HTTP ของห้อง กับที่เก็บในหน่วยความจำ และนาฬิกาที่ส่งเข้าไป
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoom, memoryStore } from "../worker/room.js";

const HOST_KEY = "test-host-key-1234";
const HOUR = 60 * 60 * 1000;
const START = Date.UTC(2026, 11, 10, 6, 0, 0);
const settle = () => new Promise((done) => setTimeout(done, 0));

function setup() {
  let clock = START;
  const store = memoryStore();
  const room = createRoom({ store, hostKey: HOST_KEY, now: () => clock });
  const call = async (method, path, body, key = HOST_KEY) => {
    const init = { method, headers: {} };
    if (key !== null) init.headers.authorization = `Bearer ${key}`;
    if (body !== undefined) {
      init.body = JSON.stringify(body);
      init.headers["content-type"] = "application/json";
    }
    const res = await room.fetch(new Request(`http://room.test${path}`, init));
    return { status: res.status, json: await res.json() };
  };
  const join = (name, n) => call("POST", "/api/join", { name, token: `token-${n}-xxxxxxxxxxxxxxxx` }, null);
  const joinMany = async (count) => {
    for (let i = 1; i <= count; i++) await join(`คน${i}`, i);
  };
  const stage = async () => (await call("GET", "/api/stage")).json;
  const record = (winnerId, kind = "real") => call("POST", "/api/rounds", { kind, prize: "เสื้อ", winnerId });
  return { room, store, call, join, joinMany, stage, record, tick: (ms) => (clock += ms) };
}

test("ลบชื่อของผู้ได้รางวัล: บันทึกรอบให้หมายเลขนั้นอีกไม่ได้ (400) ประวัติเดิมไม่เปลี่ยน", async () => {
  const { joinMany, record, call, stage } = setup();
  await joinMany(3);
  assert.equal((await record("L002")).status, 200);
  assert.equal((await call("POST", "/api/remove-entry", { id: "L002" })).status, 200);
  const before = await stage();
  // จอเวทีที่ยังถือรายชื่อเก่า สุ่มได้ L002 แล้วส่งบันทึกหลังชื่อถูกลบ
  const late = await record("L002");
  assert.equal(late.status, 400);
  assert.match(late.json.error, /[ก-๙]/);
  assert.deepEqual(await stage(), before);
  assert.equal((await record("L003")).json.round.roundNo, 2);
});

test("ล้างทั้งห้องหลังมีรอบจริง: ประวัติว่าง คนแรกได้ L001 รอบถัดไปเป็นรอบที่ 1", async () => {
  const { joinMany, join, record, call, stage } = setup();
  await joinMany(3);
  await record("L001");
  await record("L003");
  const cleared = await call("POST", "/api/clear-room");
  assert.deepEqual(cleared.json.history, []);
  assert.deepEqual((await join("ใหม่", 9)).json, { id: "L001", name: "ใหม่" });
  const r = await record("L001");
  assert.deepEqual(r.json.round, { roundNo: 1, kind: "real", prize: "เสื้อ", winnerId: "L001", winnerName: "ใหม่" });
  assert.deepEqual((await stage()).history, [r.json.round]);
});

test("\"เริ่มใหม่\" ล้างแค่ประวัติ: หมายเลขไม่ย้อน (คนถัดไปได้หมายเลขต่อ) ต่างจากล้างทั้งห้อง", async () => {
  const { joinMany, join, record, call } = setup();
  await joinMany(3);
  await record("L002");
  await call("DELETE", "/api/rounds");
  assert.deepEqual((await join("คนที่สี่", 4)).json, { id: "L004", name: "คนที่สี่" });
});

test("ลบอัตโนมัติ 24 ชั่วโมงลบประวัติรอบด้วย และรอบแรกของห้องใหม่เป็นรอบที่ 1", async () => {
  const { joinMany, join, record, stage, tick, room } = setup();
  await joinMany(3);
  await record("L001");
  await record("L002", "rehearsal");
  tick(24 * HOUR);
  assert.deepEqual((await stage()).history, [], "ห้องที่ครบเวลาต้องไม่ส่งประวัติแม้นาฬิกาปลุกยังไม่ดัง");
  await room.alarmIfDue();
  await join("ห้องใหม่", 7);
  const r = await record("L001");
  assert.equal(r.json.round.roundNo, 1);
  assert.equal(r.json.round.winnerName, "ห้องใหม่");
});

test("รุ่นของสถานะเพิ่มขึ้นทุกทาง: เข้าร่วม บันทึกรอบ เริ่มใหม่ ลบชื่อ ล้างห้อง ลบอัตโนมัติ", async () => {
  const { join, record, call, stage, tick, room } = setup();
  const seen = [(await stage()).version];
  const step = async (label, fn) => {
    await fn();
    const v = (await stage()).version;
    assert.ok(v > seen.at(-1), `${label}: รุ่น ${v} ต้องมากกว่า ${seen.at(-1)}`);
    seen.push(v);
  };
  await step("เข้าร่วม", () => join("มะลิ", 1));
  await step("เข้าร่วมคนที่สอง", () => join("ชบา", 2));
  await step("บันทึกรอบ", () => record("L001"));
  await step("เริ่มใหม่", () => call("DELETE", "/api/rounds"));
  await step("ลบชื่อ", () => call("POST", "/api/remove-entry", { id: "L002" }));
  await step("ล้างห้อง", () => call("POST", "/api/clear-room"));
  await step("เข้าร่วมหลังล้าง", () => join("บัว", 3));
  await step("ครบ 24 ชั่วโมง (ยังไม่ปลุก)", () => tick(24 * HOUR));
  const lazy = seen.at(-1);
  await room.alarmIfDue();
  assert.ok((await stage()).version >= lazy, "หลังปลุก รุ่นต้องไม่ถอยจากที่จอเห็นตอนห้องว่างก่อนปลุก");
  await step("เข้าร่วมห้องใหม่", () => join("พุด", 4));
});

test("ครบ 24 ชั่วโมงแล้วนาฬิกาปลุกไม่ดัง: คำขออ่านครั้งแรกลบรายชื่อและโทเคนออกจากที่เก็บจริง", async () => {
  const { joinMany, record, store, tick, call } = setup();
  await joinMany(3);
  await record("L001");
  await store.deleteAlarm(); // จำลองนาฬิกาปลุกที่หาย (เช่น ลองซ้ำครบแล้วยังไม่สำเร็จ)
  tick(24 * HOUR);
  assert.equal((await call("GET", "/api/state", undefined, null)).json.count, 0);
  await settle();
  const raw = await store.get("room");
  assert.deepEqual(raw.entries, []);
  assert.deepEqual(raw.history, []);
  assert.equal(raw.firstJoinAt, null);
  assert.ok(!JSON.stringify(raw).includes("token-"), "ต้องไม่มีโทเคนเครื่องค้างในที่เก็บ");
});

test("ครบ 24 ชั่วโมงแล้ว การอ่านที่ลบข้อมูลไม่ทับคนที่เข้าร่วมใหม่พร้อมกัน", async () => {
  const { joinMany, join, store, tick, call, stage } = setup();
  await joinMany(2);
  tick(25 * HOUR);
  const [, joined] = await Promise.all([call("GET", "/api/state", undefined, null), join("มาใหม่", 8)]);
  assert.deepEqual(joined.json, { id: "L001", name: "มาใหม่" });
  await settle();
  assert.deepEqual((await stage()).entries.map((e) => e.name), ["มาใหม่"]);
  assert.equal((await store.get("room")).entries.length, 1);
});

test("เส้นทางของวิทยากรตรวจกุญแจก่อนอ่าน body: ไม่มีกุญแจ + body ใหญ่ → 401 ไม่ใช่ 413", async () => {
  const { room } = setup();
  const big = JSON.stringify({ id: "L001", kind: "real", prize: "x".repeat(10_000), winnerId: "L001" });
  for (const [method, path] of [["POST", "/api/remove-entry"], ["POST", "/api/rounds"], ["POST", "/api/clear-room"]]) {
    const res = await room.fetch(new Request(`http://room.test${path}`, { method, body: big, headers: { "content-type": "application/json" } }));
    assert.equal(res.status, 401, `${method} ${path}`);
  }
});

test("หลังล้างทั้งห้อง เครื่องที่เคยเข้าร่วมถาม my-entry ได้ 404 (หน้าเข้าร่วมให้เข้าร่วมใหม่)", async () => {
  const { join, call } = setup();
  await join("มะลิ", 1);
  const token = "token-1-xxxxxxxxxxxxxxxx";
  assert.equal((await call("POST", "/api/my-entry", { token }, null)).status, 200);
  await call("POST", "/api/clear-room");
  assert.equal((await call("POST", "/api/my-entry", { token }, null)).status, 404);
});
