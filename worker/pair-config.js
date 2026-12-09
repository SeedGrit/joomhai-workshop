// การตั้งค่าที่จอเวทีต้องใช้ (ticket 05): แม่แบบที่อยู่ Worker ของคู่ และที่อยู่หน้าเข้าร่วมของ QR
//
//   GET /api/pair-config → 200 {pairUrlTemplate: string | null, joinUrl: string | null}
//
// ค่ามาจากตัวแปร PAIR_URL_TEMPLATE ของ Worker กลาง เช่น "https://{team}.<subdomain>.workers.dev"
// (ในเครื่อง: ตัวแปรแวดล้อม PAIR_URL_TEMPLATE ของ node tools/serve.mjs) ไม่มีค่าจริงใน repo
// ไม่ใช่ความลับ (URL ของคู่เปิดสาธารณะอยู่แล้ว) จึงไม่ต้องใช้กุญแจวิทยากร จอเวทีตรวจรูปแบบอีกชั้นก่อนใช้
// joinUrl มาจากตัวแปร JOIN_URL (ไม่บังคับ) เช่น "https://<โดเมน>/join" ผ่าน checkJoinUrl แล้ว ไม่ถูกรูปแบบหรือไม่ได้ตั้ง → null
// แล้ว QR บนจอเวทีใช้ /join ของที่อยู่หน้าตัวเอง
import { checkJoinUrl } from "../src/join-url.js";

export const PAIR_CONFIG_PATH = "/api/pair-config";

/**
 * @param {string | undefined} template  PAIR_URL_TEMPLATE
 * @param {string | undefined} [joinUrl]  JOIN_URL
 */
export function pairConfigResponse(template, joinUrl) {
  const value = typeof template === "string" && template.trim() !== "" ? template.trim() : null;
  return new Response(JSON.stringify({ pairUrlTemplate: value, joinUrl: checkJoinUrl(joinUrl) }), {
    status: 200,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
