// ด่านที่สองของกติกาอีเมล (docs/deploy-guide.md หัวข้อ "กติกาอีเมลใน commit"): ทุก commit ของ branch คู่
// ที่ยังไม่อยู่ใน origin/main ต้องมีอีเมลผู้เขียน (author) และ committer ลงท้าย @users.noreply.github.com
// ด่านแรกคือ GitHub ปฏิเสธ push เองเมื่อผู้เรียนเปิด "Block command line pushes that expose my email"
// ด่านนี้รันหลัง push อีเมลจึงขึ้น GitHub ไปแล้ว ทำได้แค่ไม่ deploy และบอกวิธีแก้
//
// ตรวจเฉพาะ origin/main..HEAD เพราะ commit บน main เป็นของบัญชีกลางของบริษัท (ไม่ใช่อีเมล noreply) และไม่ใช่งานของคู่
// ข้อความทุกบรรทัดที่พิมพ์ห้ามมีอีเมลที่ตก (log ของ Actions ใน repo public ใครก็เปิดได้) จึงพิมพ์แค่ SHA สั้นกับชื่อช่อง
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const BASE_REF = "origin/main";
export const GUIDE = "docs/deploy-guide.md";

// <id>+<username>@users.noreply.github.com และรูปเก่า <username>@users.noreply.github.com
// ยึดท้ายสตริง จึงไม่ผ่านกับโดเมนหลอกแบบ x@users.noreply.github.com.evil.com
const USER_NOREPLY = /^[^@\s]+@users\.noreply\.github\.com$/i;

// committer ของ commit ที่ทำบนหน้าเว็บ GitHub (web-flow) ใช้ได้เฉพาะช่อง committer ผู้เขียนยังต้องเป็น noreply ของผู้ใช้
// ตรวจแค่อีเมล ใครตั้ง committer เป็นอีเมลนี้เองก็ไม่ได้เปิดเผยอีเมลของใคร
const WEB_FLOW_COMMITTER = "noreply@github.com";

export const isUserNoreply = (email) => typeof email === "string" && USER_NOREPLY.test(email.trim());

const isAllowedCommitter = (email) =>
  isUserNoreply(email) || (typeof email === "string" && email.trim().toLowerCase() === WEB_FLOW_COMMITTER);

// commits: [{ sha, authorEmail, committerEmail }] คืน { ok, bad: [{ sha, fields: ["author" | "committer"] }] }
export function checkCommits(commits) {
  const bad = [];
  for (const c of commits) {
    const fields = [];
    if (!isUserNoreply(c.authorEmail)) fields.push("author");
    if (!isAllowedCommitter(c.committerEmail)) fields.push("committer");
    if (fields.length) bad.push({ sha: c.sha, fields });
  }
  return { ok: bad.length === 0, bad };
}

// แปลงผลของ git log --format=%H%x09%ae%x09%ce (บรรทัดละ commit)
export function parseLog(text) {
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => {
      const [sha, authorEmail = "", committerEmail = ""] = line.split("\t");
      return { sha, authorEmail, committerEmail };
    });
}

const FIELD_TH = { author: "ผู้เขียน (author)", committer: "committer" };

// ข้อความภาษาไทยเมื่อไม่ผ่าน ห้ามรับหรือใส่อีเมลใด ๆ ของ commit ลงไป
export function formatFailure(bad) {
  return [
    `หยุด: ${bad.length} commit ใช้อีเมลที่ไม่ใช่อีเมล noreply ของ GitHub (repo นี้เปิดสาธารณะ) รอบนี้ไม่ deploy`,
    ...bad.map((b) => `  - ${b.sha.slice(0, 7)}: ${b.fields.map((f) => FIELD_TH[f]).join(" และ ")}`),
    "",
    `อีเมลขึ้น GitHub ไปแล้ว แก้ทันทีตามหัวข้อ "กติกาอีเมลใน commit" ใน ${GUIDE}:`,
    '  1. GitHub → Settings → Emails เปิด "Keep my email addresses private" และ "Block command line pushes that expose my email"',
    '  2. ในโฟลเดอร์ repo: git config user.email "<อีเมล noreply จากหน้าเดียวกัน ลงท้าย @users.noreply.github.com>"',
    "  3. commit ล่าสุด: git commit --amend --reset-author --no-edit",
    "     หลาย commit: git rebase -r origin/main --exec 'git commit --amend --reset-author --no-edit'",
    "  4. git push --force-with-lease แล้วบอกวิทยากร",
    "commit บนหน้าเว็บ GitHub: เปิด Keep my email addresses private แล้วบอกวิทยากรให้ช่วยแก้ commit เก่า",
  ].join("\n");
}

function git(args, cwd) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

// อ่าน commit ของ branch ที่ยังไม่อยู่ใน origin/main (branch เท่ากับ main → ไม่มี commit → ผ่าน)
export function commitsSinceBase(cwd = process.cwd()) {
  git(["rev-parse", "--verify", "--quiet", `${BASE_REF}^{commit}`], cwd);
  return parseLog(git(["log", `${BASE_REF}..HEAD`, "--format=%H%x09%ae%x09%ce"], cwd));
}

function main() {
  let commits;
  try {
    commits = commitsSinceBase();
  } catch {
    // ไม่พิมพ์ข้อความของ git ต่อ เผื่อมีข้อมูลของ commit ติดมา
    console.error(`หยุด: อ่านประวัติเทียบกับ ${BASE_REF} ไม่ได้ (checkout ต้องตั้ง fetch-depth: 0)`);
    return 2;
  }
  const { ok, bad } = checkCommits(commits);
  if (!ok) {
    console.error(formatFailure(bad));
    return 1;
  }
  console.log(`ผ่าน: ${commits.length} commit ที่ยังไม่อยู่ใน ${BASE_REF} ใช้อีเมล noreply ของ GitHub ทุก commit`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
