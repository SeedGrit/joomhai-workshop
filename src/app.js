// หน้าจับรางวัล: แสดงผู้มีสิทธิ์จาก eligibleEntries แล้วสุ่ม (เก็บสถานะในหน่วยความจำเท่านั้น)
import { eligibleEntries } from "./eligibility.js";
import { sampleEntries, sampleHistory } from "./data.js";
import { pickWinner } from "./draw.js";
import { celebrate, playReveal, watchWinnerBox } from "./reveal.js";
import { showsLiveLinks } from "./pair-name.js";

const $ = (id) => document.getElementById(id);
const KIND_LABEL = { rehearsal: "ซ้อม", real: "จริง" };
const STATUS_LABEL = { active: "ลงทะเบียนอยู่", withdrawn: "ถอนตัว" };
const hasNewRule = new URLSearchParams(location.search).get("rules") === "2";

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

function kindBadge(kind) {
  return el("span", { className: `badge badge-${kind === "rehearsal" ? "rehearsal" : "real"}`, textContent: KIND_LABEL[kind] ?? String(kind) });
}

function render() {
  const { list, error } = computeEligible();

  $("eligible-count").textContent = String(list.length);
  $("eligible-list").replaceChildren(
    ...list.map((p) => el("li", {}, el("span", { className: "pid", textContent: p?.id ?? "?" }), " ", p?.name ?? "")),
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
            ...(hasNewRule ? [el("td", {}, kindBadge(r.kind))] : []),
            el("td", { textContent: r.prize }),
            el("td", {}, el("span", { className: "pid", textContent: r.winnerId }), " ", r.winnerName)),
        )
      : [el("tr", {}, el("td", { colSpan: hasNewRule ? 4 : 3, className: "muted", textContent: "ยังไม่มีรอบที่จับไปแล้ว" }))]),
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
    el("p", { className: "winner-label", textContent: `ผู้ได้รางวัลรอบที่ ${round.roundNo}` }),
    el("p", { className: "winner-name", textContent: person.name }),
    el("p", { className: "winner-meta" },
      el("span", { className: "pid", textContent: person.id }), " · ",
      ...(hasNewRule ? [kindBadge(round.kind), " · "] : []), round.prize),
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
    kind: hasNewRule ? $("round-kind").value : "real",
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
  state.history = hasNewRule
    ? structuredClone(sampleHistory)
    : sampleHistory.filter(({ kind }) => kind === "real").map((round, index) => ({ ...round, roundNo: index + 1 }));
  $("winner").replaceChildren(el("p", { className: "winner-hint", textContent: "กด “สุ่ม” เพื่อจับรางวัล" }));
  render();
}

$("boot-note").hidden = true;
$("round-kind-control").hidden = !hasNewRule;
$("history-kind").hidden = !hasNewRule;
// ลิงก์ไปหน้าเข้าร่วม/จอเวทีมีเฉพาะบน Worker กลางและในเครื่อง (Worker ของคู่ไม่มีสองหน้านี้)
if (showsLiveLinks(location.hostname)) {
  for (const a of document.querySelectorAll("[data-live-link]")) a.hidden = false;
}
watchWinnerBox($("winner"));
$("draw-form").addEventListener("submit", draw);
$("btn-reset").addEventListener("click", reset);
reset();
