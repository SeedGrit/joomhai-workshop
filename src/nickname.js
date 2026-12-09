// กติกาชื่อเล่น ใช้ร่วมกันทั้งหน้าเข้าร่วม (ตรวจก่อนส่ง) และห้องบนเซิร์ฟเวอร์ (ตัดสินจริง)

export const NICKNAME_MAX = 20;
// เพดาน code unit หลังทำความสะอาด กันชื่อที่ซ้อนเครื่องหมายบนล่างจนล้นจอ
// (20 ตัวอักษรไทยที่มีสระบนและวรรณยุกต์ = 60 code unit จึงยังผ่าน)
const MAX_CODE_UNITS = 100;

// อักขระควบคุม (Cc) อักขระจัดรูปแบบที่มองไม่เห็น (Cf เช่น zero-width, BOM, soft hyphen)
// surrogate เดี่ยว (Cs) พื้นที่ส่วนตัว (Co) ตัวคั่นบรรทัด/ย่อหน้า ตัวเติมว่างที่มองไม่เห็น
// และอักขระที่ Unicode กำหนดให้มองไม่เห็น (Default_Ignorable_Code_Point เช่น U+034F ตัวเลือกรูปแบบ)
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}\p{DI}ᅟᅠㅤﾠ⠀]/gu;
const SPACES = /[\s\p{Zs}]+/gu;

const MESSAGES = {
  empty: "กรุณาพิมพ์ชื่อเล่น",
  tooLong: `ชื่อเล่นยาวได้ไม่เกิน ${NICKNAME_MAX} ตัวอักษร`,
  idNumber: "ห้ามใช้เลข 13 หลัก (เช่น เลขบัตรประชาชน) กรุณาใช้ชื่อเล่นแทน",
  notText: "ชื่อเล่นต้องเป็นข้อความ",
};

/** ทำความสะอาดชื่อ: เว้นวรรคทุกแบบเป็นช่องว่างเดียว ทำ Unicode เป็นรูปมาตรฐาน ตัดอักขระมองไม่เห็น ตัดช่องว่างหัวท้าย */
export function cleanNickname(raw) {
  return String(raw).replace(SPACES, " ").normalize("NFC").replace(INVISIBLE, "").replace(SPACES, " ").trim();
}

/** นับ "ตัวอักษร" แบบที่คนเห็น สระและวรรณยุกต์ที่ซ้อนอยู่บนล่างไม่นับเพิ่ม */
export function countCharacters(text) {
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    let n = 0;
    for (const _ of new Intl.Segmenter("th", { granularity: "grapheme" }).segment(text)) n++;
    return n;
  }
  return [...text.replace(/\p{M}/gu, "")].length;
}

// ตัวเลขทุกระบบ (อารบิก ไทย เต็มความกว้าง ฯลฯ) 13 หลัก คั่นด้วยช่องว่างหรือขีดได้
function isThirteenDigits(text) {
  return /^\p{Nd}{13}$/u.test(text.normalize("NFKC").replace(/[\s\p{Pd}]/gu, ""));
}

/**
 * ตรวจชื่อเล่น
 * @param {unknown} raw
 * @returns {{ ok: true, name: string } | { ok: false, error: string }}
 */
export function checkNickname(raw) {
  if (typeof raw !== "string") return { ok: false, error: raw == null ? MESSAGES.empty : MESSAGES.notText };
  // ตัดสินความยาวคร่าว ๆ ก่อน กันข้อความยาวมากมาเปลืองแรงประมวลผล
  if (raw.length > 1000) return { ok: false, error: MESSAGES.tooLong };
  const name = cleanNickname(raw);
  if (name === "") return { ok: false, error: MESSAGES.empty };
  if (countCharacters(name) > NICKNAME_MAX || name.length > MAX_CODE_UNITS) return { ok: false, error: MESSAGES.tooLong };
  if (isThirteenDigits(name)) return { ok: false, error: MESSAGES.idNumber };
  return { ok: true, name };
}
