// ทดสอบ Worker แบบรีวิว (review.menn.me): เสิร์ฟเฉพาะสองหน้าของแบบรีวิวและไฟล์ที่มันโหลด ทุกคำตอบ noindex
// ชื่องานจาก vars API รีวิวแยกจากห้อง และ wrangler.review.jsonc แยกจาก Worker กลาง
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { REVIEW_FILES, REVIEW_PAGES, ROBOTS_TXT, brandHtml, handleReviewSite, isReviewAsset } from "../worker/review-site.js";
import { reviewEnv, startReviewServer } from "../tools/serve-review.mjs";
import { loadAssetsIgnore } from "../tools/assets-ignore.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (rel) => readFileSync(join(root, rel), "utf8");
const HOST_KEY = "review-worker-key-1234";
const VARS = { EVENT_NAME: "VibeVai Meetup", EVENT_TITLE: "รีวิวงาน Meetup 26 ธ.ค. 2569" };

async function setup(vars = VARS) {
  const env = await reviewEnv({ root, hostKey: HOST_KEY, vars });
  const call = (path, init = {}) => handleReviewSite(new Request(`https://review.menn.me${path}`, init), env);
  return { env, call };
}

// JSONC ของ repo: คอมเมนต์อยู่เต็มบรรทัดเท่านั้น
const readJsonc = (rel) => JSON.parse(read(rel).split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n"));

test("Worker แบบรีวิว: / ส่ง 307 ไป /review (เก็บ query) และหน้าแบบรีวิว/ผลรีวิวเปิดได้", async () => {
  const { call } = await setup();
  const home = await call("/?from=qr");
  assert.equal(home.status, 307);
  assert.equal(home.headers.get("location"), "/review?from=qr");
  for (const path of REVIEW_PAGES) {
    const res = await call(path);
    assert.equal(res.status, 200, path);
    assert.match(res.headers.get("content-type"), /text\/html/, path);
    assert.equal(res.headers.get("etag"), null, "เนื้อหาถูกแทนชื่องาน ETag เดิมต้องไม่ส่งต่อ");
    const html = await res.text();
    assert.match(html, /VibeVai Meetup/, path);
    assert.doesNotMatch(html, /YWC|วิทยากร/i, path);
    assert.match(html, /<meta name="robots" content="noindex, nofollow">/, path);
  }
  const review = await (await call("/review")).text();
  assert.match(review, /<title data-event="title">รีวิวงาน Meetup 26 ธ.ค. 2569<\/title>/);
  assert.match(review, /<span class="visually-hidden" lang="en" data-event="name">VibeVai Meetup<\/span>/);
  assert.match(review, /ผู้จัดเท่านั้นที่อ่านรีวิวได้/);
});

test("แบบรีวิว: ใต้ดาวไม่มีข้อความบนจอ คะแนนที่เลือกแจ้งเฉพาะโปรแกรมอ่านหน้าจอ", () => {
  const html = read("review.html");
  const js = read("src/review.js");
  assert.doesNotMatch(html, /rating-hint/, "ไม่มีบรรทัดคำแนะนำใต้ดาว");
  assert.doesNotMatch(html, /แตะให้คะแนน/);
  assert.match(html, /<fieldset class="rv-rating"[^>]* aria-describedby="rating-error">/);
  assert.match(html, /<p class="visually-hidden" id="rating-picked" aria-live="polite"><\/p>/);
  for (let n = 1; n <= 5; n++) {
    assert.match(html, new RegExp(`<label for="rating-${n}" title="ให้ ${n} ดาว"><span class="visually-hidden">ให้ ${n} ดาว</span></label>`), `ดาว ${n}`);
  }
  assert.doesNotMatch(js, /rating-hint/);
  assert.match(js, /\$\("rating-picked"\)\.textContent = .*TEXT\.picked\(n\) : ""/);
});

test("Worker แบบรีวิว: ชื่องานเปลี่ยนได้ด้วย vars (escape HTML) ไม่ตั้ง = ข้อความเริ่มต้นใน HTML", async () => {
  const custom = await setup({ EVENT_NAME: "Demo <Day>", EVENT_TITLE: "รีวิว A & B" });
  const html = await (await custom.call("/review")).text();
  assert.match(html, /<span class="visually-hidden" lang="en" data-event="name">Demo &#60;Day&#62;<\/span>/);
  assert.match(html, /<title data-event="title">รีวิว A &#38; B<\/title>/);
  const host = await (await custom.call("/reviews")).text();
  assert.match(host, /<span class="visually-hidden" lang="en" data-event="name">Demo &#60;Day&#62;<\/span>/);
  const plain = await setup({});
  assert.equal(await (await plain.call("/review")).text(), read("review.html"));
  assert.equal(brandHtml('<b data-event="name">x</b>', { EVENT_NAME: "  " }), '<b data-event="name">x</b>');
});

test("Worker แบบรีวิว: robots.txt ห้ามทั้งเว็บ และทุกคำตอบมี X-Robots-Tag: noindex, nofollow", async () => {
  const { call } = await setup();
  const robots = await call("/robots.txt");
  assert.equal(robots.status, 200);
  assert.equal(await robots.text(), ROBOTS_TXT);
  assert.equal(ROBOTS_TXT, "User-agent: *\nDisallow: /\n");
  const paths = ["/", "/review", "/reviews", "/screen", "/api/screen", "/api/screen/winners", "/robots.txt", "/src/review.js", "/favicon.svg", "/stage", "/api/review", "/api/state", "/nope"];
  for (const path of paths) {
    const res = await call(path);
    assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow", path);
    await res.arrayBuffer();
  }
  const posted = await call("/api/review", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
  assert.equal(posted.headers.get("x-robots-tag"), "noindex, nofollow");
});

test("Worker แบบรีวิว: หน้าอื่นของ repo และ API ของห้องไม่มีที่ review.menn.me (404)", async () => {
  const { call } = await setup();
  const blocked = [
    "/stage", "/stage.html", "/join", "/join.html", "/present", "/present.html", "/runner", "/runner.html",
    "/workshop", "/workshop.html", "/index", "/index.html", "/vibe-design", "/vibe-design.html", "/404.html", "/draw",
    "/review.html", "/reviews.html", "/screen.html", "/review/", "/src/app.js", "/src/stage.js", "/src/join.js", "/src/eligibility.js",
    "/presentation/present.js", "/cases/example.json", "/docs/admin.md", "/README.md", "/wrangler.review.jsonc",
    "/wrangler.jsonc", "/worker/review-site.js", "/src/fonts/OFL.txt", "/src/fonts/../../stage.html", "/.dev.vars",
  ];
  for (const path of blocked) {
    const res = await call(path);
    assert.equal(res.status, 404, path);
    assert.doesNotMatch(await res.text(), /<html/i, `${path} ต้องไม่ได้หน้า HTML ใด ๆ`);
  }
  for (const [method, path] of [["GET", "/api/state"], ["POST", "/api/join"], ["GET", "/api/stage"], ["POST", "/api/clear-room"],
    ["POST", "/api/rounds"], ["GET", "/api/pair-config"], ["POST", "/api/my-entry"]]) {
    const res = await call(path, { method, ...(method === "POST" ? { body: "{}" } : {}) });
    assert.equal(res.status, 404, `${method} ${path}`);
    assert.match((await res.json()).error, /[ก-๙]/);
  }
  const put = await call("/review", { method: "POST", body: "x" });
  assert.equal(put.status, 405);
});

test("Worker แบบรีวิว: ไฟล์ทุกตัวที่สามหน้าโหลด (link/script/import/url()) อยู่ในรายการและเปิดได้ ไม่มีรายการเกิน", async () => {
  const { call } = await setup();
  const needed = new Set();
  const visit = (rel) => {
    const path = `/${rel}`;
    if (needed.has(path)) return;
    needed.add(path);
    const text = read(rel);
    const dir = posix.dirname(path);
    const refs = rel.endsWith(".html")
      ? [...text.matchAll(/\b(?:href|src)="([^"#]+)"/g)].map((m) => m[1])
      : rel.endsWith(".css")
        ? [...text.matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1]).filter((u) => !u.startsWith("data:"))
        : rel.endsWith(".js") ? [...text.matchAll(/^import [^;]*?from "([^"]+)"/gm)].map((m) => m[1]) : [];
    for (const ref of refs) {
      const abs = ref.startsWith("/") ? ref : posix.normalize(posix.join(rel.endsWith(".html") ? "/" : dir, ref));
      if (/\.(css|js)$/.test(abs)) visit(abs.slice(1));
      else needed.add(abs);
    }
  };
  for (const page of ["review.html", "reviews.html", "screen.html"]) visit(page);
  // เรียก API ด้วย fetch("api/...") แบบสัมพัทธ์จากหน้า
  assert.match(read("src/review.js"), /fetch\("api\/review"/);
  assert.match(read("src/reviews-auth.js"), /path: "api\/reviews"/);
  assert.match(read("src/reviews-auth.js"), /path: "api\/screen"/);
  needed.delete("/review.html");
  needed.delete("/reviews.html");
  needed.delete("/screen.html");
  for (const path of needed) {
    assert.ok(isReviewAsset(path), `ต้องอนุญาต ${path}`);
    const res = await call(path);
    assert.equal(res.status, 200, path);
    await res.arrayBuffer();
  }
  for (const path of REVIEW_FILES) assert.ok(needed.has(path), `${path} อยู่ในรายการแต่หน้าไม่ได้โหลด`);
  assert.ok([...needed].some((p) => p.endsWith(".woff2")), "ต้องมีฟอนต์");
});

test("Worker แบบรีวิว: ฟอนต์ของแบบมีไฟล์สิทธิ์อยู่ข้างกัน แต่ไฟล์สิทธิ์ไม่ได้เสิร์ฟเป็นหน้าเว็บ", async () => {
  const { call } = await setup();
  for (const file of ["SeedLoopless-VF-th-latn.2.woff2", "OFL.txt", "TRADEMARKS.md", "Leckerli-One-OFL.txt"]) {
    assert.ok(existsSync(join(root, "src/review-assets", file)), file);
  }
  for (const path of ["/src/review-assets/OFL.txt", "/src/review-assets/TRADEMARKS.md", "/src/review-assets/Leckerli-One-OFL.txt", "/src/review-assets/nope.svg"]) {
    const res = await call(path);
    assert.equal(res.status, 404, path);
    await res.arrayBuffer();
  }
  const font = await call("/src/review-assets/SeedLoopless-VF-th-latn.2.woff2");
  assert.equal(font.status, 200);
  assert.equal((await font.arrayBuffer()).byteLength, 71616);
  const avatar = await call("/src/review-assets/matt.webp");
  assert.equal(avatar.headers.get("content-type"), "image/webp");
  await avatar.arrayBuffer();
});

test("Worker แบบรีวิว: API รีวิวใช้กล่องของตัวเอง ส่ง/อ่าน/ล้างได้ ต้องมีกุญแจผู้จัด", async () => {
  const { call } = await setup();
  const sent = await call("/api/review", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: "meetup-token-aaaaaaaa", rating: 5, liked: "สนุก" }),
  });
  assert.equal(sent.status, 200);
  const { code, ...body } = await sent.json();
  assert.deepEqual(body, { ok: true, updated: false });
  assert.match(code, /^[A-HJ-NP-Z][2-9]{3}$/);
  const denied = await call("/api/reviews");
  assert.equal(denied.status, 401);
  assert.match((await denied.json()).error, /ผู้จัด/);
  const auth = { authorization: `Bearer ${HOST_KEY}` };
  const list = await (await call("/api/reviews", { headers: auth })).json();
  assert.equal(list.count, 1);
  assert.equal(list.reviews[0].liked, "สนุก");
  assert.equal((await call("/api/review")).status, 405);
  // จำนวนผู้โชคดีผ่านรายการเส้นทางของ Worker ถึงกล่อง
  const limit = (headers) => call("/api/screen/limit", { method: "PUT", headers, body: '{"limit":2}' });
  assert.equal((await limit({})).status, 401);
  assert.equal((await (await limit(auth)).json()).limit, 2);
  assert.equal((await (await call("/api/screen", { headers: auth })).json()).limit, 2);
  assert.deepEqual(await (await call("/api/reviews", { method: "DELETE", headers: auth })).json(), { count: 0, average: null, reviews: [] });
});

test("wrangler.review.jsonc: Worker แยก review-menn ที่ review.menn.me ไม่มี workers.dev รันทุกคำขอผ่าน Worker", () => {
  const config = readJsonc("wrangler.review.jsonc");
  const central = readJsonc("wrangler.jsonc");
  assert.equal(config.name, "review-menn");
  assert.notEqual(config.name, central.name);
  assert.deepEqual(config.routes, [{ pattern: "review.menn.me", custom_domain: true }]);
  assert.equal(config.workers_dev, false);
  assert.equal(config.compatibility_date, central.compatibility_date);
  assert.equal(config.main, "worker/review-worker.js");
  assert.ok(existsSync(join(root, config.main)));
  assert.equal(config.assets.run_worker_first, true);
  assert.equal(config.assets.binding, "ASSETS");
  assert.deepEqual(config.durable_objects.bindings, [{ name: "REVIEWS", class_name: "ReviewBox" }]);
  assert.deepEqual(config.exports, { ReviewBox: { type: "durable-object", storage: "sqlite" } });
  assert.equal(config.migrations, undefined, "exports ใช้ร่วมกับ migrations ไม่ได้");
  assert.match(read(config.main), /export class ReviewBox extends DurableObject/);
  assert.deepEqual(Object.keys(config.vars).sort(), ["EVENT_NAME", "EVENT_TITLE"]);
  const text = read("wrangler.review.jsonc");
  assert.doesNotMatch(text, /account_id|api_token|HOST_KEY"\s*:/);
  assert.doesNotMatch(text, /\b[0-9a-f]{32}\b/, "ห้ามมีรหัสบัญชี");
  // Worker กลางยังเป็นของเดิม
  assert.equal(central.name, "joomhai-workshop");
  assert.deepEqual(central.routes, [{ pattern: "ywc21.menn.me", custom_domain: true }]);
  // config นี้ไม่ถูกอัปโหลดเป็นไฟล์นิ่ง
  assert.equal(loadAssetsIgnore(root)("wrangler.review.jsonc"), true);
});

test("คู่มือผู้ดูแล: deploy Worker แบบรีวิวด้วย -c wrangler.review.jsonc และตั้ง HOST_KEY ของมันเอง", () => {
  const admin = read("docs/admin.md");
  assert.match(admin, /wrangler@4\.171\.0 deploy -c wrangler\.review\.jsonc/);
  assert.match(admin, /wrangler@4\.171\.0 secret put HOST_KEY -c wrangler\.review\.jsonc/);
  assert.match(admin, /review\.menn\.me\/reviews#key=/);
  assert.match(admin, /review\.menn\.me\/screen/);
  // รหัสอยู่ที่หน้าผู้จัดกับหน้าขอบคุณ ไม่อยู่บนจอ
  assert.match(admin, /`\/api\/screen\/winners`/);
  assert.match(admin, /`\/api\/screen\/limit`/);
  assert.match(admin, /«จำนวนผู้โชคดี»/);
  assert.match(admin, /จอไม่แสดงรหัส/);
  assert.doesNotMatch(admin, /ขึ้นเป็นรหัส/);
});

test("เซิร์ฟเวอร์ในเครื่องของ Worker แบบรีวิว: /review เปิดได้ /stage ได้ 404", async () => {
  const { server, url } = await startReviewServer({ port: 0, hostKey: HOST_KEY, vars: VARS, log: false });
  try {
    const page = await fetch(`${url}/review`);
    assert.equal(page.status, 200);
    assert.equal(page.headers.get("x-robots-tag"), "noindex, nofollow");
    assert.match(await page.text(), /VibeVai Meetup/);
    const stage = await fetch(`${url}/stage`);
    assert.equal(stage.status, 404);
    await stage.arrayBuffer();
    const sent = await fetch(`${url}/api/review`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: "serve-review-token-aaaa", rating: 4 }),
    });
    assert.equal(sent.status, 200);
    await sent.arrayBuffer();
  } finally {
    await new Promise((done) => server.close(done));
  }
});
