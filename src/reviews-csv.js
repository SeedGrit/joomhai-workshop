// สร้างไฟล์ CSV ของรีวิวในเบราว์เซอร์ (ไม่มี DOM ใช้ในเทสต์ได้)
// - ขึ้นต้นด้วย BOM ของ UTF-8 ให้ Excel อ่านภาษาไทยถูก
// - ทุกช่องครอบด้วย " และ " ข้างในเป็น ""
// - ช่องข้อความที่ขึ้นต้นด้วย = + - @ (หรือ tab / carriage return) ใส่ ' นำหน้า กันโปรแกรมตารางตีความเป็นสูตร

export const CSV_BOM = "\uFEFF";
const HEADER = ["เวลา", "ชื่อเล่น", "คะแนน", "ชอบอะไร", "อยากให้ปรับอะไร"];
const FORMULA_START = /^[=+\-@\t\r]/;

/** ช่องข้อความหนึ่งช่อง */
export function csvCell(value) {
  let text = value == null ? "" : String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

/** เวลาแบบอ่านง่าย (เวลาท้องถิ่นของเครื่อง) YYYY-MM-DD HH:MM */
export function formatTime(ms) {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * @param {{name: string, rating: number, liked: string, improve: string, at: number}[]} reviews
 * @returns {string} เนื้อหา CSV พร้อม BOM ขึ้นบรรทัดด้วย CRLF
 */
export function reviewsCsv(reviews) {
  const rows = reviews.map((r) => [formatTime(r.at), r.name, r.rating, r.liked, r.improve]);
  return CSV_BOM + [HEADER, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
