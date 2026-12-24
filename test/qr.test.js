// ทดสอบตัวสร้าง QR ที่ฝังใน repo ด้วยตัวอ่าน QR อิสระที่เขียนตามมาตรฐาน ISO/IEC 18004 ในไฟล์นี้
// (ตารางบล็อก, ตำแหน่ง format info, mask, Reed-Solomon คำนวณเองที่นี่ ไม่ยืมจากตัวสร้าง)
import { test } from "node:test";
import assert from "node:assert/strict";
import { qrMatrix } from "../src/qr.js";

const SAMPLE_URL = "https://joomhai-workshop.example-subdomain.workers.dev/join";

// ---- ตารางของมาตรฐาน (รุ่น 1–6): [จำนวนบล็อกกลุ่ม 1, data ต่อบล็อก, จำนวนบล็อกกลุ่ม 2, data ต่อบล็อก, ec ต่อบล็อก]
const BLOCKS = {
  1: { L: [1, 19, 0, 0, 7], M: [1, 16, 0, 0, 10], Q: [1, 13, 0, 0, 13], H: [1, 9, 0, 0, 17] },
  2: { L: [1, 34, 0, 0, 10], M: [1, 28, 0, 0, 16], Q: [1, 22, 0, 0, 22], H: [1, 16, 0, 0, 28] },
  3: { L: [1, 55, 0, 0, 15], M: [1, 44, 0, 0, 26], Q: [2, 17, 0, 0, 18], H: [2, 13, 0, 0, 22] },
  4: { L: [1, 80, 0, 0, 20], M: [2, 32, 0, 0, 18], Q: [2, 24, 0, 0, 26], H: [4, 9, 0, 0, 16] },
  5: { L: [1, 108, 0, 0, 26], M: [2, 43, 0, 0, 24], Q: [2, 15, 2, 16, 18], H: [2, 11, 2, 12, 22] },
  6: { L: [2, 68, 0, 0, 18], M: [4, 27, 0, 0, 16], Q: [4, 19, 0, 0, 24], H: [4, 15, 0, 0, 28] },
};
const ECL_BITS = { L: 1, M: 0, Q: 3, H: 2 };
const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x, y) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

function formatBits(ecl, mask) {
  const data = (ECL_BITS[ecl] << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}

// GF(256) ด้วยพหุนาม 0x11D แล้วคำนวณ ec codeword ของบล็อก
const EXP = new Array(512);
const LOG = new Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}
const mul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);
function rsRemainder(data, ecLen) {
  let gen = [1];
  for (let i = 0; i < ecLen; i++) {
    const next = new Array(gen.length + 1).fill(0);
    gen.forEach((c, j) => {
      next[j] ^= c;
      next[j + 1] ^= mul(c, EXP[i]);
    });
    gen = next;
  }
  const buf = [...data, ...new Array(ecLen).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const coef = buf[i];
    if (coef !== 0) for (let j = 0; j < gen.length; j++) buf[i + j] ^= mul(gen[j], coef);
  }
  return buf.slice(data.length);
}

const FINDER = [
  "1111111",
  "1000001",
  "1011101",
  "1011101",
  "1011101",
  "1000001",
  "1111111",
];

/** อ่าน QR จากเมทริกซ์ (true = มืด) คืน {version, ecl, mask, text} หรือโยน error ถ้าผิดมาตรฐาน */
function decode(m) {
  const size = m.length;
  assert.ok(m.every((row) => row.length === size), "ต้องเป็นสี่เหลี่ยมจัตุรัส");
  assert.equal((size - 17) % 4, 0, "ขนาดต้องเป็น 4v+17");
  const version = (size - 17) / 4;
  assert.ok(version >= 1 && version <= 6, `ตัวอ่านนี้รองรับรุ่น 1–6 (ได้รุ่น ${version})`);
  const at = (x, y) => m[y][x];

  // ลายมุมสามจุด + เส้นแบ่งสีขาวรอบลาย
  for (const [ox, oy] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
    for (let dy = 0; dy < 7; dy++)
      for (let dx = 0; dx < 7; dx++)
        assert.equal(at(ox + dx, oy + dy), FINDER[dy][dx] === "1", `ลายมุมที่ (${ox},${oy}) ผิดตรง (${dx},${dy})`);
    for (let i = -1; i <= 7; i++)
      for (const [x, y] of [[ox + i, oy - 1], [ox + i, oy + 7], [ox - 1, oy + i], [ox + 7, oy + i]])
        if (x >= 0 && y >= 0 && x < size && y < size) assert.equal(at(x, y), false, `เส้นแบ่งรอบลายมุมต้องขาวที่ (${x},${y})`);
  }
  // เส้นจังหวะ
  for (let i = 8; i < size - 8; i++) {
    assert.equal(at(i, 6), i % 2 === 0, `เส้นจังหวะแนวนอนที่ ${i}`);
    assert.equal(at(6, i), i % 2 === 0, `เส้นจังหวะแนวตั้งที่ ${i}`);
  }
  assert.equal(at(8, size - 8), true, "dark module");

  // format info สองชุดต้องตรงกันและเป็น codeword ที่ถูกต้อง
  let first = 0;
  let second = 0;
  const firstPos = [];
  for (let i = 0; i <= 5; i++) firstPos.push([8, i]);
  firstPos.push([8, 7], [8, 8], [7, 8]);
  for (let i = 9; i < 15; i++) firstPos.push([14 - i, 8]);
  firstPos.forEach(([x, y], i) => (first |= (at(x, y) ? 1 : 0) << i));
  const secondPos = [];
  for (let i = 0; i < 8; i++) secondPos.push([size - 1 - i, 8]);
  for (let i = 8; i < 15; i++) secondPos.push([8, size - 15 + i]);
  secondPos.forEach(([x, y], i) => (second |= (at(x, y) ? 1 : 0) << i));
  assert.equal(first, second, "format info สองชุดต้องเหมือนกัน");
  let ecl = null;
  let mask = null;
  for (const e of Object.keys(ECL_BITS))
    for (let k = 0; k < 8; k++)
      if (formatBits(e, k) === first) {
        ecl = e;
        mask = k;
      }
  assert.ok(ecl !== null, "format info ต้องเป็น codeword BCH ที่ถูกต้อง");

  // แผนที่ module ที่เป็นส่วนโครงสร้าง (ไม่ใช่ข้อมูล)
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const mark = (x, y) => {
    if (x >= 0 && y >= 0 && x < size && y < size) fn[y][x] = true;
  };
  for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) mark(x, y);
  for (let y = 0; y < 9; y++) for (let x = size - 8; x < size; x++) mark(x, y);
  for (let y = size - 8; y < size; y++) for (let x = 0; x < 9; x++) mark(x, y);
  for (let i = 0; i < size; i++) {
    mark(i, 6);
    mark(6, i);
  }
  if (version >= 2) {
    const p = size - 7;
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        assert.equal(at(p + dx, p + dy), Math.max(Math.abs(dx), Math.abs(dy)) !== 1, "ลาย alignment");
        mark(p + dx, p + dy);
      }
  }

  // อ่านบิตแบบซิกแซกจากขวาล่าง แล้วถอด mask
  const bits = [];
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let i = 0; i < size; i++) {
      const y = upward ? size - 1 - i : i;
      for (const x of [right, right - 1]) {
        if (fn[y][x]) continue;
        bits.push(at(x, y) !== MASKS[mask](x, y));
      }
    }
    upward = !upward;
  }
  const codewords = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | (bits[i + j] ? 1 : 0);
    codewords.push(b);
  }

  // แยกบล็อก (สลับแทรก) แล้วตรวจ Reed-Solomon ของทุกบล็อก
  const [n1, d1, n2, d2, ec] = BLOCKS[version][ecl];
  const sizes = [...new Array(n1).fill(d1), ...new Array(n2).fill(d2)];
  const blocks = sizes.map(() => ({ data: [], ec: [] }));
  let k = 0;
  for (let i = 0; i < Math.max(d1, d2); i++)
    sizes.forEach((s, b) => {
      if (i < s) blocks[b].data.push(codewords[k++]);
    });
  for (let i = 0; i < ec; i++) blocks.forEach((b) => b.ec.push(codewords[k++]));
  for (const b of blocks) assert.deepEqual(b.ec, rsRemainder(b.data, ec), "ec codeword ต้องถูกต้องตาม Reed-Solomon");

  // ถอดข้อมูลโหมด byte
  const data = blocks.flatMap((b) => b.data);
  const stream = data.flatMap((byte) => [7, 6, 5, 4, 3, 2, 1, 0].map((s) => (byte >> s) & 1));
  let pos = 0;
  const read = (n) => {
    let v = 0;
    for (let i = 0; i < n; i++) v = (v << 1) | stream[pos++];
    return v;
  };
  assert.equal(read(4), 0b0100, "ต้องเป็นโหมด byte");
  const len = read(8);
  const bytes = Array.from({ length: len }, () => read(8));
  return { version, ecl, mask, text: new TextDecoder().decode(new Uint8Array(bytes)) };
}

test("QR: เข้ารหัส URL ตัวอย่างแล้วได้เมทริกซ์ขนาดถูกต้อง ลายมุมสามจุดครบ และอ่านกลับได้ข้อความเดิม", () => {
  const m = qrMatrix(SAMPLE_URL);
  const r = decode(m);
  // 59 ไบต์ + ส่วนหัว 2 ไบต์: รุ่น 4 ระดับ M (data 64 ไบต์) เล็กสุดที่พอสำหรับระดับ M ขึ้นไป
  assert.equal(r.version, 4);
  assert.equal(m.length, 33);
  assert.ok(["M", "Q", "H"].includes(r.ecl), "แก้ผิดได้อย่างน้อยระดับ M");
  assert.equal(r.text, SAMPLE_URL);
});

test("QR: URL หลายแบบ (รวม localhost และ path ภาษาไทย) อ่านกลับได้ตรง และใช้ mask หลายแบบ", () => {
  const masks = new Set();
  const urls = [
    "http://localhost:5173/join",
    "https://review.menn.me/review", // QR ของจอรายชื่อ (src/review-screen-logic.js)
    "http://127.0.0.1:8080/join",
    "https://a.workers.dev/join",
    "https://joomhai-workshop.example.workers.dev/join",
    "https://ตัวอย่าง.example/เข้าร่วม",
    ...Array.from({ length: 12 }, (_, i) => `https://x${i}.example/join?n=${"y".repeat(i * 3)}`),
  ];
  for (const url of urls) {
    const r = decode(qrMatrix(url));
    assert.equal(r.text, url);
    masks.add(r.mask);
  }
  assert.ok(masks.size >= 3, "ควรเลือก mask ตามคะแนน ไม่ใช่ค่าตายตัว");
});
