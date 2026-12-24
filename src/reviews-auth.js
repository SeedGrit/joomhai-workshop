// กุญแจผู้จัดของหน้าผลรีวิว (/reviews) และจอรายชื่อ (/screen) แยกจาก DOM เพื่อให้ทดสอบใน Node ได้ (test/reviews-auth.test.js)
// - ที่มาของกุญแจ: ลิงก์ /reviews#key=<HOST_KEY> (fragment ไม่ถูกส่งไปเซิร์ฟเวอร์ หน้าลบออกจากแถบที่อยู่ทันที)
//   หรือผู้จัดพิมพ์ในช่อง «กุญแจผู้จัด» หรือกุญแจที่จำไว้ใน localStorage ของเบราว์เซอร์นี้
// - ตรวจกุญแจด้วย GET ที่ API ของหน้านั้น (REVIEWS_API / SCREEN_API) ส่งเฉพาะ header Authorization: Bearer <กุญแจ> ไม่ใส่ใน query ไม่พิมพ์ลง console
// - เซิร์ฟเวอร์ตอบ 401/403 = กุญแจผิด → ลบกุญแจที่จำไว้ เชื่อมต่อไม่ได้ = ข้อความอีกแบบ และยังจำกุญแจไว้
// - «ออกจากระบบ» ลบกุญแจที่จำไว้

export const KEY_STORAGE = "joomhai.reviewsHostKey";
const TIMEOUT_MS = 15000;

export const AUTH_TEXT = Object.freeze({
  empty: "ใส่กุญแจผู้จัดก่อน",
  wrong: "กุญแจไม่ถูกต้อง ลองอีกครั้ง",
  expired: "กุญแจที่จำไว้ใช้ไม่ได้แล้ว ใส่กุญแจผู้จัดอีกครั้ง",
  offline: "เชื่อมต่อไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง",
  failed: "โหลดรีวิวไม่สำเร็จ ลองอีกครั้ง",
});

// API ของแต่ละหน้า: path ที่ใช้ตรวจกุญแจ, accept ตรวจรูปของคำตอบ, failed ข้อความเมื่อโหลดไม่สำเร็จ
// missing = ข้อความเมื่อเว็บนั้นไม่มีเส้นทางนี้ (404) เช่น Worker กลางซึ่งเสิร์ฟไฟล์หน้าเดียวกันแต่ไม่มีจอรายชื่อ
export const REVIEWS_API = Object.freeze({
  path: "api/reviews",
  accept: (body) => Array.isArray(body.reviews),
  failed: AUTH_TEXT.failed,
});
export const SCREEN_API = Object.freeze({
  path: "api/screen",
  accept: (body) => Array.isArray(body.people) && Array.isArray(body.winners),
  failed: "โหลดรายชื่อไม่สำเร็จ ลองอีกครั้ง",
  missing: "เว็บนี้ไม่มีจอรายชื่อและการสุ่ม ใช้ได้ที่ review.menn.me เท่านั้น",
});

/** ผู้โชคดีพร้อมรหัส: เฉพาะหน้าส่วนตัว /reviews จอโปรเจกเตอร์ต้องไม่เรียก */
export const WINNERS_API = Object.freeze({
  path: "api/screen/winners",
  accept: (body) => Array.isArray(body.winners),
  failed: "โหลดผู้โชคดีไม่สำเร็จ กด «โหลดใหม่» อีกครั้ง",
  missing: SCREEN_API.missing,
});

/** ที่เก็บกุญแจ: localStorage อาจใช้ไม่ได้ (โหมดส่วนตัวบางเบราว์เซอร์) ก็ยังเข้าดูได้ แค่จำไม่ได้หลังปิดหน้า */
export function keyStore(storage) {
  return {
    get() {
      try {
        return storage?.getItem(KEY_STORAGE) || null;
      } catch {
        return null;
      }
    },
    set(key) {
      try {
        storage?.setItem(KEY_STORAGE, key);
      } catch {}
    },
    clear() {
      try {
        storage?.removeItem(KEY_STORAGE);
      } catch {}
    },
  };
}

/** ที่เก็บของเบราว์เซอร์นี้: ถูกบล็อก (ตั้งค่าคุกกี้/ข้อมูลไซต์) แค่อ่าน localStorage ก็โยน error = ใช้ได้แต่ไม่จำ */
export function browserKeyStore(scope = globalThis) {
  try {
    return keyStore(scope.localStorage);
  } catch {
    return keyStore(null);
  }
}

/** อ่านกุญแจจาก #key=… แล้วลบ fragment ออกจากแถบที่อยู่ (ไม่ทิ้งไว้ในประวัติ) ไม่มี = null */
export function takeHashKey(loc, hist) {
  const key = new URLSearchParams(loc.hash.slice(1)).get("key")?.trim();
  if (!key) return null;
  hist.replaceState(null, "", loc.pathname + loc.search);
  return key;
}

const deadline = (ms) => (typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(ms) : undefined);

/**
 * เรียก API ด้วยกุญแจ (GET อ่าน · DELETE ล้าง · POST สุ่ม · PUT ตั้งจำนวน) path = เส้นทางย่อยของ api เดียวกัน (ไม่ส่ง = api.path)
 * @returns {Promise<{ok: true, data: any} | {ok: false, reason: "wrong" | "offline" | "failed" | "missing", message: string}>}
 */
export async function callReviews(fetchImpl, key, method = "GET", { timeoutMs = TIMEOUT_MS, api = REVIEWS_API, path = api.path, body: payload } = {}) {
  let res;
  try {
    res = await fetchImpl(path, {
      method,
      cache: "no-store",
      signal: deadline(timeoutMs),
      headers: { authorization: `Bearer ${key}`, ...(payload === undefined ? {} : { "content-type": "application/json" }) },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
  } catch {
    return { ok: false, reason: "offline", message: AUTH_TEXT.offline };
  }
  if (res.status === 401 || res.status === 403) {
    await res.body?.cancel?.().catch(() => {});
    return { ok: false, reason: "wrong", message: AUTH_TEXT.wrong };
  }
  const body = await res.json().catch(() => null);
  if (res.status === 404 && api.missing) return { ok: false, reason: "missing", message: api.missing };
  if (!res.ok || !body || !api.accept(body)) {
    return { ok: false, reason: "failed", message: (body && typeof body.error === "string" && body.error) || api.failed };
  }
  return { ok: true, data: body };
}

/**
 * ผู้จัดพิมพ์กุญแจแล้วกดเข้าดู: ถูก = จำกุญแจ ผิด/เชื่อมต่อไม่ได้ = ไม่จำ
 * @returns {Promise<{ok: true, key: string, data: any} | {ok: false, reason: string, message: string}>}
 */
export async function signIn(rawKey, { fetch: fetchImpl, store, api }) {
  const key = String(rawKey ?? "").trim();
  if (!key) return { ok: false, reason: "empty", message: AUTH_TEXT.empty };
  const result = await callReviews(fetchImpl, key, "GET", { api });
  if (!result.ok) return result;
  store.set(key);
  return { ok: true, key, data: result.data };
}

/**
 * เปิดหน้า: กุญแจจาก #key=… ก่อน (จำไว้ด้วย) ไม่มีจึงใช้กุญแจที่จำไว้
 * @returns {Promise<
 *   {view: "signin", message: string} |
 *   {view: "results", key: string, data: any} |
 *   {view: "results", key: string, data: null, message: string}>}  เชื่อมต่อไม่ได้/เซิร์ฟเวอร์ผิดพลาด: ยังจำกุญแจ กดโหลดใหม่ได้
 */
export async function restoreSession({ location: loc, history: hist, store, fetch: fetchImpl, api }) {
  const fromHash = takeHashKey(loc, hist);
  if (fromHash) store.set(fromHash);
  const key = fromHash ?? store.get();
  if (!key) return { view: "signin", message: "" };
  const result = await callReviews(fetchImpl, key, "GET", { api });
  if (result.ok) return { view: "results", key, data: result.data };
  if (result.reason === "wrong") {
    store.clear();
    return { view: "signin", message: fromHash ? AUTH_TEXT.wrong : AUTH_TEXT.expired };
  }
  return { view: "results", key, data: null, message: result.message };
}
