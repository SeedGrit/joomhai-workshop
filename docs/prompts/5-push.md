# Prompt 5 · ให้ AI commit และ push เข้า branch ของคู่

ใช้ตอน: หลังคู่ข้าง ๆ ตัดสินว่า "ปล่อย" และใช้ AI แบบแก้ไฟล์ในเครื่อง (coding agent) ให้เป็นคน commit และ push
ได้อะไร: commit ของ `CRITERIA.md`, `src/eligibility.js` และ `cases/team-NN.json` บน branch `team-NN`

commit บนหน้าเว็บ GitHub ไม่ต้องใช้ prompt นี้ ทำตาม [คู่มือ push](../deploy-guide.md) ข้อ 3–4

แก้ `team-NN` ในกล่องให้เป็นของคู่เราก่อนวาง

```text
ช่วย commit และ push งานของเราเข้า branch team-NN ของ repo นี้ ทำทีละขั้นตามนี้ตรงตัว ห้ามข้ามขั้น

1. git switch team-NN แล้ว git status ต้องอยู่ที่ branch team-NN เท่านั้น ห้ามแตะ main หรือ branch ของคู่อื่น
2. รัน node --test ต้องผ่านทุกเคส ถ้าไม่ผ่านให้หยุดและบอกเราว่าเคสไหนตก ห้ามแก้เคสหรือโค้ดเอง
3. git add เฉพาะ CRITERIA.md, src/eligibility.js และ cases/team-NN.json แล้ว commit ด้วยข้อความสั้น ๆ เป็นภาษาไทยว่าแก้อะไร ใช้ชื่อและอีเมลที่ตั้งใน git ไว้
4. git push origin team-NN ห้ามใช้ --force
5. บอกเราสั้น ๆ ว่า push สำเร็จไหม แล้วให้เราไปดูแท็บ Actions
```

## หลัง push

- ดูผลที่แท็บ **Actions** ตามคู่มือ push ข้อ 5
