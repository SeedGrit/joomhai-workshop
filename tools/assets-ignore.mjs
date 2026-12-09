// อ่าน .assetsignore (รูปแบบเดียวกับ .gitignore ตามเอกสาร Cloudflare) ให้เซิร์ฟเวอร์ในเครื่องและเทสต์ใช้กติกาเดียวกับ Worker กลาง
// รองรับเฉพาะส่วนย่อยที่ไฟล์นี้ใช้: บรรทัดว่าง/#, "/" นำหน้า (ยึดกับราก), "/" ท้าย (เฉพาะโฟลเดอร์), "*" และ "?"
// รูปแบบอื่น (! ** [ ]) โยน error เพื่อไม่ให้เดาความหมายผิดจาก Wrangler
import { readFileSync } from "node:fs";
import { join } from "node:path";

function compile(line) {
  if (/^!|\*\*|[[\]\\]/.test(line)) throw new Error(`.assetsignore: ยังไม่รองรับรูปแบบ "${line}" (แก้ tools/assets-ignore.mjs ก่อน)`);
  let p = line;
  const dirOnly = p.endsWith("/");
  if (dirOnly) p = p.slice(0, -1);
  const anchored = p.includes("/");
  if (p.startsWith("/")) p = p.slice(1);
  const source = p.replace(/[.+^${}()|]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]");
  return { re: new RegExp(`^${source}$`), dirOnly, anchored };
}

/**
 * @param {string} root  โฟลเดอร์ที่เป็นรากของไฟล์นิ่ง (ที่อยู่ของ .assetsignore)
 * @param {string} [text]  เนื้อหาไฟล์ (ส่งเข้ามาตอนเทสต์ได้)
 * @returns {(relPath: string) => boolean}  true = ไฟล์นี้ไม่ถูกอัปโหลด/ไม่ถูกเสิร์ฟ
 */
export function loadAssetsIgnore(root, text = readFileSync(join(root, ".assetsignore"), "utf8")) {
  const rules = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+$/, ""))
    .filter((l) => l && !l.startsWith("#"))
    .map(compile);

  return (relPath) => {
    const segments = relPath.replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);
    // ถ้าโฟลเดอร์แม่ถูกตัด ไฟล์ข้างในถูกตัดด้วย
    for (let i = 0; i < segments.length; i++) {
      const isLast = i === segments.length - 1;
      const prefix = segments.slice(0, i + 1).join("/");
      for (const rule of rules) {
        if (rule.dirOnly && isLast && !relPath.endsWith("/")) continue;
        if (rule.re.test(rule.anchored ? prefix : segments[i])) return true;
      }
    }
    return false;
  };
}
