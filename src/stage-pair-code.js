// จอเวที: เลือกโค้ดที่ใช้คัดผู้มีสิทธิ์ (ticket 05) — ใช้โค้ดของ team-NN, วางโค้ดเอง, กลับไปโค้ดเดิม
// ตรรกะอยู่ใน src/stage-pair-run.js ไฟล์นี้ต่อปุ่มกับหน้าจอเท่านั้น
// โค้ดที่ไม่ใช่โค้ดเดิมรันในกล่องปิดของเว็บกลาง (src/sandbox.js) เสมอ ไม่รันในหน้านี้ที่ถือกุญแจวิทยากร
import { runInSandbox } from "./sandbox.js";
import { PAIR_NAMES } from "./pair-name.js";
import { ORIGINAL_CODE, codeInUse } from "./stage-code.js";
import { createCodeSwitcher } from "./stage-pair-run.js";

const $ = (id) => document.getElementById(id);
const CONFIG_TIMEOUT_MS = 8000;

/** @type {import("./stage-pair-run.js").RunJob} */
function runJob(source, input, timeoutMs) {
  return runInSandbox([{ label: "code", source }], [input], timeoutMs).then((results) => results.get("code"));
}

/**
 * @param {{refresh: () => void}} options  refresh = ให้แผงผู้มีสิทธิ์คำนวณใหม่ด้วยโค้ดที่ใช้อยู่
 * @returns {{update(state: {entries: Object[], history: Object[]}): void, reset(): void}}
 */
export function initPairCode({ refresh }) {
  /** @type {{entries: Object[], history: Object[]} | null} */
  let state = null;
  /** @type {Promise<string | null> | null} */
  let template = null;

  // แม่แบบที่อยู่ Worker ของคู่จาก Worker กลาง (ไม่ส่งกุญแจวิทยากร) ถามใหม่ได้ถ้าครั้งก่อนล้ม
  function getTemplate() {
    template ??= fetch("api/pair-config", {
      cache: "no-store",
      signal: typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(CONFIG_TIMEOUT_MS) : undefined,
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((data) => (typeof data?.pairUrlTemplate === "string" ? data.pairUrlTemplate : null))
      .catch((e) => {
        template = null;
        throw new Error(`อ่านการตั้งค่าที่อยู่ Worker ของคู่ไม่สำเร็จ ลองใหม่ หรือใช้ช่องวางโค้ดด้านล่างแทน`, { cause: e });
      });
    return template;
  }

  function renderLabel() {
    const code = codeInUse();
    $("pair-code-current").textContent = code.label;
    $("pair-code-banner").classList.toggle("is-original", code === ORIGINAL_CODE);
    // ป้ายบนแถบหัวจอ (เห็นจากหลังห้องโดยไม่ต้องเลื่อน และอยู่เหนือการแสดงผลเต็มจอ)
    $("stage-code-badge-label").textContent = code.label;
    $("stage-code-badge").classList.toggle("is-original", code === ORIGINAL_CODE);
    $("pair-code-original").disabled = code === ORIGINAL_CODE;
  }

  function setMessage(text, isError = false) {
    $("pair-code-message").textContent = text;
    $("pair-code-message").classList.toggle("is-error", isError);
  }

  const switcher = createCodeSwitcher({
    getState: () => state,
    getTemplate,
    runJob,
    onApplied: () => {
      renderLabel();
      refresh();
    },
  });

  async function show(pending) {
    const result = await pending;
    if (result.stale) return; // มีการกดที่ใหม่กว่าแล้ว
    setMessage(result.message, !result.ok);
  }

  $("pair-code-team").append(...PAIR_NAMES.map((name) => new Option(name, name)));

  $("pair-code-team-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const team = $("pair-code-team").value;
    setMessage(`กำลังดึงโค้ดของ ${team || "คู่"} และลองรันกับรายชื่อสด…`);
    show(switcher.useTeam(team));
  });

  $("pair-code-paste-form").addEventListener("submit", (event) => {
    event.preventDefault();
    setMessage("กำลังลองรันโค้ดที่วางกับรายชื่อสด…");
    show(switcher.usePasted($("pair-code-paste").value));
  });

  $("pair-code-original").addEventListener("click", () => {
    show(switcher.useOriginal());
  });

  // บอกตั้งแต่แรกถ้ายังไม่ได้ตั้งที่อยู่ Worker ของคู่ (ช่องวางโค้ดยังใช้ได้)
  getTemplate()
    .then((value) => {
      const missing = value === null;
      $("pair-code-config-note").hidden = !missing;
      $("pair-code-config-note").textContent = missing
        ? "ยังไม่ได้ตั้งที่อยู่ Worker ของคู่ (PAIR_URL_TEMPLATE) จึงดึงโค้ดของคู่ไม่ได้ ใช้ช่องวางโค้ดด้านล่างแทน"
        : "";
      $("pair-code-team-btn").disabled = missing;
    })
    .catch(() => {});

  renderLabel();

  return {
    reset() {
      switcher.useOriginal();
      $("pair-code-team-form").reset();
      $("pair-code-paste-form").reset();
      setMessage("");
    },
    update(next) {
      state = { entries: next.entries, history: next.history };
    },
  };
}
