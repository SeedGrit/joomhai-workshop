# คู่มือผู้ดูแล

## ลำดับงานของผู้ดูแล

ทำตามลำดับนี้ทีละขั้น ทุกขั้นที่แตะบัญชีจริง (deploy, ตั้ง secret, สร้างคู่, เชิญผู้เรียน, เปิด repo public) ทำเมื่อเจ้าของสั่งเท่านั้น
รายละเอียดของแต่ละขั้นอยู่ในหัวข้อถัดไป ตัวอย่างใช้ชื่อ Worker กลาง `joomhai-workshop` ตาม `name` ใน `wrangler.jsonc`

1. **เตรียม:** บัญชี Cloudflare ฟรีของเวิร์กชอป, subdomain `workers.dev`, API token แม่แบบ **Edit Cloudflare Workers** และ Account ID (ตาราง "สิ่งที่ต้องมี")
   เครื่องที่ใช้ต้องมี Node.js 22.12 ขึ้นไป บน macOS หรือ Linux แล้วตั้งตัวแปรใน shell โดยไม่ให้ค่าค้างในประวัติ:

   ```sh
   read -rs CLOUDFLARE_API_TOKEN && export CLOUDFLARE_API_TOKEN     # วาง token แล้วกด Enter (ไม่แสดงบนจอ)
   read -rs CLOUDFLARE_ACCOUNT_ID && export CLOUDFLARE_ACCOUNT_ID
   ```

2. **deploy Worker กลาง** จาก checkout ของ `main` ที่ไม่มีไฟล์ค้าง (ใช้ `wrangler.jsonc` ที่รากของ repo ไม่ใช่ `wrangler.pair.jsonc`):

   ```sh
   git switch main && git pull && git status --short     # ต้องไม่มีอะไรค้าง
   npx --yes wrangler@4.171.0 deploy
   ```

   ได้ `https://joomhai-workshop.<subdomain>.workers.dev` ถ้า wrangler ไม่รู้จักฟิลด์ `exports` ใน `wrangler.jsonc` ให้เปลี่ยนเป็น
   `"migrations": [{ "tag": "v1", "new_sqlite_classes": ["Room"] }]` ก่อน deploy ครั้งแรกเท่านั้น (deploy ด้วย `exports` ไปแล้วเปลี่ยนกลับไม่ได้)
   push เข้า `main` ไม่ deploy Worker กลางเอง ถ้าแก้หน้าเว็บหลังจากนี้ต้องรันคำสั่งนี้อีกครั้ง (secret ยังอยู่)

3. **ตั้ง secret สองตัวของ Worker กลาง** (แต่ละคำสั่งถามค่าแล้ว deploy รุ่นใหม่ให้ทันที ไม่ต้อง deploy ซ้ำ):

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(24).toString('base64url'))"   # สุ่มกุญแจวิทยากร เก็บในตัวจัดการรหัสผ่าน
   npx --yes wrangler@4.171.0 secret put HOST_KEY             # วางกุญแจที่สุ่มได้
   npx --yes wrangler@4.171.0 secret put PAIR_URL_TEMPLATE    # วาง https://{team}.<subdomain>.workers.dev
   ```

   ตรวจ: `https://joomhai-workshop.<subdomain>.workers.dev/api/pair-config` ต้องเห็นแม่แบบที่ตั้ง และ `/join` เปิดได้
   ไม่บังคับ: ถ้าต้องการให้ QR บนจอเวทีชี้ไปที่อยู่อื่น (เช่นโดเมนของเวิร์กชอป) ตั้ง `JOIN_URL` ตามหัวข้อ "QR บนจอเวทีชี้ไปที่ไหน (`JOIN_URL`)"

4. **สร้างลิงก์วิทยากร:** `https://joomhai-workshop.<subdomain>.workers.dev/stage#key=<HOST_KEY>`
   เปิดแล้วต้องเห็นแผงวิทยากร ตัวนับ 0 คน และป้าย "กำลังใช้: โค้ดเดิม" บนหัวจอ ถ้าขึ้นว่ากุญแจไม่ถูกต้อง แปลว่าค่าในลิงก์ไม่ตรงกับ `HOST_KEY`
   ส่งลิงก์ให้วิทยากรคนเดียวทางช่องส่วนตัว ไม่ใส่ในสไลด์หรือแชตของห้อง กุญแจอยู่หลัง `#` จึงไม่ถูกส่งไปเซิร์ฟเวอร์ และจอลบออกจากแถบที่อยู่หลังเปิด
   **เปิดจอเวทีแท็บเดียวบนเครื่องเดียว** สองแท็บที่ใช้ลิงก์วิทยากรพร้อมกันกดสุ่มแล้วบันทึกรอบซ้อนกันได้ ถ้าลิงก์หลุด เปลี่ยนกุญแจด้วย `secret put HOST_KEY` อีกครั้ง ลิงก์เก่าใช้ไม่ได้ทันที

5. **GitHub:** ป้องกัน `main` กับ `solution` แล้วสร้าง environment `workshop-pairs` จำกัดให้ใช้ได้จาก branch `main` เท่านั้น ก่อนตั้งสอง secret ของ Cloudflare ใน environment นี้ (ตาราง "สิ่งที่ต้องมี")

6. **สร้าง branch และ Worker ของคู่ทั้ง 30 ชุด:** `node tools/setup-pairs.mjs --dry-run` แล้ว `node tools/setup-pairs.mjs` (หัวข้อ "สคริปต์")
   ตรวจ: `https://team-01.<subdomain>.workers.dev/` เปิดได้ และ `curl -sI https://team-01.<subdomain>.workers.dev/src/eligibility.js` มี `access-control-allow-origin: *`
   แล้วบนจอเวทีลอง "ใช้โค้ดของ team-01" ต้องขึ้นว่าใช้โค้ดของ team-01 แล้ว (กด "กลับไปโค้ดเดิม" หลังลอง)

7. **เชิญผู้เรียน:** repo → Settings → Collaborators สิทธิ์ write อย่างน้อยหนึ่งวันก่อนคาบ (GitHub จำกัด 50 คำเชิญต่อ 24 ชั่วโมง)
   ส่ง [`deploy-guide.md`](deploy-guide.md) ให้ผู้เรียนรับคำเชิญก่อนวันคาบ

8. **หลังทดสอบ:** กด "เริ่มใหม่" ที่หน้าควบคุมและยืนยัน ให้ตัวนับเป็น 0 ประวัติว่าง และป้ายขึ้นว่าใช้โค้ดเดิมก่อนวันคาบ

9. **หลังจบค่าย:** ทำตามหัวข้อ "เก็บกวาดหลังจบค่าย" ข้างล่างตามลำดับ

## Worker ของคู่ (push to deploy)

ที่มา: [ADR 0003](adr/0003-push-to-deploy-per-pair.md) · คู่มือผู้เรียน: [deploy-guide.md](deploy-guide.md)
ทุกขั้นที่แตะบัญชีจริง (deploy, เชิญผู้เรียน, เปิด repo public) ทำเมื่อเจ้าของสั่งเท่านั้น

### ทำงานอย่างไร

- push เข้า branch `team-01`…`team-30` → [`pair-test`](../.github/workflows/pair-deploy.yml)
  1. งาน `test` (ไม่มี secret): checkout commit ที่ push แล้วรัน `node --test`
  2. เมื่อเทสต์ผ่าน [`pair-deploy`](../.github/workflows/pair-publish.yml) รันจาก `main` ตรวจชื่อคู่ หัว branch และตรวจว่า workflow เครื่องมือ เทสต์ของระบบ และ config ไม่ถูกแก้ใน branch ของคู่
     จากนั้นอ่านไฟล์ของคู่เพื่อสร้าง `.pair-site/` ด้วยเครื่องมือจาก `main` (`index.html`, `runner.html`, `404.html`, `favicon.svg`, `SPEC.md` ถ้ามี, ไฟล์ที่อนุญาตใน `src/`, `cases/*.json` และ `_headers`),
     แล้วรัน `npx --yes wrangler@4.171.0 deploy --config wrangler.pair.jsonc --name team-NN`
- Worker ของคู่เป็นไฟล์นิ่งล้วน ไม่มีโค้ดฝั่งเซิร์ฟเวอร์ ไม่มี docs, test, tools, `_solution`, ไฟล์ซ่อน, หน้าเข้าร่วม หรือจอเวที
  พาธที่ไม่มีไฟล์ได้หน้า `404.html` พร้อม HTTP 404 (`assets.not_found_handling: "404-page"` ใน `wrangler.pair.jsonc` เหมือน Worker กลาง)
  ไฟล์ใหม่ที่ไม่ตรงกติกาใน `pairSiteFiles` ไม่ถูกเสิร์ฟจนกว่าจะเพิ่มกติกาพร้อมเทสต์
- `src/eligibility.js` มีส่วนหัว `Access-Control-Allow-Origin: *` และ `Cache-Control: no-store` ให้จอเวทีของ Worker กลางดึงได้
- `wrangler.pair.jsonc` เป็น config ของ Worker ของคู่เท่านั้น ไม่มี `name` ในไฟล์ ต้องส่ง `--name` ทุกครั้ง

### ความเสี่ยงที่ยอมรับ

เก็บ token ไว้ใน environment ที่อนุญาตเฉพาะ `main` ใช้ token ของบัญชี Cloudflare สำหรับเวิร์กชอปและลบเมื่อจบค่าย
ผู้เรียนที่มีสิทธิ์ write ยังแก้ branch ของคู่อื่นได้ อาศัยกติกาในห้อง

- `cases/`: คู่เขียนและแก้เคสเองได้ ให้ AI ช่วยรีวิวความครอบคลุม แล้วรันเองก่อนส่ง
- `index.html`, `runner.html`, `404.html`, `src/**`: เนื้อหาอะไรก็ได้ขึ้นที่ `team-NN.<subdomain>.workers.dev` ของบัญชีเวิร์กชอป ถ้ามีคนเอาไปทำหน้าหลอกหรือของผิดกติกา บัญชีอาจถูก Cloudflare ระงับ ให้ลบ Worker ตัวนั้นด้วย `npx wrangler@4.171.0 delete --config wrangler.pair.jsonc --name team-NN`
- `cases/*.json` ถูกเสิร์ฟสาธารณะโดยตั้งใจ (หน้ารันเคสโหลด `cases/example.json`) repo เป็น public อยู่แล้ว เคสต้องใช้รายชื่อสมมติเท่านั้น
- `_headers`, `_redirects` หรือไฟล์ที่ขึ้นต้นด้วย `.` หรือ `_` บน branch ไม่ถูกคัดลอก `_headers` ถูกเขียนใหม่ทุกครั้ง symlink ถูกข้าม ไฟล์ใหญ่เกินเพดาน Cloudflare (25 MiB ต่อไฟล์) ทำให้ deploy ล้มเท่านั้น
- `wrangler@4.171.0` ถูกดึงด้วย `npx` ทุกรอบ dependency ย่อยของมันไม่ได้ล็อกเวอร์ชัน

### สิ่งที่ต้องมี

| อะไร | ที่ไหน | หมายเหตุ |
| --- | --- | --- |
| บัญชี Cloudflare ฟรีของเวิร์กชอป | เจ้าของสมัคร | แผนฟรีมีเพดาน 100 Worker ต่อบัญชี เราใช้ 31 (30 คู่ + Worker กลาง) |
| subdomain `workers.dev` | แดชบอร์ด Workers & Pages | URL ของคู่คือ `team-NN.<subdomain>.workers.dev` ไม่เขียน subdomain จริงลง repo |
| API token | Account API Tokens → แม่แบบ **Edit Cloudflare Workers** จำกัดบัญชีเวิร์กชอปบัญชีเดียว | |
| environment `workshop-pairs` | repo → Settings → Environments | Deployment branches and tags → Selected branches and tags → เพิ่ม branch `main` |
| secret `CLOUDFLARE_API_TOKEN` | Environment secrets ของ `workshop-pairs` | ค่า token |
| secret `CLOUDFLARE_ACCOUNT_ID` | ที่เดียวกัน | Ctrl/Cmd+K ในแดชบอร์ด → "Copy account ID" |
| ป้องกัน `main` และ `solution` | Settings → Branches/Rulesets | ห้าม push ตรง (ADR 0003) |
| เชิญผู้เรียน | Settings → Collaborators สิทธิ์ write | GitHub จำกัด 50 คำเชิญต่อ repo ต่อ 24 ชั่วโมง เชิญก่อนวันคาบอย่างน้อยหนึ่งวัน |

### จอเวทีใช้โค้ดของคู่ (`PAIR_URL_TEMPLATE`)

ปุ่ม "ใช้โค้ดของ team-NN" บนจอเวทีดึง `src/eligibility.js` จากที่อยู่ตามแม่แบบในตัวแปร `PAIR_URL_TEMPLATE` ของ Worker กลาง (`{team}` ถูกแทนด้วย `team-01`..`team-30` ต้องเป็น `https://`) ตั้งครั้งเดียวด้วย `npx wrangler@4.171.0 secret put PAIR_URL_TEMPLATE` แล้ววาง `https://{team}.<subdomain>.workers.dev` (ใช้ secret เพราะค่าคงอยู่ข้าม deploy ค่านี้ไม่ใช่ความลับ จอเวทีอ่านได้ที่ `/api/pair-config`) ตอน `wrangler dev` ใส่ใน `.dev.vars` ส่วน `node tools/serve.mjs` อ่านจากตัวแปรแวดล้อม เช่น `PAIR_URL_TEMPLATE='http://127.0.0.1:9000/{team}'` (ในเครื่องใช้ `http://` กับ localhost ได้) ถ้าไม่ได้ตั้ง จอบอกเป็นไทยและยังใช้ช่องวางโค้ดได้

### QR บนจอเวทีชี้ไปที่ไหน (`JOIN_URL`)

QR บนจอเวทีและข้อความใต้ QR ใช้ `/join` ของที่อยู่ที่เปิดจอเวทีอยู่ ถ้าตั้งตัวแปร `JOIN_URL` ของ Worker กลาง (ไม่บังคับ) จะใช้ค่านั้นแทน
จึงเลือกได้ว่า QR พาไปที่ `https://joomhai-workshop.<subdomain>.workers.dev/join` หรือ `https://<โดเมน>/join` โดยไม่ต้องแก้โค้ด ไม่ว่าจะเปิดจอเวทีจากที่อยู่ไหน

- **รูปแบบ:** URL เต็มของหน้าเข้าร่วม เช่น `https://<โดเมน>/join` ต้องขึ้นต้นด้วย `https://` ไม่มีชื่อผู้ใช้หรือรหัสผ่าน ไม่มี `#` ยาวไม่เกิน 256 ตัวอักษร
  (`http://` ใช้ได้เฉพาะ `localhost` / `127.0.0.1` ตอนลองในเครื่อง) ค่าที่ไม่ถูกรูปแบบถูกมองว่าไม่ได้ตั้ง
- **ตั้ง:** `npx --yes wrangler@4.171.0 secret put JOIN_URL` แล้ววาง `https://<โดเมน>/join` (ใช้ secret แบบเดียวกับ `PAIR_URL_TEMPLATE` เพราะค่าคงอยู่ข้าม deploy ค่านี้ไม่ใช่ความลับ คำสั่งนี้ deploy รุ่นใหม่ให้ทันที)
- **ตรวจ:** เปิด `https://joomhai-workshop.<subdomain>.workers.dev/api/pair-config` ต้องเห็น `"joinUrl":"https://<โดเมน>/join"` (`null` = ไม่ได้ตั้งหรือรูปแบบไม่ถูก) แล้วเปิดจอเวทีใหม่ สแกน QR ต้องไปที่อยู่นั้น
- **เอาออก:** `npx --yes wrangler@4.171.0 secret delete JOIN_URL` แล้ว QR กลับไปใช้ `/join` ของที่อยู่ที่เปิดจอเวที
- ในเครื่อง: `JOIN_URL='https://<โดเมน>/join' node tools/serve.mjs` ตอน `wrangler dev` ใส่ใน `.dev.vars`
- จอเวทีวาด QR ด้วยที่อยู่ของหน้าเองก่อนทันที แล้ววาดใหม่เมื่ออ่านค่าได้ (ค่าเท่ากันไม่วาดซ้ำ) ถ้าอ่าน `/api/pair-config` ไม่สำเร็จ QR ยังเป็นที่อยู่ของหน้าเอง

**โดเมนของ Worker กลาง:** ประกาศใน `wrangler.jsonc` (`"routes"` แบบ `"custom_domain": true`) ไฟล์นี้เป็นหลัก deploy แล้วโดเมนยังอยู่ token ที่ใช้ deploy ต้องเห็นโซนของโดเมนนั้น
ต้องมี `"workers_dev": true` คู่กันเสมอ ไม่อย่างนั้นพอมี `routes` ที่อยู่ `workers.dev` จะถูกปิดตอน deploy ใครเอา repo ไป deploy ในบัญชีตัวเองให้ลบ `routes` ออก

### หน้าแรกของ Worker กลางและลิงก์ GitHub (`data-repository`)

Worker กลางเสิร์ฟหน้าแรกเวิร์กชอป (`workshop.html`) ที่ `/` และส่งลิงก์เก่าอย่าง `/draw` กับ `/index.html` กลับหน้าแรก (ดู `worker/central-routes.js`)
หน้าจับรางวัลด้วยรายชื่อสมมติอยู่ที่ `/` ของเว็บของคู่ และที่ `/draw` เมื่อซ้อมด้วย `node tools/serve.mjs` ในเครื่อง

- **ถ้อยคำบนหน้าแรก:** แก้ใน `workshop.html` ไฟล์เดียว (หัวเรื่อง สามขั้น การ์ด รายการไฟล์ ท้ายหน้า)
- **ลิงก์ GitHub:** ตั้งที่ `data-repository="..."` ของ `<section id="workshop-files">` ใน `workshop.html` ที่เดียว เป็น URL รากของ repo เช่น `https://github.com/<owner>/<repo>`
  เว้นว่างหรือรูปแบบไม่ถูก = ส่วน "ดูไฟล์ใน GitHub" และลิงก์ GitHub ท้ายหน้าซ่อน เมื่อตั้งแล้วแถวไฟล์เปิด `blob/main/<ไฟล์>` แถว `docs/prompts/` เปิด `tree/main/docs/prompts` และแถว README เปิดราก repo
  แก้แล้ว commit และ deploy Worker กลาง (`npx --yes wrangler@4.171.0 deploy`) ตั้งเมื่อ repo เปิด public แล้วเท่านั้น

### แบบรีวิว (`/review` และ `/reviews`)

- ผู้เรียนเปิด `https://joomhai-workshop.<subdomain>.workers.dev/review` ส่งรีวิวได้เครื่องละหนึ่งอัน ส่งซ้ำแล้วแทนอันเดิม ห้องรับสูงสุด 500 รีวิว
- ผลรีวิว: เปิด `/reviews` แล้วพิมพ์กุญแจผู้จัด (`HOST_KEY`) ในช่อง «กุญแจผู้จัด» กด Enter หรือ «เข้าดูผลรีวิว» หน้าตรวจกุญแจกับเซิร์ฟเวอร์ (ส่งทาง header `Authorization` เท่านั้น) ถูกแล้วจำไว้ใน localStorage ของเบราว์เซอร์นั้น กด «ออกจากระบบ» เพื่อลบ (ใช้เครื่องร่วมกับคนอื่นต้องกดทุกครั้ง)
  ลิงก์ `/reviews#key=<HOST_KEY>` ยังใช้ได้ (กุญแจอยู่หลัง `#` หน้าลบออกจากแถบที่อยู่และจำไว้เช่นกัน) เปลี่ยน `HOST_KEY` แล้วกุญแจที่จำไว้ใช้ไม่ได้ หน้ากลับไปถามกุญแจเอง มีปุ่ม "ดาวน์โหลด CSV" (UTF-8 เปิดใน Excel/Google Sheets ได้) และปุ่ม "ล้างรีวิวทั้งหมด"
- รีวิวเก็บในห้องเดียวกันแต่แยกคีย์ นาฬิกาปลุก 24 ชั่วโมงและปุ่ม "เริ่มใหม่" ไม่ลบรีวิว ดาวน์โหลด CSV เก็บไว้แล้วกด "ล้างรีวิวทั้งหมด" เอง (หรือลบ Worker กลาง)
- ในเครื่อง: `http://127.0.0.1:5173/review` และ `http://127.0.0.1:5173/reviews#key=dev-host-key` โค้ดอยู่ใน `worker/reviews.js`
- งานที่ไม่ใช่คาบเวิร์กชอป (เช่น Meetup) ใช้ Worker แบบรีวิวแยกตัวในหัวข้อถัดไป ไม่ใช้ Worker กลาง

### Worker แบบรีวิว (review.menn.me)

แบบรีวิวของ VibeVai Meetup 26 ธ.ค. 2569 เป็น Worker แยกชื่อ `review-menn` (config `wrangler.review.jsonc`) ไม่ใช่ Pages และไม่เกี่ยวกับ Worker กลาง
ชื่อ Worker ที่เก็บรีวิว (Durable Object `ReviewBox`) และ secret `HOST_KEY` แยกจาก Worker กลางทั้งหมด deploy ตัวนี้ไม่แตะ `ywc21.menn.me`

- เสิร์ฟเฉพาะ `/review` `/reviews` `/screen` ไฟล์ JS/CSS/ฟอนต์/ไอคอนที่สามหน้านี้โหลด และ API ของมัน (`/api/review` `/api/review/me` `/api/reviews` `/api/screen` `/api/screen/limit` `/api/screen/draw` `/api/screen/draws` `/api/screen/winners`) (`/` ส่งต่อไป `/review`) หน้าอื่นของ repo ได้ 404 (รายการอยู่ใน `worker/review-site.js`)
- ไม่ให้เครื่องมือค้นหาเก็บ: ทุกคำตอบมี `X-Robots-Tag: noindex, nofollow` และ `/robots.txt` ห้ามทั้งเว็บ
- ชื่องานบนหน้าแก้ที่ `vars` ของ `wrangler.review.jsonc` (`EVENT_NAME` บนแถบบน `EVENT_TITLE` หัวเรื่องและชื่อแท็บ) แล้ว deploy ใหม่
- โซน `menn.me` ต้องอยู่ในบัญชี Cloudflare เดียวกัน และต้องยังไม่มีระเบียน DNS ชื่อ `review` (custom domain สร้าง DNS และใบรับรองให้เอง)

ขั้นตอน (รันที่รากของ repo ใช้การ login หรือ `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_API_TOKEN` แบบเดียวกับ Worker กลาง):

1. `npx --yes wrangler@4.171.0 deploy -c wrangler.review.jsonc`
2. สุ่มกุญแจผู้จัดใหม่ (อย่าใช้ซ้ำกับ Worker กลาง) ด้วย `node -e "console.log(require('node:crypto').randomBytes(24).toString('base64url'))"`
   แล้ว `npx --yes wrangler@4.171.0 secret put HOST_KEY -c wrangler.review.jsonc` วางกุญแจนั้น (คำสั่งนี้ deploy รุ่นใหม่ให้ทันที)
3. ลิงก์ผู้เข้าร่วม (ทำ QR): `https://review.menn.me/review` · ผู้จัด: เปิด `https://review.menn.me/reviews` แล้วพิมพ์กุญแจผู้จัด หรือใช้ลิงก์ `https://review.menn.me/reviews#key=<HOST_KEY>` (ห้ามแชร์) · จอโปรเจกเตอร์: `https://review.menn.me/screen`
4. หลังงาน: ดาวน์โหลด CSV แล้วกด "ล้างรีวิวทั้งหมด" ถ้าไม่ใช้ต่อ ลบทั้ง Worker และรีวิวด้วย `npx --yes wrangler@4.171.0 delete -c wrangler.review.jsonc`

จอรายชื่อและการสุ่มของที่ระลึก (`/screen` มีเฉพาะ Worker แบบรีวิว):

- เปิด `https://review.menn.me/screen` บนเครื่องที่ต่อโปรเจกเตอร์ พิมพ์กุญแจผู้จัดตัวเดียวกับ `/reviews` เครื่องที่เข้า `/reviews` ไว้แล้วเข้าได้เลย (มีลิงก์ «เปิดจอรายชื่อ» ในหน้านั้น) อย่าพิมพ์หรือเปิดดูกุญแจขณะจอขึ้นโปรเจกเตอร์
- จอแสดง QR ไป `https://review.menn.me/review` จำนวนคนที่ส่ง และชื่อเล่น โหลดใหม่เองทุก 2 วินาที จอไม่แสดงรหัส คนที่เว้นชื่อเล่นว่างไม่อยู่ในรายชื่อแต่ยังถูกนับและมีสิทธิ์ลุ้นเท่ากัน จอบอกด้วยบรรทัด «อีก N คนไม่ได้แสดงชื่อ มีสิทธิ์ลุ้นเท่ากัน» ถ้าสุ่มได้คนกลุ่มนี้ จอขึ้นว่า «ผู้ร่วมรีวิวที่ไม่ได้แสดงชื่อ»
- ตรวจผู้โชคดีตอนรับของ: เปิด `https://review.menn.me/reviews` บนมือถือหรือเครื่องที่ไม่ได้ต่อโปรเจกเตอร์ การ์ด «ผู้โชคดี» มีลำดับ ชื่อ และรหัส เช่น `K274` (หลังสุ่มแต่ละครั้งกด «โหลดใหม่») ให้ผู้โชคดีเปิดหน้าขอบคุณในมือถือ แล้วเทียบว่า «รหัสยืนยันกับทีมงาน» ตรงกัน อย่าฉายหน้านี้ขึ้นจอ
- ผู้โชคดีไม่ได้แสดงชื่อ หรือมีชื่อซ้ำกันหลายคน: อ่านรหัสจากการ์ด «ผู้โชคดี» ออกเสียงในงาน เจ้าของรหัสแสดงรหัสเดียวกันในมือถือของตัวเอง
- จอไม่ได้รับคะแนน ข้อความรีวิว เวลา รหัส หรือโทเคนเครื่องจาก API รหัสของผู้โชคดีมีเฉพาะ `/api/screen/winners` ซึ่งหน้า `/reviews` เรียก
- พิธีกรกด «สุ่มผู้โชคดี» ครั้งละหนึ่งคน ทุกคนที่ยังไม่ได้มีโอกาสเท่ากัน ไม่ดูคะแนน คนที่ได้แล้วไม่ถูกสุ่มซ้ำแม้แก้ไขรีวิว ปิดหน้าเฉลยด้วยปุ่ม «ปิด» หรือ Esc แล้วสุ่มต่อ (หลังชื่อขึ้นรอประมาณ 1 วินาทีจึงปิดได้ หลังปิดรออีกประมาณ 1 วินาทีปุ่มสุ่มจึงกดได้ กันกดรัวแล้วสุ่มเกิน กดย้ำระหว่างนั้นยิ่งต้องรอ ให้เว้นจังหวะแล้วกดครั้งเดียว) กดซ้ำ ลองใหม่หลังเน็ตหลุด หรือเปิดสองจอ ไม่ทำให้สุ่มเกิน
- ตั้งจำนวนผู้โชคดี: พิมพ์ตัวเลข 1–500 ในช่อง «จำนวนผู้โชคดี» ใต้ปุ่มสุ่ม แล้วกด «บันทึก» หรือ Enter (Enter ไม่สุ่ม) เว้นว่างแล้วบันทึก = ไม่จำกัด ซึ่งเป็นค่าเริ่มต้น จอบอกความคืบหน้า เช่น «ได้แล้ว 2 จาก 5 คน» ครบแล้วปุ่มสุ่มปิด เพิ่มจำนวนแล้วสุ่มต่อได้ ตั้งต่ำกว่าจำนวนที่สุ่มไปแล้วไม่ได้ ตั้งมากกว่าจำนวนคนที่ส่งรีวิวได้ แต่สุ่มได้เท่าที่มีคน
- จำนวนนี้เก็บที่เซิร์ฟเวอร์ (`/api/screen/limit`) ทุกจอเห็นค่าเดียวกัน โหลดหน้าใหม่ยังอยู่ และเซิร์ฟเวอร์ไม่สุ่มเกิน «ล้างผลสุ่ม» และ «ล้างรีวิวทั้งหมด» ไม่ล้างจำนวนที่ตั้งไว้ พิมพ์แล้วยังไม่บันทึก ปุ่มสุ่มจะยังไม่ทำงาน กด Esc ในช่องเพื่อกลับไปใช้ค่าที่บันทึกไว้
- รายชื่อเกินประมาณ 80–90 คน จอกว้างแสดงเฉพาะชื่อล่าสุดกับ «+ อีก N ชื่อ» ทุกคนยังอยู่ในการสุ่มครบ
- หน้าจอขอให้เครื่องไม่พักจอเองขณะเปิดอยู่ แต่บางเบราว์เซอร์หรือโหมดประหยัดแบตไม่ยอม ก่อนงานให้ปิดการพักหน้าจอของเครื่องไว้ด้วย
- ซ้อมก่อนงาน: กด «ล้างผลสุ่ม» ที่ `/reviews` ลบเฉพาะผลสุ่ม รีวิวและรหัสอยู่ครบ ส่วน «ล้างรีวิวทั้งหมด» ลบทั้งรีวิว รหัส และผลสุ่ม คนที่เคยส่งจะเห็นแบบฟอร์มให้ส่งใหม่เมื่อเปิดหน้าอีกครั้ง หลังล้างรีวิวทั้งหมดให้โหลดหน้า `/screen` ใหม่ด้วย
- รีวิวที่ส่งก่อนมีจอนี้นับรวมและมีสิทธิ์ลุ้น แต่ไม่ขึ้นชื่อ เพราะตอนส่งยังไม่ได้บอกว่าชื่อจะขึ้นจอ (ส่งหรือแก้ไขอีกครั้งจากหน้าใหม่แล้วจึงขึ้นชื่อ) รหัสเติมให้เองเมื่อมีการสุ่มหรือเจ้าของรีวิวเปิดหน้าเดิม (เปิดจออย่างเดียวไม่แก้ข้อมูล) ไม่ต้องย้ายข้อมูลเอง คนที่ส่งไว้ก่อนมีรุ่นนี้และยังเปิดหน้าค้างอยู่ ต้องโหลดหน้าใหม่หนึ่งครั้งจึงเห็นรหัสของตัวเอง
- โค้ดอยู่ใน `worker/review-screen.js` `src/review-screen.js` `src/review-screen-logic.js` และ `src/review-code.js` (ถามรหัสในหน้าขอบคุณ)

ลองในเครื่อง: `node tools/serve-review.mjs` แล้วเปิด `http://127.0.0.1:5174/review` และ `http://127.0.0.1:5174/reviews` (พิมพ์กุญแจ `dev-host-key`) หรือ `http://127.0.0.1:5174/reviews#key=dev-host-key` จอรายชื่อที่ `http://127.0.0.1:5174/screen` ใช้กุญแจเดียวกัน (QR ชี้ไปเว็บจริงเสมอ)

### สคริปต์ (Node ล้วน ไม่มี dependency)

ต้องมี Node.js 22.12 ขึ้นไป (wrangler@4.171.0 ไม่ยอมรันบนรุ่นต่ำกว่า) และรันบน macOS หรือ Linux (บน Windows ใช้ WSL เพราะสคริปต์เรียก `npx` ตรงโดยไม่ผ่าน shell)

ทั้งสองสคริปต์ทำซ้ำได้ มีโหมด `--dry-run` ที่พิมพ์แผนโดยไม่เรียกคำสั่งภายนอกและไม่ต้องมีตัวแปรแวดล้อม
รับแค่ `--dry-run` หรือไม่ใส่อะไร อาร์กิวเมนต์อื่น (เช่นพิมพ์ผิดเป็น `--dryrun`) หยุดด้วยรหัส 2 ก่อนทำอะไร
ตอนทำจริงหยุดทันทีถ้าไม่มี `CLOUDFLARE_API_TOKEN` หรือ `CLOUDFLARE_ACCOUNT_ID` และไม่พิมพ์ค่าของทั้งสองตัว
ทุกชื่อที่ส่งให้ wrangler ผ่านตัวตรวจ `team-01`..`team-30` จึงลบหรือ deploy Worker ชื่ออื่น (รวม Worker กลาง) ไม่ได้

ตั้งตัวแปรโดยไม่ให้ค่าค้างในประวัติ shell (อย่าพิมพ์ค่าลงบรรทัดคำสั่ง) ใน bash/zsh:

```sh
read -rs CLOUDFLARE_API_TOKEN && export CLOUDFLARE_API_TOKEN     # วาง token แล้วกด Enter (ไม่แสดงบนจอ)
read -rs CLOUDFLARE_ACCOUNT_ID && export CLOUDFLARE_ACCOUNT_ID
```

**สร้าง branch และ Worker เริ่มต้น** (ก่อนวันคาบ หลังเจ้าของสั่ง และหลังตั้ง environment ใน GitHub แล้ว เพราะการสร้าง branch ทำให้ workflow รัน):

```sh
git switch main && git pull
node tools/setup-pairs.mjs --dry-run
node tools/setup-pairs.mjs          # หลังตั้งตัวแปรด้วย read -rs ข้างบน
```

- ต้องรันจาก checkout ของ `main` ที่ตรงกับ `origin/main` และไม่มีไฟล์ค้าง ไม่งั้นหยุด
- สร้าง `.pair-site/` จาก main ครั้งเดียว แล้วต่อคู่: deploy Worker `team-NN` ก่อน แล้ว `git push origin refs/remotes/origin/main:refs/heads/team-NN`
- คู่ที่มี branch อยู่แล้วถูกข้ามทั้งหมด (ไม่ deploy ทับงานของคู่) deploy ล้มแล้ว branch ไม่ถูกสร้าง รันซ้ำเพื่อลองใหม่
- การ push branch ทำให้ workflow ของ branch นั้นรันและ deploy ซ้ำอีกรอบ ไม่เป็นไร
- git push ใช้สิทธิ์ GitHub ของผู้ดูแลในเครื่อง

**ลบ Worker ของคู่ทั้งหมด** (หลังจบค่าย เมื่อเจ้าของสั่ง):

```sh
node tools/delete-pairs.mjs --dry-run
node tools/delete-pairs.mjs          # หลังตั้งตัวแปรด้วย read -rs ข้างบน
```

- รัน `npx --yes wrangler@4.171.0 delete --config wrangler.pair.jsonc --force --name team-NN` ทีละคู่
- Worker ที่ไม่มีแล้ว (Cloudflare ตอบรหัส `10007` หรือ "Worker does not exist") นับว่าข้าม ความล้มเหลวอื่นทุกแบบ (รวม npm 404 หรือหา npx ไม่เจอ) นับว่าลบไม่สำเร็จ จบด้วยรหัส 1
- ข้อความ error ของ wrangler เมื่อไม่มี Worker ยังไม่ได้ยืนยันบนบัญชีจริง ถ้ารอบที่สองยังขึ้น "ลบไม่สำเร็จ" ให้ดูข้อความของ wrangler ที่พิมพ์ไว้เหนือบรรทัดนั้น

### เก็บกวาดหลังจบค่าย

ทำตามลำดับนี้ ไม่งั้น push ที่เข้ามาระหว่างลบจะ deploy Worker กลับขึ้นมาด้วย token ที่ยังใช้ได้

1. GitHub: ถอดสิทธิ์ collaborator ของผู้เรียน แล้วปิด workflow `pair-deploy` (แท็บ Actions → pair-deploy → `...` → Disable workflow)
2. รอให้รอบที่กำลังรันในแท็บ Actions จบหรือกดยกเลิก
3. `node tools/delete-pairs.mjs` ลบ Worker ของคู่
4. หน้าควบคุม: กด "เริ่มใหม่" และยืนยัน (ไม่ต้องรอ 24 ชั่วโมง) แล้วที่ `/reviews#key=<HOST_KEY>` ดาวน์โหลด CSV และกด "ล้างรีวิวทั้งหมด" (รีวิวไม่ถูกลบด้วย "เริ่มใหม่") ถ้าเจ้าของไม่ใช้ Worker กลางต่อ ลบด้วย `npx --yes wrangler@4.171.0 delete` จาก checkout ของ `main` (ใช้ `wrangler.jsonc` ลบทั้ง Worker กลางและห้อง) ทำก่อนลบ token
5. Cloudflare: ลบ API token (และบัญชีเวิร์กชอปถ้าไม่ใช้แล้ว)
6. GitHub: ลบ secret `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` จาก environment `workshop-pairs`
7. ลบหรือเก็บ branch `team-NN` ตามที่เจ้าของตัดสิน (สคริปต์ไม่ลบ branch)
8. ถ้าไม่ได้ลบ Worker กลาง รายชื่อสดที่เหลือลบตามกติกาของ Worker กลาง

รายชื่อสดลบเองอย่างไร: ห้องของ Worker กลางเป็น Durable Object ตอนมีคนเข้าร่วมคนแรก ห้องตั้งนาฬิกาปลุกของ Durable Object (`ctx.storage.setAlarm`) ไว้ที่ 24 ชั่วโมงถัดไป พอถึงเวลา Cloudflare เรียก `alarm()` ของห้อง แล้วห้องลบรายชื่อสด โทเคนเครื่อง และประวัติทั้งหมด คนแรกที่เข้าร่วมหลังจากนั้นเริ่มนับ 24 ชั่วโมงรอบใหม่ ถ้านาฬิกาปลุกพลาด ห้องที่ครบเวลาแล้วก็ตอบว่าว่างทุกคำขออยู่ดี และคำขอแรกหลังครบเวลาลบข้อมูลในที่เก็บจริง (ถ้าไม่มีใครเปิดหน้าเลย ข้อมูลจะค้างจนกว่าจะมีคำขอ) วิทยากรล้างเองได้ทันทีด้วยปุ่ม "เริ่มใหม่" ที่หน้าควบคุม ดูโค้ดใน `worker/room.js` หัวข้อ "คุมรายชื่อและลบอัตโนมัติ"
