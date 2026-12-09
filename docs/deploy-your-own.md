# deploy ขึ้น Cloudflare ของตัวเอง (ทำต่อหลังค่าย)

ในคาบเราใช้บัญชีของเวิร์กชอปที่จะถูกลบหลังจบค่าย ถ้าอยากเก็บงานไว้หรือลองทำทั้งวงจรเอง ทำตามนี้ด้วยบัญชีฟรีของตัวเอง
ต้องมี Node.js 22.12 ขึ้นไป (wrangler ไม่ยอมรันบนรุ่นต่ำกว่า) และ git ในเครื่อง ไม่ต้องติดตั้งแพ็กเกจใน repo (wrangler เรียกผ่าน `npx`)

## 1. เตรียม

1. fork repo ของเวิร์กชอปเข้าบัญชี GitHub ของตัวเอง แล้ว clone ลงเครื่อง
2. สมัคร Cloudflare แบบฟรีที่ https://dash.cloudflare.com/sign-up แล้วยืนยันอีเมล
3. ในแดชบอร์ดเปิดเมนู **Workers & Pages** ดูชื่อ subdomain `workers.dev` ของบัญชี ถ้าระบบให้ตั้งชื่อก่อนก็ตั้งเลย

## 2. ขึ้นเว็บจากเครื่อง (ทางเร็ว)

```sh
node --test                                   # เทสต์ควรผ่านก่อน
node tools/pair-deploy.mjs build              # สร้าง .pair-site/ จากไฟล์ที่อนุญาตเท่านั้น
npx wrangler@4.171.0 login                    # เปิดเบราว์เซอร์ให้ล็อกอิน Cloudflare
npx wrangler@4.171.0 deploy --config wrangler.pair.jsonc --name team-01
```

ได้เว็บที่ `https://team-01.<subdomain ของเรา>.workers.dev/` เปลี่ยน `team-01` เป็นชื่ออื่นได้ (ตัวอักษร ตัวเลข ขีด)
สิ่งที่ขึ้นเว็บมีแค่หน้าจับรางวัล หน้ารันเคส `src/` และ `cases/*.json` ดูกติกาใน `pairSiteFiles` ที่ [`tools/pair-deploy.mjs`](../tools/pair-deploy.mjs)

## 3. push to deploy บน fork ของตัวเอง

ทำให้ fork ของเรารันเทสต์และขึ้นเว็บเองทุกครั้งที่ push เหมือนในคาบ

1. **สร้าง API token:** Cloudflare → My Profile หรือ Manage Account → **Account API Tokens** → Create Token
   ใช้แม่แบบ **Edit Cloudflare Workers** จำกัดให้ใช้ได้กับบัญชีนี้บัญชีเดียว
2. **หา Account ID:** กด Ctrl+K (Cmd+K) ในแดชบอร์ดแล้วพิมพ์ "Copy account ID"
3. **ตั้ง environment ของ fork:** GitHub → fork ของเรา → **Settings** → **Environments** → `workshop-pairs`
   ใน **Deployment branches and tags** ให้เลือก **Selected branches and tags** และเพิ่มเฉพาะ branch `main`
   ใน **Environment secrets** สร้าง `CLOUDFLARE_API_TOKEN` และ `CLOUDFLARE_ACCOUNT_ID` ห้ามใส่ค่าเหล่านี้ลงไฟล์ใน repo
4. **เปิด Actions บน fork:** แท็บ **Actions** → กดยอมให้ workflow รัน (fork ปิดไว้ตอนแรก)
5. **สร้าง branch ชื่อ `team-01`** (workflow ทำงานเฉพาะ `team-01` ถึง `team-30`) แล้ว push

```sh
git switch -c team-01
git push -u origin team-01
```

ดูผลที่แท็บ Actions ทุก push ต่อจากนี้เข้า `team-01` จะรันเทสต์ก่อน ผ่านแล้วจึงขึ้นเว็บ

ถ้า fork นี้มีคนอื่นช่วยด้วย ให้ป้องกัน branch `main` เพื่อจำกัดสิทธิ์แก้ workflow ที่ขึ้นเว็บ และใช้ token ที่จำกัดไว้แค่ Workers ในบัญชีนี้

## 4. Worker กลาง (จอเวทีและหน้าเข้าร่วม)

Worker กลางเป็นคนละตัวกับ Worker ของคู่ มี config ของตัวเองที่รากของ repo (`wrangler.jsonc`) และใช้ Durable Object เก็บห้อง
ขั้นตอน deploy (`npx wrangler@4.171.0 deploy`) ความลับสองตัวที่ต้องตั้ง (`HOST_KEY` และ `PAIR_URL_TEMPLATE`) และวิธีสร้างลิงก์วิทยากร อยู่ในขั้น 2–4 ของ [ลำดับงานของผู้ดูแล](admin.md#ลำดับงานของผู้ดูแล) ห้ามใช้ `wrangler.pair.jsonc` กับ Worker กลาง

## ลบทิ้งเมื่อเลิกใช้

```sh
npx wrangler@4.171.0 delete --config wrangler.pair.jsonc --name team-01
```

แล้วลบ API token ในแดชบอร์ด Cloudflare และลบ secret ใน fork
