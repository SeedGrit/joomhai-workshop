// รันโค้ดที่วางมา (เชื่อไม่ได้) แยกจากหน้านี้
// ชั้นที่ 1: iframe sandbox="allow-scripts" (origin ทึบ เข้าถึงหน้านี้/คุกกี้/localStorage ไม่ได้)
//            + CSP ปิดเครือข่ายทั้งหมด
// ชั้นที่ 2: Worker จาก Blob ใน iframe เพื่อหยุดโค้ดที่วนไม่จบได้

const CSP = "default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:";

// สคริปต์ใน iframe: รับงาน สร้าง worker ต่องาน จับเวลา แล้วส่งผลกลับ
const HARNESS = `
"use strict";
addEventListener("message", function (ev) {
  if (ev.source !== parent) return;
  var d = ev.data || {};
  (d.jobs || []).forEach(function (job) { runJob(d.runId, job, d.cases, d.timeoutMs); });
});
function runJob(runId, job, cases, timeoutMs) {
  var outcomes = new Array(cases.length).fill(null);
  var done = false, worker = null, url = null, timer = null;
  function finish(status, message) {
    if (done) return;
    done = true;
    clearTimeout(timer);
    try { if (worker) worker.terminate(); } catch (e) {}
    if (url) URL.revokeObjectURL(url);
    parent.postMessage({ runId: runId, label: job.label, status: status, message: String(message || ""), outcomes: outcomes }, "*");
  }
  timer = setTimeout(function () { finish("timeout"); }, timeoutMs);
  try {
    url = URL.createObjectURL(new Blob([job.source], { type: "text/javascript" }));
    worker = new Worker(url);
  } catch (e) {
    finish("workerError", e && e.message ? e.message : String(e));
    return;
  }
  worker.onmessage = function (e) {
    var m = e.data || {};
    if (m.type === "case" && Number.isInteger(m.index) && m.index >= 0 && m.index < outcomes.length) outcomes[m.index] = m.outcome;
    else if (m.type === "end") finish("ok");
    else if (m.type === "loadError") finish("loadError", m.message);
    else if (m.type === "notFound") finish("notFound");
  };
  worker.onerror = function (e) {
    if (e && e.preventDefault) e.preventDefault();
    finish("loadError", (e && e.message) || "โหลดโค้ดไม่สำเร็จ (อาจพิมพ์ผิดรูปแบบ)");
  };
  worker.postMessage(cases);
}
`;

const SRCDOC =
  `<!doctype html><meta charset="utf-8">` +
  `<meta http-equiv="Content-Security-Policy" content="${CSP}">` +
  `<script>${HARNESS}</script>`;

/**
 * รันหลายงานพร้อมกันในตัวรันแยก
 * @param {{ label: string, source: string }[]} jobs  source = ซอร์ส worker จาก buildWorkerSource
 * @param {any[]} cases
 * @param {number} timeoutMs  เวลาสูงสุดต่องาน
 * @returns {Promise<Map<string, any>>}  label -> ผลดิบของงาน (ใช้กับ outcomesFromJob)
 */
export function runInSandbox(jobs, cases, timeoutMs = 2000) {
  return new Promise((resolve) => {
    const labels = new Set(jobs.map((j) => j.label));
    const results = new Map();
    const runId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const iframe = document.createElement("iframe");
    iframe.setAttribute("sandbox", "allow-scripts");
    iframe.setAttribute("aria-hidden", "true");
    iframe.tabIndex = -1;
    iframe.className = "sandbox-frame";
    iframe.srcdoc = SRCDOC;

    const finish = () => {
      clearTimeout(safety);
      window.removeEventListener("message", onMessage);
      iframe.remove();
      for (const label of labels) if (!results.has(label)) results.set(label, { status: "timeout" });
      resolve(results);
    };
    const onMessage = (ev) => {
      if (ev.source !== iframe.contentWindow) return;
      const d = ev.data;
      if (!d || d.runId !== runId || !labels.has(d.label) || results.has(d.label)) return;
      results.set(d.label, d);
      if (results.size === labels.size) finish();
    };
    // กันกรณี iframe ไม่ตอบเลย
    const safety = setTimeout(finish, timeoutMs + 3000);

    window.addEventListener("message", onMessage);
    iframe.addEventListener(
      "load",
      () => iframe.contentWindow.postMessage({ runId, jobs, cases, timeoutMs }, "*"),
      { once: true },
    );
    document.body.append(iframe);
  });
}
