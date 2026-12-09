// confetti ตอนประกาศผู้ได้รางวัล: canvas เขียนเอง ไม่มีไลบรารี
// จำนวนชิ้นมีเพดาน ไม่รับการคลิก (pointer-events: none) และลบตัวเองเมื่อจบ (มีเวลาเพดานแม้แท็บถูกซ่อน)

const COLORS = ["#FFC928", "#FFFFFF", "#8A75FB", "#4B2AE6", "#F4F0FF"];
const MAX_PIECES = 220;
const LIFE_MS = 3800;

/**
 * ยิง confetti หนึ่งชุดจากมุมล่างทั้งสองข้าง
 * @param {{pieces?: number, colors?: string[]}} [options]  colors = ชุดสีของหน้า (จอเวทีใช้ทอง/ฟ้า) ไม่ส่งใช้ชุดเดิม
 * @returns {() => void}  ฟังก์ชันหยุดและลบทันที
 */
export function launchConfetti({ pieces = 160, colors = COLORS } = {}) {
  const palette = Array.isArray(colors) && colors.length ? colors : COLORS;
  if (typeof document === "undefined" || !document.body) return () => {};
  const canvas = document.createElement("canvas");
  canvas.className = "confetti-canvas";
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  document.body.append(canvas);

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  let width = 0;
  let height = 0;
  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();

  const scale = Math.max(0.6, Math.min(1.6, width / 1280));
  const count = Math.max(0, Math.min(MAX_PIECES, Math.round(pieces)));
  const parts = Array.from({ length: count }, (_, i) => {
    const left = i % 2 === 0;
    // ยิงเฉียงขึ้นเข้าหากลางจอ: theta = มุมจากแนวตั้ง
    const theta = 0.2 + Math.random() * 0.55;
    const speed = (13 + Math.random() * 10) * scale;
    return {
      x: left ? -10 : width + 10,
      y: height * (0.7 + Math.random() * 0.25),
      vx: (left ? 1 : -1) * Math.sin(theta) * speed,
      vy: -Math.cos(theta) * speed,
      size: (7 + Math.random() * 7) * scale,
      ratio: 0.4 + Math.random() * 0.5,
      spin: Math.random() * Math.PI,
      vspin: (Math.random() - 0.5) * 0.3,
      tilt: Math.random() * Math.PI,
      vtilt: 0.05 + Math.random() * 0.12,
      color: palette[i % palette.length],
      round: i % 5 === 0,
    };
  });

  const start = performance.now();
  let last = start;
  let frame = 0;
  let stopped = false;

  function stop() {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    clearTimeout(hardStop);
    window.removeEventListener("resize", resize);
    canvas.remove();
  }

  function tick(now) {
    if (stopped) return;
    const dt = Math.min(2.5, (now - last) / 16.7);
    last = now;
    const age = now - start;
    ctx.clearRect(0, 0, width, height);
    const fade = age > LIFE_MS - 700 ? Math.max(0, (LIFE_MS - age) / 700) : 1;
    for (const p of parts) {
      p.vy += 0.32 * dt * scale;
      p.vx *= 0.985 ** dt;
      p.vy *= 0.985 ** dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.spin += p.vspin * dt;
      p.tilt += p.vtilt * dt;
      if (p.y > height + 40) continue;
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.spin);
      ctx.scale(1, Math.cos(p.tilt));
      ctx.fillStyle = p.color;
      if (p.round) {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.4, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(-p.size / 2, (-p.size * p.ratio) / 2, p.size, p.size * p.ratio);
      }
      ctx.restore();
    }
    if (age >= LIFE_MS) return stop();
    frame = requestAnimationFrame(tick);
  }

  // แท็บที่ซ่อนอยู่ไม่เรียก requestAnimationFrame: ตัวจับเวลานี้ลบ canvas แน่นอน
  const hardStop = setTimeout(stop, LIFE_MS + 500);
  window.addEventListener("resize", resize);
  frame = requestAnimationFrame(tick);
  return stop;
}
