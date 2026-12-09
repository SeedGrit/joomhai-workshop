// ชื่อ Worker ของคู่: นิยามเดียวที่ใช้ทั้งเครื่องมือ deploy (tools/pair-deploy.mjs) และจอเวที (เบราว์เซอร์)
// ไฟล์นี้ต้องไม่ import อะไร เพื่อให้โหลดได้ทั้งใน Node และเบราว์เซอร์

const PAIR_NAME_RE = /^team-(0[1-9]|[12][0-9]|30)$/;

// true เฉพาะ "team-01" ถึง "team-30" ตรงตัว (ไม่มีช่องว่าง ขึ้นบรรทัด หรืออักขระอื่น)
export function isPairName(name) {
  return typeof name === "string" && PAIR_NAME_RE.test(name);
}

export const PAIR_NAMES = Object.freeze(
  Array.from({ length: 30 }, (_, i) => `team-${String(i + 1).padStart(2, "0")}`),
);

export function pairSiteUrl(template, team) {
  if (!isPairName(team) || typeof template !== "string" || !template.includes("{team}")) return null;
  let url;
  try {
    url = new URL(template.trim().replaceAll("{team}", team));
  } catch {
    return null;
  }
  const host = url.hostname;
  const loopback = host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost");
  const okProtocol = url.protocol === "https:" || (url.protocol === "http:" && loopback);
  if (!okProtocol || url.username || url.password || url.search || url.hash) return null;
  url.pathname = url.pathname.replace(/\/+$/, "") + "/";
  return url.href;
}

// Worker ของคู่เสิร์ฟที่ team-XX.<subdomain>.workers.dev และไม่มีหน้าเข้าร่วม/จอเวที
const PAIR_HOST_RE = /^team-\d\d\./;

// true เมื่อหน้านี้ไม่ได้อยู่บน Worker ของคู่ จึงแสดงลิงก์ไป join/stage ได้ (Worker กลาง, localhost)
export function showsLiveLinks(hostname) {
  return !PAIR_HOST_RE.test(String(hostname ?? ""));
}
