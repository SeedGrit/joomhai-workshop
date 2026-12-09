// ที่อยู่หน้าเข้าร่วมที่ QR บนจอเวทีชี้ไป: ตัวแปร JOIN_URL ของ Worker กลาง (ไม่บังคับ ดู docs/admin.md)
// ตรรกะล้วน ไม่มี DOM ใช้ทั้งฝั่ง Worker (worker/pair-config.js) และจอเวที (src/stage.js) เทสต์ใน Node ได้
// ไม่ได้ตั้งหรือรูปแบบไม่ถูก → null แล้วจอเวทีใช้ /join ของที่อยู่หน้าตัวเองเหมือนเดิม
export const MAX_JOIN_URL_LENGTH = 256;
const LOOPBACK = (host) => host === "localhost" || host === "127.0.0.1";

/**
 * ตรวจค่า JOIN_URL: ต้องเป็น URL เต็มแบบ https:// (http:// ได้เฉพาะ localhost / 127.0.0.1 ตอนลองในเครื่อง)
 * ไม่มีชื่อผู้ใช้หรือรหัสผ่าน ไม่มี # และยาวไม่เกิน MAX_JOIN_URL_LENGTH (QR ต้องอ่านง่ายบนจอ)
 * @param {unknown} value
 * @returns {string | null}  URL ที่จัดรูปแล้ว (href) หรือ null
 */
export function checkJoinUrl(value) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (text === "" || text.length > MAX_JOIN_URL_LENGTH || text.includes("#")) return null;
  let url;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  const okProtocol = url.protocol === "https:" || (url.protocol === "http:" && LOOPBACK(url.hostname));
  if (!okProtocol || url.username || url.password || url.hash || !url.hostname) return null;
  return url.href;
}
