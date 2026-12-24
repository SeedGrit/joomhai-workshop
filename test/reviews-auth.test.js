// ทดสอบกุญแจผู้จัดของหน้าผลรีวิว (src/reviews-auth.js) กับทางเข้าของ Worker แบบรีวิวจริง (worker/review-site.js)
// เข้าด้วยการพิมพ์กุญแจ กุญแจผิด ออกจากระบบ ลิงก์ #key= เดิม กุญแจที่จำไว้ใช้ไม่ได้แล้ว และเชื่อมต่อไม่ได้
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { handleReviewSite } from "../worker/review-site.js";
import { reviewEnv } from "../tools/serve-review.mjs";
import { AUTH_TEXT, KEY_STORAGE, callReviews, keyStore, restoreSession, signIn, takeHashKey } from "../src/reviews-auth.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (rel) => readFileSync(join(root, rel), "utf8");
const HOST_KEY = "review-auth-key-5678";

/** fetch ของหน้า /reviews ที่ review.menn.me (path สัมพัทธ์ "api/reviews") บันทึกทุกคำขอไว้ตรวจ */
async function site() {
  const env = await reviewEnv({ root, hostKey: HOST_KEY });
  const requests = [];
  const fetch = async (path, init = {}) => {
    const request = new Request(new URL(path, "https://review.menn.me/reviews"), init);
    requests.push(request);
    return handleReviewSite(request, env);
  };
  const post = (token, body) =>
    handleReviewSite(new Request("https://review.menn.me/api/review", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, ...body }) }), env);
  return { fetch, requests, post };
}

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

function page(url) {
  const u = new URL(url);
  const loc = { pathname: u.pathname, search: u.search, hash: u.hash };
  const replaced = [];
  const hist = {
    replaceState: (_s, _t, next) => {
      replaced.push(next);
      loc.hash = "";
    },
  };
  return { location: loc, history: hist, replaced };
}

test("กุญแจผู้จัด: พิมพ์กุญแจถูก → เห็นรีวิว และจำกุญแจใน localStorage ส่งกุญแจทาง header Authorization เท่านั้น", async () => {
  const { fetch, requests, post } = await site();
  await (await post("auth-token-aaaaaaaaaaaa", { rating: 5, liked: "ดีมาก" })).arrayBuffer();
  const storage = memoryStorage();
  const store = keyStore(storage);
  const result = await signIn(`  ${HOST_KEY}\n`, { fetch, store });
  assert.equal(result.ok, true);
  assert.equal(result.key, HOST_KEY);
  assert.equal(result.data.count, 1);
  assert.equal(result.data.reviews[0].liked, "ดีมาก");
  assert.equal(storage.getItem(KEY_STORAGE), HOST_KEY);
  assert.equal(requests.length, 1);
  const [req] = requests;
  assert.equal(req.method, "GET");
  assert.equal(new URL(req.url).pathname, "/api/reviews");
  assert.equal(new URL(req.url).search, "", "กุญแจไม่อยู่ใน query");
  assert.doesNotMatch(req.url, new RegExp(HOST_KEY));
  assert.equal(req.headers.get("authorization"), `Bearer ${HOST_KEY}`);
});

test("กุญแจผู้จัด: กุญแจผิด → ข้อความ «กุญแจไม่ถูกต้อง» ไม่จำกุญแจ · ช่องว่าง → ไม่เรียกเซิร์ฟเวอร์", async () => {
  const { fetch, requests } = await site();
  const storage = memoryStorage();
  const store = keyStore(storage);
  const wrong = await signIn("not-the-key", { fetch, store });
  assert.deepEqual(wrong, { ok: false, reason: "wrong", message: "กุญแจไม่ถูกต้อง ลองอีกครั้ง" });
  assert.equal(storage.getItem(KEY_STORAGE), null);
  const empty = await signIn("   ", { fetch, store });
  assert.equal(empty.reason, "empty");
  assert.equal(empty.message, AUTH_TEXT.empty);
  assert.equal(requests.length, 1);
});

test("กุญแจผู้จัด: 403 ก็นับเป็นกุญแจผิด · เชื่อมต่อไม่ได้ได้ข้อความอีกแบบ · เซิร์ฟเวอร์ผิดพลาดใช้ข้อความของเซิร์ฟเวอร์", async () => {
  const respond = (status, body) => async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  assert.equal((await callReviews(respond(403, { error: "x" }), "k")).reason, "wrong");
  const offline = await callReviews(async () => {
    throw new TypeError("Failed to fetch");
  }, "k");
  assert.deepEqual(offline, { ok: false, reason: "offline", message: AUTH_TEXT.offline });
  assert.notEqual(AUTH_TEXT.offline, AUTH_TEXT.wrong);
  const timeout = await callReviews(async () => {
    throw new DOMException("timed out", "TimeoutError");
  }, "k");
  assert.equal(timeout.reason, "offline");
  assert.deepEqual(await callReviews(respond(500, { error: "ระบบขัดข้อง" }), "k"), { ok: false, reason: "failed", message: "ระบบขัดข้อง" });
  assert.equal((await callReviews(async () => new Response("<html>", { status: 502 }), "k")).message, AUTH_TEXT.failed);
  const storage = memoryStorage();
  const res = await signIn("k", { fetch: async () => Promise.reject(new TypeError("offline")), store: keyStore(storage) });
  assert.equal(res.reason, "offline");
  assert.equal(storage.getItem(KEY_STORAGE), null, "ยังไม่รู้ว่ากุญแจถูกไหม ไม่จำ");
});

test("เปิดหน้า: ไม่มีกุญแจ → การ์ดเข้าสู่ระบบ ไม่เรียกเซิร์ฟเวอร์", async () => {
  const { fetch, requests } = await site();
  const p = page("https://review.menn.me/reviews");
  const boot = await restoreSession({ ...p, store: keyStore(memoryStorage()), fetch });
  assert.deepEqual(boot, { view: "signin", message: "" });
  assert.equal(requests.length, 0);
  assert.deepEqual(p.replaced, []);
});

test("เปิดหน้า: ลิงก์ #key= เดิมยังใช้ได้ ลบ fragment ออกจากแถบที่อยู่ และจำกุญแจไว้", async () => {
  const { fetch, requests } = await site();
  const storage = memoryStorage();
  const p = page(`https://review.menn.me/reviews?x=1#key=${HOST_KEY}`);
  const boot = await restoreSession({ ...p, store: keyStore(storage), fetch });
  assert.equal(boot.view, "results");
  assert.equal(boot.key, HOST_KEY);
  assert.deepEqual(boot.data, { count: 0, average: null, reviews: [] });
  assert.deepEqual(p.replaced, ["/reviews?x=1"]);
  assert.equal(storage.getItem(KEY_STORAGE), HOST_KEY);
  assert.equal(requests[0].headers.get("authorization"), `Bearer ${HOST_KEY}`);
  // เปิดอีกครั้งโดยไม่มี #key= ใช้กุญแจที่จำไว้
  const again = await restoreSession({ ...page("https://review.menn.me/reviews"), store: keyStore(storage), fetch });
  assert.equal(again.view, "results");
});

test("เปิดหน้า: ลิงก์ #key= ผิด → การ์ดเข้าสู่ระบบพร้อมข้อความ และไม่จำกุญแจ", async () => {
  const { fetch } = await site();
  const storage = memoryStorage({ [KEY_STORAGE]: HOST_KEY });
  const p = page("https://review.menn.me/reviews#key=wrong-key");
  const boot = await restoreSession({ ...p, store: keyStore(storage), fetch });
  assert.deepEqual(boot, { view: "signin", message: AUTH_TEXT.wrong });
  assert.deepEqual(p.replaced, ["/reviews"]);
  assert.equal(storage.getItem(KEY_STORAGE), null);
});

test("เปิดหน้า: กุญแจที่จำไว้ใช้ไม่ได้แล้ว (เปลี่ยน HOST_KEY) → ลบทิ้ง แสดงการ์ดเข้าสู่ระบบ", async () => {
  const { fetch } = await site();
  const storage = memoryStorage({ [KEY_STORAGE]: "old-key" });
  const boot = await restoreSession({ ...page("https://review.menn.me/reviews"), store: keyStore(storage), fetch });
  assert.deepEqual(boot, { view: "signin", message: AUTH_TEXT.expired });
  assert.equal(storage.getItem(KEY_STORAGE), null);
});

test("เปิดหน้า: กุญแจที่จำไว้แต่เชื่อมต่อไม่ได้ → ยังจำกุญแจ แสดงหน้าผลพร้อมข้อความ กดโหลดใหม่ได้", async () => {
  const storage = memoryStorage({ [KEY_STORAGE]: HOST_KEY });
  const boot = await restoreSession({
    ...page("https://review.menn.me/reviews"),
    store: keyStore(storage),
    fetch: async () => Promise.reject(new TypeError("offline")),
  });
  assert.deepEqual(boot, { view: "results", key: HOST_KEY, data: null, message: AUTH_TEXT.offline });
  assert.equal(storage.getItem(KEY_STORAGE), HOST_KEY);
});

test("ออกจากระบบ: ลบกุญแจที่จำไว้ เปิดหน้าใหม่ได้การ์ดเข้าสู่ระบบ · localStorage ใช้ไม่ได้ก็ไม่พัง", async () => {
  const { fetch } = await site();
  const storage = memoryStorage();
  const store = keyStore(storage);
  assert.equal((await signIn(HOST_KEY, { fetch, store })).ok, true);
  store.clear();
  assert.equal(storage.getItem(KEY_STORAGE), null);
  const boot = await restoreSession({ ...page("https://review.menn.me/reviews"), store, fetch });
  assert.equal(boot.view, "signin");
  const broken = keyStore({
    getItem() {
      throw new Error("denied");
    },
    setItem() {
      throw new Error("denied");
    },
    removeItem() {
      throw new Error("denied");
    },
  });
  assert.equal(broken.get(), null);
  broken.set("x");
  broken.clear();
  assert.equal(keyStore(undefined).get(), null);
  assert.equal(takeHashKey({ hash: "#other=1", pathname: "/reviews", search: "" }, { replaceState: () => assert.fail("ไม่ควรแตะแถบที่อยู่") }), null);
});

test("หน้าผลรีวิว: การ์ดเข้าสู่ระบบมีช่อง «กุญแจผู้จัด» แบบรหัสผ่าน ปุ่มแสดง/ซ่อนมีชื่อ ข้อผิดพลาดเป็น role=alert และมีปุ่มออกจากระบบ", () => {
  const html = read("reviews.html");
  const form = html.match(/<form[^>]*id="signin-form"[\s\S]*?<\/form>/)[0];
  assert.match(form, /<label class="rvs-label" for="signin-key">กุญแจผู้จัด<\/label>/);
  assert.match(form, /<input id="signin-key" class="rv-input" type="password"/);
  assert.match(form, /<button type="button" class="rvs-reveal" id="signin-reveal" aria-label="แสดงกุญแจ" aria-pressed="false" aria-controls="signin-key">/);
  assert.match(form, /<p class="rv-error" id="signin-error" role="alert"><\/p>/);
  assert.match(form, /<button type="submit" class="rv-submit" id="signin-button">[\s\S]*เข้าดูผลรีวิว/);
  assert.match(html, /<button type="button" class="rvs-link" id="reviews-logout">[\s\S]*?ออกจากระบบ/);
  for (const id of ["reviews-download", "reviews-clear", "reviews-refresh"]) assert.match(html, new RegExp(`id="${id}"`), id);
  const host = read("src/reviews-host.js");
  assert.match(host, /addEventListener\("submit", onSignin\)/, "Enter ในช่องส่งฟอร์ม");
  assert.match(host, /\$\("reviews-logout"\)\.addEventListener\("click", signOut\)/);
  assert.match(host, /function signOut\(\) \{\s*store\.clear\(\);/);
});

test("ช่องกรอกทุกช่องของ /review /reviews และ /screen ตัวอักษร ≥ 16px (iOS ไม่ซูมเมื่อแตะ)", () => {
  const css = read("src/review.css");
  const sizes = [...css.matchAll(/\.rv-input\b[^{]*\{([^}]*)\}/g)].map((m) => m[1]);
  assert.match(css, /\.rv-input \{[^}]*font: 400 16px\/22px/);
  for (const block of sizes) {
    const size = block.match(/font-size:\s*(\d+)px/);
    if (size) assert.ok(Number(size[1]) >= 16, block);
  }
  for (const page of ["review.html", "reviews.html", "screen.html"]) {
    for (const [tag] of read(page).matchAll(/<(?:input|textarea|select)\b[^>]*>/g)) {
      if (/type="radio"/.test(tag)) continue;
      assert.match(tag, /class="rv-input"/, `${page}: ${tag}`);
    }
  }
});
