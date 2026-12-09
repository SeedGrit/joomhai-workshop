// สคริปต์ผู้ดูแล: สร้าง branch team-01…team-30 จาก main และ deploy Worker เริ่มต้นของแต่ละคู่
//   node tools/setup-pairs.mjs --dry-run   แสดงแผน ไม่เรียกคำสั่งภายนอก ไม่ต้องมีตัวแปรแวดล้อม
//   node tools/setup-pairs.mjs             ทำจริง ต้องมี CLOUDFLARE_API_TOKEN และ CLOUDFLARE_ACCOUNT_ID
// อาร์กิวเมนต์อื่น (เช่นพิมพ์ --dry-run ผิด) หยุดก่อนทำอะไร
// รันซ้ำได้: คู่ที่มี branch แล้วถูกข้าม รายละเอียดใน docs/admin.md
import { runSetup, realExec, cliLog, buildDefault, parseAdminArgs } from "./pair-deploy.mjs";

let args;
try {
  args = parseAdminArgs(process.argv.slice(2));
} catch (err) {
  console.error(err.message);
  process.exit(2);
}

process.exitCode = runSetup({
  dryRun: args.dryRun,
  env: process.env,
  exec: realExec,
  log: cliLog,
  build: buildDefault,
});
