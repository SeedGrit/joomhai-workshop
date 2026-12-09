# Prompt 5 · ให้ AI commit และ push เข้า branch ของคู่

ใช้ตอน: หลังคู่ข้าง ๆ ตัดสินว่า "ปล่อย" และใช้ AI แบบแก้ไฟล์ในเครื่อง (coding agent) ให้เป็นคน commit และ push
ได้อะไร: commit ของ `src/eligibility.js` กับ `cases/team-NN.json` บน branch `team-NN` ที่ใช้อีเมล noreply ของ GitHub ทุก commit

ก่อนใช้: ตั้งค่า GitHub ตาม "กติกาอีเมลใน commit" ใน [คู่มือ push](../deploy-guide.md) ให้ครบทั้งสองช่อง แล้วคัดลอกอีเมล noreply จาก https://github.com/settings/emails
commit บนหน้าเว็บ GitHub ไม่ต้องใช้ prompt นี้ ทำตามคู่มือ push ข้อ 3–4

แก้ `team-NN` และอีเมล noreply ในกล่องให้เป็นของเราก่อนวาง

```text
ช่วย commit และ push งานของเราเข้า branch team-NN ของ repo นี้ ทำทีละขั้นตามนี้ตรงตัว ห้ามข้ามขั้น

กติกา: repo นี้เปิดสาธารณะ ทุก commit ต้องใช้อีเมล noreply ของ GitHub (ลงท้าย @users.noreply.github.com)
ทั้งผู้เขียน (author) และ committer ห้ามใช้อีเมลจริง และห้ามพิมพ์อีเมลจริงของเราลงแชต
ถ้าเห็นอีเมลที่ไม่ใช่ noreply บอกแค่ว่า "ไม่ผ่าน" ห้ามคัดลอกอีเมลนั้นมา

1. ตั้งอีเมลเฉพาะ repo นี้ (ห้ามใช้ --global ห้ามแก้ config ของเครื่อง):
   git config user.email "<อีเมล noreply ของเรา>"
   git config user.name "<GitHub username ของเรา>"
2. git switch team-NN แล้ว git status ต้องอยู่ที่ branch team-NN เท่านั้น ห้ามแตะ main หรือ branch ของคู่อื่น
3. รัน node --test ต้องผ่านทุกเคส ถ้าไม่ผ่านให้หยุดและบอกเราว่าเคสไหนตก ห้ามแก้เคสหรือโค้ดเอง
4. git add เฉพาะ src/eligibility.js และ cases/team-NN.json แล้ว commit ด้วยข้อความสั้น ๆ เป็นภาษาไทยว่าแก้อะไร
5. ก่อน push ตรวจทุก commit ที่ยังไม่อยู่ใน main:
   git log origin/main..HEAD --format='%ae %ce'
   ทุกคำต้องลงท้าย @users.noreply.github.com
6. ถ้ามีคำไหนไม่ใช่ ห้าม push ตั้งขั้น 1 ให้ถูกแล้วแก้:
   - commit ล่าสุด: git commit --amend --reset-author --no-edit
   - commit ก่อนหน้านั้น: git rebase -r origin/main --exec 'git commit --amend --reset-author --no-edit'
   แล้วกลับไปตรวจขั้น 5 ใหม่ ผ่านแล้วจึงไปขั้น 7
7. git push origin team-NN (ห้ามใช้ --force ถ้า push ถูกปฏิเสธเรื่องอีเมล ให้หยุดแล้วบอกเรา)
8. บอกเราสั้น ๆ: SHA ที่ push ผลตรวจอีเมล (ผ่าน/ไม่ผ่าน) และให้เราไปดูแท็บ Actions
```

## หลัง push

- ดูผลที่แท็บ **Actions** ตามคู่มือ push ข้อ 5 ถ้าแดงที่ขั้น `ตรวจอีเมลใน commit` ทำตาม "ถ้าพลาดไปแล้ว" ในคู่มือทันที (แก้ commit, `git push --force-with-lease` แล้วบอกวิทยากร)
- AI บางตัวขอ push ทั้งที่ยังตรวจไม่ครบ คนกดยืนยันคือเรา อ่านผลขั้น 5 ก่อนกดทุกครั้ง
