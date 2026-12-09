// ตรวจเอกสารของคาบ: แผนคาบรวม 90 นาที ลิงก์ภายในไม่เสีย คำต้องห้าม และ prompt/การ์ดยังอ้างไฟล์โจทย์
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sampleEntries, sampleHistory } from "../src/data.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(join(root, rel), "utf8");

// คู่มือสามไฟล์ที่ ticket 04 เขียน ยกเว้นเฉพาะ branch ที่ยังไม่มีคู่มือเลยสักไฟล์
// ถ้ามีไฟล์ใดไฟล์หนึ่งแล้ว (merge ticket 04 แล้ว) ทั้งสามไฟล์ต้องมีจริง ลิงก์ไปไฟล์ที่หายจึงตก
const GUIDE_FILES = ["docs/deploy-guide.md", "docs/deploy-your-own.md", "docs/admin.md"];
const PENDING_FILES = new Set(
  GUIDE_FILES.some((rel) => existsSync(join(root, rel))) ? [] : GUIDE_FILES,
);

function markdownFiles(dirRel) {
  const out = [];
  for (const name of readdirSync(join(root, dirRel))) {
    const rel = join(dirRel, name);
    if (statSync(join(root, rel)).isDirectory()) out.push(...markdownFiles(rel));
    else if (name.endsWith(".md")) out.push(rel);
  }
  return out.sort();
}

const allDocs = ["README.md", "CONTEXT.md", ...markdownFiles("docs")];
const promptsAndCards = [...markdownFiles("docs/prompts"), ...markdownFiles("docs/cards")];

const toMinutes = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

function timetable() {
  const plan = read("docs/class-plan.md");
  const section = plan.split("## ลำดับเวลา")[1]?.split("\n## ")[0] ?? "";
  return section
    .split("\n")
    .map((line) => line.match(/^\|\s*(\d{2}:\d{2})\s*\|\s*(\d+)\s*\|/))
    .filter(Boolean)
    .map(([, start, minutes]) => ({ start: toMinutes(start), minutes: Number(minutes) }));
}

test("แผนคาบ: นาทีรวม 90 และเวลาเริ่มต่อกันตั้งแต่ 13:00 ถึง 14:30", () => {
  const rows = timetable();
  assert.ok(rows.length >= 5, "อ่านตารางลำดับเวลาไม่ได้");
  assert.equal(rows.reduce((sum, r) => sum + r.minutes, 0), 90);
  assert.equal(rows[0].start, toMinutes("13:00"));
  for (let i = 1; i < rows.length; i++) {
    assert.equal(rows[i].start, rows[i - 1].start + rows[i - 1].minutes, `แถวที่ ${i + 1} เริ่มไม่ต่อจากแถวก่อน`);
  }
  const last = rows.at(-1);
  assert.equal(last.start + last.minutes, toMinutes("14:30"));
});

test("แผนคาบ: ผู้ได้รางวัลต้นคาบอยู่ในประวัติจริงถึงท้ายคาบ และมีทางสำรองทั้งสองทาง", () => {
  const plan = read("docs/class-plan.md");
  assert.match(plan, /ผู้ได้รางวัลต้นคาบ[^\n]*อยู่ในประวัติจริง[^\n]*ท้ายคาบ/);
  assert.match(plan, /ลองสุ่ม 20 ครั้ง/);
  assert.match(plan, /ใช้โค้ดของ team-NN/);
  assert.match(plan, /push[^\n]*ไม่ได้[^\n]*ลิงก์แชร์/);
  assert.match(plan, /ช่องวางโค้ด/);
  assert.match(plan, /\/stage#key=/, "แผนคาบต้องบอกรูปลิงก์วิทยากร");
  assert.match(plan, /cases\/example\.json[^\n]*ห้ามลบ/, "แผนคาบต้องบอกว่า cases/example.json ห้ามลบ");
  assert.match(plan, /เคสตก[^\n]*Worker ของคู่ไม่เปลี่ยน/, "แผนคาบต้องบอกว่าเคสที่ตกกั้น deploy ของคู่");
  assert.match(plan, /## ถ้าเวลาไม่พอ/);
  assert.match(plan, /## เตรียมก่อนคาบ/);
});

test("ลิงก์ภายในทุกลิงก์ใน README และ docs ชี้ไฟล์ที่มีอยู่จริง", () => {
  const broken = [];
  for (const file of allDocs) {
    const text = read(file);
    for (const [, target] of text.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      if (/^(https?:|mailto:|#)/.test(target)) continue;
      const path = decodeURI(target.split("#")[0]);
      const rel = relative(root, resolve(root, dirname(file), path));
      if (existsSync(join(root, rel)) || PENDING_FILES.has(rel)) continue;
      broken.push(`${file} → ${target}`);
    }
  }
  assert.deepEqual(broken, []);
});

test("เอกสารไม่มีคำต้องห้ามและไม่ลิงก์ไป joomhai.com", () => {
  // CONTEXT.md นิยามว่า "ผู้ร่วมสนุก" ใช้แทนคำเดิม และ ADR 0002 บันทึกทางที่ไม่เลือก จึงยกเว้นคำนั้นในไฟล์นั้น
  const allowed = {
    "CONTEXT.md": ["ผู้ร่วมลุ้น"],
    "docs/adr/0002-one-worker-serves-everything.md": ["GitHub Pages"],
  };
  const banned = ["sumhai", "สุ่มให้", "GitHub Pages", "ผู้ร่วมลุ้น", "joomhai.com"];
  const found = [];
  for (const file of allDocs) {
    const text = read(file).toLowerCase();
    for (const word of banned) {
      if ((allowed[file] ?? []).includes(word)) continue;
      if (text.includes(word.toLowerCase())) found.push(`${file}: ${word}`);
    }
  }
  assert.deepEqual(found, []);
});

test("เอกสารไม่มีอีเมล", () => {
  // โดเมนท้ายสุดต้องเป็นตัวอักษร จึงไม่จับเลขรุ่นแบบ wrangler@4.171.0 ในคู่มือผู้ดูแล
  const found = allDocs.filter((file) => /[\w.+-]+@(?:[\w-]+\.)+[A-Za-z]{2,}\b/.test(read(file)));
  assert.deepEqual(found, []);
});

test("prompt ทั้งห้าและการ์ดทุกใบยังอ้าง src/eligibility.js", () => {
  assert.equal(markdownFiles("docs/prompts").length, 5);
  const missing = promptsAndCards.filter((file) => !read(file).includes("src/eligibility.js"));
  assert.deepEqual(missing, []);
});

test("README อธิบายรูปข้อมูล Entry และ Round ที่โค้ดได้รับ", () => {
  const entryKeys = Object.keys(sampleEntries[0]);
  const roundKeys = Object.keys(sampleHistory[0]);
  const readme = read("README.md");
  for (const key of [...entryKeys, ...roundKeys, "expectEligibleIds"]) assert.ok(readme.includes(key), `ไม่มี ${key}`);
  for (const value of ['"active"', '"withdrawn"', '"real"']) assert.ok(readme.includes(value), `ไม่มี ${value}`);
  assert.doesNotMatch(readme, /"rehearsal"|รอบซ้อม/);
  assert.match(read("docs/cards/rule-change-multiple-winners.md"), /winnerId.*roundNo/);
});

test("พรอมต์ในสไลด์และคู่มือตรงกันและใช้ประวัติแบบไม่ระบุประเภทรอบ", () => {
  const slides = read("present.html");
  for (const [section, file] of [["spec", "1-spec"], ["fix", "2-fix"], ["tests", "3-tests"], ["review", "4-review"]]) {
    const slidePrompt = slides.match(new RegExp(`data-sheet="${section}"[^>]*>.*?<pre>([\\s\\S]*?)</pre>`))?.[1].replaceAll("&quot;", '"').replaceAll("&gt;", ">");
    const docPrompt = read(`docs/prompts/${file}.md`).split("\n```")[1]?.slice("text\n".length);
    assert.ok(slidePrompt && docPrompt, `ไม่มีพรอมต์ ${section}`);
    assert.equal(slidePrompt, docPrompt);
    assert.doesNotMatch(slidePrompt, /\b(?:kind|real|rehearsal)\b|รอบซ้อม|รอบจริง/);
    assert.doesNotMatch(slidePrompt, /เรา/);
  }
  assert.ok(read("docs/prompts/2-fix.md").includes(read("src/eligibility.original.js").split("\nexport function")[1].trim()));
});

test("คู่มือผู้ดูแล: ลำดับงานครบและเรียงถูก deploy Worker กลาง → secret สองตัว → ลิงก์วิทยากร → สร้างคู่ → เชิญ → เก็บกวาด", () => {
  const admin = read("docs/admin.md");
  const runbook = admin.split("## ลำดับงานของผู้ดูแล")[1]?.split("\n## ")[0] ?? "";
  assert.ok(runbook, "admin.md ต้องมีหัวข้อ ## ลำดับงานของผู้ดูแล");
  const steps = [
    /wrangler@4\.171\.0 deploy(?! --config wrangler\.pair)/,
    /secret put HOST_KEY/,
    /secret put PAIR_URL_TEMPLATE/,
    /\/stage#key=/,
    /setup-pairs\.mjs/,
    /Collaborators/,
    /เก็บกวาดหลังจบค่าย/,
  ];
  let at = -1;
  for (const re of steps) {
    const m = runbook.slice(at + 1).search(re);
    assert.ok(m >= 0, `ลำดับงานไม่มี ${re} หลังขั้นก่อนหน้า`);
    at += 1 + m;
  }
  assert.match(runbook, /แท็บเดียว/, "ต้องบอกให้เปิดจอเวทีแท็บเดียว (กันบันทึกรอบซ้ำ)");
  // ตัวแปรและคำสั่งในคู่มือตรงกับโค้ด
  for (const name of ["HOST_KEY", "PAIR_URL_TEMPLATE", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"]) assert.ok(admin.includes(name), name);
  const name = read("wrangler.jsonc").match(/"name":\s*"([^"]+)"/)[1];
  assert.ok(runbook.includes(`${name}.<subdomain>.workers.dev`), "ลิงก์ในคู่มือต้องใช้ชื่อ Worker กลางจาก wrangler.jsonc");
});

test("แผนคาบ: ทางสำรองที่เปิดเซิร์ฟเวอร์ให้เครื่องอื่นเข้าไม่ใช้ dev-host-key (เซิร์ฟเวอร์สุ่มกุญแจใหม่เมื่อไม่ใช่ localhost)", () => {
  const plan = read("docs/class-plan.md");
  for (const line of plan.split("\n").filter((l) => l.includes("HOST=0.0.0.0"))) {
    assert.doesNotMatch(line, /<IP[^\n]*dev-host-key/, line);
  }
  assert.match(plan, /แท็บเดียว/, "แผนคาบต้องบอกให้เปิดจอเวทีแท็บเดียว");
});

// ---- รายชื่อสมมติใช้ชื่อเล่น (เจ้าของสั่ง 7 ธ.ค.): หมายเลข สถานะ และประวัติเดิม ผลของโจทย์จึงไม่เปลี่ยน ----

test("รายชื่อสมมติ: 12 คนเป็นชื่อเล่น หมายเลขและสถานะเดิม P003/P009 ชื่อเล่นซ้ำกัน", () => {
  assert.deepEqual(
    sampleEntries.map((e) => `${e.id}:${e.status}`),
    ["P001", "P002", "P003", "P004", "P005", "P006", "P007", "P008", "P009", "P010", "P011", "P012"].map(
      (id) => `${id}:${id === "P008" ? "withdrawn" : "active"}`,
    ),
  );
  for (const { name } of sampleEntries) assert.match(name, /^\S{1,20}$/u, `ชื่อเล่นไม่มีนามสกุล: ${name}`);
  const byId = Object.fromEntries(sampleEntries.map((e) => [e.id, e.name]));
  assert.equal(byId.P003, byId.P009, "การ์ดต่อยอด: ชื่อเล่นเดียวกัน คนละหมายเลข");
  assert.equal(new Set(sampleEntries.map((e) => e.name)).size, 11);
  assert.deepEqual(
    sampleHistory.map((r) => [r.roundNo, r.kind, r.winnerId]),
    [
      [1, "real", "P002"],
      [2, "real", "P003"],
    ],
  );
  for (const r of sampleHistory) assert.equal(r.winnerName, byId[r.winnerId]);
});

test("รายชื่อสมมติ: ไม่เหลือชื่อ-นามสกุลเดิมในข้อมูล เคสตัวอย่าง คำอธิบายในโค้ด prompt และการ์ด", () => {
  const OLD = ["กมลชนก", "ธนากร", "สมชาย", "วรรณา", "ปิยะพงษ์", "นภัสสร", "อนุชา", "กัญญา", "ศิริพร", "ภาณุวัฒน์", "มณีรัตน์", "ชื่อ นามสกุล", "ชื่อ-นามสกุล"];
  const files = ["src/data.js", "cases/example.json", "src/eligibility.js", "src/eligibility.original.js", ...allDocs];
  for (const rel of files) for (const old of OLD) assert.ok(!read(rel).includes(old), `${rel} ยังมี "${old}"`);
  const card = read("docs/cards/extension-same-name.md");
  assert.match(card, /"บอส" สองคน/);
  assert.match(card, /P003/);
  assert.match(card, /P009/);
});
