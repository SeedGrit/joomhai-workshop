// แปลงเคส + โค้ด เป็นข้อความสั้นสำหรับใส่หลัง # ของลิงก์ และแปลงกลับ

const DEFLATE = "v1.d.";
const PLAIN = "v1.p.";
const MAX_BYTES = 2_000_000; // กันลิงก์ที่คลายแล้วใหญ่ผิดปกติ

function toBase64Url(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text) {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error("ลิงก์แชร์มีตัวอักษรแปลกปน อาจคัดลอกมาไม่ครบ");
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function pipe(bytes, stream) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_BYTES) {
      await reader.cancel();
      throw new Error("ข้อมูลในลิงก์ใหญ่เกินไป");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/**
 * @param {{ cases: string, code: string }} payload
 * @returns {Promise<string>}  ข้อความสำหรับใส่หลัง # (ไม่รวม #)
 */
export async function encodeShare({ cases, code }) {
  const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, cases: String(cases), code: String(code) }));
  if (typeof CompressionStream === "function") {
    try {
      return DEFLATE + toBase64Url(await pipe(bytes, new CompressionStream("deflate")));
    } catch {
      // บีบอัดไม่ได้ ใช้แบบไม่บีบอัดแทน
    }
  }
  return PLAIN + toBase64Url(bytes);
}

/**
 * @param {string} hash  ส่วนหลัง # (มี # นำหน้าหรือไม่ก็ได้)
 * @returns {Promise<{ cases: string, code: string }>}  โยน Error ข้อความไทยถ้าอ่านไม่ได้
 */
export async function decodeShare(hash) {
  const text = String(hash).replace(/^#/, "");
  let bytes;
  if (text.startsWith(DEFLATE)) {
    if (typeof DecompressionStream !== "function") {
      throw new Error("เบราว์เซอร์นี้เปิดลิงก์แชร์แบบบีบอัดไม่ได้ ลองเปิดด้วยเบราว์เซอร์รุ่นใหม่");
    }
    try {
      bytes = await pipe(fromBase64Url(text.slice(DEFLATE.length)), new DecompressionStream("deflate"));
    } catch (e) {
      throw new Error(e.message === "ข้อมูลในลิงก์ใหญ่เกินไป" ? e.message : "ลิงก์แชร์เสียหรือคัดลอกมาไม่ครบ");
    }
  } else if (text.startsWith(PLAIN)) {
    try {
      bytes = fromBase64Url(text.slice(PLAIN.length));
    } catch {
      throw new Error("ลิงก์แชร์เสียหรือคัดลอกมาไม่ครบ");
    }
  } else {
    throw new Error("ลิงก์นี้ไม่ใช่ลิงก์แชร์ของหน้านี้");
  }
  let data;
  try {
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error("ลิงก์แชร์เสียหรือคัดลอกมาไม่ครบ");
  }
  if (!data || typeof data.cases !== "string" || typeof data.code !== "string") {
    throw new Error("ลิงก์แชร์ไม่มีเคสหรือโค้ด");
  }
  return { cases: data.cases, code: data.code };
}
