// กุญแจผู้จัดของหน้าผลรีวิว (/reviews) แยกจาก DOM เพื่อให้ทดสอบใน Node ได้ (test/reviews-auth.test.js)
// - ที่มาของกุญแจ: ลิงก์ /reviews#key=<HOST_KEY> (fragment ไม่ถูกส่งไปเซิร์ฟเวอร์ หน้าลบออกจากแถบที่อยู่ทันที)
//   หรือผู้จัดพิมพ์ในช่อง «กุญแจผู้จัด» หรือกุญแจที่จำไว้ใน localStorage ของเบราว์เซอร์นี้
// - ตรวจกุญแจด้วย GET /api/reviews ส่งเฉพาะ header Authorization: Bearer <กุญแจ> ไม่ใส่ใน query ไม่พิมพ์ลง console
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

/** อ่านกุญแจจาก #key=… แล้วลบ fragment ออกจากแถบที่อยู่ (ไม่ทิ้งไว้ในประวัติ) ไม่มี = null */
export function takeHashKey(loc, hist) {
  const key = new URLSearchParams(loc.hash.slice(1)).get("key")?.trim();
  if (!key) return null;
  hist.replaceState(null, "", loc.pathname + loc.search);
  return key;
}

const deadline = (ms) => (typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(ms) : undefined);

/**
 * เรียก API ผลรีวิวด้วยกุญแจ (GET อ่าน · DELETE ล้าง)
 * @returns {Promise<{ok: true, data: any} | {ok: false, reason: "wrong" | "offline" | "failed", message: string}>}
 */
export async function callReviews(fetchImpl, key, method = "GET", { timeoutMs = TIMEOUT_MS } = {}) {
  let res;
  try {
    res = await fetchImpl("api/reviews", {
      method,
      cache: "no-store",
      signal: deadline(timeoutMs),
      headers: { authorization: `Bearer ${key}` },
    });
  } catch {
    return { ok: false, reason: "offline", message: AUTH_TEXT.offline };
  }
  if (res.status === 401 || res.status === 403) {
    await res.body?.cancel?.().catch(() => {});
    return { ok: false, reason: "wrong", message: AUTH_TEXT.wrong };
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || !Array.isArray(body.reviews)) {
    return { ok: false, reason: "failed", message: (body && typeof body.error === "string" && body.error) || AUTH_TEXT.failed };
  }
  return { ok: true, data: body };
}

/**
 * ผู้จัดพิมพ์กุญแจแล้วกดเข้าดู: ถูก = จำกุญแจ ผิด/เชื่อมต่อไม่ได้ = ไม่จำ
 * @returns {Promise<{ok: true, key: string, data: any} | {ok: false, reason: string, message: string}>}
 */
export async function signIn(rawKey, { fetch: fetchImpl, store }) {
  const key = String(rawKey ?? "").trim();
  if (!key) return { ok: false, reason: "empty", message: AUTH_TEXT.empty };
  const result = await callReviews(fetchImpl, key);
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
export async function restoreSession({ location: loc, history: hist, store, fetch: fetchImpl }) {
  const fromHash = takeHashKey(loc, hist);
  if (fromHash) store.set(fromHash);
  const key = fromHash ?? store.get();
  if (!key) return { view: "signin", message: "" };
  const result = await callReviews(fetchImpl, key);
  if (result.ok) return { view: "results", key, data: result.data };
  if (result.reason === "wrong") {
    store.clear();
    return { view: "signin", message: fromHash ? AUTH_TEXT.wrong : AUTH_TEXT.expired };
  }
  return { view: "results", key, data: null, message: result.message };
}
