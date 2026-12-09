// ticket 05: จอเวทีใช้โค้ดของคู่ (หรือโค้ดที่วาง) คัดผู้มีสิทธิ์จากรายชื่อสดและประวัติจริง
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isPairName as fromSrc, PAIR_NAMES as namesFromSrc } from "../src/pair-name.js";
import { isPairName as fromTools, PAIR_NAMES as namesFromTools } from "../tools/pair-deploy.mjs";

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

test("ตัวตรวจชื่อคู่มีที่เดียว ใช้ได้ทั้งเบราว์เซอร์และเครื่องมือ deploy", () => {
  assert.equal(fromTools, fromSrc);
  assert.equal(namesFromTools, namesFromSrc);
  assert.equal(fromSrc("team-07"), true);
  for (const bad of ["team-31", "team-7", " team-07", "team-07/x", "../team-07", "TEAM-07", "x.team-07"]) {
    assert.equal(fromSrc(bad), false, bad);
  }
  // src/pair-name.js ไม่ import อะไรจาก node จึงโหลดในเบราว์เซอร์ได้
  assert.doesNotMatch(read("src/pair-name.js"), /^\s*import\b|\bimport\s*\(/m);
});

// ---- ที่อยู่ไฟล์ของคู่และการดึงโค้ด ----
import vm from "node:vm";
import {
  pairCodeUrl,
  fetchPairSource,
  toSandboxInput,
  eligibleFromOutcome,
  createSandboxCode,
  createCodeSwitcher,
  MAX_SOURCE_BYTES,
  PASTED_LABEL,
} from "../src/stage-pair-run.js";
import { TIMEOUT_MESSAGE, NOT_FOUND_MESSAGE, prepareCode, buildWorkerSource } from "../src/run-cases.js";
import { ORIGINAL_CODE, codeInUse, setCodeInUse, currentEligible } from "../src/stage-code.js";
import { crownedIds } from "../src/stage-logic.js";

const TEMPLATE = "https://{team}.example-sub.workers.dev";

test("pairCodeUrl: แทน {team} แล้วต่อ /src/eligibility.js", () => {
  assert.equal(pairCodeUrl(TEMPLATE, "team-07"), "https://team-07.example-sub.workers.dev/src/eligibility.js");
  assert.equal(pairCodeUrl("http://127.0.0.1:9000/{team}/", "team-30"), "http://127.0.0.1:9000/team-30/src/eligibility.js");
});

test("pairCodeUrl: ไม่ได้ตั้งค่า หรือตั้งค่าผิดรูป → ข้อความไทย", () => {
  for (const bad of [null, undefined, "", "   ", "https://fixed.workers.dev", "ftp://{team}.x.dev",
    "http://{team}.example.com", "https://u:p@{team}.x.dev", "https://{team}.x.dev/?a=1", "not a url {team}"]) {
    assert.throws(() => pairCodeUrl(bad, "team-07"), (e) => /ที่อยู่ Worker ของคู่/.test(e.message), String(bad));
  }
  assert.throws(() => pairCodeUrl(TEMPLATE, "team-31"), /team-01 ถึง team-30/);
});

function okResponse(body, headers = { "content-type": "text/javascript; charset=utf-8", "access-control-allow-origin": "*" }) {
  return new Response(body, { status: 200, headers });
}

function spyFetch(respond) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    return respond(url, init);
  };
  fn.calls = calls;
  return fn;
}

test("fetchPairSource: ดึงโดยไม่ส่งคุกกี้ ไม่ส่ง referrer ไม่ใช้แคช และไม่มีกุญแจใน URL", async () => {
  const fetch = spyFetch(() => okResponse("function eligibleEntries(e) { return e; }"));
  const source = await fetchPairSource("team-07", { template: TEMPLATE, fetch });
  assert.match(source, /eligibleEntries/);
  assert.equal(fetch.calls.length, 1);
  const { url, init } = fetch.calls[0];
  assert.equal(url, "https://team-07.example-sub.workers.dev/src/eligibility.js");
  assert.equal(init.credentials, "omit");
  assert.equal(init.referrerPolicy, "no-referrer");
  assert.equal(init.cache, "no-store");
  assert.equal(init.headers, undefined, "ไม่ส่งส่วนหัว authorization หรืออื่นใด");
});

test("fetchPairSource: ชื่อคู่ไม่ตรงรูปแบบ team-NN → ไม่ส่งคำขอออก", async () => {
  const fetch = spyFetch(() => okResponse("x"));
  for (const bad of ["team-31", "team-7", "evil.com", "team-07/../x", "", null]) {
    await assert.rejects(fetchPairSource(bad, { template: TEMPLATE, fetch }), /team-01 ถึง team-30/);
  }
  assert.equal(fetch.calls.length, 0);
});

test("fetchPairSource: 404 / เครือข่ายล่ม / ไม่มี CORS / ไม่ใช่ JS / ใหญ่เกิน → ข้อความไทยชี้ไปที่ช่องวางโค้ด", async () => {
  const cases = [
    ["404", () => new Response("Not Found", { status: 404, headers: { "content-type": "text/plain" } }), /404/],
    // เบราว์เซอร์ปฏิเสธคำตอบที่ไม่มีส่วนหัว CORS ด้วย TypeError แบบเดียวกับเครือข่ายล่ม
    ["เครือข่ายล่ม/ไม่มี CORS", () => { throw new TypeError("Failed to fetch"); }, /CORS/],
    ["หน้า HTML", () => okResponse("<!doctype html>", { "content-type": "text/html" }), /JavaScript/],
    ["ใหญ่เกิน (content-length)", () => okResponse("x", { "content-type": "text/javascript", "content-length": String(MAX_SOURCE_BYTES + 1) }), /ใหญ่เกิน/],
    ["ใหญ่เกิน (ตัวไฟล์)", () => okResponse("x".repeat(MAX_SOURCE_BYTES + 10)), /ใหญ่เกิน/],
  ];
  for (const [label, respond, pattern] of cases) {
    await assert.rejects(
      fetchPairSource("team-07", { template: TEMPLATE, fetch: spyFetch(respond) }),
      (e) => pattern.test(e.message) && /ช่องวางโค้ด/.test(e.message),
      label,
    );
  }
});

// ---- ผลจากกล่องปิด ----
const live = [
  { id: "L001", name: "ก้อง", status: "active" },
  { id: "L002", name: "ขิม", status: "active" },
  { id: "L003", name: "แคน", status: "active" },
];
const realHistory = [{ roundNo: 1, kind: "real", prize: "บัตรของขวัญ", winnerId: "L003", winnerName: "แคน" }];

test("toSandboxInput: ส่งเข้ากล่องปิดเฉพาะฟิลด์ของ Entry และ Round", () => {
  const input = toSandboxInput(
    [{ ...live[0], token: "โทเคนเครื่อง", hostKey: "กุญแจ" }],
    [{ ...realHistory[0], authorization: "Bearer กุญแจ" }],
  );
  assert.deepEqual(input, { entries: [live[0]], history: realHistory });
  assert.doesNotMatch(JSON.stringify(input), /กุญแจ|โทเคน/);
});

test("eligibleFromOutcome: คืนออบเจกต์ของหน้าเอง ตัด id ซ้ำ", () => {
  const list = eligibleFromOutcome({ kind: "array", ids: ["L002", "L001", "L002"] }, live);
  assert.deepEqual(list.map((e) => e.id), ["L002", "L001"]);
  assert.equal(list[0], live[1], "ต้องเป็นออบเจกต์เดิมของหน้า ไม่ใช่ของที่กล่องปิดส่งมา");
});

test("eligibleFromOutcome: id ที่ไม่อยู่ในรายชื่อสด / ไม่ใช่รายการ / วนไม่จบ → ข้อความไทย", () => {
  assert.throws(() => eligibleFromOutcome({ kind: "array", ids: ["L001", "L999"] }, live), /ไม่อยู่ในรายชื่อสด: L999/);
  assert.throws(() => eligibleFromOutcome({ kind: "fail", message: "ฟังก์ชันต้องคืนค่าเป็นอาร์เรย์ของ entry (ได้ string)" }, live), /อาร์เรย์/);
  assert.throws(() => eligibleFromOutcome({ kind: "timeout" }, live), (e) => e.message === TIMEOUT_MESSAGE);
  assert.throws(() => eligibleFromOutcome({ kind: "error", message: "TypeError: x" }, live), /TypeError: x/);
  assert.throws(() => eligibleFromOutcome({ kind: "array", ids: [1] }, live), /ไม่ได้ผลลัพธ์/);
  assert.throws(() => eligibleFromOutcome(undefined, live), /ไม่ได้ผลลัพธ์/);
});

// ตัวรันจำลองแทนกล่องปิดของเบราว์เซอร์ (แบบเดียวกับ harness.test.js): ซอร์ส worker จริงใน node:vm
// บริบทว่าง ไม่มี fetch / document / localStorage / cookie แบบเดียวกับ worker ใน iframe ที่ CSP ปิดเครือข่าย
const VM_TIMEOUT_MS = 200;
function vmRunJob(source, input, timeoutMs) {
  const outcomes = [null];
  let status = "timeout";
  let message = "";
  const context = vm.createContext({ structuredClone });
  context.self = context;
  context.postMessage = (m) => {
    const d = structuredClone(m);
    if (d.type === "case") outcomes[d.index] = d.outcome;
    else if (d.type === "end") status = "ok";
    else { status = d.type; message = d.message; }
  };
  context.__cases = [structuredClone(input)];
  try {
    vm.runInContext(source, context, { timeout: Math.min(timeoutMs, VM_TIMEOUT_MS) });
    vm.runInContext("onmessage({ data: __cases })", context, { timeout: Math.min(timeoutMs, VM_TIMEOUT_MS) });
  } catch (e) {
    if (e?.code !== "ERR_SCRIPT_EXECUTION_TIMEOUT") { status = "loadError"; message = String(e); }
  }
  return Promise.resolve({ status, message, outcomes });
}

// โค้ดของคู่ (ตัวอย่างในเทสต์) ตัด L003 แบบตายตัว ไม่ใช่คำตอบของโจทย์
const PAIR_CODE = `/** @typedef {Object} Entry */
export function eligibleEntries(entries, history) {
  return entries.filter((entry) => entry.status === "active" && entry.id !== "L003");
}
`;

test("โค้ดของคู่ที่ตัด L003 → ผู้มีสิทธิ์ไม่มี L003 ตัวนับลด ไม่มีมงกุฎ", async () => {
  const before = await ORIGINAL_CODE.eligible(live, realHistory);
  assert.equal(before.length, 3, "โค้ดเดิมยังให้ L003 มีสิทธิ์");
  assert.ok(crownedIds(before, realHistory).has("L003"));

  const code = createSandboxCode({ label: "team-07", source: PAIR_CODE, runJob: vmRunJob });
  assert.equal(code.label, "team-07");
  const after = await code.eligible(live, realHistory);
  assert.deepEqual(after.map((e) => e.id), ["L001", "L002"]);
  assert.equal(crownedIds(after, realHistory).size, 0);
});

test("โค้ดที่ไม่มี eligibleEntries หรือ syntax ผิด → ข้อความไทยเดิมของเว็บกลาง", async () => {
  assert.throws(() => createSandboxCode({ label: "x", source: "function other() {}", runJob: vmRunJob }),
    (e) => e.message.includes(NOT_FOUND_MESSAGE));
  const broken = createSandboxCode({ label: "x", source: "function eligibleEntries(e) { return e;", runJob: vmRunJob });
  await assert.rejects(broken.eligible(live, []), /โค้ดมีข้อผิดพลาด/);
});

test("โค้ดที่วนไม่จบ → ใช้เวลานานเกินไป", async () => {
  const loop = createSandboxCode({ label: "x", source: "function eligibleEntries() { while (true) {} }", runJob: vmRunJob });
  await assert.rejects(loop.eligible(live, []), (e) => e.message === TIMEOUT_MESSAGE);
});

test("โค้ดของคู่อ่านคุกกี้ ที่เก็บของหน้า หรือเรียกเครือข่ายไม่ได้", async () => {
  for (const probe of ["document.cookie", "localStorage.getItem('joomhai.hostKey')", "sessionStorage.length", "fetch('https://evil.example')", "parent.location.href"]) {
    const code = createSandboxCode({ label: "x", source: `function eligibleEntries(e) { ${probe}; return e; }`, runJob: vmRunJob });
    await assert.rejects(code.eligible(live, []), /ReferenceError/, probe);
  }
});

test("กล่องปิดของเบราว์เซอร์: iframe origin ทึบ CSP ปิดเครือข่าย และจอเวทีรันโค้ดผ่านกล่องนี้เท่านั้น", () => {
  const sandbox = read("src/sandbox.js");
  assert.match(sandbox, /setAttribute\("sandbox", "allow-scripts"\)/);
  assert.doesNotMatch(sandbox, /allow-same-origin/);
  assert.match(sandbox, /default-src 'none'/);
  assert.doesNotMatch(sandbox, /connect-src/);
  for (const file of ["src/stage-pair-run.js", "src/stage-pair-code.js"]) {
    // ตัดคอมเมนต์ (JSDoc มี import("...") ของชนิดข้อมูล) ก่อนตรวจ
    const text = read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    assert.doesNotMatch(text, /\beval\s*\(|new\s+Function|\bimport\s*\(|createElement\(["']script/, file);
  }
  assert.match(read("src/stage-pair-code.js"), /runInSandbox/);
});

// ---- ตัวสลับโค้ด ----
function setup({ template = TEMPLATE, respond = () => okResponse(PAIR_CODE), state = { entries: live, history: realHistory } } = {}) {
  setCodeInUse(ORIGINAL_CODE);
  const fetch = spyFetch(respond);
  let applied = 0;
  const box = { state };
  const switcher = createCodeSwitcher({
    getState: () => box.state,
    getTemplate: async () => template,
    fetch,
    runJob: vmRunJob,
    onApplied: () => { applied += 1; },
  });
  return { switcher, fetch, box, applied: () => applied };
}

test("เลือก team-NN สำเร็จ → โค้ดที่ใช้เปลี่ยน และการสุ่มรอบจริงใช้ผู้มีสิทธิ์จากโค้ดของคู่", async () => {
  const { switcher, applied } = setup();
  const r = await switcher.useTeam("team-07");
  assert.equal(r.ok, true, r.message);
  assert.match(r.message, /team-07/);
  assert.equal(codeInUse().label, "team-07");
  assert.equal(applied(), 1);
  // stage-draw.js สุ่มจาก currentEligible() เสมอ
  assert.deepEqual((await currentEligible(live, realHistory)).map((e) => e.id), ["L001", "L002"]);
});

test("รายชื่อสดเปลี่ยนระหว่างใช้โค้ดของคู่ → คำนวณใหม่ด้วยโค้ดของคู่", async () => {
  const { switcher } = setup();
  await switcher.useTeam("team-07");
  const later = [...live, { id: "L004", name: "ดาว", status: "active" }];
  assert.deepEqual((await currentEligible(later, realHistory)).map((e) => e.id), ["L001", "L002", "L004"]);
});

test("กด กลับไปโค้ดเดิม → ป้ายและผู้มีสิทธิ์กลับเป็นของโค้ดเดิม", async () => {
  const { switcher, applied } = setup();
  await switcher.useTeam("team-07");
  const r = switcher.useOriginal();
  assert.equal(r.ok, true);
  assert.equal(codeInUse(), ORIGINAL_CODE);
  assert.equal(codeInUse().label, "โค้ดเดิม");
  assert.equal(applied(), 2);
  assert.equal((await currentEligible(live, realHistory)).length, 3);
});

test("โค้ดที่วาง: คืน id ที่ไม่มีในรายชื่อสด หรือคืนค่าที่ไม่ใช่รายการ → ข้อความไทย คงโค้ดเดิมที่ใช้อยู่", async () => {
  const { switcher, applied } = setup();
  await switcher.useTeam("team-07");
  for (const body of [
    "return [{ id: 'L999', name: 'ปลอม', status: 'active' }];",
    "return 'L001';",
    "return null;",
    "return [1, 2];",
    "while (true) {}",
  ]) {
    const r = await switcher.usePasted(`function eligibleEntries(entries, history) { ${body} }`);
    assert.equal(r.ok, false, body);
    assert.match(r.message, /ยังใช้ team-07 อยู่/, body);
    assert.equal(codeInUse().label, "team-07", body);
  }
  assert.equal(applied(), 1);
});

test("โค้ดที่วางถูกต้อง → ป้ายเป็น โค้ดที่วาง และคืนออบเจกต์ของหน้าเอง", async () => {
  const { switcher } = setup();
  const r = await switcher.usePasted("```js\n" + PAIR_CODE + "\n```");
  assert.equal(r.ok, true, r.message);
  assert.equal(codeInUse().label, PASTED_LABEL);
  assert.equal(PASTED_LABEL, "โค้ดที่วาง");
});

test("ดึงโค้ดของคู่ไม่สำเร็จ → ข้อความไทยชี้ไปที่ช่องวางโค้ด คงโค้ดเดิม", async () => {
  const { switcher, applied } = setup({ respond: () => { throw new TypeError("Failed to fetch"); } });
  const r = await switcher.useTeam("team-07");
  assert.equal(r.ok, false);
  assert.match(r.message, /ช่องวางโค้ด/);
  assert.equal(codeInUse(), ORIGINAL_CODE);
  assert.equal(applied(), 0);
});

test("ชื่อคู่ไม่ตรงรูปแบบ → ไม่ส่งคำขอออก / ยังไม่ได้ตั้งที่อยู่ Worker ของคู่ → บอกเป็นไทย", async () => {
  const bad = setup();
  for (const name of ["team-31", "https://evil.example", "team-7"]) {
    const r = await bad.switcher.useTeam(name);
    assert.equal(r.ok, false);
  }
  assert.equal(bad.fetch.calls.length, 0);

  const none = setup({ template: null });
  const r = await none.switcher.useTeam("team-07");
  assert.equal(r.ok, false);
  assert.match(r.message, /ยังไม่ได้ตั้งที่อยู่ Worker ของคู่/);
  assert.match(r.message, /ช่องวางโค้ด/);
  assert.equal(none.fetch.calls.length, 0);
});

test("กดสลับซ้อนกัน → ผลล่าสุดชนะ ผลที่มาช้าไม่ถูกใช้", async () => {
  setCodeInUse(ORIGINAL_CODE);
  let release;
  const gate = new Promise((r) => { release = r; });
  const switcher = createCodeSwitcher({
    getState: () => ({ entries: live, history: realHistory }),
    getTemplate: async () => TEMPLATE,
    fetch: spyFetch(async () => { await gate; return okResponse(PAIR_CODE); }),
    runJob: vmRunJob,
    onApplied: () => {},
  });
  const slow = switcher.useTeam("team-07");
  const pasted = await switcher.usePasted(PAIR_CODE);
  assert.equal(pasted.ok, true);
  release();
  const late = await slow;
  assert.equal(late.ok, false);
  assert.equal(late.stale, true);
  assert.equal(codeInUse().label, PASTED_LABEL);
});

test("ยังไม่ได้รายชื่อสดจากห้อง → ไม่เปลี่ยนโค้ด", async () => {
  const { switcher } = setup({ state: null });
  const r = await switcher.usePasted(PAIR_CODE);
  assert.equal(r.ok, false);
  assert.equal(codeInUse(), ORIGINAL_CODE);
});
