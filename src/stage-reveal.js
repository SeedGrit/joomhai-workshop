// จอเวที: ช่วงโชว์ตอนสุ่ม (ดีไซน์ YWC21) — QR เลื่อนออกทางขวา ตารางผู้ร่วมสนุกพร้อมไฮไลต์วิ่ง
// หยุดที่ผู้ได้รางวัล แล้วการ์ดประกาศผล และ confetti สีทอง
// ต่อกับ src/stage-draw.js ผ่าน setRevealHook เท่านั้น: hook ถูกเรียกหลังห้องบันทึกรอบแล้ว
// และถ้า hook พัง จอยังประกาศผู้ได้รางวัลตามปกติ ไฮไลต์ไม่เลือกผู้ได้รางวัลเอง (src/stage-run.js)
// ปุ่ม "กลับหน้ารอ" (หรือ Esc) ปิดการแสดงเต็มจอ ผลยังอยู่ในแผงสุ่มด้านล่าง
import { setRevealHook } from "./stage-draw.js";
import { celebrate, currentMode, watchWinnerBox } from "./reveal.js";
import { nameWidth, playRun, RUN_LIMIT_MS } from "./stage-run.js";
import { settleWithin } from "./reel.js";

const box = document.getElementById("winner");
const SHOWING = "is-showing";
const CONFETTI_COLORS = ["#F1D78D", "#EFDEB0", "#F6F8FF", "#B9C2D9", "#4686D2"];

const close = document.createElement("button");
close.type = "button";
close.className = "show-close";
close.textContent = "กลับหน้ารอ";
const key = document.createElement("kbd");
key.textContent = "Esc";
key.setAttribute("aria-hidden", "true");
close.append(" ", key);
close.setAttribute("aria-label", "ปิดการประกาศผลเต็มจอ กลับหน้ารอ");
close.hidden = true;
document.body.append(close);

// ตำแหน่งเลื่อนของแผงวิทยากรก่อนเปิดการแสดง (จอเลื่อนขึ้นบนสุดให้เห็น QR เลื่อนออก แล้วกลับที่เดิมตอนปิด)
let scrollBack = 0;

function openShow() {
  scrollBack = window.scrollY;
  window.scrollTo(0, 0);
  document.body.classList.add(SHOWING);
  close.hidden = false;
}

function closeShow() {
  const hadFocus = document.activeElement === close || document.activeElement === document.body;
  document.body.classList.remove(SHOWING);
  close.hidden = true;
  window.scrollTo(0, scrollBack);
  // ปุ่มปิดที่ถือโฟกัสถูกซ่อน: คืนโฟกัสให้ปุ่มสุ่ม (หรือช่องรางวัลถ้าปุ่มสุ่มกดไม่ได้) ให้ใช้คีย์บอร์ดต่อได้
  if (hadFocus) {
    const draw = document.getElementById("btn-draw");
    const target = draw && !draw.disabled ? draw : document.getElementById("prize");
    target?.focus({ preventScroll: true });
  }
}

close.addEventListener("click", closeShow);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && document.body.classList.contains(SHOWING)) closeShow();
});

// การ์ดประกาศ: บอก CSS ว่าชื่อกว้างกี่ตัว ให้ชื่อใหญ่ที่สุดที่ยังพอดีจอ (--name-chars)
function fitWinnerName() {
  if (box.classList.contains("has-group")) return;
  const name = box.querySelector(".winner-name");
  if (name) name.style.setProperty("--name-chars", String(nameWidth(name.textContent)));
}

if (box) {
  watchWinnerBox(box);
  new MutationObserver(fitWinnerName).observe(box, { childList: true });
  setRevealHook(async (reveal) => {
    openShow();
    const eligible = Array.isArray(reveal.eligible) ? reveal.eligible : [];
    const mode = currentMode(eligible.length);
    // ลดการเคลื่อนไหว หรือแท็บซ่อน (ไม่มี confetti): ไม่มีไฮไลต์วิ่ง การ์ดประกาศผลขึ้นทันที
    if (mode.confetti) {
      try {
        await settleWithin(
          playRun(box, { entries: reveal.entries ?? [], eligible, winner: reveal.winner, winners: reveal.winners }),
          RUN_LIMIT_MS + 2000,
        );
      } catch {
        // ไฮไลต์พังก็ประกาศผลต่อ
      }
    }
    // ประกาศผลเกิดทันทีหลัง hook จบ: ยิง confetti ในเฟรมถัดไปให้ตรงกับการ์ด
    requestAnimationFrame(() => {
      // วิทยากรกด Esc ปิดไประหว่างวิ่ง: ไม่ยิง confetti ทับหน้ารอ และไม่ย้ายโฟกัสไปปุ่มที่ซ่อนอยู่
      if (!document.body.classList.contains(SHOWING)) return;
      celebrate(mode, { pieces: 180, colors: CONFETTI_COLORS });
      close.focus({ preventScroll: true });
    });
  });
}
