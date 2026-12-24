// ทดสอบแบบรีวิว: API ในห้อง (ที่เก็บในหน่วยความจำ) ไฟล์ CSV และหน้า /review /reviews
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRoom, memoryStore, RETENTION_MS } from "../worker/room.js";
import { MAX_REVIEWS, cleanText, submitReview } from "../worker/reviews.js";
import { CSV_BOM, csvCell, reviewsCsv } from "../src/reviews-csv.js";
import { pairSiteFiles } from "../tools/pair-deploy.mjs";
import { startServer } from "../tools/serve.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (rel) => readFileSync(join(root, rel), "utf8");
const HOST_KEY = "review-host-key-1234";
const TOKEN_A = "token-aaaaaaaaaaaaaaaa";
const TOKEN_B = "token-bbbbbbbbbbbbbbbb";

function setup() {
  let clock = Date.UTC(2026, 11, 22, 6, 0, 0);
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
  const host = (key = HOST_KEY) => (key === null ? {} : { authorization: `Bearer ${key}` });
  const review = (body) => call("POST", "/api/review", { body });
  const list = (key) => call("GET", "/api/reviews", { headers: host(key) });
  const clear = (key) => call("DELETE", "/api/reviews", { headers: host(key) });
  return { room, call, review, list, clear, host, tick: (ms) => (clock += ms), now: () => clock };
}

test("รีวิว: ส่งคะแนนอย่างเดียวได้ ช่องอื่นว่าง วิทยากรเห็นจำนวน ค่าเฉลี่ย และรายการ", async () => {
  const { review, list, now } = setup();
  const r = await review({ token: TOKEN_A, rating: 4 });
  assert.equal(r.status, 200);
  assert.match(r.json.code, /^[A-HJ-NP-Z][2-9]{3}$/);
  assert.deepEqual(r.json, { ok: true, updated: false, code: r.json.code });
  const l = await list();
  assert.equal(l.status, 200);
  assert.deepEqual(l.json, { count: 1, average: 4, reviews: [{ name: "", rating: 4, liked: "", improve: "", at: now() }] });
});

test("รีวิว: ทำความสะอาดข้อความ ชื่อเล่นใช้กติกาเดียวกับหน้าเข้าร่วม ค่าเฉลี่ยปัดสองตำแหน่ง", async () => {
  const { review, list, tick } = setup();
  await review({ token: TOKEN_A, rating: 5, liked: "  สนุก\r\nเข้าใจง่าย​  ", improve: "\n\n\n\nช้าลงหน่อย\t", name: "  มะลิ " });
  tick(1000);
  await review({ token: TOKEN_B, rating: 4, name: "   " });
  tick(1000);
  await review({ token: "token-cccccccccccccccc", rating: 4, name: null, liked: null });
  const { json } = await list();
  assert.equal(json.count, 3);
  assert.equal(json.average, 4.33);
  assert.deepEqual(json.reviews.map((r) => [r.name, r.liked, r.improve]), [
    ["มะลิ", "สนุก\nเข้าใจง่าย", "ช้าลงหน่อย"],
    ["", "", ""],
    ["", "", ""],
  ]);
  assert.equal(cleanText("a\n\n\n\nb"), "a\n\nb");
});

test("รีวิว: ข้อมูลผิด → 400 ข้อความไทย ไม่ถูกเก็บ", async () => {
  const { review, call, list } = setup();
  const bad = [
    {},
    { token: TOKEN_A },
    { token: TOKEN_A, rating: 0 },
    { token: TOKEN_A, rating: 6 },
    { token: TOKEN_A, rating: 3.5 },
    { token: TOKEN_A, rating: "5" },
    { token: TOKEN_A, rating: 5, liked: "ก".repeat(501) },
    { token: TOKEN_A, rating: 5, improve: "ข".repeat(501) },
    { token: TOKEN_A, rating: 5, liked: 42 },
    { token: TOKEN_A, rating: 5, improve: ["x"] },
    { token: TOKEN_A, rating: 5, name: "ก".repeat(21) },
    { token: TOKEN_A, rating: 5, name: "1234567890123" },
    { token: TOKEN_A, rating: 5, name: 7 },
    { token: "สั้น", rating: 5 },
    { token: 12345678901234567890, rating: 5 },
  ];
  for (const body of bad) {
    const r = await review(body);
    assert.equal(r.status, 400, JSON.stringify(body).slice(0, 80));
    assert.match(r.json.error, /[ก-๙]/, "ข้อความต้องเป็นภาษาไทย");
  }
  const notJson = await call("POST", "/api/review", { rawBody: "rating=5", headers: { "content-type": "text/plain" } });
  assert.equal(notJson.status, 400);
  assert.equal((await call("POST", "/api/review", { body: [TOKEN_A, 5] })).status, 400);
  assert.equal((await list()).json.count, 0);
});

test("รีวิว: ข้อความ 500 ตัวอักษรพอดี (นับสระวรรณยุกต์ซ้อนเป็นตัวเดียว) รับได้", async () => {
  const { review, list } = setup();
  assert.equal((await review({ token: TOKEN_A, rating: 5, liked: "ก".repeat(500), improve: "กี่".repeat(300) })).status, 200);
  assert.equal((await list()).json.reviews[0].liked.length, 500);
});

test("รีวิว: body ใหญ่เกินไป → 413 ไม่ถูกเก็บ", async () => {
  const { review, list } = setup();
  const r = await review({ token: TOKEN_A, rating: 5, pad: "x".repeat(20000) });
  assert.equal(r.status, 413);
  assert.match(r.json.error, /[ก-๙]/);
  assert.equal((await list()).json.count, 0);
});

test("หนึ่งเครื่องหนึ่งรีวิว: โทเคนเดิมส่งซ้ำ = เขียนทับ จำนวนไม่เพิ่ม", async () => {
  const { review, list, tick } = setup();
  const { json: { code } } = await review({ token: TOKEN_A, rating: 2, liked: "เดิม" });
  await review({ token: TOKEN_B, rating: 5 });
  tick(60_000);
  const again = await review({ token: TOKEN_A, rating: 4, improve: "ใหม่" });
  assert.deepEqual(again.json, { ok: true, updated: true, code });
  const { json } = await list();
  assert.equal(json.count, 2);
  assert.equal(json.average, 4.5);
  const mine = json.reviews.find((r) => r.rating === 4);
  assert.deepEqual([mine.liked, mine.improve], ["", "ใหม่"]);
  // เรียงตามเวลาส่งล่าสุด: รีวิวที่แก้แล้วอยู่ท้าย
  assert.deepEqual(json.reviews.map((r) => r.rating), [5, 4]);
  // ส่งค่าผิดจากเครื่องเดิมไม่ลบรีวิวเดิม
  assert.equal((await review({ token: TOKEN_A, rating: 9 })).status, 400);
  assert.equal((await list()).json.count, 2);
});

test(`เพดาน ${MAX_REVIEWS} รีวิว: เครื่องใหม่ได้ 409 แต่เครื่องที่ส่งแล้วยังแก้ไขได้`, async () => {
  const { review, list } = setup();
  for (let i = 1; i <= MAX_REVIEWS; i++) {
    const r = await review({ token: `token-${String(i).padStart(16, "0")}`, rating: (i % 5) + 1 });
    assert.equal(r.status, 200);
  }
  const over = await review({ token: "token-overflow-xxxxxxxxxx", rating: 5 });
  assert.equal(over.status, 409);
  assert.match(over.json.error, /[ก-๙]/);
  assert.match(over.json.error, new RegExp(String(MAX_REVIEWS)));
  const edit = await review({ token: `token-${String(1).padStart(16, "0")}`, rating: 1 });
  assert.equal(edit.status, 200);
  assert.equal((await list()).json.count, MAX_REVIEWS);
});

test("เพดานขนาดรวมของรีวิว: เกินแล้วได้ 409 รายการเดิมไม่เปลี่ยน", () => {
  const first = submitReview([], { token: TOKEN_A, rating: 5, liked: "ก".repeat(100) }, 1, { maxBytes: 600 });
  assert.equal(first.status, 200);
  const second = submitReview(first.reviews, { token: TOKEN_B, rating: 5, liked: "ข".repeat(100) }, 2, { maxBytes: 600 });
  assert.equal(second.status, 409);
  assert.match(second.body.error, /[ก-๙]/);
  assert.equal(second.reviews, first.reviews);
});

test("อ่าน/ล้างรีวิว: ไม่มีกุญแจหรือกุญแจผิด → 401 ไม่มีเนื้อหารีวิวในคำตอบ และไม่ลบ", async () => {
  const { review, list, clear, call } = setup();
  await review({ token: TOKEN_A, rating: 5, liked: "ความลับ", name: "มะลิ" });
  for (const key of [null, "", "wrong", `${HOST_KEY}x`, HOST_KEY.slice(0, -1)]) {
    for (const r of [await list(key), await clear(key)]) {
      assert.equal(r.status, 401, `กุญแจ ${JSON.stringify(key)}`);
      assert.match(r.json.error, /[ก-๙]/);
      assert.ok(!r.text.includes("ความลับ") && !r.text.includes("มะลิ"));
    }
  }
  assert.equal((await call("GET", "/api/reviews", { headers: { authorization: HOST_KEY } })).status, 401);
  assert.equal((await list()).json.count, 1);
  const noKey = createRoom({ store: memoryStore(), hostKey: "" });
  const res = await noKey.fetch(new Request("http://room.test/api/reviews", { headers: { authorization: "Bearer " } }));
  assert.equal(res.status, 401);
});

test("ไม่มีโทเคนเครื่องในคำตอบใดเลย", async () => {
  const { review, list, clear } = setup();
  const sent = await review({ token: TOKEN_A, rating: 3, liked: "ดี" });
  const l = await list();
  for (const r of [sent, l]) {
    assert.ok(!r.text.includes(TOKEN_A) && !r.text.includes("token"), r.text);
  }
  for (const item of l.json.reviews) assert.deepEqual(Object.keys(item).sort(), ["at", "improve", "liked", "name", "rating"]);
  assert.ok(!(await clear()).text.includes(TOKEN_A));
});

test("รีวิวอยู่รอดเมื่อวิทยากรกด เริ่มใหม่ (ล้างห้อง) และเมื่อห้องลบอัตโนมัติครบ 24 ชั่วโมง", async () => {
  const { room, call, review, list, host, tick } = setup();
  await call("POST", "/api/join", { body: { name: "มะลิ", token: TOKEN_A } });
  await review({ token: TOKEN_A, rating: 5, liked: "ชอบ" });
  const cleared = await call("POST", "/api/clear-room", { headers: host() });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.json.count, 0);
  assert.equal((await list()).json.count, 1);

  await call("POST", "/api/join", { body: { name: "กุหลาบ", token: TOKEN_B } });
  await review({ token: TOKEN_B, rating: 3 });
  tick(RETENTION_MS + 1000);
  assert.equal(await room.alarmIfDue(), true, "นาฬิกาปลุกของห้องต้องดัง");
  assert.equal((await call("GET", "/api/state")).json.count, 0, "ห้องต้องว่างแล้ว");
  const { json } = await list();
  assert.equal(json.count, 2);
  assert.deepEqual(json.reviews.map((r) => r.rating), [5, 3]);
});

test("ล้างรีวิว: DELETE ด้วยกุญแจลบทั้งหมด ห้องไม่ถูกแตะ แล้วส่งใหม่ได้", async () => {
  const { call, review, list, clear } = setup();
  await call("POST", "/api/join", { body: { name: "มะลิ", token: TOKEN_A } });
  await review({ token: TOKEN_A, rating: 5 });
  await review({ token: TOKEN_B, rating: 1 });
  const r = await clear();
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { count: 0, average: null, reviews: [] });
  assert.deepEqual((await list()).json, { count: 0, average: null, reviews: [] });
  assert.equal((await call("GET", "/api/state")).json.count, 1, "ล้างรีวิวไม่ลบรายชื่อสด");
  const fresh = (await review({ token: TOKEN_A, rating: 2 })).json;
  assert.deepEqual(fresh, { ok: true, updated: false, code: fresh.code });
});

test("รีวิวพร้อมกันหลายคำขอ: ไม่หาย", async () => {
  const { review, list } = setup();
  await Promise.all(Array.from({ length: 30 }, (_, i) => review({ token: `token-par-${String(i).padStart(12, "0")}`, rating: 5 })));
  assert.equal((await list()).json.count, 30);
});

test("เส้นทางและเมธอดที่ไม่มี: 405 เป็น JSON คำตอบไม่ถูกแคช", async () => {
  const { call, list } = setup();
  assert.equal((await call("GET", "/api/review")).status, 405);
  assert.equal((await call("POST", "/api/reviews", { body: {} })).status, 405);
  assert.match((await list()).headers.get("cache-control"), /no-store/);
});

// ---- CSV ----

test("CSV: BOM ของ UTF-8 หัวตารางไทย ครอบ \" และกันสูตรของโปรแกรมตาราง", () => {
  const csv = reviewsCsv([
    { name: '=HYPERLINK("http://x")', rating: 5, liked: 'พูดว่า "ดีมาก"\nบรรทัดสอง', improve: "+1", at: Date.UTC(2026, 11, 22) },
    { name: "", rating: 1, liked: "-2", improve: "@SUM(A1)", at: Date.UTC(2026, 11, 22) },
  ]);
  assert.ok(csv.startsWith(CSV_BOM));
  const lines = csv.slice(1).split("\r\n");
  assert.equal(lines[0], '"เวลา","ชื่อเล่น","คะแนน","ชอบอะไร","อยากให้ปรับอะไร"');
  assert.match(csv, /"'=HYPERLINK\(""http:\/\/x""\)"/);
  assert.match(csv, /"5","พูดว่า ""ดีมาก""\nบรรทัดสอง","'\+1"/);
  assert.match(csv, /"1","'-2","'@SUM\(A1\)"/);
  assert.ok(csv.endsWith("\r\n"));
  for (const start of ["=", "+", "-", "@", "\t", "\r"]) assert.equal(csvCell(`${start}x`), `"'${start}x"`);
  assert.equal(csvCell("ปกติ"), '"ปกติ"');
  assert.equal(csvCell(null), '""');
});

// ---- หน้าเว็บ ----

test("หน้าแบบรีวิวและหน้าผลรีวิว: ไม่โหลดจากเน็ต ใช้ไอคอนและแบบเดียวกัน วาดข้อความด้วย textContent กุญแจไม่อยู่ใน query", () => {
  for (const page of ["review.html", "reviews.html"]) {
    const html = read(page);
    assert.doesNotMatch(html, /(href|src)=["'](https?:)?\/\//, page);
    assert.match(html.split("</head>")[0], /<link rel="icon" type="image\/svg\+xml" href="\/favicon\.svg">/, page);
  }
  // สองหน้าใช้แบบ VibeVai Meetup ชุดเดียวกัน (src/review.css) ไม่โหลด style.css/live.css ของหน้าเวที
  for (const page of ["review.html", "reviews.html"]) {
    const html = read(page);
    assert.match(html, /<meta name="theme-color" content="#E3F0DA">/, page);
    assert.match(html, /<link rel="stylesheet" href="src\/review\.css">/, page);
    assert.doesNotMatch(html, /href="[^"]*(?:style|live)\.css"/, page);
    assert.match(html, /<body class="review-page[ "]/, page);
  }
  assert.match(read("review.html"), /ผู้จัดเท่านั้นที่อ่านรีวิวได้/);
  for (const page of ["review.html", "reviews.html"]) {
    assert.match(read(page), /<meta name="robots" content="noindex, nofollow">/, page);
    assert.doesNotMatch(read(page), /YWC|วิทยากร/i, page);
  }
  for (const js of ["src/review.js", "src/reviews-host.js", "src/reviews-csv.js", "src/reviews-auth.js", "src/review-screen.js", "src/review-screen-logic.js", "src/review-code.js"]) {
    const code = read(js);
    assert.doesNotMatch(code, /innerHTML|insertAdjacentHTML|outerHTML|document\.write/, js);
    assert.doesNotMatch(code, /fetch\(["'`]https?:/, js);
  }
  // กุญแจผู้จัด: อ่านจาก #key= แล้วลบออกจากแถบที่อยู่ จำใน localStorage ไม่อยู่ใน query ไม่พิมพ์ลง console
  const host = read("src/reviews-host.js") + read("src/reviews-auth.js");
  assert.match(host, /location\.hash|loc\.hash/);
  assert.match(host, /replaceState/);
  assert.match(host, /localStorage/);
  assert.doesNotMatch(host, /\?key=|searchParams|sessionStorage|console\./);
  assert.match(host, /authorization: `Bearer \$\{key\}`/);
  assert.match(host, /confirm\(/);
  const css = read("src/review.css");
  assert.doesNotMatch(css, /#ffc928|var\(--winner\)/i);
  // url() ใน CSS ชี้เฉพาะไฟล์ของแบบใน src/review-assets/ (ไม่โหลดจากเน็ต)
  for (const [, ref] of css.matchAll(/url\(([^)]*)\)/g)) assert.match(ref, /^"review-assets\/[A-Za-z0-9.-]+"$/, ref);
});

test("Worker ของคู่ไม่มีหน้าแบบรีวิวและสคริปต์ของมัน", () => {
  const files = pairSiteFiles(["review.html", "reviews.html", "src/review.js", "src/review.css", "src/reviews-host.js", "src/reviews-csv.js", "src/reviews-auth.js", "src/app.js"]);
  assert.deepEqual(files, ["src/app.js"]);
});

let server;
let base;
before(async () => {
  ({ server, url: base } = await startServer({ root, port: 0, host: "127.0.0.1", hostKey: HOST_KEY, log: false }));
});
after(() => new Promise((done) => server.close(done)));

test("เซิร์ฟเวอร์ในเครื่อง: /review และ /reviews เปิดได้ และ API รีวิวใช้ได้", async () => {
  for (const [path, words] of [["/review", "รีวิวงาน Meetup"], ["/reviews", "ผลรีวิว"], ["/review.html", "รีวิวงาน Meetup"]]) {
    const res = await fetch(`${base}${path}`);
    assert.equal(res.status, 200, path);
    assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8", path);
    assert.match(await res.text(), new RegExp(words), path);
  }
  for (const path of ["/src/review.js", "/src/review.css", "/src/reviews-host.js", "/src/reviews-csv.js", "/src/reviews-auth.js"]) {
    const res = await fetch(`${base}${path}`);
    assert.equal(res.status, 200, path);
    await res.arrayBuffer();
  }
  const sent = await fetch(`${base}/api/review`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: "serve-token-aaaaaaaaaa", rating: 5, liked: "ก".repeat(500), improve: "ข".repeat(500) }),
  });
  assert.equal(sent.status, 200);
  await sent.arrayBuffer();
  assert.equal((await fetch(`${base}/api/reviews`)).status, 401);
  const got = await fetch(`${base}/api/reviews`, { headers: { authorization: `Bearer ${HOST_KEY}` } });
  assert.equal((await got.json()).count, 1);
});
