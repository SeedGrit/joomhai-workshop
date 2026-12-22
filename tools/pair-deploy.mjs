// push to deploy ของคู่: ตัวตรวจชื่อ branch, ไฟล์ที่ Worker ของคู่เสิร์ฟ, คำสั่ง deploy/ลบ และสคริปต์ผู้ดูแล
// ชื่อ Worker ทุกชื่อที่ส่งต่อให้คำสั่งภายนอกต้องผ่าน isPairName ก่อนเสมอ
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
// ตัวตรวจชื่ออยู่ใน src/pair-name.js ที่เดียว (จอเวทีในเบราว์เซอร์ใช้ชุดเดียวกัน)
import { isPairName, PAIR_NAMES } from "../src/pair-name.js";

export { isPairName, PAIR_NAMES };

export const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));

// ---- ไฟล์ที่ Worker ของคู่เสิร์ฟ (รายการอนุญาต) ----
// อะไรที่ไม่ตรงกติกาข้างล่างไม่ถูกเสิร์ฟ รวมถึงหน้าที่จะเพิ่มทีหลัง (join.html, stage.html, worker/**)
// 404.html = หน้าไม่พบหน้า (not_found_handling "404-page" ใน wrangler.pair.jsonc) favicon.svg = ไอคอนแท็บที่ทุกหน้าอ้างด้วย /favicon.svg
const ROOT_ASSETS = new Set(["index.html", "runner.html", "404.html", "favicon.svg", "SPEC.md"]);
const SRC_EXT = /\.(js|css|json|svg|png|webp|ico|woff2|txt)$/; // txt = สัญญาอนุญาตฟอนต์ข้างไฟล์ฟอนต์
const LATER_PAGES = /^(join|stage)([.\-_]|$)/; // โค้ดของหน้าเข้าร่วม/จอเวที ถ้าวางไว้ใน src/
// หน้าแรกเวิร์กชอป (workshop.html ไม่อยู่ใน PAGES) และแบบรีวิว (review.html, reviews.html) เป็นของ Worker กลางเท่านั้น
// CSS/JS ของหน้าเหล่านี้ใน src/ ก็ไม่ขึ้นเว็บของคู่
const CENTRAL_ONLY = /^(workshop|reviews?)([.\-_]|$)/;
// ยกเว้น src/stage-fonts/ (Chonburi + Anuphan): หน้าจับรางวัล/หน้ารันเคสใช้ฟอนต์ดีไซน์ YWC21 ชุดเดียวกับจอเวที
const SHARED_FONTS = "stage-fonts";

function isServed(path) {
  if (typeof path !== "string" || path.includes("\\")) return false;
  const parts = path.split("/");
  if (parts.some((p) => p === "" || p.startsWith(".") || p.startsWith("_"))) return false;
  if (parts.length === 1) return ROOT_ASSETS.has(path);
  const [top, ...rest] = parts;
  const file = rest.at(-1);
  if (top === "src") {
    if (rest.length > 1 && rest[0] === SHARED_FONTS) return /\.(woff2|txt)$/.test(file) && !rest.slice(1).some((p) => LATER_PAGES.test(p));
    return SRC_EXT.test(file) && !rest.some((p) => LATER_PAGES.test(p) || CENTRAL_ONLY.test(p));
  }
  if (top === "cases") return rest.length === 1 && file.endsWith(".json");
  return false;
}

// รับรายการ path แบบ posix (สัมพัทธ์กับรากของ repo) คืนเฉพาะที่ Worker ของคู่เสิร์ฟ เรียงแล้ว
export function pairSiteFiles(paths) {
  return [...new Set(paths)].filter(isServed).sort();
}

// ไฟล์ _headers ของ Workers static assets (ไม่ถูกเสิร์ฟเอง)
// จอเวทีของ Worker กลางดึง src/eligibility.js ข้าม origin จึงต้องเปิด CORS ไฟล์นี้
export const PAIR_HEADERS = `/src/eligibility.js
  Access-Control-Allow-Origin: *
  Cache-Control: no-store
/SPEC.md
  Content-Type: text/plain; charset=utf-8
/*
  X-Content-Type-Options: nosniff
`;

// เดินทั้ง repo (ข้ามโฟลเดอร์ซ่อน node_modules และ symlink) คืน path แบบ posix
function listFiles(root, skip) {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.name.startsWith(".") || entry.name === "node_modules" || full === skip) continue;
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) found.push(relative(root, full).split(sep).join("/"));
      // symlink และอย่างอื่นข้ามเสมอ: กันลิงก์ไปไฟล์นอก repo บนเครื่อง CI
    }
  };
  walk(root);
  return found;
}

// คัดลอกไฟล์ที่อนุญาตจาก root ไป out แล้วเขียน _headers คืนรายการไฟล์ที่คัดลอก
// out ต้องว่าง หรือเป็นผลจากการสร้างครั้งก่อน (มี _headers) จึงจะถูกล้าง
export function buildPairSite({ root, out }) {
  root = resolve(root);
  out = resolve(out);
  if (out === root || root.startsWith(out + sep)) throw new Error(`โฟลเดอร์ปลายทางต้องไม่ครอบ repo: ${out}`);
  if (existsSync(out)) {
    const entries = readdirSync(out);
    if (entries.length > 0 && !entries.includes("_headers")) {
      throw new Error(`ไม่ล้าง ${out} เพราะไม่ใช่โฟลเดอร์ที่สร้างจากสคริปต์นี้`);
    }
    rmSync(out, { recursive: true, force: true });
  }
  const sources = listFiles(root, out);
  const files = pairSiteFiles(sources);
  for (const file of files) {
    const src = join(root, file);
    if (!lstatSync(src).isFile()) continue;
    const dest = join(out, file);
    mkdirSync(dirname(dest), { recursive: true });
    cpSync(src, dest);
  }
  mkdirSync(out, { recursive: true });
  if (!files.includes("SPEC.md") && sources.includes("CRITERIA.md")) {
    cpSync(join(root, "CRITERIA.md"), join(out, "SPEC.md"));
    files.push("SPEC.md");
    files.sort();
  }
  writeFileSync(join(out, "_headers"), PAIR_HEADERS);
  return files;
}

// ---- คำสั่ง deploy / ลบ Worker ของคู่ ----
// wrangler เรียกผ่าน npx เท่านั้น (repo ไม่มี dependency) และปักเวอร์ชันไว้
export const WRANGLER = "wrangler@4.171.0";
// config ของ Worker ของคู่ แยกจาก config ของ Worker กลาง ไม่มี name ในไฟล์ ต้องส่ง --name เสมอ
export const PAIR_CONFIG = "wrangler.pair.jsonc";
export const PAIR_SITE_DIR = ".pair-site"; // ตรงกับ assets.directory ใน wrangler.pair.jsonc
export const REQUIRED_ENV = Object.freeze(["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"]);

function assertPairName(name) {
  if (!isPairName(name)) throw new Error(`ชื่อ Worker ของคู่ต้องเป็น team-01 ถึง team-30 เท่านั้น ได้ ${JSON.stringify(name)}`);
}

export function deployCommand(name) {
  assertPairName(name);
  return { cmd: "npx", args: ["--yes", WRANGLER, "deploy", "--config", PAIR_CONFIG, "--name", name] };
}

export function deleteCommand(name) {
  assertPairName(name);
  return { cmd: "npx", args: ["--yes", WRANGLER, "delete", "--config", PAIR_CONFIG, "--force", "--name", name] };
}

const branchCommand = (name) => {
  assertPairName(name);
  return { cmd: "git", args: ["push", "origin", `refs/remotes/origin/main:refs/heads/${name}`] };
};

const show = ({ cmd, args }) => [cmd, ...args].join(" ");

// อาร์กิวเมนต์ของสคริปต์ผู้ดูแล: ไม่มีอะไรเลย (ทำจริง) หรือ --dry-run ตัวเดียวเท่านั้น
// พิมพ์ผิด (--dryrun, -n) ต้องหยุด ไม่ใช่ตกไปทำจริง
export function parseAdminArgs(argv) {
  if (argv.length === 0) return { dryRun: false };
  if (argv.length === 1 && argv[0] === "--dry-run") return { dryRun: true };
  throw new Error(`หยุด: ไม่รู้จักอาร์กิวเมนต์ ${argv.map((a) => JSON.stringify(a)).join(" ")} ใช้ได้แค่ --dry-run หรือไม่ใส่อะไร ยังไม่ได้ทำอะไรเลย`);
}

// คืนชื่อตัวแปรที่ขาด (ไม่แตะค่า)
export function missingEnv(env) {
  return REQUIRED_ENV.filter((key) => !env[key]);
}

function stopForEnv(env, log) {
  const missing = missingEnv(env);
  if (missing.length === 0) return false;
  log(`หยุด: ยังไม่ได้ตั้งตัวแปรแวดล้อม ${missing.join(", ")} (ต้องมีทั้ง ${REQUIRED_ENV.join(" และ ")}) ยังไม่ได้ทำอะไรเลย`);
  return true;
}

function noteEnvInDryRun(env, log) {
  const missing = missingEnv(env);
  if (missing.length) log(`หมายเหตุ: ยังไม่ได้ตั้ง ${missing.join(", ")} ตอนทำจริงสคริปต์จะหยุดก่อนทำอะไร`);
}

const ok = (res) => res && res.status === 0;

// สร้าง branch team-01…team-30 จาก origin/main และ deploy Worker เริ่มต้นของแต่ละคู่
// exec(cmd, args) คืน { status, stdout, stderr } · build() สร้างโฟลเดอร์ไฟล์นิ่ง · คืนรหัสจบ
// คู่ที่มี branch แล้วถูกข้ามทั้งหมด (งานของคู่ deploy ผ่าน Actions ของ branch นั้น) จึงรันซ้ำได้
// ลำดับต่อคู่: deploy ก่อน แล้วค่อยสร้าง branch ถ้า deploy ล้ม branch ไม่ถูกสร้าง รันซ้ำแล้วลองใหม่
export function runSetup({ dryRun, env, exec, log, build }) {
  if (dryRun) {
    log("[ไม่ทำจริง] แผนสร้าง branch และ Worker ของคู่ (ไม่ได้ตรวจว่า branch ไหนมีอยู่แล้ว ตอนทำจริงจะข้ามตัวที่มี)");
    noteEnvInDryRun(env, log);
    log(`[ไม่ทำจริง] สร้างโฟลเดอร์ไฟล์นิ่ง ${PAIR_SITE_DIR} จาก main`);
    for (const name of PAIR_NAMES) {
      log(`[ไม่ทำจริง] ${name} ขึ้นเว็บ: ${show(deployCommand(name))}`);
      log(`[ไม่ทำจริง] ${name} สร้าง branch: ${show(branchCommand(name))}`);
    }
    return 0;
  }
  if (stopForEnv(env, log)) return 2;

  if (!ok(exec("git", ["fetch", "origin", "main"]))) {
    log("หยุด: git fetch origin main ไม่สำเร็จ");
    return 1;
  }
  const head = exec("git", ["rev-parse", "HEAD"]);
  const main = exec("git", ["rev-parse", "refs/remotes/origin/main"]);
  if (!ok(head) || !ok(main) || head.stdout.trim() !== main.stdout.trim()) {
    log("หยุด: ต้องรันจาก checkout ของ main ที่ตรงกับ origin/main (git switch main && git pull)");
    return 1;
  }
  const dirty = exec("git", ["status", "--porcelain"]);
  if (!ok(dirty) || dirty.stdout.trim() !== "") {
    log("หยุด: มีไฟล์ที่ยังไม่ commit ไฟล์นิ่งเริ่มต้นต้องมาจาก main ตรง ๆ");
    return 1;
  }
  const heads = exec("git", ["ls-remote", "--heads", "origin"]);
  if (!ok(heads)) {
    log("หยุด: อ่านรายชื่อ branch บน origin ไม่ได้");
    return 1;
  }
  const existing = new Set(
    heads.stdout.split("\n").map((line) => line.split("refs/heads/")[1]?.trim()).filter(isPairName),
  );

  build();
  let failed = 0;
  for (const name of PAIR_NAMES) {
    if (existing.has(name)) {
      log(`${name}: มี branch แล้ว ข้าม`);
      continue;
    }
    if (!ok(exec(deployCommand(name).cmd, deployCommand(name).args))) {
      log(`${name}: deploy ไม่สำเร็จ ยังไม่สร้าง branch รันสคริปต์ซ้ำเพื่อลองใหม่`);
      failed++;
      continue;
    }
    if (!ok(exec(branchCommand(name).cmd, branchCommand(name).args))) {
      log(`${name}: deploy แล้ว แต่สร้าง branch ไม่สำเร็จ รันสคริปต์ซ้ำเพื่อลองใหม่`);
      failed++;
      continue;
    }
    log(`${name}: เสร็จ`);
  }
  log(failed ? `จบ: ไม่สำเร็จ ${failed} คู่` : "จบ: ครบทุกคู่");
  return failed ? 1 : 0;
}

// เฉพาะข้อความของ Cloudflare ว่าไม่มี Worker นี้ (รหัส 10007) ไม่ใช่ "not found" ทั่วไป
// เช่น npm 404 หรือ npx หาไม่เจอ ซึ่งต้องนับว่าลบไม่สำเร็จ ไม่งั้นจะรายงานว่าลบครบทั้งที่ไม่ได้ลบ
const NOT_FOUND = /\b10007\b|worker does not exist/i;

// ลบ Worker ของคู่ team-01…team-30 (ไม่มีทางลบชื่ออื่น เพราะ deleteCommand ตรวจชื่อทุกครั้ง)
// Worker ที่ไม่มีอยู่แล้วนับว่าข้าม จึงรันซ้ำได้
export function runDelete({ dryRun, env, exec, log }) {
  if (dryRun) {
    log("[ไม่ทำจริง] แผนลบ Worker ของคู่ (ไม่ลบ branch และไม่แตะ Worker อื่น)");
    noteEnvInDryRun(env, log);
    for (const name of PAIR_NAMES) log(`[ไม่ทำจริง] ${name}: ${show(deleteCommand(name))}`);
    return 0;
  }
  if (stopForEnv(env, log)) return 2;

  let failed = 0;
  for (const name of PAIR_NAMES) {
    const { cmd, args } = deleteCommand(name);
    const res = exec(cmd, args);
    if (ok(res)) log(`${name}: ลบแล้ว`);
    else if (NOT_FOUND.test(`${res?.stdout ?? ""}\n${res?.stderr ?? ""}`)) log(`${name}: ไม่มี Worker นี้แล้ว ข้าม`);
    else {
      log(`${name}: ลบไม่สำเร็จ`);
      failed++;
    }
  }
  log(failed ? `จบ: ลบไม่สำเร็จ ${failed} ตัว` : "จบ: ไม่มี Worker ของคู่เหลือ");
  return failed ? 1 : 0;
}

// ---- ใช้จากบรรทัดคำสั่ง ----

// รันคำสั่งภายนอกแบบไม่ผ่าน shell (argv เป็นอาร์เรย์) ที่ราก repo แล้วส่งผลออกหน้าจอ
export function realExec(cmd, args) {
  const res = spawnSync(cmd, args, { cwd: REPO_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  if (res.error) return { status: 1, stdout: "", stderr: String(res.error.message) };
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);
  return res;
}

// บรรทัดที่บอกว่าหยุดหรือไม่สำเร็จไป stderr ที่เหลือไป stdout
export function cliLog(line) {
  (/^หยุด|ไม่สำเร็จ/.test(line) ? console.error : console.log)(line);
}

export const buildDefault = () => buildPairSite({ root: REPO_ROOT, out: join(REPO_ROOT, PAIR_SITE_DIR) });

// node tools/pair-deploy.mjs build          สร้าง .pair-site/ จากไฟล์ในเครื่อง
// node tools/pair-deploy.mjs deploy <branch> ใช้ใน CI: ตรวจชื่อ ตรวจ secret สร้าง แล้ว deploy ขึ้น Worker ชื่อเดียวกัน
function main([command, name]) {
  if (command === "build") {
    const files = buildDefault();
    console.log(`สร้าง ${PAIR_SITE_DIR}/ แล้ว ${files.length} ไฟล์ + _headers`);
    return 0;
  }
  if (command === "deploy") {
    if (!isPairName(name)) {
      console.error("หยุด: ชื่อ branch ต้องเป็น team-01 ถึง team-30 เท่านั้น ไม่ deploy");
      return 2;
    }
    if (stopForEnv(process.env, cliLog)) return 2;
    const files = buildDefault();
    console.log(`${name}: ไฟล์ที่จะขึ้นเว็บ ${files.join(", ")}`);
    const { cmd, args } = deployCommand(name);
    const res = spawnSync(cmd, args, { cwd: REPO_ROOT, stdio: "inherit" });
    return res.status ?? 1;
  }
  console.error("ใช้: node tools/pair-deploy.mjs build | deploy <team-NN>");
  return 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
