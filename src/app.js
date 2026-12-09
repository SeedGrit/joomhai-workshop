// หน้าจับรางวัล: แสดงผู้มีสิทธิ์จาก eligibleEntries แล้วสุ่ม (เก็บสถานะในหน่วยความจำเท่านั้น)
import { eligibleEntries } from "./eligibility.js";
import { eligibleEntries as starterEligibility } from "./eligibility.original.js";
import { sampleEntries, sampleHistory } from "./data.js";
import { pickWinner } from "./draw.js";
import { celebrate, playReveal, watchWinnerBox } from "./reveal.js";
import { isPairName, showsLiveLinks } from "./pair-name.js";

const $ = (id) => document.getElementById(id);
const STATUS_LABEL = { active: "ลงทะเบียนอยู่", withdrawn: "ถอนตัว" };

const state = { entries: [], history: [], drawing: false };

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children);
  return node;
}

// เรียกฟังก์ชันของนักเรียนด้วยสำเนาข้อมูล และกันกรณีโค้ดพัง
function computeEligible() {
  try {
    const result = eligibleEntries(structuredClone(state.entries), structuredClone(state.history));
    if (!Array.isArray(result)) return { list: [], error: "eligibleEntries ต้องคืนค่าเป็นอาร์เรย์" };
    return { list: result, error: null };
  } catch (e) {
    return { list: [], error: `eligibleEntries ทำงานผิดพลาด: ${e && e.message ? e.message : e}` };
  }
}

function render() {
  const { list, error } = computeEligible();
  const previousWinners = new Set(state.history.map(({ winnerId }) => winnerId));
  const stillEligible = list.filter((person) => previousWinners.has(person?.id));
  const eligibilityNote = $("eligibility-note");
  eligibilityNote.textContent = error || (stillEligible.length
    ? `ยังมีผู้ได้รางวัลอยู่ ${stillEligible.length} คน`
    : state.history.length ? "รายชื่อนี้ไม่มีผู้ได้รางวัลที่ผ่านมา" : "");
  eligibilityNote.classList.toggle("is-error", Boolean(error || stillEligible.length));

  $("eligible-count").textContent = String(list.length);
  $("eligible-list").replaceChildren(
    ...list.map((p) => {
      const item = el("li", {}, el("span", { className: "pid", textContent: p?.id ?? "?" }), " ", p?.name ?? "");
      if (previousWinners.has(p?.id)) item.append(" ", el("span", { className: "prior-winner", textContent: "ได้รางวัลแล้ว" }));
      return item;
    }),
  );

  $("entries-body").replaceChildren(
    ...state.entries.map((p) =>
      el("tr", { className: p.status === "withdrawn" ? "muted" : "" },
        el("td", { className: "pid", textContent: p.id }),
        el("td", { textContent: p.name }),
        el("td", { textContent: STATUS_LABEL[p.status] ?? p.status })),
    ),
  );

  $("history-body").replaceChildren(
    ...(state.history.length
      ? state.history.map((r) =>
          el("tr", {},
            el("td", { textContent: String(r.roundNo) }),
            el("td", { textContent: r.prize }),
            el("td", {}, el("span", { className: "pid", textContent: r.winnerId }), " ", r.winnerName)),
        )
      : [el("tr", {}, el("td", { colSpan: 3, className: "muted", textContent: "ยังไม่มีรอบที่จับไปแล้ว" }))]),
  );

  const message = error ?? (list.length === 0 ? "ไม่มีผู้มีสิทธิ์ลุ้น จึงจับรางวัลรอบถัดไปไม่ได้" : "");
  $("draw-message").textContent = message;
  $("draw-message").classList.toggle("is-error", Boolean(message));
  $("btn-draw").disabled = state.drawing || list.length === 0;
  $("btn-reset").disabled = state.drawing;
  return list;
}

function showWinner(person, round) {
  $("winner").replaceChildren(
    el("p", { className: "winner-label", textContent: `ผู้ได้รางวัลรอบ ${round.roundNo}` }),
    el("p", { className: "winner-name", textContent: person.name }),
    el("p", { className: "winner-meta" },
      el("span", { className: "pid", textContent: person.id }), " · ", round.prize),
  );
}

async function draw(event) {
  event.preventDefault();
  if (state.drawing) return;
  const list = render();
  const winner = pickWinner(list);
  if (!winner) return;

  state.drawing = true;
  render();
  // วงล้อชื่อ (แค่ภาพ ผู้ได้รางวัลถูกเลือกไว้แล้ว ไม่มีผลต่อการสุ่ม) จบเองภายในเวลาจำกัดเสมอ
  const mode = await playReveal($("winner"), { names: list.map((p) => String(p?.name ?? "")), winner: { name: String(winner?.name ?? "") } });

  const round = {
    roundNo: state.history.reduce((max, r) => Math.max(max, Number(r.roundNo) || 0), 0) + 1,
    kind: "real",
    prize: $("prize").value.trim() || "ไม่ระบุ",
    winnerId: winner.id,
    winnerName: winner.name,
  };
  state.history.push(round);
  state.drawing = false;
  showWinner(winner, round);
  render();
  // สี confetti ชุด YWC21 เดียวกับจอเวที (src/stage-reveal.js)
  celebrate(mode, { pieces: 110, colors: ["#F1D78D", "#EFDEB0", "#F6F8FF", "#B9C2D9", "#4686D2"] });
}

function reset() {
  state.entries = structuredClone(sampleEntries);
  state.history = structuredClone(sampleHistory);
  $("winner").replaceChildren(el("p", { className: "winner-hint", textContent: "กด “สุ่ม” เพื่อจับรางวัล" }));
  render();
}

async function showPublishedFile(id, path, describe) {
  const status = $(`${id}-status`);
  const link = $(`${id}-link`);
  try {
    const response = await fetch(path, { signal: AbortSignal.timeout(5000) });
    if (response.status === 404) {
      status.textContent = "ยังไม่มีไฟล์ของคู่";
      return;
    }
    if (!response.ok) throw new Error();
    status.textContent = await describe(response);
    link.href = path;
    link.hidden = false;
  } catch {
    status.textContent = "ตรวจไฟล์ไม่ได้ ลองรีเฟรช";
  }
}

async function describeCases(response) {
  const cases = await response.json();
  if (!Array.isArray(cases)) throw new Error();
  return `${cases.length} เคสในไฟล์ของคู่`;
}

function showPairWork() {
  $("code-status").textContent = eligibleEntries.toString() === starterEligibility.toString()
    ? "ยังใช้ฟังก์ชันตั้งต้น"
    : "ใช้ฟังก์ชันที่แก้แล้ว";
  const team = location.hostname.split(".")[0];
  if (!isPairName(team)) {
    $("criteria-status").textContent = "ดูไฟล์ที่เว็บของคู่";
    $("cases-status").textContent = "ดูเคสที่เว็บของคู่";
    return;
  }
  showPublishedFile("criteria", "CRITERIA.md", async (response) =>
    (await response.text()).trim() ? "ส่งไฟล์แล้ว" : "ไฟล์ยังว่าง");
  showPublishedFile("cases", `cases/${team}.json`, describeCases);
}

$("boot-note").hidden = true;
// ลิงก์ไปหน้าเข้าร่วม/จอเวทีมีเฉพาะบน Worker กลางและในเครื่อง (Worker ของคู่ไม่มีสองหน้านี้)
if (showsLiveLinks(location.hostname)) {
  for (const a of document.querySelectorAll("[data-live-link]")) a.hidden = false;
}
watchWinnerBox($("winner"));
$("draw-form").addEventListener("submit", draw);
$("btn-reset").addEventListener("click", reset);
reset();
showPairWork();
