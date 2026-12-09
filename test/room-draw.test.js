// ทดสอบการบันทึกรอบและล้างประวัติ ("เริ่มใหม่") ของห้อง ผ่านตัวรับคำขอ HTTP กับที่เก็บในหน่วยความจำ
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoom, memoryStore } from "../worker/room.js";

const HOST_KEY = "test-host-key-1234";
const NAMES = ["มะลิ", "กุหลาบ", "ดาวเรือง", "ชบา", "พุด", "บัว"];

async function setup() {
  const room = createRoom({ store: memoryStore(), hostKey: HOST_KEY, now: () => Date.UTC(2026, 11, 10, 6) });
  const call = async (method, path, { body, key = HOST_KEY } = {}) => {
    const init = { method, headers: {} };
    if (key !== null) init.headers.authorization = `Bearer ${key}`;
    if (body !== undefined) {
      init.body = typeof body === "string" ? body : JSON.stringify(body);
      init.headers["content-type"] = "application/json";
    }
    const res = await room.fetch(new Request(`http://room.test${path}`, init));
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {}
    return { status: res.status, json };
  };
  for (const [i, name] of NAMES.entries()) {
    await call("POST", "/api/join", { body: { name, token: `token-${i}-xxxxxxxxxxxxxxxx` }, key: null });
  }
  const record = (body, key) => call("POST", "/api/rounds", { body, key });
  const clear = (key) => call("DELETE", "/api/rounds", { key });
  const stage = async () => (await call("GET", "/api/stage")).json;
  return { call, record, clear, stage };
}

test("บันทึกรอบจริง รางวัล เสื้อ ผู้ได้รางวัล L003 → ประวัติมีรอบที่ 1 รูปเดียวกับ Round", async () => {
  const { record, stage } = await setup();
  const before = (await stage()).version;
  const r = await record({ kind: "real", prize: "  เสื้อ  ", winnerId: "L003" });
  assert.equal(r.status, 200);
  const expected = { roundNo: 1, kind: "real", prize: "เสื้อ", winnerId: "L003", winnerName: "ดาวเรือง" };
  assert.deepEqual(r.json.round, expected);
  const s = await stage();
  assert.deepEqual(s.history, [expected]);
  assert.ok(s.version > before, "รุ่นของสถานะต้องเพิ่ม");
  assert.equal(r.json.version, s.version);
});

test("บันทึกรอบตามลำดับและปฏิเสธประเภทรอบที่เลิกใช้", async () => {
  const { record, stage } = await setup();
  await record({ kind: "real", prize: "เสื้อ", winnerId: "L003" });
  assert.equal((await record({ kind: "rehearsal", prize: "ลูกอม", winnerId: "L001" })).status, 400);
  const r = await record({ kind: "real", prize: "ลูกอม", winnerId: "L001" });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.round, { roundNo: 2, kind: "real", prize: "ลูกอม", winnerId: "L001", winnerName: "มะลิ" });
  assert.deepEqual((await stage()).history.map((h) => h.roundNo), [1, 2]);
});

test("บันทึกผู้ได้รางวัลหลายคนเป็นรอบเดียว ใช้ชื่อจากห้อง และยังอ่านรอบเก่าได้", async () => {
  const { record, stage } = await setup();
  const first = await record({ kind: "real", prize: "ลูกอม", winnerId: "L001" });
  const group = await record({ kind: "real", prize: "เสื้อ", winnerIds: ["L003", "L002"], winners: ["ชื่อปลอม"] });
  assert.equal(group.status, 200);
  assert.deepEqual(group.json.round, {
    roundNo: 2, kind: "real", prize: "เสื้อ",
    winners: [{ id: "L003", name: "ดาวเรือง" }, { id: "L002", name: "กุหลาบ" }],
  });
  const single = await record({ kind: "real", prize: "เสื้อ", winnerIds: ["L004"] });
  assert.deepEqual(single.json.round, { roundNo: 3, kind: "real", prize: "เสื้อ", winnerId: "L004", winnerName: "ชบา" });
  assert.deepEqual((await stage()).history, [first.json.round, group.json.round, single.json.round]);
});

test("จอเวทีเห็นเฉพาะผลที่กำลังฉาย และวิทยากรคืนไปหน้า QR ได้โดยเก็บประวัติ", async () => {
  const { call, record, stage } = await setup();
  const publicState = async () => (await call("GET", "/api/state", { key: null })).json;
  await record({ kind: "real", prize: "ลูกอม", winnerId: "L001" });
  const draw = await record({ kind: "real", prize: "เสื้อ", winnerIds: ["L003", "L002"], eligibleIds: ["L002", "L003", "L004", "L999"] });
  assert.deepEqual((await publicState()).reveal, {
    id: draw.json.version, roundNo: 2, kind: "real", prize: "เสื้อ",
    winners: [{ id: "L003", name: "ดาวเรือง" }, { id: "L002", name: "กุหลาบ" }],
    eligibleIds: ["L002", "L003", "L004"],
  });
  assert.equal((await call("DELETE", "/api/reveal", { key: null })).status, 401);
  assert.equal((await stage()).revealing, true);
  await call("POST", "/api/remove-entry", { body: { id: "L003" } });
  assert.deepEqual((await publicState()).reveal.winners, [{ id: "L002", name: "กุหลาบ" }]);
  assert.equal((await call("DELETE", "/api/reveal")).status, 200);
  assert.equal((await publicState()).reveal, undefined);
  assert.equal((await stage()).revealing, undefined);
  assert.deepEqual((await stage()).history.at(-1), draw.json.round);
});

test("API ล้างเฉพาะประวัติจากเวอร์ชันก่อนยังเริ่มเลขรอบใหม่", async () => {
  const { call, record, clear } = await setup();
  const first = await record({ kind: "real", prize: "เสื้อ", winnerId: "L003" });
  await clear();
  assert.equal((await call("GET", "/api/state", { key: null })).json.reveal, undefined);
  const next = await record({ kind: "real", prize: "ปากกา", winnerId: "L002" });
  assert.equal(next.json.round.roundNo, 1);
  assert.ok(next.json.version > first.json.version);
  assert.equal((await call("GET", "/api/state", { key: null })).json.reveal.id, next.json.version);
});

test("ผลทดลองขึ้นจอด้วยชื่อจากห้อง เก็บประวัติเดิม แล้วกลับไปแสดงรอบล่าสุดได้", async () => {
  const { call, record, stage } = await setup();
  const draw = await record({ kind: "real", prize: "เสื้อ", winnerId: "L001" });
  const publicState = async () => (await call("GET", "/api/state", { key: null })).json;
  const body = { expectedVersion: draw.json.version, winnerIdsByDraw: [["L001", "L002"], ["L002"]] };
  assert.equal((await call("POST", "/api/simulation", { body, key: null })).status, 401);
  assert.equal((await call("POST", "/api/simulation", { body: { ...body, winnerIdsByDraw: [["L001", "L001"]] } })).status, 400);
  assert.equal((await call("POST", "/api/simulation", { body: { ...body, winnerIdsByDraw: [["L999"]] } })).status, 400);
  const result = await call("POST", "/api/simulation", { body });
  assert.equal(result.status, 200);
  assert.deepEqual((await stage()).history, [draw.json.round]);
  assert.equal((await stage()).showingSimulation, true);
  assert.deepEqual((await publicState()).reveal, {
    id: result.json.version, type: "simulation", limit: 20, repeatWinners: 2, maxWins: 2,
    draws: [[{ id: "L001", name: "มะลิ" }, { id: "L002", name: "กุหลาบ" }], [{ id: "L002", name: "กุหลาบ" }]],
  });
  await call("POST", "/api/remove-entry", { body: { id: "L002" } });
  assert.deepEqual((await publicState()).reveal.draws, [[{ id: "L001", name: "มะลิ" }], []]);
  assert.equal((await call("POST", "/api/simulation", { body })).status, 409);
  await call("POST", "/api/reveal");
  assert.equal((await publicState()).reveal.roundNo, 1);
  assert.deepEqual((await stage()).history, [draw.json.round]);
  const again = { ...body, expectedVersion: (await stage()).version, winnerIdsByDraw: [["L001"]] };
  await call("POST", "/api/simulation", { body: again });
  await call("POST", "/api/clear-room");
  assert.deepEqual(await publicState(), { count: 0, entries: [] });
  assert.deepEqual((await stage()).history, []);
});

test("วิทยากรนำผลที่อยู่ในประวัติกลับขึ้นจอเวทีได้โดยไม่สุ่มอีกครั้ง", async () => {
  const { call, record, stage } = await setup();
  const draw = await record({ kind: "real", prize: "เสื้อ", winnerId: "L003" });
  await call("DELETE", "/api/reveal");
  assert.equal((await call("POST", "/api/reveal", { key: null })).status, 401);
  assert.equal((await call("POST", "/api/reveal")).status, 200);
  const publicState = (await call("GET", "/api/state", { key: null })).json;
  assert.ok(publicState.reveal.id > draw.json.version);
  assert.equal(publicState.reveal.roundNo, draw.json.round.roundNo);
  assert.deepEqual(publicState.reveal.winners, [{ id: "L003", name: "ดาวเรือง" }]);
  assert.deepEqual((await stage()).history, [draw.json.round]);
});

test("กลุ่มว่าง มีคนซ้ำ หรือมีหมายเลขหายไปแม้คนเดียว → ไม่บันทึกทั้งรอบ", async () => {
  const { record, stage } = await setup();
  const before = await stage();
  for (const winnerIds of [[], null, "L001", ["L001", "L001"], ["L001", "L999"]]) {
    assert.equal((await record({ kind: "real", prize: "เสื้อ", winnerIds })).status, 400);
  }
  assert.equal((await record({ kind: "real", prize: "เสื้อ", winnerIds: ["L001", "L002"] }, null)).status, 401);
  assert.deepEqual(await stage(), before);
});

test("ข้อมูลรอบผิด: หมายเลขไม่มีในรายชื่อ kind ไม่รองรับ รางวัลว่างหรือยาวเกิน 60 → 400 ข้อความไทย ประวัติไม่เปลี่ยน", async () => {
  const { record, stage } = await setup();
  await record({ kind: "real", prize: "เสื้อ", winnerId: "L003" });
  const before = await stage();
  const bad = [
    { kind: "real", prize: "เสื้อ", winnerId: "L999" },
    { kind: "real", prize: "เสื้อ", winnerId: "toString" },
    { kind: "real", prize: "เสื้อ" },
    { kind: "practice", prize: "เสื้อ", winnerId: "L001" },
    { kind: "Real", prize: "เสื้อ", winnerId: "L001" },
    { prize: "เสื้อ", winnerId: "L001" },
    { kind: "real", prize: "", winnerId: "L001" },
    { kind: "real", prize: "    ", winnerId: "L001" },
    { kind: "real", prize: "ก".repeat(61), winnerId: "L001" },
    { kind: "real", prize: 123, winnerId: "L001" },
    { kind: "real", winnerId: "L001" },
  ];
  for (const body of bad) {
    const r = await record(body);
    assert.equal(r.status, 400, `ควรปฏิเสธ ${JSON.stringify(body)}`);
    assert.match(r.json.error, /[ก-๙]/, "ข้อความต้องเป็นภาษาไทย");
  }
  assert.equal((await record("ไม่ใช่ json")).status, 400);
  assert.deepEqual(await stage(), before);
});

test("รางวัลยาว 60 ตัวอักษรพอดี (นับหลังตัดช่องว่างหัวท้าย) → รับ", async () => {
  const { record } = await setup();
  const r = await record({ kind: "real", prize: ` ${"ก".repeat(60)} `, winnerId: "L002" });
  assert.equal(r.status, 200);
  assert.equal(r.json.round.prize, "ก".repeat(60));
});

test("ฟิลด์เกินที่ส่งมา (roundNo winnerName) ไม่ถูกใช้ เซิร์ฟเวอร์เติมเอง", async () => {
  const { record } = await setup();
  const r = await record({ kind: "real", prize: "เสื้อ", winnerId: "L001", roundNo: 99, winnerName: "ปลอม", extra: 1 });
  assert.deepEqual(r.json.round, { roundNo: 1, kind: "real", prize: "เสื้อ", winnerId: "L001", winnerName: "มะลิ" });
});

test("บันทึกรอบหรือล้างประวัติโดยไม่มีกุญแจ / กุญแจผิด → 401 ประวัติไม่เปลี่ยน", async () => {
  const { record, clear, stage } = await setup();
  await record({ kind: "real", prize: "เสื้อ", winnerId: "L003" });
  const before = await stage();
  for (const key of [null, "wrong-key"]) {
    assert.equal((await record({ kind: "real", prize: "หมวก", winnerId: "L001" }, key)).status, 401);
    assert.equal((await clear(key)).status, 401);
  }
  assert.deepEqual(await stage(), before);
});

test("ล้างประวัติ (เริ่มใหม่) → ประวัติว่าง รายชื่อสดอยู่ครบ รุ่นเพิ่ม เลขรอบเริ่มที่ 1 ใหม่", async () => {
  const { record, clear, stage } = await setup();
  await record({ kind: "real", prize: "เสื้อ", winnerId: "L003" });
  const before = await stage();
  const r = await clear();
  assert.equal(r.status, 200);
  const after = await stage();
  assert.deepEqual(after.history, []);
  assert.deepEqual(after.entries, before.entries);
  assert.equal(after.count, NAMES.length);
  assert.ok(after.version > before.version);
  assert.deepEqual(r.json, { version: after.version, history: [] });
  const again = await record({ kind: "real", prize: "หมวก", winnerId: "L002" });
  assert.equal(again.json.round.roundNo, 1);
});

test("บันทึกรอบพร้อมกันหลายคำขอ: เลขรอบไม่ซ้ำ ไม่หาย", async () => {
  const { record, stage } = await setup();
  await Promise.all(Array.from({ length: 10 }, (_, i) => record({ kind: "real", prize: `ของ ${i}`, winnerId: "L001" })));
  assert.deepEqual((await stage()).history.map((h) => h.roundNo), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test("เมธอดอื่นที่ /api/rounds → 405", async () => {
  const { call } = await setup();
  assert.equal((await call("GET", "/api/rounds")).status, 405);
});
