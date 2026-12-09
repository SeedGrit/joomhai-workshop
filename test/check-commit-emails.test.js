// ตัวตรวจอีเมลใน commit (tools/check-commit-emails.mjs) และตำแหน่งของมันใน workflow
// กติกาอยู่ใน docs/deploy-guide.md หัวข้อ "กติกาอีเมลใน commit"
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { devNull, tmpdir } from "node:os";
import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkCommits, formatFailure, isUserNoreply, parseLog } from "../tools/check-commit-emails.mjs";

const NOREPLY = "12345678+somchai-dev@users.noreply.github.com";
const LEGACY = "somchai-dev@users.noreply.github.com";
const WEB_FLOW = "noreply@github.com";
const PRIVATE = "somchai.secret@gmail.com";
const sha = (ch) => ch.repeat(40);
const commit = (s, authorEmail, committerEmail = authorEmail) => ({ sha: sha(s), authorEmail, committerEmail });

// ---- ผ่าน ----
test("อีเมล: ผ่านเมื่อทุก commit ใช้ noreply ทั้งผู้เขียนและ committer", () => {
  assert.deepEqual(checkCommits([commit("a", NOREPLY), commit("b", NOREPLY)]), { ok: true, bad: [] });
});

test("อีเมล: commit บนหน้าเว็บ (committer เป็น web-flow ของ GitHub) ผ่านเมื่อผู้เขียนเป็น noreply", () => {
  assert.equal(checkCommits([commit("a", NOREPLY, WEB_FLOW)]).ok, true);
});

test("อีเมล: ไม่มี commit (branch เท่ากับ main) ผ่าน", () => {
  assert.deepEqual(checkCommits([]), { ok: true, bad: [] });
  assert.deepEqual(parseLog(""), []);
});

test("อีเมล: รูป <id>+<username> และรูปเก่า <username> ผ่านทั้งคู่ ไม่สนตัวพิมพ์เล็กใหญ่ของโดเมน", () => {
  for (const e of [NOREPLY, LEGACY, "12345678+Somchai@Users.NoReply.GitHub.com", "x@USERS.NOREPLY.GITHUB.COM"]) {
    assert.equal(isUserNoreply(e), true, e);
    assert.equal(checkCommits([commit("a", e)]).ok, true, e);
  }
});

// ---- ไม่ผ่าน ----
test("อีเมล: ผู้เขียนเป็น gmail ไม่ผ่าน", () => {
  assert.deepEqual(checkCommits([commit("a", PRIVATE)]).bad, [{ sha: sha("a"), fields: ["author", "committer"] }]);
  assert.deepEqual(checkCommits([commit("a", PRIVATE, WEB_FLOW)]).bad, [{ sha: sha("a"), fields: ["author"] }]);
});

test("อีเมล: ผู้เขียนเป็น noreply แต่ committer เป็นอีเมลส่วนตัว ไม่ผ่าน", () => {
  assert.deepEqual(checkCommits([commit("a", NOREPLY, PRIVATE)]).bad, [{ sha: sha("a"), fields: ["committer"] }]);
});

test("อีเมล: web-flow ใช้ได้เฉพาะช่อง committer ผู้เขียนเป็น noreply@github.com ไม่ผ่าน", () => {
  assert.equal(isUserNoreply(WEB_FLOW), false);
  assert.deepEqual(checkCommits([commit("a", WEB_FLOW)]).bad, [{ sha: sha("a"), fields: ["author"] }]);
});

test("อีเมล: โดเมนหลอกและค่าว่างไม่ผ่าน", () => {
  for (const e of [
    "x@users.noreply.github.com.evil.com", "x@evil-users.noreply.github.com", "x@noreply.github.com",
    "@users.noreply.github.com", "a b@users.noreply.github.com", "", undefined,
  ]) {
    assert.equal(isUserNoreply(e), false, String(e));
  }
});

test("อีเมล: รายการปนกัน รายงานเฉพาะ SHA ที่ตก ตามลำดับเดิม", () => {
  const result = checkCommits([
    commit("a", NOREPLY), commit("b", PRIVATE), commit("c", NOREPLY, WEB_FLOW), commit("d", NOREPLY, PRIVATE),
  ]);
  assert.equal(result.ok, false);
  assert.deepEqual(result.bad.map((b) => b.sha), [sha("b"), sha("d")]);
});

test("ข้อความเมื่อไม่ผ่าน: จำนวน SHA สั้น ช่องที่ตก วิธีแก้ และไม่มีอีเมลที่ตกแม้แต่บางส่วน", () => {
  const { bad } = checkCommits([commit("b", PRIVATE), commit("d", NOREPLY, PRIVATE)]);
  const text = formatFailure(bad);
  assert.match(text, /^หยุด: 2 commit/);
  assert.match(text, /bbbbbbb: ผู้เขียน \(author\) และ committer/);
  assert.match(text, /ddddddd: committer$/m);
  assert.ok(!text.includes(sha("b")), "ใช้ SHA สั้น");
  for (const s of ["git config user.email", "--reset-author", "git rebase -r origin/main", "--force-with-lease", "docs/deploy-guide.md", "Block command line pushes that expose my email", "Keep my email addresses private", "วิทยากร"]) {
    assert.ok(text.includes(s), s);
  }
  for (const part of ["somchai", "secret", "gmail"]) assert.ok(!text.toLowerCase().includes(part), part);
});

test("แปลง git log: แยก SHA ผู้เขียน committer ด้วย tab ข้ามบรรทัดว่าง", () => {
  assert.deepEqual(parseLog(`${sha("a")}\t${NOREPLY}\t${WEB_FLOW}\n\n${sha("b")}\t${PRIVATE}\t${PRIVATE}\n`), [
    commit("a", NOREPLY, WEB_FLOW),
    commit("b", PRIVATE),
  ]);
});

// ---- รันจริงกับ git ใน repo ชั่วคราว (ไม่ใช้เน็ต ไม่อ่าน config ของเครื่อง) ----
const script = fileURLToPath(new URL("../tools/check-commit-emails.mjs", import.meta.url));

test("รันจริง: ตรวจเฉพาะ origin/main..HEAD ไม่นับ commit บน main ของบัญชีกลาง และไม่พิมพ์อีเมลลง log", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "email-check-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = {
    PATH: process.env.PATH, HOME: dir, LANG: "C", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: devNull,
  };
  const git = (args, extraEnv = {}) =>
    execFileSync("git", args, { cwd: dir, env: { ...env, ...extraEnv }, encoding: "utf8" }).trim();
  // แต่ละ commit แก้ไฟล์จริง (commit ว่างแล้ว amend ใน rebase git จะหยุดถาม)
  const commitAs = (email, msg, extraEnv) => {
    writeFileSync(join(dir, `${msg}.txt`), msg);
    git(["add", "."]);
    git(["-c", "user.name=x", "-c", `user.email=${email}`, "-c", "commit.gpgsign=false", "commit", "-q", "-m", msg], extraEnv);
  };
  const run = () => {
    const res = spawnSync(process.execPath, [script], { cwd: dir, env, encoding: "utf8" });
    return { status: res.status, out: res.stdout + res.stderr };
  };

  git(["init", "-q", "-b", "main"]);
  // commit ฐานบน main เป็นอีเมลบัญชีกลาง (ไม่ใช่ noreply) แต่อยู่ใน origin/main จึงไม่ถูกตรวจ
  commitAs("shared@company.example", "base");
  git(["update-ref", "refs/remotes/origin/main", "HEAD"]);
  git(["switch", "-q", "-c", "team-07"]);

  let r = run();
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /ผ่าน: 0 commit/);

  commitAs(NOREPLY, "fix");
  commitAs(NOREPLY, "web", { GIT_COMMITTER_EMAIL: WEB_FLOW, GIT_COMMITTER_NAME: "GitHub" });
  r = run();
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /ผ่าน: 2 commit/);

  commitAs(PRIVATE, "oops");
  const badSha = git(["rev-parse", "--short=7", "HEAD"]);
  commitAs(NOREPLY, "after", { GIT_COMMITTER_EMAIL: PRIVATE });
  const badSha2 = git(["rev-parse", "--short=7", "HEAD"]);
  r = run();
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /หยุด: 2 commit/);
  assert.ok(r.out.includes(`${badSha}: ผู้เขียน (author) และ committer`), r.out);
  assert.ok(r.out.includes(`${badSha2}: committer`), r.out);
  for (const part of ["somchai", "secret", "gmail", "company"]) assert.ok(!r.out.toLowerCase().includes(part), part);

  // แก้ตามคู่มือ: ตั้งอีเมล noreply แล้ว reset-author ทุก commit ตั้งแต่ origin/main
  git(["config", "user.name", "x"]);
  git(["config", "user.email", NOREPLY]);
  git(["-c", "commit.gpgsign=false", "rebase", "-q", "-r", "origin/main", "--exec", "git commit -q --amend --reset-author --no-edit"]);
  r = run();
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /ผ่าน: 4 commit/);

  // ไม่มี origin/main (checkout ตื้น) → หยุดด้วยรหัส 2 ไม่ผ่านเงียบ ๆ
  git(["update-ref", "-d", "refs/remotes/origin/main"]);
  r = run();
  assert.equal(r.status, 2, r.out);
  assert.match(r.out, /fetch-depth: 0/);
});

// ---- workflow ----
test("workflow: งานเทสต์ checkout ประวัติเต็มแล้วรันตัวตรวจอีเมลก่อน node --test และงาน deploy รอผลงานเทสต์", () => {
  const wf = readFileSync(new URL("../.github/workflows/pair-deploy.yml", import.meta.url), "utf8");
  const testJob = wf.slice(wf.indexOf("\n  test:\n"));
  const deployJob = readFileSync(new URL("../.github/workflows/pair-publish.yml", import.meta.url), "utf8");
  assert.ok(testJob.length > 0 && deployJob.length > 0);
  const checkout = testJob.indexOf("uses: actions/checkout@");
  const depth = testJob.search(/^ {10}fetch-depth: 0$/m);
  const check = testJob.search(/^ {8}run: node tools\/check-commit-emails\.mjs$/m);
  const tests = testJob.search(/run: node --test$/m);
  assert.ok(checkout >= 0 && depth > checkout && check > depth && tests > check, "ลำดับ: checkout (fetch-depth 0) → ตรวจอีเมล → เทสต์");
  assert.match(testJob, /persist-credentials: false/);
  assert.match(deployJob, /workflow_run\.conclusion == 'success'/);
  assert.ok(!deployJob.includes("check-commit-emails"), "ตัวตรวจอยู่ในงานเทสต์ที่เดียว");
});
