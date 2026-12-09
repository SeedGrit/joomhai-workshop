// หน้าแรกเวิร์กชอป (v13): Worker กลางเสิร์ฟ workshop.html ที่ / และหน้าจับรางวัล index.html ที่ /draw
// Worker ของคู่ไม่เปลี่ยน (/ ยังเป็น index.html และไม่มี workshop.html) ลิงก์ GitHub ตั้งที่ data-repository ที่เดียว
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CENTRAL_ROUTES, centralRoute } from "../worker/central-routes.js";
import { buildPairSite, pairSiteFiles } from "../tools/pair-deploy.mjs";
import { startServer } from "../tools/serve.mjs";
import { fileLink, repositoryUrl, showRepositoryLinks } from "../src/workshop-files.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (rel) => readFileSync(join(root, rel), "utf8");
const HOME = read("workshop.html");
const DRAW = read("index.html");

function walk(dir) {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((d) => {
    const rel = dir ? `${dir}/${d.name}` : d.name;
    if (d.name.startsWith(".") || d.name === "node_modules") return [];
    return d.isDirectory() ? walk(rel) : [rel];
  });
}

// ---- ตารางทางเข้าและ wrangler.jsonc ----

test("ทางเข้าหน้า: / = หน้าแรก /draw = หน้าจับรางวัล ทางอื่น redirect ไปสองพาธนี้ /api/* และพาธอื่นไม่เกี่ยว", () => {
  assert.deepEqual(centralRoute("/"), { rewrite: "/workshop" });
  assert.deepEqual(centralRoute("/draw"), { rewrite: "/" });
  for (const path of ["/draw/", "/index", "/index.html"]) assert.deepEqual(centralRoute(path), { redirect: "/draw" }, path);
  for (const path of ["/workshop", "/workshop.html"]) assert.deepEqual(centralRoute(path), { redirect: "/" }, path);
  for (const path of ["/api/state", "/api/join", "/join", "/stage", "/runner", "/runner.html", "/404", "/nope", "/drawx", "/src/app.js", "/constructor", "/__proto__"]) {
    assert.equal(centralRoute(path), null, path);
  }
});

test("wrangler.jsonc: run_worker_first = /api/* และทุกพาธในตารางทางเข้า ส่วนค่าอื่นของ assets ไม่เปลี่ยน", () => {
  const text = read("wrangler.jsonc");
  const config = JSON.parse(text.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n"));
  assert.deepEqual(config.assets.run_worker_first, ["/api/*", ...Object.keys(CENTRAL_ROUTES)]);
  assert.equal(config.assets.html_handling, "auto-trailing-slash");
  assert.equal(config.assets.not_found_handling, "404-page");
  assert.equal(config.assets.binding, "ASSETS");
});

test("Worker กลาง: ใช้ตารางทางเข้าหลัง /api/* rewrite ด้วยคำขอเดิมผ่าน ASSETS redirect 307 พร้อม ?query", () => {
  const index = read("worker/index.js");
  assert.match(index, /import \{ centralRoute \} from "\.\/central-routes\.js";/);
  assert.ok(index.indexOf('pathname.startsWith("/api/")') < index.indexOf("centralRoute(pathname)"), "/api/* ต้องมาก่อน");
  assert.match(index, /status: 307, headers: \{ location: route\.redirect \+ url\.search \}/);
  assert.match(index, /url\.pathname = route\.rewrite;\s*return env\.ASSETS\.fetch\(new Request\(url, request\)\);/);
  assert.match(read("tools/serve.mjs"), /centralRoute\(target\.pathname\)/);
});

// ---- เซิร์ฟเวอร์ในเครื่อง (เลียน Worker กลาง) ----
let server;
let base;
before(async () => {
  ({ server, url: base } = await startServer({ root, port: 0, host: "127.0.0.1", hostKey: "central-home-key", log: false }));
});
after(() => new Promise((done) => server.close(done)));

test("เซิร์ฟเวอร์ในเครื่อง: / ได้หน้าแรกใหม่ /draw ได้ index.html ตรงไบต์ สถานะ 200 ไม่ redirect", async () => {
  const home = await fetch(`${base}/`, { redirect: "manual" });
  assert.equal(home.status, 200);
  assert.equal(home.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(await home.text(), HOME);
  for (const path of ["/draw", "/draw?x=1"]) {
    const draw = await fetch(`${base}${path}`, { redirect: "manual" });
    assert.equal(draw.status, 200, path);
    assert.equal(await draw.text(), DRAW, path);
  }
  const head = await fetch(`${base}/draw`, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
});

test("เซิร์ฟเวอร์ในเครื่อง: /draw/ /index /index.html → 307 /draw · /workshop /workshop.html → 307 / (เก็บ ?query)", async () => {
  const cases = {
    "/draw/": "/draw",
    "/index": "/draw",
    "/index.html": "/draw",
    "/index.html?a=1": "/draw?a=1",
    "/workshop": "/",
    "/workshop.html": "/",
  };
  for (const [path, location] of Object.entries(cases)) {
    const res = await fetch(`${base}${path}`, { redirect: "manual" });
    assert.equal(res.status, 307, path);
    assert.equal(res.headers.get("location"), location, path);
    await res.arrayBuffer();
  }
});

test("เซิร์ฟเวอร์ในเครื่อง: /api/* หน้าอื่น และหน้า 404 เหมือนเดิม", async () => {
  const api = await fetch(`${base}/api/state`);
  assert.equal(api.status, 200);
  assert.deepEqual(await api.json(), { count: 0, entries: [] });
  const missing = await fetch(`${base}/api/nope`);
  assert.equal(missing.status, 404);
  assert.match(missing.headers.get("content-type"), /^application\/json/);
  await missing.arrayBuffer();
  for (const path of ["/runner", "/runner.html", "/join", "/stage", "/src/workshop-home.css", "/src/workshop-files.js"]) {
    const res = await fetch(`${base}${path}`, { redirect: "manual" });
    assert.equal(res.status, 200, path);
    await res.arrayBuffer();
  }
  for (const path of ["/nope", "/draw/x", "/drawx"]) {
    const res = await fetch(`${base}${path}`, { redirect: "manual" });
    assert.equal(res.status, 404, path);
    assert.equal(await res.text(), read("404.html"), path);
  }
});

test("index.html ไม่ถูกแก้: ลิงก์ในหน้าจับรางวัลเป็นพาธสัมพัทธ์ที่ใช้ได้จาก /draw (ไม่มี / ท้าย)", () => {
  for (const [, ref] of DRAW.matchAll(/(?:href|src)="([^"]+)"/g)) {
    const resolved = new URL(ref, "https://central.example/draw").pathname;
    assert.ok(["/favicon.svg", "/src/style.css", "/src/app.js", "/runner.html", "/join", "/stage"].includes(resolved), `${ref} → ${resolved}`);
  }
});

// ---- Worker ของคู่ ----

test("Worker ของคู่: ไม่มี workshop.html และ CSS/JS ของหน้าแรกใหม่ / ยังเป็น index.html", (t) => {
  const files = pairSiteFiles(walk(""));
  for (const rel of ["workshop.html", "src/workshop-home.css", "src/workshop-files.js"]) {
    assert.equal(existsSync(join(root, rel)), true, rel);
    assert.equal(files.includes(rel), false, `ขึ้นเว็บของคู่: ${rel}`);
  }
  assert.ok(!files.some((rel) => /(^|\/)workshop/.test(rel)), files.join(" "));
  for (const rel of ["index.html", "runner.html", "404.html", "favicon.svg", "src/app.js", "src/style.css", "src/stage-fonts/anuphan/anuphan-thai-400-700.woff2"]) {
    assert.ok(files.includes(rel), `Worker ของคู่ต้องมี ${rel}`);
  }
  const out = mkdtempSync(join(tmpdir(), "pair-site-home-"));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  buildPairSite({ root, out });
  assert.equal(existsSync(join(out, "workshop.html")), false);
  assert.equal(readFileSync(join(out, "index.html"), "utf8"), DRAW);
  assert.equal(read("wrangler.pair.jsonc").includes("run_worker_first"), false);
});

// ---- ลิงก์กลับจากหน้ารันเคส ----

test("หน้ารันเคส: ลิงก์กลับยังเป็น index.html ไม่มี JS ก็ไปถึงหน้าจับรางวัลทั้งสองแบบ", () => {
  // Worker กลาง: /index.html → 307 /draw (ตารางทางเข้า) · Worker ของคู่: html_handling เดิม /index.html → 307 / = index.html
  assert.match(read("runner.html"), /<a href="index\.html">← หน้าจับรางวัล<\/a>/);
  assert.deepEqual(centralRoute(new URL("index.html", "https://central.example/runner").pathname), { redirect: "/draw" });
  assert.deepEqual(centralRoute(new URL("index.html", "https://central.example/runner.html").pathname), { redirect: "/draw" });
});

// ---- หน้าแรก: ถ้อยคำที่เดียว ไม่มีของต้องห้าม ----

test("หน้าแรก: ถ้อยคำทั้งหมดอยู่ใน workshop.html สคริปต์ไม่มีข้อความไทยนอกคอมเมนต์", () => {
  assert.match(HOME.split("<html")[0], /แก้ถ้อยคำของหน้าแรกที่ไฟล์นี้ที่เดียว/);
  for (const words of ["ใครมีสิทธิ์ลุ้น", "รอบถัดไป", "ตกลงเกณฑ์กับคู่", "รันเคสทดสอบ", "ไฟล์เดียวที่ต้องแก้", "เปิดใน GitHub ↗", "เปิด repo ↗", "จุ่มให้ · YWC21 · Programming"]) {
    assert.ok(HOME.includes(words), words);
  }
  const code = read("src/workshop-files.js").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(code, /[฀-๿]/);
});

test("หน้าแรก: เครื่องมือผู้เรียนและลิงก์จอเวทีแยกกัน ไม่มีกุญแจ อีเมล หรือเฉลย", () => {
  const cards = [...HOME.matchAll(/<a class="page-link[^"]*" href="([^"]+)">/g)].map(([, href]) => href);
  assert.deepEqual(cards, ["/runner", "/draw", "/join"]);
  assert.match(HOME.split("<footer")[1], /href="\/stage"/);
  assert.match(HOME, /href="#start"/);
  assert.match(HOME, /<section [^>]*id="start"/);
  assert.match(HOME, /href="https:\/\/github\.com\/settings\/emails"/);
  assert.equal((HOME.match(/page-link-main/g) ?? []).length, 1, "การ์ดทองใบเดียว");
  assert.doesNotMatch(HOME, /#key|key=|HOST_KEY/);
  assert.doesNotMatch(HOME.replace('href="https://github.com/settings/emails"', ""), /(href|src)=["'](https?:)?\/\//);
  assert.doesNotMatch(HOME, /[\w.+-]+@(?:[\w-]+\.)+[A-Za-z]{2,}/);
  assert.doesNotMatch(HOME, /_solution|winnerId|"withdrawn"|"rehearsal"/);
  for (const [, raw] of read("src/workshop-home.css").matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
    assert.doesNotMatch(raw, /^(https?:)?\/\//, raw);
    assert.ok(existsSync(join(root, "src", raw)), `ไม่มีไฟล์ ${raw}`);
  }
  assert.deepEqual([...read("src/workshop-files.js").matchAll(/fetch\("([^"]+)"/g)].map(([, href]) => href), ["/api/pair-config"]);
  const head = HOME.split("</head>")[0];
  assert.match(head, /<link rel="icon" type="image\/svg\+xml" href="\/favicon\.svg">/);
  assert.match(head, /<meta name="theme-color" content="#030818">/);
  assert.match(head, /<link rel="stylesheet" href="src\/workshop-home\.css">/);
  assert.match(head, /<script type="module" src="src\/workshop-files\.js"><\/script>/);
});

// ---- ลิงก์ GitHub: ค่าตั้งที่เดียว ----

test("GitHub: ค่าตั้งใน workshop.html ต้องว่างหรือเป็น URL รากของ repo และซ่อนลิงก์ไว้ก่อน JavaScript ทำงาน", () => {
  const attrs = [...HOME.matchAll(/data-repository="([^"]*)"/g)];
  assert.equal(attrs.length, 1);
  const [, configuredRepository] = attrs[0];
  if (configuredRepository) assert.equal(repositoryUrl(configuredRepository), configuredRepository);
  assert.match(HOME, /<section [^>]*id="workshop-files"[^>]*\shidden>/);
  assert.match(HOME, /<a id="workshop-repository" hidden>/);
  assert.doesNotMatch(read("src/workshop-files.js"), /github\.com\/[A-Za-z0-9]/, "สคริปต์ต้องไม่มี repo จริง");
  assert.equal((HOME.match(/<li data-file="/g) ?? []).length, 6);
  const admin = read("docs/admin.md");
  assert.match(admin, /data-repository/);
  assert.match(admin, /workshop\.html/);
});

test("GitHub: repositoryUrl รับเฉพาะ https://github.com/<owner>/<repo>", () => {
  assert.equal(repositoryUrl("https://github.com/owner/repo"), "https://github.com/owner/repo");
  assert.equal(repositoryUrl("  https://github.com/Owner-1/my.repo_2/ "), "https://github.com/Owner-1/my.repo_2");
  for (const bad of [
    "", "   ", undefined, null, 42,
    "http://github.com/owner/repo",
    "https://github.com/owner",
    "https://github.com/owner/repo/tree/main",
    "https://github.com/owner/repo?x=1",
    "https://github.com/owner/repo#readme",
    "https://github.com/owner/repo//",
    "https://github.com/owner/..",
    "https://github.com/owner/.",
    "https://github.com/-owner/repo",
    "https://github.com.evil.example/owner/repo",
    "https://evil.example/github.com/owner/repo",
    "https://user@github.com/owner/repo",
    "https://gitlab.com/owner/repo",
    "javascript:alert(1)",
    "https://github.com/own er/repo",
    "https://github.com/owner/repo\nhttps://evil.example",
  ]) {
    assert.equal(repositoryUrl(bad), null, JSON.stringify(bad));
  }
});

test("GitHub: รูปลิงก์ ไฟล์ blob/main โฟลเดอร์ tree/main README = ราก repo", () => {
  const repo = "https://github.com/owner/repo";
  assert.equal(fileLink(repo, "src/eligibility.js"), `${repo}/blob/main/src/eligibility.js`);
  assert.equal(fileLink(repo, "docs/prompts", "directory"), `${repo}/tree/main/docs/prompts`);
  assert.equal(fileLink(repo, "README.md", "repository"), repo);
});

// DOM จำลองเล็ก ๆ จากแถวใน workshop.html จริง
function fakeDocument(repository) {
  const rows = [...HOME.matchAll(/<li data-file="([^"]+)"(?: data-kind="([^"]+)")?>/g)].map(([, file, kind]) => ({
    dataset: kind ? { file, kind } : { file },
    link: { href: undefined },
    querySelector(sel) { return sel === "a" ? this.link : null; },
  }));
  const files = { dataset: { repository }, hidden: true, querySelectorAll: () => rows };
  const footer = { href: undefined, hidden: true };
  const doc = { querySelector: (sel) => ({ "#workshop-files": files, "#workshop-repository": footer })[sel] ?? null };
  return { doc, rows, files, footer };
}

test("GitHub: ค่าว่างหรือผิดรูป = ไม่เปิดอะไร ค่าถูก = หกลิงก์ตามรูปและลิงก์ท้ายหน้า", () => {
  for (const value of ["", "https://gitlab.com/a/b", "https://github.com/a/b/c"]) {
    const { doc, rows, files, footer } = fakeDocument(value);
    assert.equal(showRepositoryLinks(doc), false, value);
    assert.equal(files.hidden, true);
    assert.equal(footer.hidden, true);
    assert.ok(rows.every((r) => r.link.href === undefined));
  }
  const { doc, rows, files, footer } = fakeDocument("https://github.com/owner/repo/");
  assert.equal(showRepositoryLinks(doc), true);
  assert.equal(files.hidden, false);
  assert.deepEqual({ href: footer.href, hidden: footer.hidden }, { href: "https://github.com/owner/repo", hidden: false });
  assert.deepEqual(rows.map((r) => r.link.href), [
    "https://github.com/owner/repo/blob/main/src/eligibility.js",
    "https://github.com/owner/repo/blob/main/cases/example.json",
    "https://github.com/owner/repo/blob/main/docs/criteria-template.md",
    "https://github.com/owner/repo/tree/main/docs/prompts",
    "https://github.com/owner/repo/blob/main/docs/deploy-guide.md",
    "https://github.com/owner/repo",
  ]);
  // ทุกไฟล์ในรายการมีอยู่จริงใน repo
  for (const row of rows) assert.ok(existsSync(join(root, row.dataset.file)), row.dataset.file);
});
