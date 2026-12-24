// ทดสอบจอรายชื่อของ Worker แบบรีวิว (/screen): รหัสบนจอ การสุ่มของที่ระลึก สิทธิ์ผู้จัด
// และตรรกะของหน้า (โพล เฉลยผล ขนาดรายชื่อ) ใน src/review-screen-logic.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRoom, memoryStore } from "../worker/room.js";
import { createReviewBox } from "../worker/review-box.js";
import { REVIEWS_KEY, ensureCodes, newReviewCode } from "../worker/reviews.js";
import { drawNext } from "../worker/review-screen.js";
import { handleReviewSite } from "../worker/review-site.js";
import { cryptoRandomInt } from "../src/draw.js";
import { qrMatrix } from "../src/qr.js";
import { reviewsCsv } from "../src/reviews-csv.js";
import { AUTH_TEXT, KEY_STORAGE, SCREEN_API, browserKeyStore, callReviews, keyStore, restoreSession, signIn } from "../src/reviews-auth.js";
import {
  CLOSE_LOCK_MS, QUIET_MS, REVIEW_URL, SHOWN_LOCK_MS, applyState, createPoller, createPressLock, createWakeLock, fitWall, nextReveal, shuffleFrames, unveil, visibleWinners,
} from "../src/review-screen-logic.js";
import { CODE_RETRY_MS, createCodeAsker } from "../src/review-code.js";
import { pairSiteFiles } from "../tools/pair-deploy.mjs";
import { reviewEnv } from "../tools/serve-review.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (rel) => readFileSync(join(root, rel), "utf8");
const HOST_KEY = "review-screen-key-1234";
const CODE = /^[A-HJ-NP-Z][2-9]{3}$/;
const token = (n) => `screen-token-${String(n).padStart(8, "0")}`;
const SCREEN_ROUTES = [["GET", "/api/screen"], ["POST", "/api/screen/draw"], ["DELETE", "/api/screen/draws"]];
const OLD = (n, extra = {}) => ({ token: token(n), name: `คนเก่า${n}`, rating: 5, liked: "", improve: "", at: 1000 + n, ...extra });

function setup({ store = memoryStore(), randomInt } = {}) {
  let clock = 1_790_000_000_000;
  const box = createReviewBox({ store, hostKey: HOST_KEY, now: () => (clock += 1000), ...(randomInt ? { randomInt } : {}) });
  const call = async (method, path, { body, rawBody, key = HOST_KEY } = {}) => {
    const init = { method, headers: key === null ? {} : { authorization: `Bearer ${key}` } };
    if (rawBody !== undefined || body !== undefined) init.body = rawBody ?? JSON.stringify(body);
    const res = await box.fetch(new Request(`https://review.test${path}`, init));
    const text = await res.text();
    return { status: res.status, json: JSON.parse(text), text, headers: res.headers };
  };
  return {
    store, call,
    submit: (n, body = {}) => call("POST", "/api/review", { key: null, body: { token: token(n), rating: 5, showName: true, ...body } }),
    me: (value) => call("POST", "/api/review/me", { key: null, body: { token: value } }),
    screen: () => call("GET", "/api/screen"),
    draw: (after) => call("POST", "/api/screen/draw", { body: { after } }),
    reset: () => call("DELETE", "/api/screen/draws"),
    clear: () => call("DELETE", "/api/reviews"),
    stored: () => store.get(REVIEWS_KEY),
  };
}

// ---- สิทธิ์และข้อมูลที่ส่งออก ----

test("จอรายชื่อ: ไม่มีกุญแจหรือกุญแจผิด → 401 ทุกเส้นทาง ไม่มีรายชื่อในคำตอบ และไม่สุ่ม/ไม่ล้าง", async () => {
  const s = setup();
  await s.submit(1, { name: "มะลิ" });
  await s.draw(0);
  for (const key of [null, "", "wrong", `${HOST_KEY}x`]) {
    for (const [method, path] of SCREEN_ROUTES) {
      const r = await s.call(method, path, { key, ...(method === "POST" ? { body: { after: 1 } } : {}) });
      assert.equal(r.status, 401, `${method} ${path} ${key}`);
      assert.deepEqual(Object.keys(r.json), ["error"]);
      assert.match(r.json.error, /ผู้จัด/);
    }
  }
  assert.equal((await s.screen()).json.winners.length, 1);
});

test("หน้า /screen: HTML เปิดได้โดยไม่มีกุญแจ แต่ไม่มีชื่อหรือรหัสของใคร มี noindex และชื่องาน", async () => {
  const env = await reviewEnv({ root, hostKey: HOST_KEY, vars: { EVENT_NAME: "Demo Day" } });
  const call = (path, init) => handleReviewSite(new Request(`https://review.menn.me${path}`, init), env);
  const sent = await call("/api/review", { method: "POST", body: JSON.stringify({ token: token(1), rating: 5, name: "มะลิลา", showName: true }) });
  const { code } = await sent.json();
  const res = await call("/screen");
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.match(html, /data-event="name">Demo Day</);
  assert.ok(!html.includes("มะลิลา") && !html.includes(code));
  assert.equal((await call("/api/screen")).status, 401);
  assert.equal((await call("/screen.html")).status, 404);
});

test("จอรายชื่อ: ทุกคำตอบมีเฉพาะรหัสกับชื่อ ไม่มีคะแนน ข้อความ เวลา หรือโทเคน", async () => {
  const s = setup();
  const secrets = { liked: "ความลับที่ชอบ", improve: "ความลับที่ควรปรับ" };
  await s.submit(1, { name: "มะลิ", rating: 3, ...secrets });
  await s.submit(2, { name: "กุหลาบ", rating: 1, ...secrets, showName: false });
  const responses = [await s.screen(), await s.draw(0), await s.draw(0), await s.draw(1), await s.draw(2), await s.draw("x"), await s.reset()];
  assert.deepEqual(responses.map((r) => r.status), [200, 200, 200, 200, 409, 400, 200]);
  for (const r of responses) {
    for (const word of ["ความลับ", "token", "screen-token", "rating", "liked", "improve", "drawNo", "showName", "กุหลาบ", '"at"']) {
      assert.ok(!r.text.includes(word), `${word}: ${r.text}`);
    }
    if (r.status !== 200) {
      assert.deepEqual(Object.keys(r.json), ["error"]);
      continue;
    }
    const keys = Object.keys(r.json).filter((k) => k !== "drawn").sort();
    assert.deepEqual(keys, ["count", "people", "remaining", "winners"]);
    for (const p of r.json.people) assert.deepEqual(Object.keys(p).sort(), ["code", "name"]);
    for (const w of r.json.winners) assert.deepEqual(Object.keys(w).sort(), ["code", "name", "no"]);
  }
  assert.equal("drawn" in responses[0].json, false);
  assert.match(responses[0].headers.get("cache-control"), /no-store/);
});

test("ผลรีวิวของผู้จัดและ CSV: ไม่มีรหัส showName drawNo หรือโทเคนเพิ่มเข้ามา", async () => {
  const s = setup();
  const { json: { code } } = await s.submit(1, { name: "มะลิ" });
  await s.draw(0);
  const { json, text } = await s.call("GET", "/api/reviews");
  assert.deepEqual(Object.keys(json.reviews[0]).sort(), ["at", "improve", "liked", "name", "rating"]);
  assert.ok(!text.includes(code) && !reviewsCsv(json.reviews).includes(code));
});

// ---- รหัสและชื่อบนจอ ----

test("ส่งรีวิว: คำตอบมีรหัส ตัวอักษรหนึ่งตัวตามด้วยเลขสามหลักที่อ่านไม่สับสน ไม่ซ้ำกัน", async () => {
  const s = setup();
  const codes = new Set();
  for (let i = 0; i < 60; i++) {
    const { json } = await s.submit(i);
    assert.deepEqual(Object.keys(json).sort(), ["code", "ok", "updated"]);
    assert.match(json.code, CODE);
    codes.add(json.code);
  }
  assert.equal(codes.size, 60);
  // แหล่งสุ่มที่ให้ค่าเดิมตลอดก็ยังได้รหัสไม่ซ้ำ
  const used = new Set();
  for (let i = 0; i < 20; i++) used.add(newReviewCode(used, (n) => n - 1));
  assert.equal(used.size, 20);
  for (const c of used) assert.match(c, CODE);
});

test("ชื่อขึ้นจอเฉพาะเมื่อการส่งครั้งนั้นมี showName: true จริง ๆ ชื่อว่างแสดงเป็นรหัสอย่างเดียว", async () => {
  const s = setup();
  await s.submit(1, { name: "มะลิ" });
  await s.submit(2, { name: "กุหลาบ", showName: undefined });
  await s.submit(3, { name: "ดาวเรือง", showName: "true" });
  await s.submit(4, { name: "บัว", showName: 1 });
  await s.submit(5, { name: "   " });
  const { json } = await s.screen();
  assert.deepEqual(json.people.map((p) => p.name), ["มะลิ", "", "", "", ""]);
  assert.equal(json.count, 5);
  assert.equal(json.remaining, 5);
  for (const p of json.people) assert.match(p.code, CODE);
  // แก้ไขจากหน้ารุ่นเก่า (ไม่มี showName) ซ่อนชื่อ แก้ไขจากหน้าใหม่แสดงชื่อ
  await s.submit(1, { name: "มะลิ", showName: undefined });
  await s.submit(2, { name: "กุหลาบ" });
  assert.deepEqual((await s.screen()).json.people.map((p) => p.name), ["", "กุหลาบ", "", "", ""]);
});

test("ชื่อซ้ำกัน: อยู่บนจอทั้งสองคน แยกด้วยรหัส", async () => {
  const s = setup();
  const a = await s.submit(1, { name: "บีม" });
  const b = await s.submit(2, { name: "บีม" });
  assert.deepEqual((await s.screen()).json.people, [{ code: a.json.code, name: "บีม" }, { code: b.json.code, name: "บีม" }]);
  assert.notEqual(a.json.code, b.json.code);
});

test("รีวิวรุ่นเก่า: เติมรหัสให้เองครั้งเดียว รหัสคงที่ ไม่ขึ้นชื่อ ช่องอื่นและลำดับไม่เปลี่ยน", async () => {
  const store = memoryStore();
  const old = [OLD(3), OLD(1), OLD(2)];
  await store.put(REVIEWS_KEY, old);
  let puts = 0;
  const counting = { get: store.get, put: (k, v) => (puts++, store.put(k, v)) };
  const s = setup({ store: counting });
  const [first, again] = await Promise.all([s.screen(), s.screen()]);
  assert.deepEqual(first.json, again.json);
  assert.deepEqual((await s.screen()).json, first.json);
  assert.equal(puts, 1, "บันทึกรหัสครั้งเดียว");
  assert.deepEqual(first.json.people.map((p) => p.name), ["", "", ""]);
  assert.ok(!first.text.includes("คนเก่า"));
  const saved = await s.stored();
  assert.deepEqual(saved.map(({ code, ...rest }) => rest), old);
  assert.deepEqual(saved.map((r) => r.code), first.json.people.map((p) => p.code));
  assert.equal(new Set(saved.map((r) => r.code)).size, 3);
  // ครบแล้วคืนรายการเดิม ไม่สร้างใหม่
  assert.equal(ensureCodes(saved), saved);
  // สุ่มได้คนเก่า ก็ขึ้นเป็นรหัสอย่างเดียว
  assert.equal((await s.draw(0)).json.winners[0].name, "");
});

test("รีวิวรุ่นเก่า: เส้นทางสุ่มและ me เติมรหัสเองได้โดยไม่ต้องเปิดจอก่อน", async () => {
  for (const path of ["draw", "me"]) {
    const store = memoryStore();
    await store.put(REVIEWS_KEY, [OLD(1), OLD(2)]);
    const s = setup({ store });
    const r = path === "draw" ? await s.draw(0) : await s.me(token(2));
    assert.equal(r.status, 200, path);
    const saved = await s.stored();
    for (const x of saved) assert.match(x.code, CODE);
    if (path === "me") assert.deepEqual(r.json, { found: true, code: saved[1].code });
  }
});

test("แก้ไขรีวิว: ไม่เพิ่มคน ตำแหน่งและรหัสเดิม คนที่ได้รางวัลแล้วไม่กลับมามีสิทธิ์", async () => {
  const s = setup({ randomInt: () => 0 });
  const a = await s.submit(1, { name: "มะลิ" });
  await s.submit(2, { name: "กุหลาบ" });
  const drawn = await s.draw(0);
  assert.equal(drawn.json.drawn, true);
  assert.deepEqual(drawn.json.winners, [{ no: 1, code: a.json.code, name: "มะลิ" }]);
  const edit = await s.submit(1, { name: "มะลิซ้อน", rating: 1 });
  assert.deepEqual(edit.json, { ok: true, updated: true, code: a.json.code });
  const { json } = await s.screen();
  assert.equal(json.count, 2);
  assert.equal(json.remaining, 1);
  assert.deepEqual(json.people[0], { code: a.json.code, name: "มะลิซ้อน" });
  assert.deepEqual(json.winners, [{ no: 1, code: a.json.code, name: "มะลิซ้อน" }]);
  assert.equal((await s.draw(1)).json.winners[1].name, "กุหลาบ");
  assert.equal((await s.draw(2)).status, 409);
});

test("me: บอกแค่มีรีวิวไหมกับรหัส โทเคนผิดรูปแบบได้ 400 ไม่มีรีวิวได้ found: false", async () => {
  const s = setup();
  const { json: { code } } = await s.submit(1, { name: "มะลิ" });
  assert.deepEqual((await s.me(token(1))).json, { found: true, code });
  const none = await s.me(token(2));
  assert.equal(none.status, 200);
  assert.deepEqual(none.json, { found: false });
  for (const bad of ["สั้น", 5, null, undefined, "x".repeat(65)]) assert.equal((await s.me(bad)).status, 400, String(bad));
  assert.equal((await s.call("GET", "/api/review/me")).status, 405);
  await s.clear();
  assert.deepEqual((await s.me(token(1))).json, { found: false });
});

// ---- การสุ่ม ----

test("สุ่ม: สม่ำเสมอ ไม่ขึ้นกับคะแนนหรือลำดับ (30,000 ครั้ง ค่าสุ่มจาก seed คงที่)", () => {
  // แหล่งสุ่ม 32 บิตแบบ mulberry32 ผ่าน cryptoRandomInt ตัวจริง ผลจึงเหมือนเดิมทุกครั้งที่รัน
  let seed = 20261226;
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
  const people = [1, 5, 1, 5, 3].map((rating, i) => OLD(i, { rating, code: `K22${i + 2}` }));
  const wins = new Map(people.map((p) => [p.code, 0]));
  const N = 30000;
  for (let i = 0; i < N; i++) {
    const winner = drawNext(people, (n) => cryptoRandomInt(n, next)).find((r) => r.drawNo);
    wins.set(winner.code, wins.get(winner.code) + 1);
  }
  const expected = N / people.length;
  const chi2 = [...wins.values()].reduce((sum, n) => sum + (n - expected) ** 2 / expected, 0);
  assert.ok(chi2 < 18.5, `chi2 = ${chi2} (df 4, p < .001)`);
});

test("สุ่ม: ใช้ rejection sampling (ค่าท้ายช่วงที่ทำให้เอียงถูกทิ้ง) และค่าเริ่มต้นเป็น crypto", () => {
  const values = [2 ** 32 - 1, 4]; // 2^32 หาร 3 เหลือเศษ 1 ค่าสุดท้ายต้องถูกทิ้ง
  assert.equal(cryptoRandomInt(3, () => values.shift()), 1);
  assert.equal(values.length, 0);
  for (const file of ["worker/review-screen.js", "worker/review-box.js", "worker/reviews.js"]) assert.doesNotMatch(read(file), /Math\.random/, file);
  assert.match(read("worker/review-screen.js"), /randomInt = cryptoRandomInt/);
  assert.doesNotMatch(read("worker/review-screen.js"), /\.rating/);
});

test("สุ่มจนหมด: ไม่มีใครได้ซ้ำ เลขเรียง 1..n แล้วครั้งถัดไป 409 ข้อความไทย ไม่เปลี่ยนอะไร", async () => {
  const s = setup();
  assert.equal((await s.draw(0)).status, 409, "ยังไม่มีรีวิว");
  for (let i = 0; i < 12; i++) await s.submit(i, { rating: (i % 5) + 1 });
  for (let i = 0; i < 12; i++) {
    const { json } = await s.draw(i);
    assert.equal(json.drawn, true);
    assert.equal(json.remaining, 11 - i);
    assert.deepEqual(json.winners.map((w) => w.no), Array.from({ length: i + 1 }, (_, k) => k + 1));
    assert.equal(new Set(json.winners.map((w) => w.code)).size, i + 1);
  }
  const before = await s.stored();
  const over = await s.draw(12);
  assert.equal(over.status, 409);
  assert.match(over.json.error, /[ก-๙]/);
  assert.deepEqual(await s.stored(), before);
  // after เก่ากว่าความจริงหลังสุ่มครบ ได้สถานะปัจจุบัน ไม่ใช่ 409
  assert.deepEqual([(await s.draw(11)).status, (await s.draw(11)).json.drawn], [200, false]);
});

test("สุ่มพร้อมกันด้วย after เดียวกัน (กดซ้ำ ลองใหม่ สองจอ): ได้ผู้โชคดีคนเดียว", async () => {
  const s = setup();
  for (let i = 0; i < 10; i++) await s.submit(i);
  const all = await Promise.all(Array.from({ length: 6 }, () => s.draw(0)));
  assert.equal(all.filter((r) => r.json.drawn).length, 1);
  for (const r of all) {
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.winners, all[0].json.winners);
  }
  assert.equal((await s.screen()).json.winners.length, 1);
  assert.equal((await s.draw(5)).json.drawn, false, "after มากกว่าความจริงก็ไม่สุ่ม");
});

test("สุ่ม: body ผิด → 400 ไม่สุ่ม", async () => {
  const s = setup();
  await s.submit(1);
  for (const body of [{}, { after: -1 }, { after: 0.5 }, { after: "0" }, { after: null }, [0]]) {
    const r = await s.call("POST", "/api/screen/draw", { body });
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.match(r.json.error, /[ก-๙]/);
  }
  assert.equal((await s.call("POST", "/api/screen/draw", { rawBody: "after=0" })).status, 400);
  assert.equal((await s.call("POST", "/api/screen/draw")).status, 400);
  assert.equal((await s.screen()).json.winners.length, 0);
});

test("ผลสุ่มอยู่รอดเมื่อกล่องเริ่มใหม่บนที่เก็บเดิม", async () => {
  const s = setup();
  for (let i = 0; i < 4; i++) await s.submit(i, { name: `คน${i}` });
  await s.draw(0);
  const { drawn, ...state } = (await s.draw(1)).json;
  const next = setup({ store: s.store });
  assert.deepEqual((await next.screen()).json, state);
  assert.equal((await next.draw(1)).json.drawn, false);
  assert.equal((await next.draw(2)).json.winners.length, 3);
});

test("ล้างผลสุ่ม: ลบเฉพาะผลสุ่ม รีวิวและรหัสอยู่ครบ · ล้างรีวิวทั้งหมด: ผู้โชคดีหายด้วย", async () => {
  const s = setup();
  for (let i = 0; i < 3; i++) await s.submit(i, { name: `คน${i}`, liked: "ดี" });
  const before = await s.stored();
  await s.draw(0);
  await s.draw(1);
  const r = await s.reset();
  assert.equal(r.status, 200);
  assert.deepEqual([r.json.count, r.json.remaining, r.json.winners], [3, 3, []]);
  assert.deepEqual(await s.stored(), before);
  assert.deepEqual((await s.draw(0)).json.winners.map((w) => w.no), [1]);
  await s.clear();
  assert.deepEqual((await s.screen()).json, { count: 0, remaining: 0, people: [], winners: [] });
  assert.equal((await s.submit(0)).json.updated, false);
  assert.equal((await s.screen()).json.remaining, 1);
});

test("ห้องของ Worker กลางไม่มีเส้นทางของจอรายชื่อ (404) แต่ส่งรีวิวได้ตามเดิม", async () => {
  const room = createRoom({ store: memoryStore(), hostKey: HOST_KEY });
  const call = (method, path, body) => room.fetch(new Request(`http://room.test${path}`, {
    method, headers: { authorization: `Bearer ${HOST_KEY}` }, ...(body ? { body: JSON.stringify(body) } : {}),
  }));
  for (const [method, path] of [...SCREEN_ROUTES, ["POST", "/api/review/me"]]) {
    const res = await call(method, path, method === "POST" ? { after: 0, token: token(1) } : undefined);
    assert.equal(res.status, 404, path);
    await res.arrayBuffer();
  }
  const sent = await (await call("POST", "/api/review", { token: token(1), rating: 5 })).json();
  assert.equal(sent.ok, true);
  assert.match(sent.code, CODE);
});

// ---- กุญแจผู้จัดของหน้าจอ ----

test("หน้าจอใช้กุญแจเดียวกับ /reviews (localStorage เดียวกัน) แต่เรียกเฉพาะ api/screen", async () => {
  const env = await reviewEnv({ root, hostKey: HOST_KEY });
  const paths = [];
  const fetch = async (path, init) => {
    const req = new Request(new URL(path, "https://review.menn.me/screen"), init);
    paths.push(new URL(req.url).pathname);
    return handleReviewSite(req, env);
  };
  const data = new Map();
  const store = keyStore({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) });
  const page = (hash = "") => ({ location: { pathname: "/screen", search: "", hash }, history: { replaceState() {} }, store, fetch, api: SCREEN_API });
  assert.equal((await signIn("wrong", { fetch, store, api: SCREEN_API })).reason, "wrong");
  assert.equal((await signIn(HOST_KEY, { fetch, store, api: SCREEN_API })).data.count, 0);
  assert.equal(data.get(KEY_STORAGE), HOST_KEY);
  assert.deepEqual((await restoreSession(page())).data, { count: 0, remaining: 0, people: [], winners: [] });
  assert.equal((await restoreSession(page(`#key=${HOST_KEY}`))).view, "results");
  store.set("old");
  assert.deepEqual(await restoreSession(page()), { view: "signin", message: AUTH_TEXT.expired });
  assert.equal(data.has(KEY_STORAGE), false);
  assert.deepEqual([...new Set(paths)], ["/api/screen"]);
});

test("เว็บที่ไม่มีเส้นทางของจอ (Worker กลาง): ข้อความบอกชัดว่าใช้ได้ที่ review.menn.me", async () => {
  const room = createRoom({ store: memoryStore(), hostKey: HOST_KEY });
  const fetch = (path, init) => room.fetch(new Request(new URL(path, "http://room.test/"), init));
  for (const args of [["GET", {}], ["DELETE", { path: "api/screen/draws" }]]) {
    const r = await callReviews(fetch, HOST_KEY, args[0], { api: SCREEN_API, ...args[1] });
    assert.equal(r.reason, "missing");
    assert.match(r.message, /review\.menn\.me/);
  }
});

// ---- ตรรกะของหน้าจอ ----

const P = (n) => ({ code: `K2${22 + n}`, name: `คน${n}` });
const W = (no, n = no) => ({ no, ...P(n) });
const data = (people, winners = []) => ({ count: people.length, remaining: people.length - winners.length, people, winners });

test("สถานะจอ: โหลดครั้งแรกไม่มีคนใหม่และไม่เฉลยซ้ำ ผู้โชคดีเดิมเห็นทันที", () => {
  const s = applyState(null, data([P(1), P(2)], [W(1)]));
  assert.deepEqual(s.fresh, []);
  assert.deepEqual(visibleWinners(s), [W(1)]);
  assert.equal(nextReveal(s).winner, null);
  const more = applyState(s, data([P(1), P(2), P(3)], [W(1)]));
  assert.deepEqual(more.fresh, [P(3).code]);
  assert.deepEqual(applyState(more, data([P(1), P(2), P(3)], [W(1)])).fresh, []);
});

test("สถานะจอ: ผู้โชคดีใหม่ (จากจอไหนก็ตาม) ยังไม่เห็นจนกว่าจะเฉลย แล้วเห็นหลัง unveil", () => {
  const people = [P(1), P(2), P(3)];
  let s = applyState(null, data(people));
  s = applyState(s, data(people, [W(1, 2)]));
  assert.deepEqual(visibleWinners(s), []);
  const r = nextReveal(s);
  assert.deepEqual(r.winner, W(1, 2));
  // โพลซ้ำระหว่างเฉลย: ยังซ่อนอยู่ ไม่กลายเป็นผลเก่า
  s = applyState(r.state, data(people, [W(1, 2)]));
  assert.deepEqual(visibleWinners(s), []);
  s = unveil(s, r.winner);
  assert.deepEqual(visibleWinners(s), [W(1, 2)]);
  assert.equal(nextReveal(s).winner, null);
  // ขาดการเชื่อมต่อนาน กลับมามีผลใหม่สองคน: เฉลยเฉพาะคนล่าสุด คนก่อนหน้าขึ้นรายการเลย
  const late = nextReveal(applyState(s, data(people, [W(1, 2), W(2, 1), W(3, 3)])));
  assert.deepEqual(late.winner, W(3, 3));
  assert.deepEqual(visibleWinners(late.state), [W(1, 2), W(2, 1)]);
});

test("สถานะจอ: ล้างผลสุ่มหรือล้างรีวิวจากที่อื่น รายการลดลงโดยไม่เฉลย สุ่มใหม่แล้วเฉลยใหม่", () => {
  const people = [P(1), P(2)];
  let s = applyState(null, data(people, [W(1), W(2)]));
  s = applyState(s, data(people));
  assert.deepEqual(visibleWinners(s), []);
  assert.equal(nextReveal(s).winner, null);
  // ล้างแล้วสุ่มใหม่ก่อนโพลถัดไป: เลข 1 เดิมแต่คนละคน = ผลใหม่
  s = applyState(applyState(null, data(people, [W(1, 1)])), data(people, [W(1, 2)]));
  assert.deepEqual(nextReveal(s).winner, W(1, 2));
  s = applyState(s, data([]));
  assert.deepEqual([s.people, visibleWinners(s), nextReveal(s).winner], [[], [], null]);
});

test("สลับชื่อก่อนเฉลย: ประมาณ 3 วินาที ช้าลงเรื่อย ๆ ไม่มีชื่อหรือรหัสผู้โชคดีโผล่ก่อน", () => {
  const people = Array.from({ length: 30 }, (_, i) => P(i));
  for (let seed = 0; seed < 20; seed++) {
    const frames = shuffleFrames(people, people[7], { random: () => ((seed += 0.37) * 7.13) % 1 });
    const total = frames.reduce((sum, f) => sum + f.ms, 0);
    assert.ok(total > 2500 && total < 3500, String(total));
    assert.ok(frames.at(-1).ms > frames[0].ms);
    assert.ok(frames.every((f) => f.person.code !== people[7].code));
    for (let i = 1; i < frames.length; i++) assert.notEqual(frames[i].person.code, frames[i - 1].person.code);
  }
  // เหลือคนเดียว: ไม่มีชื่ออื่นให้สลับ
  assert.ok(shuffleFrames([P(1)], P(1)).every((f) => f.person === null));
  assert.ok(shuffleFrames([P(1), P(2)], P(1)).every((f) => f.person.code === P(2).code));
});

test("ขนาดรายชื่อ: เลือกขนาดใหญ่สุดที่พอดี เล็กสุดแล้วยังล้นจึงซ่อนคนเก่า", () => {
  const sizes = [40, 30, 20, 10];
  // จำลอง: พื้นที่ 1000 หน่วย หนึ่งคนใช้ size หน่วย ป้าย "+ อีก" ใช้ size หน่วย
  const run = (total) => fitWall({ total, sizes, fits: (size, shown) => size * (shown + (shown < total ? 1 : 0)) <= 1000 });
  assert.deepEqual(run(0), { size: 40, shown: 0 });
  assert.deepEqual(run(25), { size: 40, shown: 25 });
  assert.deepEqual(run(26), { size: 30, shown: 26 });
  assert.deepEqual(run(100), { size: 10, shown: 100 });
  assert.deepEqual(run(101), { size: 10, shown: 99 });
  assert.deepEqual(run(500), { size: 10, shown: 99 });
  assert.deepEqual(fitWall({ total: 5, sizes, fits: () => false }), { size: 10, shown: 1 });
});

test("โพล: ไม่ส่งซ้อน ทำต่อหลังผิดพลาด หยุดแล้วทิ้งคำตอบที่ค้าง", async () => {
  const timers = [];
  const flush = () => new Promise((r) => setImmediate(r));
  const fire = async () => {
    const t = timers.splice(0).filter((x) => !x.off).at(-1);
    t?.fn();
    await flush();
  };
  const waiting = [];
  const results = [];
  const poller = createPoller({
    load: () => new Promise((resolve, reject) => waiting.push({ resolve, reject })),
    onResult: (r) => results.push(r),
    setTimer: (fn, ms) => {
      const t = { fn, ms, off: false };
      timers.push(t);
      return t;
    },
    clearTimer: (t) => t && (t.off = true),
  });
  poller.start();
  assert.equal(timers.at(-1).ms, 2000);
  await fire();
  assert.equal(waiting.length, 1);
  poller.now();
  await flush();
  assert.equal(waiting.length, 1, "ยังไม่ตอบ ไม่ส่งซ้อน");
  waiting[0].resolve("a");
  await flush();
  assert.deepEqual(results, ["a"]);
  await fire();
  waiting[1].reject(new Error("x"));
  await flush();
  assert.equal(timers.filter((t) => !t.off).length, 1, "ผิดพลาดแล้วยังตั้งรอบถัดไป");
  await fire();
  // หยุดระหว่างรอ (เช่นกำลังสุ่ม) แล้วเริ่มใหม่: คำตอบเก่าไม่ทับสถานะใหม่ และยังไม่ส่งซ้อน
  poller.stop();
  poller.start();
  await fire();
  assert.equal(waiting.length, 3);
  waiting[2].resolve("stale");
  await flush();
  assert.deepEqual(results, ["a"]);
  await fire();
  waiting[3].resolve("b");
  await flush();
  assert.deepEqual(results, ["a", "b"]);
  poller.stop();
  await fire();
  assert.equal(waiting.length, 4);
});

test("กันกดรัว: หลังชื่อขึ้นปิดไม่ได้ 1 วินาที หลังปิดสุ่มไม่ได้ 1.2 วินาที และการกดรัวไม่ผ่านจนกว่าจะเว้นจังหวะ", () => {
  let now = 0;
  const lock = createPressLock({ now: () => now });
  assert.deepEqual([SHOWN_LOCK_MS, CLOSE_LOCK_MS], [1000, 1200]);
  assert.equal(lock.press(), true, "ยังไม่ล็อก กดได้");
  lock.hold(SHOWN_LOCK_MS);
  assert.equal(lock.left(), 1000);
  now = 150;
  assert.equal(lock.press(), false);
  assert.equal(lock.left(), 850, "กดครั้งเดียวต้นช่วงไม่ยืดเวลา");
  now = 999;
  assert.equal(lock.left(), 1);
  now = 1000;
  assert.equal(lock.press(), true);
  lock.hold(CLOSE_LOCK_MS);
  // กดทุก 150 ms ต่อเนื่อง 10 วินาที: ไม่ผ่านเลยสักครั้ง แม้เลย 1.2 วินาทีแล้ว
  for (let i = 0; i < 66; i++) {
    now += 150;
    assert.equal(lock.press(), false, `ครั้งที่ ${i + 1}`);
  }
  now += QUIET_MS - 1;
  assert.equal(lock.left(), 1);
  now += 1;
  assert.equal(lock.press(), true, "เว้นจังหวะแล้วกดได้");
  // hold ที่สั้นกว่าไม่ย่นเวลาที่ล็อกอยู่
  lock.hold(1200);
  lock.hold(10);
  assert.equal(lock.left(), 1200);
});

test("กันจอพัก: ขอเมื่อจอเปิด ขอซ้ำเมื่อถูกปล่อย ปล่อยเมื่อออก และไม่พังเมื่อเบราว์เซอร์ไม่ยอม", async () => {
  const flush = () => new Promise((r) => setImmediate(r));
  const made = [];
  const sentinel = () => {
    const s = { released: false, listeners: [], addEventListener: (_, fn) => s.listeners.push(fn), release: async () => {
      s.released = true;
      s.listeners.forEach((fn) => fn());
    } };
    made.push(s);
    return s;
  };
  const wake = createWakeLock(async () => sentinel());
  wake.refresh();
  await flush();
  assert.equal(made.length, 0, "ยังไม่เข้าจอ ไม่ขอ");
  wake.on();
  wake.refresh();
  await flush();
  assert.equal(made.length, 1, "ไม่ขอซ้อน");
  await made[0].release(); // เบราว์เซอร์ปล่อยเองเมื่อสลับแท็บ
  wake.refresh();
  await flush();
  assert.equal(made.length, 2);
  wake.off();
  await flush();
  assert.equal(made[1].released, true);
  wake.refresh();
  await flush();
  assert.equal(made.length, 2);
  // ออกจากระบบก่อนคำขอเสร็จ: ปล่อยทันทีที่ได้
  let give;
  const slow = createWakeLock(() => new Promise((resolve) => (give = resolve)));
  slow.on();
  slow.off();
  const late = sentinel();
  give(late);
  await flush();
  assert.equal(late.released, true);
  for (const request of [() => { throw new TypeError("ไม่มี wakeLock"); }, async () => { throw new Error("NotAllowedError"); }]) {
    const bad = createWakeLock(request);
    bad.on();
    await flush();
    bad.off();
  }
});

test("ที่เก็บกุญแจ: การอ่าน localStorage เองโยน error (ถูกบล็อก) ก็ยังเข้าได้ แค่ไม่จำ", async () => {
  const blocked = { get localStorage() { throw new Error("SecurityError"); } };
  const store = browserKeyStore(blocked);
  store.set("x");
  assert.equal(store.get(), null);
  store.clear();
  const ok = await signIn(HOST_KEY, { fetch: async () => Response.json({ people: [], winners: [] }), store, api: SCREEN_API });
  assert.equal(ok.ok, true);
  const map = new Map();
  const works = browserKeyStore({ localStorage: { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) } });
  works.set("กุญแจ");
  assert.equal(map.get(KEY_STORAGE), "กุญแจ");
  for (const js of ["src/review-screen.js", "src/reviews-host.js"]) {
    assert.match(read(js), /browserKeyStore\(\)/, js);
    assert.doesNotMatch(read(js), /localStorage\)/, js);
  }
});

/** ตัวถามรหัสพร้อมนาฬิกาและคำตอบที่คุมเอง */
function codeAsker() {
  const t = { timer: null, asked: [], answers: [], shown: true, awake: true, code: false };
  t.asker = createCodeAsker({
    ask: () => new Promise((resolve, reject) => t.asked.push({ resolve, reject })),
    onAnswer: (a) => t.answers.push(a),
    shown: () => t.shown, awake: () => t.awake, hasCode: () => t.code,
    setTimer: (fn, ms) => (t.timer = { fn, ms }),
    clearTimer: () => (t.timer = null),
  });
  t.flush = () => new Promise((r) => setImmediate(r));
  t.fire = () => {
    const { fn } = t.timer;
    t.timer = null;
    fn();
    return t.flush();
  };
  return t;
}

test("ถามรหัส: พลาดแล้วลองใหม่ทุก 10 วินาทีและเมื่อเน็ตกลับมา ไม่ส่งซ้อน ได้คำตอบแล้วหยุด", async () => {
  const t = codeAsker();
  t.asker.start();
  t.asker.now();
  assert.equal(t.asked.length, 1, "ไม่ส่งซ้อน");
  t.asked[0].reject(new Error("offline"));
  await t.flush();
  assert.equal(CODE_RETRY_MS, 10000);
  assert.equal(t.timer.ms, 10000);
  await t.fire();
  assert.equal(t.asked.length, 2);
  t.asked[1].resolve(null); // เซิร์ฟเวอร์ผิดพลาดชั่วคราว
  await t.flush();
  t.awake = false; // แท็บถูกซ่อน: ไม่ถาม
  await t.fire();
  assert.equal(t.asked.length, 2);
  t.awake = true;
  t.asker.now();
  t.asked[2].resolve({ found: true, code: "K274" });
  await t.flush();
  assert.deepEqual(t.answers, [{ found: true, code: "K274" }]);
  assert.equal(t.timer, null);
  t.asker.now();
  assert.equal(t.asked.length, 3, "รู้แล้วไม่ถามอีก");
});

test("ถามรหัส: มีรหัสที่จำไว้แล้วแต่ถามพลาด ไม่ตั้งรอบ แต่ถามอีกเมื่อเน็ตกลับมา", async () => {
  const t = codeAsker();
  t.code = true;
  t.asker.start();
  t.asked[0].resolve(null);
  await t.flush();
  assert.equal(t.timer, null);
  t.asker.now();
  assert.equal(t.asked.length, 2);
});

test("ถามรหัส: คำตอบที่มาช้าระหว่างแก้ไขถูกทิ้ง ส่งแก้ไขแล้วเริ่มถามใหม่ได้โดยไม่ซ้อน", async () => {
  const t = codeAsker();
  t.asker.start();
  t.asker.stop(); // กดแก้ไขรีวิว
  t.shown = false;
  t.asker.now();
  t.asked[0].resolve({ found: false });
  await t.flush();
  assert.deepEqual(t.answers, []);
  assert.equal(t.timer, null);
  t.shown = true;
  t.asker.start();
  t.asker.stop();
  t.asker.start(); // คำขอเดิมยังไม่จบ
  assert.equal(t.asked.length, 2);
  t.asked[1].resolve({ found: true, code: "A222" }); // ของรอบเก่า
  await t.flush();
  assert.deepEqual(t.answers, []);
  await t.fire();
  assert.equal(t.asked.length, 3);
  // แบบฟอร์มเปิดอยู่ (กันอีกชั้นแม้ไม่ได้สั่ง stop)
  t.shown = false;
  t.asked[2].resolve({ found: false });
  await t.flush();
  assert.deepEqual(t.answers, []);
});

// ---- หน้าเว็บ ----

test("QR ของจอชี้ไปที่ https://review.menn.me/review เสมอ (ไม่ใช้ที่อยู่ของหน้า) และหน้าแสดงที่อยู่ที่อ่านได้", () => {
  assert.equal(REVIEW_URL, "https://review.menn.me/review");
  const js = read("src/review-screen.js");
  assert.match(js, /qrMatrix\(REVIEW_URL\)/);
  assert.doesNotMatch(js, /location\.(origin|host|href)/);
  assert.equal(qrMatrix(REVIEW_URL).length, 29);
  assert.match(read("screen.html"), /review\.menn\.me\/review/);
});

test("หน้า /screen: แบบเดียวกับ /reviews ไม่โหลดจากเน็ต วาดด้วย textContent เรียกเฉพาะ api/screen", () => {
  const html = read("screen.html");
  assert.match(html, /<body class="review-page reviews-page screen-page">/);
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(html, /<meta name="referrer" content="no-referrer">/);
  assert.match(html, /<meta name="theme-color" content="#E3F0DA">/);
  assert.match(html, /<link rel="stylesheet" href="src\/review\.css">/);
  assert.doesNotMatch(html, /(href|src)=["'](https?:)?\/\/|YWC|วิทยากร/i);
  assert.match(html, /<label class="rvs-label" for="signin-key">กุญแจผู้จัด<\/label>/);
  assert.match(html, /<p class="rv-error" id="signin-error" role="alert"><\/p>/);
  assert.match(html, /ออกจากระบบ/);
  const js = read("src/review-screen.js") + read("src/review-screen-logic.js");
  assert.doesNotMatch(js, /innerHTML|insertAdjacentHTML|outerHTML|document\.write|console\.|sessionStorage|api\/reviews/);
  assert.match(js, /prefers-reduced-motion: reduce/);
});

test("แบบรีวิว: บอกก่อนส่งว่าชื่อเล่นขึ้นจอ ผูกกับช่องชื่อ ส่ง showName และหน้าขอบคุณมีที่แสดงรหัสในตั๋ว", () => {
  const html = read("review.html");
  const input = html.match(/<input id="review-name"[^>]*>/)[0];
  assert.match(input, /aria-describedby="review-name-hint review-name-error"/);
  const hint = html.match(/id="review-name-hint">(.*?)<\/p>/)[1].replace(/<[^>]+>/g, "");
  assert.equal(hint, "ชื่อเล่นจะขึ้นจอในงาน · เว้นว่างไว้ จอจะแสดงเป็นรหัสแทน");
  assert.ok(html.indexOf("review-name-hint\">") < html.indexOf('id="review-button"'));
  const ticket = html.match(/<div class="rv-ticket">[\s\S]*?<\/div>/)[0];
  assert.match(ticket, /รหัสของคุณบนจอ/);
  assert.match(ticket, /id="thanks-code"/);
  const js = read("src/review.js");
  assert.match(js, /showName: true/);
  assert.match(js, /fetch\("api\/review\/me"/);
});

test("หน้าผลรีวิว: มีปุ่มล้างผลสุ่ม (ถามยืนยัน บอกว่ารีวิวยังอยู่) และลิงก์เปิดจอรายชื่อ", () => {
  const html = read("reviews.html");
  assert.match(html, /<button type="button"[^>]*id="reviews-reset-draws">ล้างผลสุ่ม<\/button>/);
  assert.match(html, /<a [^>]*href="screen"[^>]*>เปิดจอรายชื่อ<\/a>/);
  const js = read("src/reviews-host.js");
  assert.match(js, /confirm\("ล้างผลสุ่ม[^"]*รีวิว[^"]*อยู่/);
  assert.match(js, /"api\/screen\/draws"/);
});

test("Worker ของคู่ไม่มีหน้าจอรายชื่อและสคริปต์ของมัน", () => {
  assert.deepEqual(pairSiteFiles(["screen.html", "src/review-code.js", "src/review-screen.js", "src/review-screen-logic.js", "worker/review-screen.js"]), []);
});
