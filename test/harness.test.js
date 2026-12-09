// ทดสอบตัวรันเคส (run-cases.js), การสุ่ม (draw.js) และลิงก์แชร์ (share.js)
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {
  validateCases,
  runCases,
  evaluateOutcome,
  normalizeReturn,
  prepareCode,
  buildWorkerSource,
  outcomesFromJob,
  describeResult,
  TIMEOUT_MESSAGE,
  NOT_FOUND_MESSAGE,
} from "../src/run-cases.js";
import { pickWinner, cryptoRandomInt } from "../src/draw.js";
import { encodeShare, decodeShare } from "../src/share.js";
import { eligibleEntries as original } from "../src/eligibility.original.js";
import { sampleEntries, sampleHistory } from "../src/data.js";

const entries = [
  { id: "P001", name: "ก", status: "active" },
  { id: "P002", name: "ข", status: "active" },
  { id: "P003", name: "ค", status: "withdrawn" },
];
const baseCase = { name: "เคส", entries, history: [], expectEligibleIds: ["P001", "P002"] };

// ---- validateCases ----
test("validateCases: รับเคสที่ถูกต้อง ทั้งข้อความและอาร์เรย์", () => {
  assert.equal(validateCases(JSON.stringify([baseCase])).ok, true);
  assert.equal(validateCases([baseCase]).ok, true);
});

test("validateCases: เคสใหม่ละประเภทได้ และยังอ่านประวัติจากเคสเก่าได้", () => {
  const previousDraw = { roundNo: 1, winnerId: "P001" };
  const legacyDraw = { roundNo: 2, kind: "rehearsal", winnerId: "P002" };
  const result = validateCases([{ ...baseCase, history: [previousDraw, legacyDraw] }]);
  assert.ok(result.ok);
  assert.deepEqual(result.cases[0].history, [{ ...previousDraw, kind: "real" }, legacyDraw]);
  assert.ok(!Object.hasOwn(previousDraw, "kind"));
});

test("validateCases: JSON พัง / ไม่ใช่อาร์เรย์ / ว่าง", () => {
  assert.match(validateCases("[{").errors[0], /JSON อ่านไม่ได้/);
  assert.match(validateCases("{}").errors[0], /อาร์เรย์/);
  assert.match(validateCases("[]").errors[0], /ยังไม่มีเคส/);
  assert.match(validateCases("  ").errors[0], /ยังไม่ได้ใส่/);
});

test("validateCases: บอกเลขเคสและฟิลด์ที่ผิด", () => {
  const bad = [
    baseCase,
    {
      name: "เคสพัง",
      entries: [{ id: "P001", name: "ก", status: "Active" }, { id: "P001", name: "ข", status: "active" }],
      history: [{ roundNo: 1, kind: "practice", winnerId: "" }],
      expectEligibleIds: ["P001", "P404"],
    },
  ];
  const { ok, errors } = validateCases(bad);
  assert.equal(ok, false);
  const text = errors.join("\n");
  for (const part of [
    'เคสที่ 2 ("เคสพัง") · entries ตัวที่ 1 · status',
    "entries ตัวที่ 2 · id",
    "history ตัวที่ 1 · kind",
    "history ตัวที่ 1 · winnerId",
    'ไม่มี "P404"',
  ]) {
    assert.ok(text.includes(part), `ควรมี: ${part}\nได้:\n${text}`);
  }
  assert.ok(!text.includes("เคสที่ 1"), "เคสที่ 1 ถูกต้อง ไม่ควรมี error");
});

test("validateCases: ฟิลด์ที่ขาด", () => {
  const { errors } = validateCases([{ name: "x" }]);
  const text = errors.join("\n");
  assert.match(text, /entries: ต้องเป็นอาร์เรย์/);
  assert.match(text, /history: ต้องเป็นอาร์เรย์/);
  assert.match(text, /expectEligibleIds: ต้องเป็นอาร์เรย์/);
});

// ---- runCases / evaluateOutcome ----
test("runCases: ผ่านเมื่อ id ตรงกันแบบเซต (ไม่สนลำดับ)", () => {
  const [r] = runCases((e) => [e[1], e[0]], [baseCase]);
  assert.equal(r.pass, true);
  assert.deepEqual(r.actualIds, ["P002", "P001"]);
});

test("runCases: รายงาน missing และ extra", () => {
  const [r] = runCases((e) => [e[0], e[2]], [baseCase]);
  assert.equal(r.pass, false);
  assert.deepEqual(r.missing, ["P002"]);
  assert.deepEqual(r.extra, ["P003"]);
  assert.match(describeResult(r), /ขาด: P002/);
  assert.match(describeResult(r), /เกิน: P003/);
});

test("runCases: id ซ้ำ / ไม่ใช่อาร์เรย์ / throw / Promise / ไม่ใช่ entry = ไม่ผ่าน", () => {
  const cases = [baseCase];
  const dup = runCases((e) => [e[0], e[1], e[0]], cases)[0];
  assert.equal(dup.pass, false);
  assert.match(dup.error, /id ซ้ำ.*P001/);

  const notArray = runCases(() => "P001", cases)[0];
  assert.equal(notArray.pass, false);
  assert.match(notArray.error, /อาร์เรย์/);

  const thrown = runCases(() => { throw new TypeError("พัง"); }, cases)[0];
  assert.equal(thrown.pass, false);
  assert.match(thrown.error, /TypeError: พัง/);

  const promise = runCases(async (e) => e, cases)[0];
  assert.match(promise.error, /Promise/);

  const ids = runCases(() => ["P001", "P002"], cases)[0];
  assert.match(ids.error, /ไม่ใช่ entry/);
});

test("runCases: แต่ละเคสได้สำเนาข้อมูลของตัวเอง", () => {
  const shared = { name: "x", entries, history: [], expectEligibleIds: ["P001", "P002"] };
  const mutate = (e) => {
    e.length = 0;
    return [];
  };
  runCases(mutate, [shared]);
  assert.equal(shared.entries.length, 3);
});

test("evaluateOutcome: timeout", () => {
  const r = evaluateOutcome(baseCase, { kind: "timeout" });
  assert.equal(r.pass, false);
  assert.equal(r.error, TIMEOUT_MESSAGE);
});

test("outcomesFromJob: แปลงสถานะของ sandbox", () => {
  const ok = outcomesFromJob({ status: "ok", outcomes: [{ kind: "array", ids: ["P001"] }] }, 1);
  assert.deepEqual(ok, [{ kind: "array", ids: ["P001"] }]);
  const partial = outcomesFromJob({ status: "timeout", outcomes: [{ kind: "array", ids: [] }, null] }, 2);
  assert.deepEqual(partial, [{ kind: "array", ids: [] }, { kind: "timeout" }]);
  assert.match(outcomesFromJob({ status: "notFound" }, 1)[0].message, /eligibleEntries/);
  assert.match(outcomesFromJob({ status: "loadError", message: "SyntaxError" }, 1)[0].message, /โค้ดมีข้อผิดพลาด/);
  assert.deepEqual(outcomesFromJob(undefined, 1), [{ kind: "timeout" }]);
  // ผลปลอมจาก worker ต้องถูกกรอง
  assert.equal(outcomesFromJob({ status: "ok", outcomes: [{ kind: "array", ids: [1] }] }, 1)[0].kind, "fail");
});

// ---- prepareCode + buildWorkerSource (จำลอง worker ด้วย node:vm) ----
function runInFakeWorker(code, cases) {
  const prep = prepareCode(code);
  if (!prep.ok) return { prepError: prep.error };
  const messages = [];
  const context = vm.createContext({ structuredClone });
  context.self = context;
  context.postMessage = (m) => messages.push(structuredClone(m));
  vm.runInContext(buildWorkerSource(prep.code), context, { timeout: 1000 });
  context.onmessage({ data: cases });
  return { messages };
}

// โค้ดตัวอย่างในเทสต์ (ตัด P001 แบบตายตัว) ไม่ใช่คำตอบของโจทย์
const sampleCode = `
export function eligibleEntries(entries, history) {
  return entries.filter((e) => e.status === "active" && e.id !== "P001");
}`;
const winCase = {
  name: "เคสตัวอย่าง",
  entries,
  history: [{ roundNo: 1, kind: "real", prize: "x", winnerId: "P001", winnerName: "ก" }],
  expectEligibleIds: ["P002"],
};

for (const [label, code] of [
  ["ES module", sampleCode],
  ["ไม่มี export", sampleCode.replace("export ", "")],
  ["อยู่ใน ``` ของ markdown", `นี่คือโค้ดที่แก้แล้ว:\n\n\`\`\`javascript${sampleCode}\n\`\`\`\n\nอธิบาย...`],
  ["export const แบบ arrow", `export const eligibleEntries = (entries, history) => {${sampleCode.split("{").slice(1).join("{")}`],
  ["export { } ท้ายไฟล์", `${sampleCode.replace("export ", "")}\nexport { eligibleEntries };`],
]) {
  test(`prepareCode + worker: ${label}`, () => {
    const { messages, prepError } = runInFakeWorker(code, [winCase]);
    assert.equal(prepError, undefined);
    assert.deepEqual(messages, [
      { type: "case", index: 0, outcome: { kind: "array", ids: ["P002"] } },
      { type: "end" },
    ]);
  });
}

test("prepareCode: ไม่พบฟังก์ชัน / มี import / ว่าง", () => {
  assert.match(prepareCode("function other() {}").error, new RegExp(NOT_FOUND_MESSAGE));
  assert.match(prepareCode(`import x from "./y.js";\n${sampleCode}`).error, /import/);
  assert.match(prepareCode("").error, /ยังไม่ได้วาง/);
  assert.equal(prepareCode(`const important = 1;\n${sampleCode}`).ok, true);
});

test("worker: โค้ดที่ throw ตอนโหลด และ throw ในเคส", () => {
  const load = runInFakeWorker(`throw new Error("x");\nfunction eligibleEntries() { return []; }`, [winCase]);
  assert.equal(load.messages[0].type, "loadError");
  const run = runInFakeWorker(`function eligibleEntries(e) { return e.nope.x; }`, [winCase]);
  assert.equal(run.messages[0].outcome.kind, "error");
  assert.match(run.messages[0].outcome.message, /TypeError/);
});

// ---- โค้ดเดิมต้องคงบั๊กไว้ (ใช้เป็นคอลัมน์ "โค้ดเดิม") ----
test("eligibility.original.js ยังให้ผู้ชนะรอบจริงมีสิทธิ์ (โค้ดเดิมห้ามเปลี่ยน)", () => {
  const ids = original(sampleEntries, sampleHistory).map((e) => e.id);
  assert.ok(ids.includes("P003"));
  assert.ok(!ids.includes("P008"));
});

// ---- draw.js ----
test("cryptoRandomInt: ตัดค่าที่ทำให้เอียงทิ้ง (rejection sampling)", () => {
  const seq = [2 ** 32 - 1, 7];
  let calls = 0;
  const n = cryptoRandomInt(3, () => seq[calls++]);
  assert.equal(n, 7 % 3);
  assert.equal(calls, 2);
});

test("cryptoRandomInt: n ไม่ถูกต้อง", () => {
  assert.throws(() => cryptoRandomInt(0), RangeError);
  assert.throws(() => cryptoRandomInt(1.5), RangeError);
});

test("cryptoRandomInt: ได้ทุกค่าในช่วง กระจายพอสมควร", () => {
  const counts = [0, 0, 0];
  for (let i = 0; i < 3000; i++) counts[cryptoRandomInt(3)]++;
  for (const c of counts) assert.ok(c > 850 && c < 1150, `counts=${counts}`);
});

test("pickWinner: ใช้ randomInt ที่ส่งเข้าไป / รายชื่อว่างได้ null", () => {
  const list = ["a", "b", "c"];
  assert.equal(pickWinner(list, () => 2), "c");
  assert.equal(pickWinner([], () => 0), null);
  assert.throws(() => pickWinner(list, () => 3), RangeError);
  assert.ok(list.includes(pickWinner(list)));
});

// ---- share.js ----
test("encodeShare / decodeShare ไปกลับได้ รวมภาษาไทยและ ```", async () => {
  const payload = { cases: JSON.stringify([baseCase], null, 2), code: "```js\n" + sampleCode + "\n```" };
  const hash = await encodeShare(payload);
  assert.match(hash, /^v1\.[dp]\.[A-Za-z0-9_-]+$/);
  assert.deepEqual(await decodeShare(`#${hash}`), payload);
});

test("decodeShare: ลิงก์เสียได้ข้อความไทย", async () => {
  await assert.rejects(decodeShare("#abc"), /ไม่ใช่ลิงก์แชร์/);
  await assert.rejects(decodeShare("#v1.d.!!!"), /เสีย/);
  await assert.rejects(decodeShare("#v1.d.AAAA"), /เสีย/);
  await assert.rejects(decodeShare("#v1.p.AAAA"), /เสีย/);
});
