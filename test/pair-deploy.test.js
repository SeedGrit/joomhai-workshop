// ทดสอบ push to deploy ของคู่ (ticket 04): ตัวตรวจชื่อ branch, รายการไฟล์ที่ Worker ของคู่เสิร์ฟ,
// สคริปต์ผู้ดูแล (สร้าง/ลบ) ในโหมดไม่ทำจริง และไฟล์ workflow
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  isPairName, PAIR_NAMES, pairSiteFiles, PAIR_HEADERS, buildPairSite,
  deployCommand, deleteCommand, runSetup, runDelete, PAIR_CONFIG, PAIR_SITE_DIR, parseAdminArgs,
} from "../tools/pair-deploy.mjs";

// ---- ตัวตรวจชื่อ branch ----
test("ตัวตรวจชื่อ branch: team-01 และ team-30 ผ่าน", () => {
  assert.equal(isPairName("team-01"), true);
  assert.equal(isPairName("team-30"), true);
});

test("ตัวตรวจชื่อ branch: ชื่อนอกช่วงหรือมีอักขระอื่นไม่ผ่าน", () => {
  for (const bad of [
    "team-1", "team-031", "team-00", "team-31", "main", "solution", "team-07; rm -rf",
    "team-07\n", " team-07", "TEAM-07", "team-07/x", "", undefined, null, 7,
  ]) {
    assert.equal(isPairName(bad), false, `ไม่ควรผ่าน: ${JSON.stringify(bad)}`);
  }
});

test("รายชื่อคู่: team-01 ถึง team-30 เรียงตามลำดับ", () => {
  assert.equal(PAIR_NAMES.length, 30);
  assert.equal(PAIR_NAMES[0], "team-01");
  assert.equal(PAIR_NAMES[8], "team-09");
  assert.equal(PAIR_NAMES[9], "team-10");
  assert.equal(PAIR_NAMES[29], "team-30");
  assert.ok(PAIR_NAMES.every(isPairName));
});

// ---- รายการไฟล์ที่ Worker ของคู่เสิร์ฟ ----
const repoLike = [
  "index.html", "runner.html", "src/eligibility.js", "src/app.js", "src/style.css",
  "src/eligibility.original.js", "cases/example.json", "cases/team-07.json",
  "_solution/eligibility.js", "_solution/cases.json", "docs/class-plan.md", "docs/adr/0003-x.md",
  "test/eligibility.test.js", "tools/serve.mjs", "tools/pair-deploy.mjs",
  ".gitignore", ".github/workflows/pair-deploy.yml", ".env", "src/.secret.js", ".pair-site/index.html",
  "join.html", "stage.html", "worker/index.js", "worker/room.js", "src/join.js", "src/stage.js",
  "package.json", "README.md", "LICENSE", "CONTEXT.md", "wrangler.jsonc", "wrangler.pair.jsonc",
  "src/_draft.js", "src/notes.md", "cases/sub/x.json", "cases/readme.txt", "node_modules/a/index.js",
  "404.html", "favicon.svg", "src/not-found.css", "other.svg", "docs/404.html",
];

test("ไฟล์ที่ Worker ของคู่เสิร์ฟ: มีหน้าจับรางวัล หน้ารันเคส และ src/eligibility.js", () => {
  const files = pairSiteFiles(repoLike);
  for (const want of ["index.html", "runner.html", "src/eligibility.js", "src/app.js", "src/style.css",
    "src/eligibility.original.js", "cases/example.json", "cases/team-07.json"]) {
    assert.ok(files.includes(want), `ควรมี ${want}`);
  }
});

test("ไฟล์ที่ Worker ของคู่เสิร์ฟ: ไม่มีเฉลย เอกสาร เทสต์ เครื่องมือ ไฟล์ซ่อน หน้าเข้าร่วม จอเวที", () => {
  const files = pairSiteFiles(repoLike);
  const banned = /^(_solution|docs|test|tools|worker|node_modules)\/|(^|\/)[._]|^(join|stage)\.html$|^src\/(join|stage)|\.md$/;
  assert.deepEqual(files.filter((f) => banned.test(f)), []);
  // ตรงตัว: ไฟล์ที่ไม่ได้อยู่ในรายการอนุญาตไม่หลุดเข้ามา
  assert.deepEqual(files, [
    "404.html", "cases/example.json", "cases/team-07.json", "favicon.svg", "index.html", "runner.html",
    "src/app.js", "src/eligibility.js", "src/eligibility.original.js", "src/not-found.css", "src/style.css",
  ]);
});

test("ไฟล์ที่ Worker ของคู่เสิร์ฟ: ฟอนต์ YWC21 ใน src/stage-fonts/ (หน้าโจทย์ใช้) แต่ไม่มีโค้ดของจอเวที", () => {
  const files = pairSiteFiles([
    "src/stage-fonts/anuphan/anuphan-thai-400-700.woff2", "src/stage-fonts/anuphan/OFL.txt",
    "src/stage-fonts/chonburi/chonburi-latin-400.woff2", "src/stage-fonts/stage.js", "src/stage-fonts/x.js",
    "src/stage-fonts/stage-x/a.woff2", "src/stage.js", "src/stage-draw.js", "src/stage-x/a.woff2", "src/join.js",
  ]);
  assert.deepEqual(files, [
    "src/stage-fonts/anuphan/OFL.txt", "src/stage-fonts/anuphan/anuphan-thai-400-700.woff2",
    "src/stage-fonts/chonburi/chonburi-latin-400.woff2",
  ]);
});

test("ส่วนหัวของ Worker ของคู่: src/eligibility.js อ่านข้าม origin ได้", () => {
  assert.match(PAIR_HEADERS, /^\/src\/eligibility\.js\n {2}Access-Control-Allow-Origin: \*$/m);
});

// ---- สร้างโฟลเดอร์ที่จะ deploy ----
test("สร้างโฟลเดอร์ของ Worker ของคู่: คัดลอกเฉพาะไฟล์ที่อนุญาต เขียน _headers และข้าม symlink", (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "pair-site-test-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const root = join(tmp, "repo");
  const put = (rel, text = rel) => {
    mkdirSync(join(root, rel, ".."), { recursive: true });
    writeFileSync(join(root, rel), text);
  };
  for (const f of ["index.html", "runner.html", "src/eligibility.js", "cases/example.json", "SPEC.md", "notes.md",
    "CRITERIA.md", "_solution/eligibility.js", "docs/a.md", "test/x.test.js", "tools/serve.mjs", ".env", "join.html"]) put(f);
  writeFileSync(join(tmp, "outside.txt"), "ลับ");
  symlinkSync(join(tmp, "outside.txt"), join(root, "src", "leak.js"));

  const out = join(tmp, "out");
  const files = buildPairSite({ root, out });
  assert.deepEqual(files, ["SPEC.md", "cases/example.json", "index.html", "runner.html", "src/eligibility.js"]);
  assert.equal(readFileSync(join(out, "SPEC.md"), "utf8"), "SPEC.md");
  assert.equal(readFileSync(join(out, "src/eligibility.js"), "utf8"), "src/eligibility.js");
  assert.equal(readFileSync(join(out, "_headers"), "utf8"), PAIR_HEADERS);
  for (const gone of ["_solution", "docs", "test", "tools", ".env", "join.html", "notes.md", "CRITERIA.md", "src/leak.js"]) {
    assert.equal(existsSync(join(out, gone)), false, `ไม่ควรมี ${gone}`);
  }
  rmSync(join(root, "SPEC.md"));
  assert.ok(buildPairSite({ root, out }).includes("SPEC.md"));
  assert.equal(readFileSync(join(out, "SPEC.md"), "utf8"), "CRITERIA.md");
});

test("สร้างโฟลเดอร์จาก repo จริง: มีทุกไฟล์ที่หน้าเว็บเรียกใช้", (t) => {
  const out = mkdtempSync(join(tmpdir(), "pair-site-real-"));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  const root = fileURLToPath(new URL("..", import.meta.url));
  const files = buildPairSite({ root, out });
  for (const want of ["index.html", "runner.html", "src/app.js", "src/runner.js", "src/eligibility.js",
    "src/eligibility.original.js", "src/run-cases.js", "src/sandbox.js", "src/share.js", "src/style.css",
    "cases/example.json", "404.html", "favicon.svg", "src/not-found.css"]) {
    assert.ok(files.includes(want), `ควรมี ${want}`);
  }
  assert.ok(!files.some((f) => /^(docs|test|tools|_solution)\//.test(f)));
});

// ---- หน้าไม่พบหน้า (404.html) ----
test("หน้า 404: Worker กลางและ Worker ของคู่ตั้ง not_found_handling เป็น 404-page", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  for (const config of ["wrangler.jsonc", PAIR_CONFIG]) {
    const text = readFileSync(join(root, config), "utf8");
    const found = [...text.matchAll(/"not_found_handling":\s*"([^"]+)"/g)].map(([, v]) => v);
    assert.deepEqual(found, ["404-page"], config);
  }
  // Worker กลาง: เฉพาะ /api/* รัน Worker ก่อน (ตอบ JSON 404 เอง) พาธอื่นที่ไม่มีไฟล์ไปที่ตัวเสิร์ฟไฟล์นิ่ง
  const index = readFileSync(join(root, "worker/index.js"), "utf8");
  assert.match(index, /pathname\.startsWith\("\/api\/"\)\) return env\.ROOM/);
  assert.match(index, /return env\.ASSETS\.fetch\(request\);\s*\},\s*\};\s*$/);
});

test("หน้า 404: ทุกไฟล์ที่หน้าอ้างใช้พาธจากราก และอยู่ในไฟล์ของ Worker ของคู่ (รวมฟอนต์ที่ style.css อ้าง)", (t) => {
  const out = mkdtempSync(join(tmpdir(), "pair-site-404-"));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  const root = fileURLToPath(new URL("..", import.meta.url));
  const files = buildPairSite({ root, out });
  const html = readFileSync(join(root, "404.html"), "utf8");
  const refs = [...html.matchAll(/(?:href|src)="([^"]*)"/g)].map(([, v]) => v);
  assert.ok(refs.includes("/") && refs.includes("/favicon.svg") && refs.includes("/src/not-found.css"), refs.join(" "));
  assert.doesNotMatch(html, /<script/);
  for (const ref of refs) {
    assert.match(ref, /^\/(?!\/)/, `${ref} ต้องเป็นพาธจากราก (ใช้ได้ที่ URL ซ้อน)`);
    if (ref !== "/") assert.ok(files.includes(ref.slice(1)), `Worker ของคู่ไม่มี ${ref}`);
  }
  for (const css of refs.filter((r) => r.endsWith(".css"))) {
    for (const [, url] of readFileSync(join(root, css), "utf8").matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
      if (url.startsWith("data:")) continue;
      const rel = join(css.slice(1), "..", url);
      assert.ok(files.includes(rel), `Worker ของคู่ไม่มี ${rel} (${css})`);
    }
  }
});

// ---- คำสั่ง deploy / ลบ ----
test("คำสั่ง deploy และลบ: ใช้ชื่อที่ผ่านตัวตรวจเท่านั้น", () => {
  const d = deployCommand("team-07");
  assert.equal(d.cmd, "npx");
  assert.deepEqual(d.args.slice(-2), ["--name", "team-07"]);
  assert.ok(d.args.includes("deploy") && d.args.includes("--config"));
  assert.ok(d.args.some((a) => /^wrangler@\d+\.\d+\.\d+$/.test(a)), "ต้องปักเวอร์ชัน wrangler");
  const x = deleteCommand("team-30");
  assert.ok(x.args.includes("delete") && x.args.includes("--force"));
  assert.deepEqual(x.args.slice(-2), ["--name", "team-30"]);
  for (const bad of ["team-07; rm -rf", "main", "joomhai-workshop", "team-31", "team-00"]) {
    assert.throws(() => deployCommand(bad), /ชื่อ/);
    assert.throws(() => deleteCommand(bad), /ชื่อ/);
  }
});

// ---- สคริปต์ผู้ดูแล ----
const ENV = { CLOUDFLARE_API_TOKEN: "TOKEN-ห้ามพิมพ์-123", CLOUDFLARE_ACCOUNT_ID: "ACCOUNT-ห้ามพิมพ์-456" };

function recorder(respond = () => ({ status: 0, stdout: "", stderr: "" })) {
  const calls = [];
  const lines = [];
  return {
    calls,
    lines,
    exec: (cmd, args) => {
      calls.push([cmd, ...args].join(" "));
      return respond(cmd, args);
    },
    log: (line) => lines.push(String(line)),
    build: () => calls.push("build"),
  };
}

test("สคริปต์สร้าง โหมดไม่ทำจริง: พิมพ์ deploy และ branch ครบ 30 คู่ตามลำดับ ไม่เรียกคำสั่งภายนอก", () => {
  const r = recorder();
  const code = runSetup({ dryRun: true, env: {}, exec: r.exec, log: r.log, build: r.build });
  assert.equal(code, 0);
  assert.deepEqual(r.calls, []);
  const deploys = r.lines.filter((l) => / deploy /.test(l));
  const branches = r.lines.filter((l) => /git push/.test(l));
  assert.equal(deploys.length, 30);
  assert.equal(branches.length, 30);
  PAIR_NAMES.forEach((name, i) => {
    assert.ok(deploys[i].endsWith(`--name ${name}`), deploys[i]);
    assert.ok(branches[i].endsWith(`:refs/heads/${name}`), branches[i]);
  });
});

function fakeGit(existing) {
  return (cmd, args) => {
    const line = args.join(" ");
    if (cmd === "git" && line.startsWith("rev-parse")) return { status: 0, stdout: "abc123\n", stderr: "" };
    if (cmd === "git" && line.startsWith("ls-remote")) {
      const out = existing.map((n) => `abc123\trefs/heads/${n}\n`).join("") + "abc123\trefs/heads/main\n";
      return { status: 0, stdout: out, stderr: "" };
    }
    return { status: 0, stdout: "", stderr: "" };
  };
}

test("สคริปต์สร้าง รันซ้ำ: ข้าม branch ที่มีอยู่แล้ว ไม่ล้ม", () => {
  const existing = ["team-01", "team-02", "team-05"];
  const r = recorder(fakeGit(existing));
  const code = runSetup({ dryRun: false, env: ENV, exec: r.exec, log: r.log, build: r.build });
  assert.equal(code, 0);
  const deployed = r.calls.filter((c) => / deploy /.test(c)).map((c) => c.split(" ").at(-1));
  const pushed = r.calls.filter((c) => c.startsWith("git push")).map((c) => c.split("refs/heads/").at(-1));
  const expected = PAIR_NAMES.filter((n) => !existing.includes(n));
  assert.deepEqual(deployed, expected);
  assert.deepEqual(pushed, expected);
  assert.ok(r.lines.some((l) => l.includes("team-05") && l.includes("ข้าม")));
  assert.ok(r.calls.indexOf("build") < r.calls.findIndex((c) => / deploy /.test(c)));
});

test("สคริปต์สร้าง: deploy ไม่สำเร็จแล้วไม่สร้าง branch ของคู่นั้น และจบด้วยรหัสผิดพลาด", () => {
  const git = fakeGit([]);
  const r = recorder((cmd, args) =>
    args.includes("team-03") && args.includes("deploy") ? { status: 1, stdout: "", stderr: "boom" } : git(cmd, args));
  const code = runSetup({ dryRun: false, env: ENV, exec: r.exec, log: r.log, build: r.build });
  assert.equal(code, 1);
  assert.ok(!r.calls.some((c) => c.startsWith("git push") && c.endsWith("team-03")));
  assert.ok(r.calls.some((c) => c.startsWith("git push") && c.endsWith("team-04")));
});

test("สคริปต์สร้าง: HEAD ไม่ตรงกับ origin/main แล้วหยุดก่อน deploy", () => {
  let n = 0;
  const git = fakeGit([]);
  const r = recorder((cmd, args) =>
    args[0] === "rev-parse" ? { status: 0, stdout: `sha${n++}\n`, stderr: "" } : git(cmd, args));
  const code = runSetup({ dryRun: false, env: ENV, exec: r.exec, log: r.log, build: r.build });
  assert.notEqual(code, 0);
  assert.ok(!r.calls.some((c) => / deploy |git push|build/.test(c)));
});

test("สคริปต์ลบ โหมดไม่ทำจริง: พิมพ์ 30 ชื่อ Worker ของคู่ ไม่มีชื่อ Worker กลาง", () => {
  const r = recorder();
  const code = runDelete({ dryRun: true, env: {}, exec: r.exec, log: r.log });
  assert.equal(code, 0);
  assert.deepEqual(r.calls, []);
  const cmds = r.lines.filter((l) => / delete /.test(l));
  assert.equal(cmds.length, 30);
  const names = cmds.map((l) => l.split(" ").at(-1));
  assert.deepEqual(names, [...PAIR_NAMES]);
  assert.ok(!r.lines.some((l) => /joomhai|workshop/i.test(l)));
});

test("สคริปต์ลบ รันซ้ำ: Worker ที่ไม่มีแล้วถือว่าข้าม ไม่ล้ม", () => {
  const r = recorder((cmd, args) =>
    args.includes("team-02")
      ? { status: 1, stdout: "", stderr: "This Worker does not exist on your account. [code: 10007]" }
      : { status: 0, stdout: "", stderr: "" });
  assert.equal(runDelete({ dryRun: false, env: ENV, exec: r.exec, log: r.log }), 0);
  assert.equal(r.calls.length, 30);
  const r2 = recorder(() => ({ status: 1, stdout: "", stderr: "Authentication error [code: 10000]" }));
  assert.equal(runDelete({ dryRun: false, env: ENV, exec: r2.exec, log: r2.log }), 1);
});

test("สคริปต์ลบ: ความล้มเหลวอื่นที่มีคำว่า not found ไม่ถูกนับว่าลบแล้ว", () => {
  for (const stderr of [
    "npm error 404 Not Found - GET https://registry.npmjs.org/wrangler - Not found",
    "sh: npx: command not found",
    "✘ [ERROR] Account not found",
  ]) {
    const r = recorder(() => ({ status: 1, stdout: "", stderr }));
    assert.equal(runDelete({ dryRun: false, env: ENV, exec: r.exec, log: r.log }), 1, stderr);
    assert.ok(!r.lines.some((l) => l.includes("ข้าม")), stderr);
  }
});

test("สคริปต์ผู้ดูแล: อาร์กิวเมนต์ที่ไม่รู้จัก (เช่นพิมพ์ --dry-run ผิด) หยุดก่อนทำอะไร", () => {
  assert.deepEqual(parseAdminArgs([]), { dryRun: false });
  assert.deepEqual(parseAdminArgs(["--dry-run"]), { dryRun: true });
  for (const bad of [["--dryrun"], ["--dry-run=1"], ["-n"], ["--dry-run", "x"], ["dry-run"]]) {
    assert.throws(() => parseAdminArgs(bad), /--dry-run/, JSON.stringify(bad));
  }
  const tools = fileURLToPath(new URL("../tools/", import.meta.url));
  for (const script of ["setup-pairs.mjs", "delete-pairs.mjs"]) {
    const res = spawnSync(process.execPath, [join(tools, script), "--dryrun"], { env: { PATH: process.env.PATH }, encoding: "utf8" });
    assert.equal(res.status, 2, res.stderr);
    assert.match(res.stderr, /หยุด.*--dryrun/s);
    assert.equal(res.stdout, "");
  }
});

test("ไม่มี token หรือรหัสบัญชี: ทั้งสองสคริปต์หยุดด้วยข้อความไทยก่อนทำอะไร", () => {
  for (const env of [{}, { CLOUDFLARE_API_TOKEN: ENV.CLOUDFLARE_API_TOKEN }, { CLOUDFLARE_ACCOUNT_ID: ENV.CLOUDFLARE_ACCOUNT_ID }]) {
    for (const run of [runSetup, runDelete]) {
      const r = recorder();
      const code = run({ dryRun: false, env, exec: r.exec, log: r.log, build: r.build });
      assert.equal(code, 2);
      assert.deepEqual(r.calls, []);
      const text = r.lines.join("\n");
      assert.match(text, /หยุด/);
      assert.match(text, /CLOUDFLARE_(API_TOKEN|ACCOUNT_ID)/);
      assert.ok(!text.includes("ห้ามพิมพ์"), "ห้ามพิมพ์ค่าลับ");
    }
  }
});

test("สคริปต์ไม่พิมพ์ค่าลับแม้ตอนทำจริง", () => {
  const r = recorder(fakeGit([]));
  runSetup({ dryRun: false, env: ENV, exec: r.exec, log: r.log, build: r.build });
  runDelete({ dryRun: false, env: ENV, exec: r.exec, log: r.log });
  assert.ok(!r.lines.join("\n").includes("ห้ามพิมพ์"));
  assert.ok(!r.calls.join("\n").includes("ห้ามพิมพ์"), "ค่าลับต้องไม่อยู่ในบรรทัดคำสั่ง");
});

test("สคริปต์จริงบนบรรทัดคำสั่ง: ไม่มีตัวแปรแวดล้อมแล้วหยุด, --dry-run พิมพ์แผน", () => {
  const tools = fileURLToPath(new URL("../tools/", import.meta.url));
  const env = { PATH: process.env.PATH, CLOUDFLARE_API_TOKEN: ENV.CLOUDFLARE_API_TOKEN };
  for (const script of ["setup-pairs.mjs", "delete-pairs.mjs"]) {
    const real = spawnSync(process.execPath, [join(tools, script)], { env, encoding: "utf8" });
    assert.equal(real.status, 2, real.stderr);
    assert.match(real.stderr, /หยุด.*CLOUDFLARE_ACCOUNT_ID/s);
    assert.ok(!(real.stdout + real.stderr).includes("ห้ามพิมพ์"));
    const dry = spawnSync(process.execPath, [join(tools, script), "--dry-run"], { env: { PATH: process.env.PATH }, encoding: "utf8" });
    assert.equal(dry.status, 0, dry.stderr);
    assert.equal(dry.stdout.split("\n").filter((l) => /--name team-\d\d$/.test(l)).length, 30);
  }
});

test("คำสั่ง deploy ของ CI: ชื่อ branch ไม่ผ่านตัวตรวจหรือไม่มี secret แล้วหยุดก่อนเรียก wrangler", () => {
  const cli = fileURLToPath(new URL("../tools/pair-deploy.mjs", import.meta.url));
  const env = { PATH: process.env.PATH };
  for (const bad of ["main", "solution", "team-31", "team-07; rm -rf ~", ""]) {
    const res = spawnSync(process.execPath, [cli, "deploy", bad], { env, encoding: "utf8" });
    assert.equal(res.status, 2, `${bad}: ${res.stderr}`);
    assert.match(res.stderr, /team-01 ถึง team-30/);
  }
  const res = spawnSync(process.execPath, [cli, "deploy", "team-07"],
    { env: { ...env, CLOUDFLARE_ACCOUNT_ID: ENV.CLOUDFLARE_ACCOUNT_ID }, encoding: "utf8" });
  assert.equal(res.status, 2);
  assert.match(res.stderr, /หยุด.*CLOUDFLARE_API_TOKEN/s);
  assert.ok(!(res.stdout + res.stderr).includes("ห้ามพิมพ์"));
});

// ---- workflow (อ่านไฟล์ตรง ๆ ไม่ใช้ตัวอ่าน YAML เพราะ repo ไม่มี dependency) ----
const workflow = readFileSync(new URL("../.github/workflows/pair-deploy.yml", import.meta.url), "utf8");
const publishWorkflow = readFileSync(new URL("../.github/workflows/pair-publish.yml", import.meta.url), "utf8");
const wfLines = workflow.split("\n");

// ตัดบล็อกของคีย์ที่ระดับเยื้อง indent ออกมาเป็นข้อความ
function block(lines, key, indent) {
  const pad = " ".repeat(indent);
  const start = lines.findIndex((l) => l === `${pad}${key}:` || l.startsWith(`${pad}${key}: `));
  assert.ok(start >= 0, `ไม่พบ ${key}`);
  const out = [lines[start]];
  for (const l of lines.slice(start + 1)) {
    if (l.trim() !== "" && !l.trim().startsWith("#") && l.length - l.trimStart().length <= indent) break;
    out.push(l);
  }
  return out;
}
const jobs = block(wfLines, "jobs", 0);
const testJob = block(jobs, "test", 2).join("\n");
const deployJob = block(block(publishWorkflow.split("\n"), "jobs", 0), "deploy", 2).join("\n");

// แปลง glob ของ GitHub (ใช้แค่ตัวอักษรตรงตัวกับ [...]) เป็น regex
// "-" นอกวงเล็บเป็นตัวอักษรตรงตัวใน regex อยู่แล้ว จึงหนีแค่ "."
const globToRe = (g) => new RegExp(`^${g.replace(/\./g, "\\.")}$`);

test("workflow: ทำงานเฉพาะ push เข้า branch รูปแบบ team-NN ไม่ทำงานกับ main หรือ solution", () => {
  const on = block(wfLines, "on", 0);
  assert.deepEqual(on.map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).slice(1, 3), ["push:", "branches:"]);
  assert.ok(!on.some((l) => /pull_request|workflow_dispatch|schedule|tags/.test(l)), "มีแค่ push");
  const patterns = on.filter((l) => /^\s+- /.test(l)).map((l) => l.trim().slice(2).replace(/^['"]|['"]$/g, ""));
  assert.deepEqual(patterns, ["team-[0-3][0-9]"]);
  const re = globToRe(patterns[0]);
  for (const name of PAIR_NAMES) assert.ok(re.test(name), name);
  for (const name of ["main", "solution", "feat/live-stage", "team-1", "team-100"]) assert.ok(!re.test(name), name);
});

test("workflow: งาน deploy ต้องพึ่งงานเทสต์ และงานเทสต์ไม่มี secret", () => {
  assert.match(publishWorkflow, /workflow_run:\n\s+workflows: \[pair-test\]\n\s+types: \[completed\]/);
  assert.match(deployJob, /workflow_run\.conclusion == 'success'/);
  assert.match(deployJob, /head_repository\.full_name == github\.repository/);
  assert.match(deployJob, /environment: workshop-pairs/);
  assert.doesNotMatch(workflow, /secrets\./);
  assert.match(testJob, /run: node --test/);
  assert.doesNotMatch(testJob, /check-commit-emails/);
  assert.match(deployJob, /CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_API_TOKEN \}\}/);
  assert.match(deployJob, /CLOUDFLARE_ACCOUNT_ID: \$\{\{ secrets\.CLOUDFLARE_ACCOUNT_ID \}\}/);
  // secret อยู่ในงาน deploy เท่านั้น
  assert.equal((publishWorkflow.match(/secrets\./g) || []).length, 2);
});

test("workflow: ชื่อ branch เข้า shell ผ่าน env และตัวตรวจเท่านั้น สิทธิ์น้อยที่สุด action ปัก SHA", () => {
  // ไม่มี ${{ }} ในบรรทัด run: หรือในสคริปต์หลายบรรทัดใต้ run
  let inRun = false;
  let runIndent = 0;
  for (const l of [...wfLines, ...publishWorkflow.split("\n")]) {
    const ind = l.length - l.trimStart().length;
    if (inRun && l.trim() !== "" && ind <= runIndent) inRun = false;
    const m = l.match(/^(\s*)(- )?run:(.*)$/);
    if (m) {
      runIndent = m[1].length + (m[2] ? 2 : 0);
      inRun = /^\s*[|>]/.test(m[3]);
      assert.ok(!m[3].includes("${{"), `ห้ามใส่ expression ใน run: ${l}`);
      continue;
    }
    if (inRun) assert.ok(!l.includes("${{"), `ห้ามใส่ expression ในสคริปต์: ${l}`);
  }
  assert.match(deployJob, /PAIR_BRANCH: \$\{\{ github\.event\.workflow_run\.head_branch \}\}/);
  assert.match(deployJob, /git diff --quiet "HEAD\.\.\.\$PAIR_SHA" -- \.github tools test package\.json wrangler\.pair\.jsonc/);
  assert.match(deployJob, /buildPairSite\(\{ root: join\(process\.env\.RUNNER_TEMP, "pair-source"\), out: "\.pair-site" \}\)/);
  assert.match(deployJob, /run: npx --yes wrangler@[\d.]+ deploy --config wrangler\.pair\.jsonc --name "\$PAIR_BRANCH"/);
  assert.match(workflow, /^permissions: \{\}$/m);
  assert.match(testJob, /permissions:\n\s+contents: read/);
  assert.match(publishWorkflow, /^permissions:\n\s+contents: read$/m);
  for (const job of [testJob, deployJob]) assert.match(job, /persist-credentials: false/);
  const uses = [...wfLines, ...publishWorkflow.split("\n")].filter((l) => /^\s+(- )?uses:/.test(l));
  assert.ok(uses.length >= 4);
  for (const l of uses) assert.match(l, /uses: [\w-]+\/[\w-]+@[0-9a-f]{40} # v\d/, `ต้องปัก SHA: ${l}`);
});

test("config ของ Worker ของคู่: ไฟล์นิ่งล้วน ไม่มีชื่อ (ต้องส่ง --name) ชี้ไปโฟลเดอร์ที่สร้าง", () => {
  const text = readFileSync(new URL(`../${PAIR_CONFIG}`, import.meta.url), "utf8");
  const config = JSON.parse(text.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n"));
  assert.equal(config.name, undefined);
  assert.equal(config.main, undefined);
  assert.equal(config.assets.directory, `./${PAIR_SITE_DIR}`);
  assert.equal(config.assets.run_worker_first, undefined);
  assert.equal(config.assets.binding, undefined);
  assert.match(config.compatibility_date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(config.workers_dev, true);
  for (const key of ["durable_objects", "kv_namespaces", "vars", "routes", "route", "account_id"]) {
    assert.equal(config[key], undefined, key);
  }
});
