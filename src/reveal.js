// การแสดงผลตอนสุ่ม: วงล้อชื่อที่ชะลอจนหยุดที่ผู้ได้รางวัล (เลือกไว้แล้ว) แล้วค่อยประกาศผล
// ใช้ทั้งหน้าจับรางวัลรายชื่อสมมติ (src/app.js) และจอเวที (src/stage-reveal.js)
// การแสดงผลไม่มีทางทำให้การประกาศค้าง: จบเองภายใน REVEAL_LIMIT_MS เสมอ และจบทันทีเมื่อแท็บถูกซ่อน
import { REEL_MS, REVEAL_LIMIT_MS, nameFit, reelSequence, revealMode, settleWithin } from "./reel.js";
import { launchConfetti } from "./confetti.js";

const reducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** โหมดของการสุ่มครั้งนี้ จากการตั้งค่าของเครื่องและสภาพแท็บ */
export function currentMode(nameCount) {
  return revealMode({ reducedMotion: reducedMotion(), hidden: document.hidden, nameCount });
}

/**
 * ติดตามกล่องผลการสุ่ม: ใส่คลาส has-winner เมื่อในกล่องมีชื่อผู้ได้รางวัล (การ์ดเหลือง)
 * และคลาสขนาดตามความยาวชื่อ ให้ชื่อยาวยังพอดี (กล่องถูกเขียนใหม่โดยสคริปต์ของหน้า)
 * @param {HTMLElement} box
 */
export function watchWinnerBox(box) {
  if (!box) return;
  const sync = () => {
    const name = box.querySelector(".winner-name");
    const won = Boolean(name) && !box.classList.contains("is-reeling");
    box.classList.toggle("has-winner", won);
    if (won) {
      const fit = nameFit(name.textContent);
      name.classList.remove("is-long", "is-xlong");
      if (fit) name.classList.add(fit);
    }
  };
  new MutationObserver(sync).observe(box, { childList: true });
  sync();
}

/**
 * วงล้อชื่อในกล่องผล จบที่ผู้ได้รางวัล
 * @param {HTMLElement} box
 * @param {string[]} names  ชื่อผู้มีสิทธิ์ ณ ตอนสุ่ม
 * @param {string} winnerName
 * @returns {Promise<void>}  resolve เสมอ (ไม่ reject) ภายในเพดานเวลา
 */
async function spin(box, names, winnerName) {
  const seq = reelSequence(names, winnerName);
  const strip = el("div", "reel-strip");
  strip.setAttribute("aria-hidden", "true");
  strip.append(...seq.map((name) => el("p", `reel-item ${nameFit(name)}`.trim(), name)));
  const windowEl = el("div", "reel-window");
  windowEl.append(strip);
  box.classList.add("is-reeling");
  box.setAttribute("aria-busy", "true");
  box.replaceChildren(
    el("p", "reel-caption", `กำลังสุ่มจาก ${names.length} คน…`),
    windowEl,
  );

  let animation = null;
  let stopHidden = () => {};
  const hidden = new Promise((resolve) => {
    const onChange = () => document.hidden && resolve();
    document.addEventListener("visibilitychange", onChange);
    stopHidden = () => document.removeEventListener("visibilitychange", onChange);
  });
  try {
    const itemH = strip.firstElementChild?.getBoundingClientRect().height || 0;
    if (!itemH || typeof strip.animate !== "function") return;
    // หน้าต่างโชว์สามช่อง ช่องกลางคือช่องที่ "หยุด": ช่อง k อยู่กลางเมื่อเลื่อน (1 - k) ช่อง
    const at = (k) => `translateY(${(1 - k) * itemH}px)`;
    const last = seq.length - 1;
    animation = strip.animate(
      [
        { transform: at(0), easing: "cubic-bezier(0.12, 0.7, 0.22, 1)" },
        { transform: at(last + 0.18), offset: 0.88, easing: "ease-in-out" },
        { transform: at(last) },
      ],
      { duration: REEL_MS, fill: "forwards" },
    );
    await settleWithin(Promise.race([animation.finished, hidden]), REVEAL_LIMIT_MS);
    // ค้างที่ชื่อผู้ได้รางวัลแวบหนึ่งก่อนเปลี่ยนเป็นการ์ด
    if (!document.hidden) await settleWithin(new Promise((r) => setTimeout(r, 450)), 600);
  } finally {
    stopHidden();
    box.classList.remove("is-reeling");
    box.removeAttribute("aria-busy");
  }
}

/**
 * การแสดงผลหนึ่งครั้ง: วงล้อ (ถ้าโหมดอนุญาต) แล้วคืนโหมดให้ผู้เรียกยิง confetti หลังประกาศผล
 * ไม่ reject และจบภายใน REVEAL_LIMIT_MS + เล็กน้อย
 * @param {HTMLElement} box  กล่องผล (#winner)
 * @param {{names: string[], winner: {name: string}}} reveal
 * @returns {Promise<{mode: string, reel: boolean, confetti: boolean}>}
 */
export async function playReveal(box, { names, winner }) {
  const mode = currentMode(names.length);
  if (mode.reel) {
    try {
      await settleWithin(spin(box, names, winner.name), REVEAL_LIMIT_MS + 800);
    } catch {
      // วงล้อพังก็ประกาศผลต่อ
    }
  }
  return mode;
}

/** confetti ตามโหมด (ไม่มีเมื่อลดการเคลื่อนไหว) */
export function celebrate(mode, options) {
  if (!mode?.confetti) return;
  try {
    launchConfetti(options);
  } catch {}
}
