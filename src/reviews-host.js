// หน้าผลรีวิวของวิทยากร: ลิงก์คือ /reviews#key=<กุญแจวิทยากร> แบบเดียวกับจอเวที
// กุญแจอ่านจาก fragment (ไม่ถูกส่งไปเซิร์ฟเวอร์) แล้วลบออกจากแถบที่อยู่ เก็บใน sessionStorage ของแท็บนี้เท่านั้น
// ไม่ใส่ใน query และไม่เก็บถาวรในเครื่อง ทุกข้อความของรีวิววาดด้วย textContent
import { formatTime, reviewsCsv } from "./reviews-csv.js";

const $ = (id) => document.getElementById(id);
const KEY_STORAGE = "joomhai.hostKey";
const TIMEOUT_MS = 15000;
const deadline = (ms) => (typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(ms) : undefined);

function takeHostKey() {
  const fromHash = new URLSearchParams(location.hash.slice(1)).get("key");
  if (fromHash) {
    try {
      sessionStorage.setItem(KEY_STORAGE, fromHash);
    } catch {}
    history.replaceState(null, "", location.pathname + location.search);
    return fromHash;
  }
  try {
    return sessionStorage.getItem(KEY_STORAGE);
  } catch {
    return null;
  }
}

const hostKey = takeHostKey();
let current = { count: 0, average: null, reviews: [] };

const showError = (text) => {
  $("reviews-error").textContent = text;
};

function cell(text, className) {
  const td = document.createElement("td");
  if (className) td.className = className;
  td.textContent = text;
  return td;
}

function render(data) {
  current = data;
  $("reviews-count").textContent = String(data.count);
  $("reviews-average").textContent = data.average === null ? "–" : data.average.toFixed(2);
  const rows = data.reviews.map((r) => {
    const tr = document.createElement("tr");
    tr.append(
      cell(formatTime(r.at), "reviews-time"),
      cell(r.name || "(ไม่ระบุ)"),
      cell(`${"★".repeat(r.rating)} ${r.rating}`, "reviews-rating"),
      cell(r.liked),
      cell(r.improve),
    );
    return tr;
  });
  $("reviews-body").replaceChildren(...rows);
  $("reviews-table").hidden = rows.length === 0;
  $("reviews-empty").hidden = rows.length !== 0;
  $("reviews-download").disabled = rows.length === 0;
  $("reviews-clear").disabled = rows.length === 0;
  $("reviews-panel").hidden = false;
  $("reviews-list-panel").hidden = false;
}

async function call(method) {
  const res = await fetch("api/reviews", {
    method,
    cache: "no-store",
    signal: deadline(TIMEOUT_MS),
    headers: { authorization: `Bearer ${hostKey}` },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || "โหลดรีวิวไม่สำเร็จ ลองอีกครั้ง");
  return body;
}

async function refresh() {
  try {
    render(await call("GET"));
    showError("");
  } catch (err) {
    showError(err instanceof TypeError || err?.name === "TimeoutError" ? "เชื่อมต่อไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง" : err.message);
  }
}

function download() {
  const blob = new Blob([reviewsCsv(current.reviews)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `reviews-${formatTime(Date.now()).slice(0, 10)}.csv`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function clearAll() {
  if (!confirm(`ล้างรีวิวทั้งหมด ${current.count} รายการ? ลบแล้วกู้คืนไม่ได้ (ดาวน์โหลด CSV เก็บไว้ก่อนได้)`)) return;
  try {
    render(await call("DELETE"));
    showError("");
  } catch (err) {
    showError(err.message);
  }
}

$("boot-note").remove();
if (!hostKey) {
  showError("ต้องเปิดหน้านี้ด้วยลิงก์วิทยากร (/reviews#key=…)");
} else {
  $("reviews-refresh").addEventListener("click", refresh);
  $("reviews-download").addEventListener("click", download);
  $("reviews-clear").addEventListener("click", clearAll);
  refresh();
}
