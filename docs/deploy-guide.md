# คู่มือขึ้นเว็บของคู่ (push to deploy)

ใช้หลังคู่รีวิวตัดสินว่า "ปล่อย" แล้ว ทำบนเว็บ GitHub ได้ทั้งหมด ไม่ต้องมี Node หรือ git ในเครื่อง

คู่ของเรามี branch กับ Worker ชื่อเดียวกัน เช่น `team-07`
commit เข้า branch นี้แล้ว GitHub รันเทสต์ทุกเคสใน `cases/` ให้อัตโนมัติ
ผ่านทุกเคสเว็บของคู่จึงอัปเดต ไม่ผ่านเว็บยังเป็นรุ่นเดิม

## กติกาอีเมลใน commit (ทำก่อนวันคาบ)

repo นี้เปิดสาธารณะ ชื่อและอีเมลใน commit ทุกคนเห็นได้ และอยู่ในประวัติของ repo ต่อไป
กติกาข้อเดียว: **ทุก commit ต้องใช้อีเมล noreply ของ GitHub** รูป `<id>+<username>@users.noreply.github.com` ห้ามใช้อีเมลจริงของใครเลย

### ตั้งค่า GitHub (ทุกคน ราว 2 นาที)

1. เปิด https://github.com/settings/emails (GitHub มุมขวาบน → **Settings** → **Emails**)
2. ติ๊ก **Keep my email addresses private** แล้ว commit บนหน้าเว็บ GitHub ใช้อีเมล noreply ให้เอง
3. ติ๊ก **Block command line pushes that expose my email** นี่คือด่านแรก: push จาก git ในเครื่องที่จะเปิดเผยอีเมลของเรา GitHub ปฏิเสธทั้ง push อีเมลไม่ขึ้น GitHub
   (GitHub ดูแค่ commit ล่าสุดของ push และเฉพาะอีเมลที่ผูกกับบัญชี จึงยังต้องตรวจเองก่อน push ตามข้างล่าง)
4. อีเมล noreply ของเราอยู่ในคำอธิบายใต้ช่อง Keep my email addresses private ในหน้าเดียวกัน ลงท้าย `@users.noreply.github.com` คัดลอกเก็บไว้

**commit บนหน้าเว็บ GitHub:** ติ๊กข้อ 2 ก่อน commit แรก แล้วไม่ต้องทำอะไรเพิ่ม

### ใช้ git ในเครื่อง หรือให้ AI commit และ push ให้

ทำตามนี้ตรงตัว ถ้าให้ AI ทำ ส่ง [Prompt 5](prompts/5-push.md) ให้ AI ได้เลย

1. ก่อน commit แรกใน repo นี้ ตั้งอีเมลเฉพาะ repo นี้ (ไม่ใช้ `--global`) ในโฟลเดอร์ของ repo:

   ```sh
   git config user.email "<อีเมล noreply ของเรา>"
   git config user.name "<GitHub username ของเรา>"     # ไม่บังคับ ใช้แทนชื่อจริงได้
   ```

2. ก่อน push ทุกครั้ง ดูอีเมลของทุก commit ที่ยังไม่อยู่ใน `main`:

   ```sh
   git log origin/main..HEAD --format='%ae %ce'
   ```

   ทุกคำต้องลงท้าย `@users.noreply.github.com` ไม่มีบรรทัดเลยแปลว่ายังไม่มี commit ใหม่
   (มี Node ใช้ `node tools/check-commit-emails.mjs` แทนได้ ตัวนี้บอกแค่ผ่านหรือไม่ผ่าน ไม่พิมพ์อีเมล)
3. ถ้ามีคำไหนไม่ใช่ **หยุด ห้าม push ก่อนแก้** ตั้งข้อ 1 ให้ถูกแล้วแก้ commit:
   - commit ล่าสุด: `git commit --amend --reset-author --no-edit`
   - commit ก่อนหน้านั้น: `git rebase -r origin/main --exec 'git commit --amend --reset-author --no-edit'`

   แล้วตรวจข้อ 2 ใหม่ ผ่านแล้วจึง push
4. AI ห้ามพิมพ์อีเมลจริงของเราลงแชต บอกแค่ว่าผ่านหรือไม่ผ่าน

### ถ้าพลาดไปแล้ว

workflow ตรวจผู้เขียน (author) และ committer ของทุก commit ใน branch ของคู่ที่ยังไม่อยู่ใน `main` (งาน `test` ขั้น **ตรวจอีเมลใน commit**)
ไม่ผ่านแล้ว Actions แดงและเว็บของคู่ไม่เปลี่ยน log บอกจำนวน commit, SHA และช่องที่ตก ไม่พิมพ์อีเมล

ตัวตรวจนี้เป็นด่านที่สอง มันเห็น commit **หลัง** push แล้ว ตอนนั้นอีเมลขึ้น GitHub และอยู่ในประวัติของ repo สาธารณะไปแล้ว ห้ามใช้มันแทนการตรวจเองก่อน push
ถ้าแดงที่ขั้นนี้ แก้ทันที:

1. ตั้งค่า GitHub ทั้งสองช่องข้างบน และตั้ง `git config user.email` เป็นอีเมล noreply
2. แก้ commit ตามข้อ 3 ข้างบน แล้วตรวจข้อ 2 ใหม่
3. `git push --force-with-lease` เข้า branch ของคู่ (เขียนทับเฉพาะ branch ของคู่เรา)
4. บอกวิทยากร เพราะ commit เดิมอาจยังเปิดได้จาก SHA

commit บนหน้าเว็บที่ทำไปก่อนติ๊ก Keep my email addresses private แก้บนหน้าเว็บไม่ได้ ติ๊กแล้วบอกวิทยากรให้ช่วยแก้

## 1. รับคำเชิญ

เปิดอีเมลจาก GitHub หรือไปที่หน้า repo ที่วิทยากรให้ กด **Accept invitation**
ถ้าไม่เห็นคำเชิญ บอกวิทยากรพร้อม GitHub username

## 2. ไปที่ branch ของคู่

บนหน้า repo กดปุ่มเลือก branch (เขียนว่า `main`) พิมพ์เลขคู่ เช่น `team-07` แล้วเลือก
ดูให้แน่ว่าปุ่มขึ้นชื่อ branch ของคู่เราก่อนแก้ทุกครั้ง ห้ามแก้ branch ของคู่อื่น

## 3. แก้ไฟล์

ใน branch ของคู่:

- **โค้ด:** เปิด `src/eligibility.js` กดรูปดินสอ (Edit) วางโค้ดที่แก้แล้วแทนของเดิม
  ต้องยังเป็น `export function eligibleEntries(entries, history)` เหมือนเดิม
- **เคสทดสอบ:** เข้าโฟลเดอร์ `cases/` กด **Add file** → **Create new file**
  ตั้งชื่อเช่น `team-07.json` แล้ววางเคส JSON ชุดเดียวกับที่รันบนเว็บกลาง

ไฟล์อื่นไม่ต้องแตะ

## 4. Commit

ต้องติ๊ก **Keep my email addresses private** แล้ว (หัวข้อกติกาอีเมลด้านบน) ถ้ายังไม่ได้ติ๊ก ห้าม commit ใช้ทางสำรองข้างล่างแทน

กด **Commit changes...** เขียนสั้น ๆ ว่าแก้อะไร เลือก **Commit directly to the `team-07` branch** แล้วกดยืนยัน
แก้สองไฟล์ก็ commit สองครั้งได้ ทุกครั้งที่ commit เทสต์รันใหม่

## 5. ดูผลที่ Actions

แท็บ **Actions** ด้านบน ดู `pair-test` ของ branch คู่เรา แล้วดู `pair-deploy` ที่มีชื่อคู่ของเราในรายการ «ขึ้นเว็บ team-NN»

- วงกลมเหลือง: กำลังรัน ราว 1–2 นาที
- ✓ เขียวทั้งสองรายการ: เทสต์ผ่านและขึ้นเว็บแล้ว
- ✗ แดง: กดเข้าไป → งาน `test` → ขั้น `Run node --test` ดูว่าเคสไหนตก แก้แล้ว commit ใหม่
  เว็บของคู่ยังเป็นรุ่นก่อนหน้า ของที่ไม่ผ่านเทสต์ไม่ขึ้นเว็บ
  ถ้าแดงที่ขั้น `ตรวจอีเมลใน commit` ทำตาม "ถ้าพลาดไปแล้ว" ในหัวข้อกติกาอีเมลทันที

- วงกลมขีดเทา (Cancelled): มี commit ใหม่กว่าเข้ามาใน branch เดียวกัน รอบเก่าถูกยกเลิก ดูรอบบนสุดแทน

ถ้าแดงที่งาน `deploy` ทั้งที่งาน `test` เขียว ไม่ใช่ความผิดของเรา บอกวิทยากร

## 6. เปิดเว็บของคู่

กลับไป [หน้าแรกเวิร์กชอป](https://ywc21.menn.me/#pair-title) เลือกเลขคู่ แล้วกด **เปิดเว็บของคู่**

- หน้าแรกคือหน้าจับรางวัลที่ใช้โค้ดของคู่เรา กดสุ่มหลายครั้งแล้วดูว่าคนที่ได้รางวัลแล้วยังโผล่ไหม
- หน้ารันเคสอยู่ที่ `/runner`
- โค้ดของคู่อยู่ที่ `/src/eligibility.js` จอเวทีจะดึงไฟล์นี้ไปรันกับรายชื่อสด

เบราว์เซอร์จำหน้าเก่าไว้ได้ ถ้ายังไม่เปลี่ยนให้กดรีเฟรชแบบล้างแคช (Ctrl+Shift+R / Cmd+Shift+R)

## ทางสำรอง: push ไม่ได้

รับคำเชิญไม่ทัน Actions แดงที่งาน `deploy` หรือเน็ตไม่ไหว ไม่ต้องรอ:
เปิด [หน้ารันเคส](https://ywc21.menn.me/runner) วางเคสกับโค้ด กด **คัดลอกลิงก์แชร์** แล้วส่งให้คู่ข้าง ๆ รีวิวจากลิงก์นั้นแทน
งานของคู่ยังนับครบเหมือนกัน

## ทำด้วย git ในเครื่อง (ไม่บังคับ)

ใช้ AI แบบแก้ไฟล์ในเครื่อง ให้ AI ทำตาม [Prompt 5](prompts/5-push.md)

```sh
git clone <ลิงก์ repo>
cd <ชื่อ repo>
git config user.email "<อีเมล noreply ของเรา>"    # ก่อน commit แรก ดูกติกาอีเมลข้างบน
git switch team-07
# แก้ src/eligibility.js และเพิ่ม cases/team-07.json
node --test            # ควรผ่านก่อน push
git add src/eligibility.js cases/team-07.json
git commit -m "แก้ให้คนที่ได้รางวัลรอบจริงแล้วไม่มีสิทธิ์ลุ้นซ้ำ"
git log origin/main..HEAD --format='%ae %ce'    # ทุกคำต้องลงท้าย @users.noreply.github.com ไม่ใช่ห้าม push
git push
```

## ข้อควรรู้

- ทุกคนในห้องมีสิทธิ์เขียนทุก branch ระบบไม่ได้กันคู่อื่น เราใช้กติกาในห้อง: แตะเฉพาะ branch ของคู่ตัวเอง
- คนที่มีสิทธิ์เขียนแก้ไฟล์ workflow บน branch ตัวเองได้ วิทยากรจึงใช้บัญชี Cloudflare ที่แยกไว้สำหรับเวิร์กชอปเท่านั้น และลบทิ้งหลังจบค่าย
- หลังค่ายอยากขึ้นเว็บด้วยบัญชี Cloudflare ของตัวเอง ดู [`deploy-your-own.md`](deploy-your-own.md)
