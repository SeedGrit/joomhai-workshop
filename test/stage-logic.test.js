// ทดสอบตรรกะจอเวทีที่เป็นฟังก์ชันล้วน: ผู้ติดมงกุฎ ปุ่มสุ่ม รอบจำลอง และ "โค้ดที่ใช้อยู่"
import { test } from "node:test";
import assert from "node:assert/strict";
import { crownedIds, drawAvailability, eligiblePeople, simulateRounds, winnerOnStage, winnersOnStage, NO_ELIGIBLE_MESSAGE, REMOVED_LABEL } from "../src/stage-logic.js";
import { ORIGINAL_CODE, codeInUse, currentEligible, setCodeInUse } from "../src/stage-code.js";
import { pickWinners } from "../src/draw.js";
import { makeRound } from "../src/round.js";
import { createRoom, memoryStore } from "../worker/room.js";

const live = (n) => Array.from({ length: n }, (_, i) => ({ id: `L${String(i + 1).padStart(3, "0")}`, name: `คน${i + 1}`, status: "active" }));
const round = (roundNo, kind, winnerId) => ({ roundNo, kind, prize: "ของ", winnerId, winnerName: winnerId });

const original = (entries, history) => ORIGINAL_CODE.eligible(entries, history);

// ---- มงกุฎ ----

test("มงกุฎ: ผู้ได้รางวัลรอบจริงที่ยังอยู่ในผลของโค้ดที่ใช้ได้มงกุฎ ผู้ได้รางวัลรอบซ้อมอย่างเดียวไม่ได้", () => {
  const eligible = live(5);
  const history = [round(1, "real", "L003"), round(2, "rehearsal", "L001"), round(3, "real", "L005")];
  assert.deepEqual([...crownedIds(eligible, history)].sort(), ["L003", "L005"]);
});

test("มงกุฎ: ผู้ได้รางวัลรอบจริงที่ไม่อยู่ในผลแล้ว (โค้ดถูก หรือถูกลบจากรายชื่อ) ไม่ได้มงกุฎ และไม่พัง", () => {
  const eligible = live(3);
  const history = [round(1, "real", "L099"), round(2, "rehearsal", "L002")];
  assert.deepEqual([...crownedIds(eligible, history)], []);
  assert.deepEqual([...crownedIds([], history)], []);
});

// ---- ประวัติบนจอ: ชื่อที่ถูกลบไม่ขึ้นโปรเจกเตอร์ ----

test("ประวัติบนจอ: ผู้ได้รางวัลที่ยังอยู่ในรายชื่อสดแสดงชื่อ ที่ถูกลบแล้วแสดงแค่หมายเลขกับ ลบแล้ว", () => {
  const entries = live(2);
  const kept = { roundNo: 1, kind: "real", prize: "ของ", winnerId: "L002", winnerName: "คน2" };
  const removed = { roundNo: 2, kind: "real", prize: "ของ", winnerId: "L009", winnerName: "ชื่อไม่เหมาะสม" };
  assert.deepEqual(winnerOnStage(kept, entries), { id: "L002", name: "คน2", removed: false });
  assert.deepEqual(winnerOnStage(removed, entries), { id: "L009", name: REMOVED_LABEL, removed: true });
  assert.ok(!REMOVED_LABEL.includes("ชื่อไม่เหมาะสม"));
  // ห้องถูกล้าง (รายชื่อว่าง) ก็ไม่มีชื่อเก่าโผล่
  assert.equal(winnerOnStage(kept, []).name, REMOVED_LABEL);
});

// ---- ปุ่มสุ่ม ----

test("ผู้มีสิทธิ์ว่าง → ปุ่มสุ่มใช้ไม่ได้และมีข้อความไทย", () => {
  const r = drawAvailability({ eligible: [] });
  assert.equal(r.canDraw, false);
  assert.equal(r.message, NO_ELIGIBLE_MESSAGE);
  assert.match(r.message, /[ก-๙]/);
});

test("มีผู้มีสิทธิ์ → สุ่มได้ ไม่มีข้อความ, กำลังสุ่มอยู่ → กดซ้ำไม่ได้, โค้ดพัง → ข้อความของโค้ด", () => {
  assert.deepEqual(drawAvailability({ eligible: live(2) }), { canDraw: true, message: "" });
  assert.equal(drawAvailability({ eligible: live(2), busy: true }).canDraw, false);
  const broken = drawAvailability({ eligible: [], error: "โค้ดทำงานผิดพลาด: x" });
  assert.deepEqual(broken, { canDraw: false, message: "โค้ดทำงานผิดพลาด: x" });
});

test("สุ่มหลายคนได้ครบและไม่ซ้ำ นับตามหมายเลขแม้ชื่อเล่นซ้ำกัน", () => {
  const entries = live(3).map((entry) => ({ ...entry, name: "ชื่อซ้ำ" }));
  const eligible = eligiblePeople(entries, [...entries, entries[0], { id: "L999", name: "ไม่มีในห้อง" }]);
  const indices = [];
  const winners = pickWinners(eligible, 3, (size) => {
    indices.push(size);
    return size - 1;
  });
  assert.deepEqual(indices, [3, 2, 1]);
  assert.deepEqual(winners.map(({ id }) => id), ["L003", "L002", "L001"]);
  assert.deepEqual(eligible, entries);
  for (const count of [0, NaN, 1.5, 4]) {
    assert.equal(drawAvailability({ eligible, count }).canDraw, false);
    assert.deepEqual(pickWinners(eligible, count), []);
  }
});

test("โค้ดของผู้เรียนยังคัดผู้ได้รางวัลทุกคนออกผ่าน winnerId และไม่นับรอบซ้อม", async (t) => {
  t.after(() => setCodeInUse(ORIGINAL_CODE));
  const entries = live(5);
  const history = [
    makeRound(1, "real", "เสื้อ", entries.slice(0, 2)),
    makeRound(2, "rehearsal", "ลูกอม", entries.slice(2, 4)),
    makeRound(3, "real", "หมวก", entries.slice(3, 4)),
  ];
  setCodeInUse({
    label: "โค้ดผู้เรียนที่อ่าน winnerId",
    eligible: (people, rounds) => {
      assert.deepEqual(rounds.map((r) => [r.roundNo, r.winnerId]),
        [[1, "L001"], [1, "L002"], [2, "L003"], [2, "L004"], [3, "L004"]]);
      const won = new Set(rounds.filter((r) => r.kind === "real").map((r) => r.winnerId));
      return people.filter((p) => !won.has(p.id));
    },
  });
  assert.deepEqual((await currentEligible(entries, history)).map(({ id }) => id), ["L003", "L005"]);
  assert.deepEqual([...crownedIds(entries, history)], ["L001", "L002", "L004"]);
  assert.deepEqual(winnersOnStage(history[0], entries.slice(1)), [
    { id: "L001", name: REMOVED_LABEL, removed: true },
    { id: "L002", name: "คน2", removed: false },
  ]);
});

test("รอบจำลองหลายคนหยุดเมื่อผู้มีสิทธิ์เหลือไม่พอ และนับผลรอบจริงครบ", async () => {
  const entries = live(3);
  const history = [makeRound(1, "real", "เสื้อ", entries.slice(0, 2))];
  const fixed = await simulateRounds({
    entries, history, eligible: () => entries.slice(2), count: 2, randomInt: () => 0,
  });
  assert.deepEqual(fixed, { rounds: [], repeatWinners: 0, maxWins: 1, stoppedEarly: true });
  const repeated = await simulateRounds({ entries, history, eligible: original, count: 2, rounds: 1, randomInt: () => 0 });
  assert.deepEqual(repeated.rounds[0].winners.map(({ id }) => id), ["L001", "L002"]);
  assert.equal(repeated.repeatWinners, 2);
  assert.equal(repeated.maxWins, 2);
});

// ---- รอบจำลอง ----

test("จำลองด้วยโค้ดเดิม ตัวสุ่มออกคนเดิมทุกรอบ 20 รอบ → ได้ซ้ำ 1 คน มากสุด 20 ครั้ง (นับรวมประวัติจริง)", async () => {
  const entries = live(6);
  const history = [round(1, "real", "L003"), round(2, "rehearsal", "L001")];
  const r = await simulateRounds({ entries, history, eligible: original, randomInt: () => 0 });
  assert.equal(r.rounds.length, 20);
  assert.ok(r.rounds.every((x) => x.winnerId === "L001" && x.kind === "real"));
  assert.deepEqual(r.rounds.slice(0, 2).map((x) => x.roundNo), [3, 4]);
  assert.equal(r.repeatWinners, 1);
  assert.equal(r.maxWins, 20);
  assert.equal(r.stoppedEarly, false);
});

test("จำลอง: ผู้ได้รางวัลรอบจริงในประวัติจริงถูกนับรวมด้วย", async () => {
  const entries = live(6);
  const history = [round(1, "real", "L001")];
  const r = await simulateRounds({ entries, history, eligible: original, randomInt: () => 0 });
  assert.equal(r.repeatWinners, 1);
  assert.equal(r.maxWins, 21);
});

test("จำลองเมื่อไม่มีผู้มีสิทธิ์ตั้งแต่ต้น → 0 รอบ หยุดทันที", async () => {
  const r = await simulateRounds({ entries: [], history: [], eligible: original, randomInt: () => 0 });
  assert.deepEqual(r, { rounds: [], repeatWinners: 0, maxWins: 0, stoppedEarly: true });
});

test("รอบจำลองไม่เรียก API บันทึกรอบ และไม่แก้ประวัติที่ส่งเข้าไป (ประวัติในห้องเท่าเดิม)", async (t) => {
  const key = "test-host-key-1234";
  const room = createRoom({ store: memoryStore(), hostKey: key });
  const req = (method, path, body) =>
    room.fetch(new Request(`http://room.test${path}`, {
      method,
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: body && JSON.stringify(body),
    }));
  for (let i = 0; i < 6; i++) await req("POST", "/api/join", { name: `คน${i}`, token: `token-${i}-xxxxxxxxxxxxxxxx` });
  await req("POST", "/api/rounds", { kind: "real", prize: "เสื้อ", winnerId: "L003" });
  const before = await (await req("GET", "/api/stage")).json();

  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    calls.push(args);
    throw new Error("รอบจำลองห้ามเรียกเครือข่าย");
  };
  t.after(() => (globalThis.fetch = realFetch));

  const history = structuredClone(before.history);
  const r = await simulateRounds({ entries: before.entries, history, eligible: original });
  globalThis.fetch = realFetch;

  assert.equal(r.rounds.length, 20);
  assert.equal(calls.length, 0);
  assert.deepEqual(history, before.history);
  assert.deepEqual(await (await req("GET", "/api/stage")).json(), before);
});

// ---- โค้ดที่ใช้อยู่ ----

test("โค้ดที่ใช้อยู่เริ่มต้นเป็นโค้ดเดิม คืน promise และมีบั๊ก: ผู้ได้รางวัลรอบจริงยังอยู่ (ตัวนับไม่ลด)", async () => {
  assert.equal(codeInUse(), ORIGINAL_CODE);
  assert.equal(codeInUse().label, "โค้ดเดิม");
  const entries = live(6);
  const pending = currentEligible(entries, [round(1, "real", "L003")]);
  assert.ok(pending instanceof Promise);
  const list = await pending;
  assert.equal(list.length, 6);
  assert.ok(list.some((e) => e.id === "L003"));
});

test("เปลี่ยนโค้ดที่ใช้ได้ (โค้ดแบบ async) และโค้ดได้สำเนาข้อมูล แก้แล้วไม่กระทบของจริง", async (t) => {
  t.after(() => setCodeInUse(ORIGINAL_CODE));
  const entries = live(3);
  setCodeInUse({
    label: "ทดสอบ",
    eligible: async (es, hs) => {
      es.pop();
      hs.push("ขยะ");
      return es;
    },
  });
  const history = [];
  const list = await currentEligible(entries, history);
  assert.equal(codeInUse().label, "ทดสอบ");
  assert.equal(list.length, 2);
  assert.equal(entries.length, 3);
  assert.equal(history.length, 0);
});

test("โค้ดที่ใช้คืนค่าที่ไม่ใช่อาร์เรย์ → promise ถูกปฏิเสธด้วยข้อความไทย", async (t) => {
  t.after(() => setCodeInUse(ORIGINAL_CODE));
  setCodeInUse({ label: "พัง", eligible: () => "ไม่ใช่อาร์เรย์" });
  await assert.rejects(currentEligible(live(2), []), /อาร์เรย์/);
});
