// หน้ารันเคส: รันเคสเดียวกันกับโค้ดเดิมและโค้ดที่แก้ แล้วแสดงผลเทียบกัน
import {
  validateCases,
  prepareCode,
  buildWorkerSource,
  outcomesFromJob,
  evaluateOutcome,
} from "./run-cases.js";
import { runInSandbox } from "./sandbox.js";
import { encodeShare, decodeShare } from "./share.js";

const $ = (id) => document.getElementById(id);
const casesEl = $("cases");
const codeEl = $("code");
const STORE = { cases: "joomhai-runner-cases", code: "joomhai-runner-code" };
const TIMEOUT_MS = 2000;
const LINK_WARN = 8000;

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children);
  return node;
}

// ---- เก็บข้อความไว้ข้ามการรีโหลด ----
function save() {
  try {
    localStorage.setItem(STORE.cases, casesEl.value);
    localStorage.setItem(STORE.code, codeEl.value);
  } catch {
    // บางเบราว์เซอร์ (โหมดส่วนตัว) เก็บไม่ได้ ไม่เป็นไร
  }
}
function restore() {
  try {
    casesEl.value = localStorage.getItem(STORE.cases) ?? "";
    codeEl.value = localStorage.getItem(STORE.code) ?? "";
  } catch {
    // ไม่มี localStorage
  }
}

// ---- ข้อความแจ้ง ----
function notice(text, kind = "info") {
  const n = $("notice");
  n.textContent = text;
  n.className = `notice notice-${kind}`;
  n.hidden = !text;
}
function showErrors(listEl, errors) {
  listEl.replaceChildren(...errors.map((e) => el("li", { textContent: e })));
}

async function loadText(path) {
  const res = await fetch(path, { cache: "no-store" });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.text();
}

// ---- แสดงผล ----
const idList = (ids) => (ids.length ? ids.join(", ") : "(ไม่มีใคร)");

function resultCell(r) {
  const details = el("details", {},
    el("summary", { textContent: r.pass ? "✓ ผ่าน" : "✗ ไม่ผ่าน" }));
  const dl = el("dl");
  const add = (term, value) => dl.append(el("dt", { textContent: term }), el("dd", { textContent: value }));
  if (r.actualIds) add("ได้จริง", idList(r.actualIds));
  if (r.missing.length) add("ขาด", r.missing.join(", "));
  if (r.extra.length) add("เกิน", r.extra.join(", "));
  if (r.error) add("ข้อผิดพลาด", r.error);
  details.append(dl);
  return el("td", { className: r.pass ? "cell-pass" : "cell-fail" }, details);
}

function renderResults(cases, oldResults, newResults) {
  const count = (rs) => rs.filter((r) => r.pass).length;
  $("summary").textContent =
    `โค้ดเดิม ผ่าน ${count(oldResults)}/${cases.length} · โค้ดที่แก้ ผ่าน ${count(newResults)}/${cases.length}`;
  $("results-body").replaceChildren(
    ...cases.map((c, i) =>
      el("tr", {},
        el("th", { scope: "row", textContent: c.name }),
        el("td", { className: "ids", textContent: idList(c.expectEligibleIds) }),
        resultCell(oldResults[i]),
        resultCell(newResults[i])),
    ),
  );
  $("results").hidden = false;
}

// ---- ปุ่ม ----
let running = false;

async function run() {
  if (running) return;
  notice("");
  showErrors($("cases-errors"), []);
  showErrors($("code-errors"), []);

  const checked = validateCases(casesEl.value);
  if (!checked.ok) {
    showErrors($("cases-errors"), checked.errors);
    $("results").hidden = true;
    return;
  }
  const cases = checked.cases;

  let originalSource;
  try {
    originalSource = await loadText("src/eligibility.original.js");
  } catch {
    notice("โหลดโค้ดเดิม (src/eligibility.original.js) ไม่ได้", "error");
    return;
  }

  const oldPrep = prepareCode(originalSource);
  const newPrep = prepareCode(codeEl.value);
  if (!newPrep.ok) showErrors($("code-errors"), [newPrep.error]);

  const jobs = [];
  if (oldPrep.ok) jobs.push({ label: "old", source: buildWorkerSource(oldPrep.code) });
  if (newPrep.ok) jobs.push({ label: "new", source: buildWorkerSource(newPrep.code) });

  running = true;
  $("btn-run").disabled = true;
  $("btn-run").textContent = "กำลังรัน…";
  try {
    const raw = await runInSandbox(jobs, cases, TIMEOUT_MS);
    const outcomes = (prep, label) =>
      prep.ok
        ? outcomesFromJob(raw.get(label), cases.length)
        : cases.map(() => ({ kind: "fail", message: prep.error }));
    const oldOut = outcomes(oldPrep, "old");
    const newOut = outcomes(newPrep, "new");
    renderResults(
      cases,
      cases.map((c, i) => evaluateOutcome(c, oldOut[i])),
      cases.map((c, i) => evaluateOutcome(c, newOut[i])),
    );
  } finally {
    running = false;
    $("btn-run").disabled = false;
    $("btn-run").textContent = "รัน";
  }
}

async function loadExample() {
  if ((casesEl.value.trim() || codeEl.value.trim()) && !confirm("แทนที่ข้อความในทั้งสองช่องด้วยตัวอย่าง?")) return;
  try {
    const [cases, code] = await Promise.all([loadText("cases/example.json"), loadText("src/eligibility.js")]);
    casesEl.value = cases;
    codeEl.value = code;
    save();
    notice("ใส่ตัวอย่างแล้ว — กดรันเพื่อดูผล");
  } catch {
    notice("โหลดตัวอย่างไม่ได้", "error");
  }
}

async function copyText(text, input) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // http ที่ไม่ใช่ localhost ใช้ clipboard API ไม่ได้ ลองวิธีเก่า
    input.focus();
    input.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    }
  }
}

async function share() {
  const hash = await encodeShare({ cases: casesEl.value, code: codeEl.value });
  const url = `${location.href.split("#")[0]}#${hash}`;
  const input = $("share-url");
  input.value = url;
  $("share-box").hidden = false;
  const copied = await copyText(url, input);
  const parts = [
    copied ? "คัดลอกลิงก์แล้ว" : "คัดลอกอัตโนมัติไม่ได้ ให้คัดลอกลิงก์ด้านบนเอง",
    `ยาว ${url.length.toLocaleString("th-TH")} ตัวอักษร`,
  ];
  if (url.length > LINK_WARN) {
    parts.push("ลิงก์ยาวเกิน 8,000 ตัวอักษร บางแอปแชตอาจตัดลิงก์ — ลองลดเคสหรือลบคอมเมนต์ในโค้ด");
  }
  $("share-info").textContent = parts.join(" · ");
  $("share-info").className = url.length > LINK_WARN ? "is-error" : "";
}

function clearAll() {
  if ((casesEl.value.trim() || codeEl.value.trim()) && !confirm("ล้างข้อความในทั้งสองช่อง?")) return;
  casesEl.value = "";
  codeEl.value = "";
  save();
  showErrors($("cases-errors"), []);
  showErrors($("code-errors"), []);
  $("results").hidden = true;
  $("share-box").hidden = true;
  notice("");
}

// ---- เริ่มต้น ----
// โหลดเคส + โค้ดจากลิงก์แชร์ (ไม่รันเอง ให้ผู้ใช้กดรันเอง)
async function loadFromHash() {
  if (location.hash.length <= 1) return false;
  try {
    const data = await decodeShare(location.hash);
    casesEl.value = data.cases;
    codeEl.value = data.code;
    save();
    showErrors($("cases-errors"), []);
    showErrors($("code-errors"), []);
    $("results").hidden = true;
    $("share-box").hidden = true;
    notice("โหลดจากลิงก์แชร์แล้ว — กดรันเพื่อดูผล");
  } catch (e) {
    notice(e.message, "error");
  }
  // เอา # ออก จะได้ไม่ทับสิ่งที่แก้ต่อเมื่อรีโหลด
  history.replaceState(null, "", location.pathname + location.search);
  return true;
}

async function init() {
  $("boot-note").hidden = true;
  restore();
  await loadFromHash();
  addEventListener("hashchange", loadFromHash);

  casesEl.addEventListener("input", save);
  codeEl.addEventListener("input", save);
  $("btn-run").addEventListener("click", run);
  $("btn-example").addEventListener("click", loadExample);
  $("btn-share").addEventListener("click", share);
  $("btn-clear").addEventListener("click", clearAll);
}

init();
