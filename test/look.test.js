// ticket 06: หน้าตาและความสนุก — วงล้อชื่อ โหมดลดการเคลื่อนไหว ชื่อล่าสุดบนจอรอ คำบนหน้าเว็บ ฟอนต์ และสี
// จอเวที/หน้าเข้าร่วมใช้ดีไซน์ YWC21 (src/live.css, src/stage-names.js) ไฮไลต์จอสุ่มเทสต์ใน test/stage-run.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { REEL_MS, REVEAL_LIMIT_MS, nameFit, reelSequence, revealMode, settleWithin } from "../src/reel.js";
import { NAME_BACKLOG_MAX, NAME_COLUMNS, NAME_ROWS, columnOf, nextNameStep, planNameGrid } from "../src/stage-names.js";
import { pairSiteFiles } from "../tools/pair-deploy.mjs";
import { loadAssetsIgnore } from "../tools/assets-ignore.mjs";
import { startServer } from "../tools/serve.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (rel) => readFileSync(join(root, rel), "utf8");

// ตัวสุ่มที่กำหนดได้ (mulberry32) ให้ผลซ้ำได้ทุกครั้ง
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const names = (n) => Array.from({ length: n }, (_, i) => `คน${i + 1}`);

// ---- วงล้อ ----

for (const size of [1, 2, 200]) {
  test(`วงล้อ: รายชื่อ ${size} คน ลำดับที่แสดงจบที่ผู้ได้รางวัลที่ส่งเข้าไปเสมอ`, () => {
    const list = names(size);
    for (let seed = 1; seed <= 50; seed++) {
      const winner = list[(seed * 7) % size];
      const seq = reelSequence(list, winner, { random: seeded(seed) });
      assert.equal(seq.at(-1), winner, `seed ${seed}`);
      assert.ok(seq.length >= 1 && seq.length <= 40, `ความยาว ${seq.length}`);
      for (const name of seq) assert.ok(list.includes(name), `ชื่อ ${name} ไม่อยู่ในรายชื่อ`);
      if (size >= 2) {
        assert.ok(seq.length >= 10, "มีหลายชื่อต้องหมุนจริง");
        for (let i = 1; i < seq.length; i++) assert.notEqual(seq[i], seq[i - 1], "ชื่อติดกันซ้ำ วงล้อดูเหมือนค้าง");
      }
    }
  });
}

test("วงล้อ: ตัวสุ่มคืนค่าขอบ (0 และเกือบ 1) ก็ยังจบที่ผู้ได้รางวัลและไม่พัง", () => {
  for (const r of [() => 0, () => 0.9999999999]) {
    for (const size of [1, 2, 3, 200]) {
      const list = names(size);
      const seq = reelSequence(list, list[size - 1], { random: r });
      assert.equal(seq.at(-1), list[size - 1]);
      assert.ok(seq.every((n) => typeof n === "string"));
    }
  }
});

test("วงล้อ: ชื่อซ้ำกัน หรือผู้ได้รางวัลไม่อยู่ในรายชื่อที่ส่งมา ยังจบที่ผู้ได้รางวัล", () => {
  assert.equal(reelSequence(["มะลิ", "มะลิ", "มะลิ"], "มะลิ", { random: seeded(3) }).at(-1), "มะลิ");
  assert.equal(reelSequence(["ก", "ข"], "ค", { random: seeded(4) }).at(-1), "ค");
  assert.deepEqual(reelSequence([], "ค"), ["ค"]);
});

test("วงล้อ: ใช้เวลาราว 3 วินาที และมีเพดานเวลาที่การแสดงผลต้องจบแน่", () => {
  assert.ok(REEL_MS >= 2500 && REEL_MS <= 3500);
  assert.ok(REVEAL_LIMIT_MS > REEL_MS && REVEAL_LIMIT_MS <= 6000);
});

test("วงล้อไม่ค้าง: งานที่ไม่จบถูกตัดเมื่อครบเวลา งานที่จบก่อนก็จบก่อน", async () => {
  const never = new Promise(() => {});
  const t0 = Date.now();
  assert.equal(await settleWithin(never, 30), "timeout");
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(await settleWithin(Promise.resolve(1), 1000), "done");
  assert.equal(await settleWithin(Promise.reject(new Error("พัง")), 1000), "done");
});

// ---- โหมดการแสดงผล ----

test("ตั้งค่าลดการเคลื่อนไหว → แสดงทันที ไม่มีวงล้อ ไม่สร้าง confetti", () => {
  assert.deepEqual(revealMode({ reducedMotion: true, hidden: false, nameCount: 30 }), { mode: "instant", reel: false, confetti: false });
});

test("โหมดการแสดงผล: ปกติมีวงล้อและ confetti แท็บที่ซ่อนอยู่แสดงทันที ผู้มีสิทธิ์คนเดียวไม่ต้องหมุน", () => {
  assert.deepEqual(revealMode({ reducedMotion: false, hidden: false, nameCount: 30 }), { mode: "reel", reel: true, confetti: true });
  assert.deepEqual(revealMode({ reducedMotion: false, hidden: true, nameCount: 30 }), { mode: "instant", reel: false, confetti: false });
  assert.deepEqual(revealMode({ reducedMotion: false, hidden: false, nameCount: 1 }), { mode: "instant", reel: false, confetti: true });
});

test("ขนาดชื่อ: ชื่อยาวได้ขนาดเล็กลง สระบนล่างของไทยไม่นับเป็นความกว้าง", () => {
  assert.equal(nameFit("มะลิ"), "");
  assert.equal(nameFit("น้ำ"), "");
  assert.equal(nameFit("ABCDEFGHIJKLM"), "is-long");
  assert.equal(nameFit("ABCDEFGHIJKLMNOPQRST"), "is-xlong");
  // 12 ตัวที่กินที่ + วรรณยุกต์/สระบน ไม่ถึง "ยาว"
  assert.equal(nameFit("ปิ่นปิ่นปิ่นปิ่น"), "");
});

// ---- จอรอ: ชื่อล่าสุด 4 คอลัมน์ × 4 แถว ----

const people = (n) => Array.from({ length: n }, (_, i) => ({ id: `L${String(i + 1).padStart(3, "0")}`, name: `คน${i + 1}` }));

test("จอรอ: ชื่อใหม่สลับคอลัมน์ตามหมายเลข และไม่ย้ายคอลัมน์เมื่อมีคนถูกลบ", () => {
  assert.equal(NAME_COLUMNS, 4);
  assert.equal(NAME_ROWS, 4);
  assert.deepEqual(people(6).map((e, i) => columnOf(e, i)), [0, 1, 2, 3, 0, 1]);
  const entries = people(8);
  const before = new Map(planNameGrid(entries).map((s) => [s.id, s.col]));
  const after = planNameGrid(entries.filter((e) => e.id !== "L003"));
  for (const slot of after) assert.equal(slot.col, before.get(slot.id), slot.id);
  // หมายเลขที่ไม่มีเลขใช้ลำดับในรายชื่อแทน
  assert.equal(columnOf({ id: "x" }, 6), 2);
});

test("จอรอ: 40 คน → แสดง 16 ชื่อล่าสุด คอลัมน์ละ 4 ชื่อ แถวล่างใหม่สุด ใหม่สุดคนเดียวเป็นชื่อล่าสุด", () => {
  const entries = people(40);
  const copy = structuredClone(entries);
  const plan = planNameGrid(entries);
  assert.equal(plan.length, 16);
  assert.deepEqual(new Set(plan.map((s) => s.id)), new Set(entries.slice(-16).map((e) => e.id)));
  for (let col = 0; col < 4; col++) {
    const inCol = plan.filter((s) => s.col === col).sort((a, b) => a.pos - b.pos);
    assert.deepEqual(inCol.map((s) => s.pos), [0, 1, 2, 3]);
    // pos 0 (แถวล่าง) คือคนที่เข้าร่วมล่าสุดของคอลัมน์
    const ids = inCol.map((s) => Number(s.id.slice(1)));
    assert.deepEqual(ids, [...ids].sort((a, b) => b - a));
  }
  assert.deepEqual(plan.filter((s) => s.latest).map((s) => s.id), ["L040"]);
  assert.deepEqual(entries, copy, "ต้องไม่แก้รายชื่อที่ส่งเข้าไป");
  assert.deepEqual(planNameGrid([]), []);
});

test("จอรอ: ชื่อเล่นซ้ำกันแยกตามหมายเลข ไม่หายไปไหน", () => {
  const entries = [{ id: "L001", name: "มะลิ" }, { id: "L002", name: "มะลิ" }, { id: "L003", name: "ต้น" }];
  const plan = planNameGrid(entries);
  assert.equal(plan.length, 3);
  assert.deepEqual(plan.filter((s) => s.name === "มะลิ").map((s) => s.id).sort(), ["L001", "L002"]);
});

test("จอรอ: ถามซ้ำโดยไม่มีใครเข้าใหม่ → ไม่มีชื่อไหนเล่นภาพเข้าซ้ำ", () => {
  const entries = people(12);
  const step = nextNameStep(entries, entries);
  assert.equal(step.added, null);
  assert.deepEqual(step.next.map((e) => e.id), entries.map((e) => e.id));
});

test("จอรอ: เข้ามาพร้อมกัน 3 คน → ขึ้นทีละชื่อตามลำดับที่เข้าร่วม", () => {
  const entries = people(8);
  let shown = entries.slice(0, 5);
  const order = [];
  for (;;) {
    const step = nextNameStep(shown, entries);
    if (!step.added) break;
    order.push(step.added);
    assert.equal(step.next.length, shown.length + 1, "เพิ่มทีละหนึ่งชื่อ");
    shown = step.next;
  }
  assert.deepEqual(order, ["L006", "L007", "L008"]);
});

test("จอรอ: คิวยาว (เช่นเปิดจอทีหลัง 30 คน) ข้ามชื่อเก่าในคิว ภาพเข้าไม่เกินเพดาน", () => {
  const entries = people(30);
  let shown = [];
  let animated = 0;
  for (;;) {
    const step = nextNameStep(shown, entries);
    if (!step.added) break;
    animated++;
    shown = step.next;
  }
  assert.equal(animated, NAME_BACKLOG_MAX);
  assert.equal(shown.length, 30);
});

test("จอรอ: ชื่อที่ถูกลบหายทันที ชื่อที่เหลือไม่เล่นภาพเข้าซ้ำ", () => {
  const entries = people(4);
  const step = nextNameStep(entries, entries.filter((e) => e.id !== "L002"));
  assert.equal(step.added, null);
  assert.deepEqual(step.next.map((e) => e.id), ["L001", "L003", "L004"]);
});

test("จอรอ: CSS ลอยขึ้นด้วย transition ประกายปิดเมื่อลดการเคลื่อนไหว ชื่อยาวตัดด้วย … และจอสาธารณะไม่มีป้ายต้องใช้ลิงก์วิทยากรเพื่อดูชื่อ", () => {
  const css = read("src/live.css");
  assert.match(css, /\.name-grid li\s*\{[^}]*transform:\s*translateY\(calc\(var\(--pos[^}]*transition:/);
  assert.match(css, /\.guest-name\s*\{[^}]*text-overflow:\s*ellipsis/);
  assert.match(css, /@keyframes guest-glint/);
  assert.match(css, /prefers-reduced-motion: reduce\)\s*\{[^}]*\.name-sparkles/);
  assert.match(read("src/style.css"), /prefers-reduced-motion: reduce\)\s*\{\s*\*\s*\{[^}]*animation: none !important/);
  const js = read("src/stage.js");
  assert.doesNotMatch(js, /เพื่อดูรายชื่อ/);
  assert.match(js, /renderPublic/);
  // วาดชื่อที่ stage-names.js ที่เดียว ไม่สร้างใหม่ทั้งรายการทุกรอบถาม
  assert.doesNotMatch(js, /\$\("names"\)\.replaceChildren/);
  assert.doesNotMatch(read("src/stage-names.js"), /innerHTML|insertAdjacentHTML|outerHTML/);
});

// ---- คำบนหน้าเว็บและไฟล์ต้องห้าม ----

function walk(dir) {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((d) => {
    if (d.name === ".git" || d.name === "node_modules") return [];
    const rel = dir ? `${dir}/${d.name}` : d.name;
    return d.isDirectory() ? [rel, ...walk(rel)] : [rel];
  });
}

test('ทั้ง repo: หน้าเว็บไม่มีคำว่า "ผู้ร่วมลุ้น" และไม่มีไฟล์ชื่อ maledpan / mascot / wordmark', () => {
  const all = walk("");
  const pages = all.filter((rel) => /^[^/]+\.html$|^src\/.*\.(js|css|html)$/.test(rel));
  assert.ok(pages.includes("stage.html") && pages.includes("src/app.js"));
  assert.deepEqual(pages.filter((rel) => read(rel).includes("ผู้ร่วมลุ้น")), []);
  assert.deepEqual(all.filter((rel) => /maledpan|mascot|wordmark/i.test(rel.split("/").at(-1))), []);
});

test("หน้าเว็บใช้เลขรอบและไม่มีตัวเลือกประเภทรอบ", () => {
  const stage = read("stage.html");
  for (const word of ["ผู้ร่วมสนุก", "ผู้มีสิทธิ์ลุ้นรอบถัดไป", "สุ่มรอบ 1", "สแกนเพื่อลุ้นรางวัล"]) assert.ok(stage.includes(word), word);
  for (const page of [stage, read("index.html"), read("present.html")]) {
    assert.doesNotMatch(page, /รอบซ้อม|รอบจริง|id="round-kind"/);
  }
  assert.ok(read("index.html").includes("ผู้มีสิทธิ์ลุ้นรอบถัดไป"));
  assert.ok(read("src/stage-draw.js").includes("ผู้ได้รางวัล"));
});

test("จอเวที: ข้อความเมื่อโหลดสคริปต์ไม่ได้ใช้ได้ทั้งบนเว็บจริง ไม่ได้บอกให้รัน npm start อย่างเดียว", () => {
  const note = read("stage.html").match(/<p class="boot-note"[^>]*>([\s\S]*?)<\/p>/)[1];
  assert.match(note, /โหลดหน้าใหม่/);
});

// ---- ฟอนต์ ----

const cssFiles = ["src/style.css", "src/live.css", "src/not-found.css"];

test("ฟอนต์: ทุก url() ใน CSS ชี้ไฟล์ใน repo ที่มีจริง ไม่โหลดจากเน็ต", () => {
  for (const css of cssFiles) {
    for (const [, raw] of read(css).matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
      assert.doesNotMatch(raw, /^(https?:)?\/\//, `${css}: ${raw}`);
      if (raw.startsWith("data:")) continue;
      assert.ok(existsSync(join(root, "src", raw)), `${css}: ไม่มีไฟล์ ${raw}`);
    }
  }
  for (const page of ["index.html", "runner.html", "join.html", "stage.html", "404.html"]) {
    assert.doesNotMatch(read(page), /(href|src)=["'](https?:)?\/\//, `${page} โหลดจากเน็ต`);
  }
});

test("ฟอนต์: ไฟล์ฟอนต์ทุกไฟล์มีสัญญาอนุญาต OFL อยู่ข้างกัน และเป็น woff2 จริง", () => {
  const fonts = walk("src").filter((rel) => /\.(woff2?|ttf|otf)$/i.test(rel));
  assert.ok(fonts.length > 0, "ไม่มีไฟล์ฟอนต์");
  for (const rel of fonts) {
    const dir = rel.split("/").slice(0, -1).join("/");
    const licence = read(`${dir}/OFL.txt`);
    assert.match(licence, /SIL OPEN FONT LICENSE Version 1\.1/);
    assert.equal(readFileSync(join(root, rel)).subarray(0, 4).toString("latin1"), "wOF2", rel);
    // ยกเว้นฟอนต์แปรน้ำหนักของแบบรีวิว (ไฟล์เดียวครบ 100–900 ไทยและละติน ขนาดตาม handoff 71,616 ไบต์)
    const limit = rel === "src/review-assets/SeedLoopless-VF-th-latn.2.woff2" ? 75_000 : 60_000;
    assert.ok(statSync(join(root, rel)).size < limit, `${rel} ใหญ่เกิน`);
  }
});

test("ฟอนต์ดีไซน์ YWC21: Chonburi 400 และ Anuphan 400–700 อยู่ใน repo พร้อม OFL ใช้ทั้งจอเวที/หน้าเข้าร่วมและหน้าโจทย์", async (t) => {
  const css = read("src/live.css");
  assert.match(css, /font-family:\s*"Chonburi";[^}]*font-weight:\s*400;[^}]*url\("stage-fonts\/chonburi\//);
  assert.match(css, /font-family:\s*"Anuphan";[^}]*font-weight:\s*400 700;[^}]*url\("stage-fonts\/anuphan\//);
  assert.match(read("src/stage-fonts/chonburi/OFL.txt"), /Cadson Demak/);
  assert.match(read("src/stage-fonts/anuphan/OFL.txt"), /Anuphan Project Authors/);
  // หน้าโจทย์ (index/runner) ไม่โหลด live.css ใช้ฟอนต์ชุดเดียวกันผ่าน src/style.css (Kanit ยังประกาศไว้ในชั้นพื้นฐาน)
  for (const page of ["index.html", "runner.html"]) assert.doesNotMatch(read(page), /live\.css|stage-fonts/, page);
  assert.match(read("src/style.css"), /font-family: "Kanit"/);
  for (const page of ["stage.html", "join.html"]) assert.match(read(page), /href="src\/live\.css"/, page);
  const fonts = walk("src/stage-fonts").filter((rel) => !statSync(join(root, rel)).isDirectory());
  const total = fonts.filter((rel) => rel.endsWith(".woff2")).reduce((sum, rel) => sum + statSync(join(root, rel)).size, 0);
  assert.ok(total < 120_000, `ฟอนต์จอเวทีรวม ${total} ไบต์`);
  // Worker กลาง Worker ของคู่ (หน้าโจทย์ใช้ฟอนต์ชุดนี้) และเซิร์ฟเวอร์ในเครื่องเสิร์ฟ
  const pair = pairSiteFiles(walk(""));
  const ignored = loadAssetsIgnore(root);
  for (const rel of fonts) {
    assert.equal(pair.includes(rel), true, `Worker ของคู่ไม่เสิร์ฟ ${rel}`);
    assert.equal(ignored(rel), false, `.assetsignore ตัด ${rel}`);
  }
  const { server, url } = await startServer({ root, port: 0, host: "127.0.0.1", hostKey: "look-test-key-1234", log: false });
  t.after(() => new Promise((done) => server.close(done)));
  for (const rel of fonts) {
    const res = await fetch(`${url}/${rel}`);
    assert.equal(res.status, 200, rel);
    await res.arrayBuffer();
  }
});

test("ฟอนต์: Worker ของคู่ Worker กลาง และเซิร์ฟเวอร์ในเครื่องเสิร์ฟไฟล์ฟอนต์และสัญญาอนุญาต", async (t) => {
  const fonts = walk("src/fonts").filter((rel) => !statSync(join(root, rel)).isDirectory());
  assert.ok(fonts.includes("src/fonts/OFL.txt"));
  const pair = pairSiteFiles(walk(""));
  const ignored = loadAssetsIgnore(root);
  for (const rel of fonts) {
    assert.ok(pair.includes(rel), `Worker ของคู่ไม่เสิร์ฟ ${rel}`);
    assert.equal(ignored(rel), false, `.assetsignore ตัด ${rel}`);
  }
  const { server, url } = await startServer({ root, port: 0, host: "127.0.0.1", hostKey: "look-test-key-1234", log: false });
  t.after(() => new Promise((done) => server.close(done)));
  for (const rel of fonts) {
    const res = await fetch(`${url}/${rel}`);
    assert.equal(res.status, 200, rel);
    assert.equal(res.headers.get("content-type").split(";")[0], rel.endsWith(".woff2") ? "font/woff2" : "text/plain", rel);
    await res.arrayBuffer();
  }
});

// ---- สี ----

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

function tokens() {
  const rootBlock = read("src/style.css").match(/:root\s*\{([\s\S]*?)\}/)[1];
  return Object.fromEntries([...rootBlock.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map(([, k, v]) => [k, v.toUpperCase()]));
}

test("สี: โทเคนตรงกับ spec และตัวอักษรบนพื้นม่วง พื้นเหลือง พื้นอ่อน ผ่าน WCAG AA", () => {
  const c = tokens();
  assert.equal(c.purple, "#4B2AE6");
  assert.equal(c.winner, "#FFC928");
  assert.equal(c.navy, "#262369");
  assert.equal(c.bg, "#F4F0FF");
  assert.equal(c.lavender, "#8A75FB");
  assert.equal(c["purple-deep"], "#2F17BB");
  const pairs = [
    ["#FFFFFF", c.purple, "ขาวบนม่วง"],
    ["#FFFFFF", c["purple-deep"], "ขาวบนม่วงเข้ม"],
    [c.navy, c.winner, "กรมท่าบนเหลือง"],
    [c.navy, c.bg, "กรมท่าบนพื้น"],
    [c.navy, "#FFFFFF", "กรมท่าบนขาว"],
    [c.purple, "#FFFFFF", "ม่วงบนขาว (ลิงก์ ปุ่มรอง)"],
    [c.purple, c.bg, "ม่วงบนพื้น"],
    [c.muted, "#FFFFFF", "ตัวอักษรรองบนขาว"],
    [c.muted, c.bg, "ตัวอักษรรองบนพื้น"],
  ];
  for (const [fg, bg, label] of pairs) assert.ok(contrast(fg, bg) >= 4.5, `${label}: ${contrast(fg, bg).toFixed(2)}`);
});

test("สี: เหลือง #FFC928 ใช้กับผู้ได้รางวัลเท่านั้น (ทุกกฎ CSS ที่ใช้สีนี้เป็นของผู้ได้รางวัล มงกุฎ หรือ confetti)", () => {
  for (const css of cssFiles) {
    const text = read(css).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, selector, body] of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!/#ffc928|var\(--winner\)/i.test(body)) continue;
      if (/^\s*:root\s*$/.test(selector)) continue;
      for (const part of selector.split(",")) {
        assert.match(part, /winner|crown|confetti/, `${css}: "${part.trim()}" ใช้สีเหลืองผู้ได้รางวัล`);
      }
    }
    assert.doesNotMatch(text.replace(/:root\s*\{[\s\S]*?\}/, ""), /#ffc928/i, `${css}: ใช้ค่าสีเหลืองตรง ๆ แทน var(--winner)`);
  }
});

test("ไม่มีเสียง: หน้าเว็บไม่มี audio และไม่เล่นเสียง", () => {
  for (const rel of walk("").filter((r) => /^[^/]+\.html$|^src\/[^/]+\.js$/.test(r))) {
    assert.doesNotMatch(read(rel), /<audio|new Audio\(|AudioContext/, rel);
  }
});

test("จอเวที: ป้าย กำลังใช้ อยู่บนแถบหัวจอ (เห็นโดยไม่ต้องเลื่อน และไม่ถูกการแสดงผลเต็มจอบัง) เฉพาะเมื่อเปิดด้วยลิงก์วิทยากร", () => {
  const html = read("stage.html");
  const header = html.split("<header")[1].split("</header>")[0];
  assert.match(header, /id="stage-code-badge"[^>]*>[^<]*กำลังใช้:\s*<b id="stage-code-badge-label">โค้ดเดิม<\/b>/);
  // ป้ายเดิมในแผงโค้ดยังอยู่ (id ไม่เปลี่ยน)
  assert.match(html, /id="pair-code-banner"/);
  assert.match(html, /id="pair-code-current"/);
  // ป้ายบนหัวจอถูกเขียนพร้อมป้ายในแผง (ข้อความล้วน)
  const js = read("src/stage-pair-code.js");
  assert.match(js, /\$\("stage-code-badge-label"\)\.textContent = /);
  const css = read("src/live.css");
  // ซ่อนไว้ก่อน แสดงเมื่อแผงวิทยากรแสดง (หน้าสาธารณะไม่มีป้ายนี้) และลอยเหนือการแสดงผลเต็มจอ
  assert.match(css, /\.stage-code-badge\s*\{[^}]*display:\s*none/);
  assert.match(css, /body:has\(#draw-area:not\(\[hidden\]\)\)\s+\.stage-code-badge\s*\{[^}]*display:/);
  assert.match(css, /\.stage-page\.is-showing \.stage-code-badge\s*\{[^}]*position:\s*fixed[^}]*z-index:\s*9[5-9]\d/);
});

test("ดีไซน์ YWC21: สีของจอเวที/หน้าเข้าร่วมตรง theme.md QR ดำล้วนบนขาวล้วน และตัวอักษรบนพื้นกรมท่าผ่าน WCAG AA", () => {
  const css = read("src/live.css");
  const block = css.match(/\.stage-page, \.join-page \{([\s\S]*?)\}/)[1];
  const c = Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map(([, k, v]) => [k, v.toUpperCase()]));
  assert.equal(c.night, "#030818");
  assert.equal(c.deep, "#061027");
  assert.equal(c.ink, "#0B1C46");
  assert.equal(c.gold, "#F1D78D");
  assert.equal(c["gold-soft"], "#EFDEB0");
  assert.equal(c.paper, "#F6F8FF");
  assert.equal(c.mist, "#B9C2D9");
  assert.match(block, /--hairline:\s*#ECD38B44/i);
  for (const [fg, bg, label] of [[c.gold, c.night, "ทองบนกรม"], [c.paper, c.deep, "ขาวบนกรม"], [c.mist, c.deep, "เทาฟ้าบนกรม"], [c["on-gold"] ?? "#192851", c.gold, "ตัวอักษรบนแถบทอง"]]) {
    assert.ok(contrast(fg, bg) >= 4.5, `${label}: ${contrast(fg, bg).toFixed(2)}`);
  }
  const stage = read("src/stage.js");
  assert.match(stage, /bg\.setAttribute\("fill", "#fff"\)/);
  assert.match(stage, /path\.setAttribute\("fill", "#000"\)/);
  assert.match(css, /\.qr-box\s*\{[^}]*background:\s*#FFFFFF/);
  // แสงวิ่งรอบกรอบและคลื่นหลัง QR เป็นเลเยอร์แยก อยู่หลังรหัส (z-index ติดลบ) ขยับด้วย transform/opacity เท่านั้น
  const light = css.slice(css.indexOf(".qr-light {"), css.indexOf("/* ---- หน้าควบคุมการจับรางวัล"));
  assert.match(light, /\.qr-pulses \{[^}]*z-index:\s*-3/);
  assert.match(light, /\.qr-trace \{[^}]*z-index:\s*-1/);
  // เลเยอร์เจาะช่องตรงกล่องขาว (mask exclude) จึงไม่มีแสงหรือคลื่นบนรหัสหรือขอบขาว แม้วางไว้เหนือกล่อง
  assert.match(light, /\.qr-light \{[^}]*mask:[^;]*exclude/);
  assert.match(light, /@keyframes qr-trace/);
  assert.match(light, /@keyframes qr-pulse/);
  for (const [, body] of light.matchAll(/@keyframes [\w-]+ \{([\s\S]*?\})\s*\}/g)) {
    for (const [, prop] of body.matchAll(/([\w-]+):/g)) assert.ok(["transform", "opacity"].includes(prop), `keyframes ใช้ ${prop}`);
  }
  assert.match(light, /\.stage-page\.is-showing[^{]*\{\s*animation-play-state:\s*paused/);
  assert.doesNotMatch(css, /\.qr-rings/);
  assert.match(css, /prefers-reduced-motion: reduce\)\s*\{[^}]*\.qr-light[^}]*display:\s*none/);
  assert.match(read("stage.html"), /<div class="qr-light" aria-hidden="true">/);
});

test("ดีไซน์ YWC21 ของหน้าโจทย์: index/runner ใช้โทเคนและ @font-face ชุดเดียวกับ src/live.css ทุกค่า ไม่มีชุดสีที่สาม", () => {
  const live = read("src/live.css");
  const style = read("src/style.css");
  const hexTokens = (block) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6,8})\s*;/g)].map(([, k, v]) => [k, v.toUpperCase()]));
  const liveTokens = hexTokens(live.match(/\.stage-page, \.join-page \{([\s\S]*?)\}/)[1]);
  const block = style.match(/\.home-page, \.runner-page \{([\s\S]*?)\n\}/)[1];
  const styleTokens = hexTokens(block);
  for (const [k, v] of Object.entries(liveTokens)) assert.equal(styleTokens[k], v, `--${k}`);
  // โทเคนที่เพิ่มเฉพาะหน้าจับรางวัล/หน้ารันเคส (theme.md หัวข้อ "หน้าจับรางวัลและหน้ารันเคส" ดีไซน์ v12) อยู่ในบล็อกเดียวกัน
  const added = { "control-edge": "#858EAE", "panel-edge": "#34466E", pass: "#B8E8CE", "pass-bg": "#142F37", "fail-bg": "#2E1C30" };
  for (const [k, v] of Object.entries(added)) assert.equal(styleTokens[k], v, `--${k}`);
  assert.match(block, /--fail:\s*var\(--alert\);/);
  // นอกจากชุดของ live.css และโทเคนที่เพิ่ม ไม่มีสีโทเคนอื่นในบล็อก
  assert.deepEqual(Object.keys(styleTokens).filter((k) => !(k in liveTokens) && !(k in added)), []);
  const fontVar = (text, name) => text.match(new RegExp(`--${name}:\\s*([^;]+);`))[1].replace(/\s+/g, " ");
  assert.equal(fontVar(block, "font"), fontVar(live, "font"));
  assert.equal(fontVar(block, "display"), fontVar(live, "display"));
  const faces = (text) => [...text.matchAll(/@font-face \{[^}]*"(?:Anuphan|Chonburi)"[^}]*\}/g)].map(([m]) => m.replace(/\s+/g, " "));
  assert.equal(faces(live).length, 4);
  assert.deepEqual(faces(style), faces(live));
  assert.match(read("index.html"), /<body class="home-page">/);
  assert.match(read("runner.html"), /<body class="runner-page">/);
  for (const page of ["index.html", "runner.html", "stage.html", "join.html"]) {
    assert.match(read(page), /<meta name="theme-color" content="#030818">/, page);
  }
});

test("ไอคอนแท็บ: ทุกหน้าและหน้า 404 ใช้ /favicon.svg (พาธจากราก) ไฟล์เป็น SVG ไม่โหลดจากเน็ต", () => {
  for (const page of ["index.html", "runner.html", "stage.html", "join.html", "404.html"]) {
    const head = read(page).split("</head>")[0];
    assert.match(head, /<link rel="icon" type="image\/svg\+xml" href="\/favicon\.svg">/, page);
  }
  const svg = read("favicon.svg");
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.doesNotMatch(svg.replace('xmlns="http://www.w3.org/2000/svg"', ""), /https?:|<script|href=/);
  assert.match(read("404.html"), /<meta name="theme-color" content="#030818">/);
});
