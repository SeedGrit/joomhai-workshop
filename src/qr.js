// สร้าง QR สำหรับจอเวที ด้วยตัวสร้างของ Project Nayuki ที่ฝังไว้ใน src/vendor/qrcodegen.js (MIT)
import { QrCode } from "./vendor/qrcodegen.js";

export const QUIET_ZONE = 4; // ขอบขาวรอบ QR ตามมาตรฐาน (4 module)

/**
 * เข้ารหัสข้อความเป็นเมทริกซ์ QR ระดับแก้ผิด M ขึ้นไป (ตัวสร้างเพิ่มระดับให้เองถ้าไม่ต้องขยายขนาด)
 * @param {string} text
 * @returns {boolean[][]}  m[y][x] = true คือช่องมืด
 */
export function qrMatrix(text) {
  const qr = QrCode.encodeText(text, QrCode.Ecc.MEDIUM);
  return Array.from({ length: qr.size }, (_, y) => Array.from({ length: qr.size }, (_, x) => qr.getModule(x, y)));
}

/**
 * แปลงเมทริกซ์เป็นค่า d ของ <path> ใน SVG (หนึ่งหน่วย = หนึ่ง module รวมขอบขาวแล้ว)
 * @param {boolean[][]} matrix
 * @returns {{ d: string, viewSize: number }}
 */
export function qrSvgPath(matrix) {
  const parts = [];
  matrix.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) parts.push(`M${x + QUIET_ZONE},${y + QUIET_ZONE}h1v1h-1z`);
    }),
  );
  return { d: parts.join(""), viewSize: matrix.length + QUIET_ZONE * 2 };
}
