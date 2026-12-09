// สคริปต์ผู้ดูแล: ลบ Worker ของคู่ team-01…team-30 หลังจบค่าย (ไม่ลบ branch ไม่แตะ Worker กลาง)
//   node tools/delete-pairs.mjs --dry-run  แสดงแผน ไม่เรียกคำสั่งภายนอก ไม่ต้องมีตัวแปรแวดล้อม
//   node tools/delete-pairs.mjs            ทำจริง ต้องมี CLOUDFLARE_API_TOKEN และ CLOUDFLARE_ACCOUNT_ID
// อาร์กิวเมนต์อื่น (เช่นพิมพ์ --dry-run ผิด) หยุดก่อนทำอะไร
// รันซ้ำได้: Worker ที่ไม่มีแล้วถูกข้าม รายละเอียดใน docs/admin.md
import { runDelete, realExec, cliLog, parseAdminArgs } from "./pair-deploy.mjs";

let args;
try {
  args = parseAdminArgs(process.argv.slice(2));
} catch (err) {
  console.error(err.message);
  process.exit(2);
}

process.exitCode = runDelete({
  dryRun: args.dryRun,
  env: process.env,
  exec: realExec,
  log: cliLog,
});
