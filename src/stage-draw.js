// จอเวที: สุ่มจากรายชื่อสด แผงผู้มีสิทธิ์ (มงกุฎ) ประวัติ "เริ่มใหม่" และรอบจำลอง (ticket 03)
// src/stage.js เรียก initDraw() ครั้งเดียว แล้วส่งสถานะจอเวทีทุกครั้งที่ถามสำเร็จผ่าน update()
//
// ลำดับการสุ่ม: เลือกผู้ได้รางวัล → บันทึกรอบที่ห้อง → การแสดงผล (reveal hook) → ประกาศผล
// บันทึกก่อนแสดงผล เพื่อให้จอไม่ประกาศผู้ได้รางวัลที่ห้องไม่ได้บันทึก (เครือข่ายล้มก็ไม่ประกาศ)
import { pickWinner } from "./draw.js";
import { codeInUse, currentEligible } from "./stage-code.js";
import { crownedIds, drawAvailability, simulateRounds, winnerOnStage } from "./stage-logic.js";

const $ = (id) => document.getElementById(id);
const KIND_LABEL = { rehearsal: "ซ้อม", real: "จริง" };
const SIM_ROUNDS = 20;
const REQUEST_TIMEOUT_MS = 10000;
const deadline = (ms) => (typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(ms) : undefined);

/**
 * การแสดงผลก่อนประกาศ (วงล้อของ ticket 06) เรียกหลังห้องบันทึกรอบแล้วเท่านั้น
 * names/eligible = ผู้มีสิทธิ์ ณ ตอนสุ่ม, entries = รายชื่อสดทั้งหมด (ตารางของจอสุ่มแสดงทุกคน)
 * @typedef {(reveal: {names: string[], eligible: {id: string, name: string}[], entries: {id: string, name: string}[], winner: {id: string, name: string}, round: Object}) => Promise<void>} RevealHook
 */
/** @type {RevealHook} */
let revealHook = async () => {};

/** @param {RevealHook} fn */
export function setRevealHook(fn) {
  revealHook = fn;
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children);
  return node;
}

function kindBadge(kind) {
  return el("span", { className: `badge badge-${kind === "rehearsal" ? "rehearsal" : "real"}`, textContent: KIND_LABEL[kind] ?? String(kind) });
}

/**
 * @param {{getHostKey: () => string | null}} options
 * @returns {{update(state: {version: number, entries: Object[], history: Object[]}): void, hide(): void, refresh(): void}}
 */
export function initDraw({ getHostKey }) {
  // version = รุ่นของสถานะจากห้องที่จอใช้อยู่, floor = รุ่นต่ำสุดที่ยอมรับ (รุ่นที่การบันทึก/ล้างของจอนี้ตอบกลับ)
  const room = { version: -1, floor: -1, entries: [], history: [] };
  // notice = ข้อความจากการกดล่าสุด (เช่น บันทึกผลไม่สำเร็จ) คงอยู่จนกดครั้งถัดไป
  const view = { eligible: [], error: null, busy: false, notice: { text: "", isError: false } };
  let computeSeq = 0;

  async function api(method, body) {
    const init = {
      method,
      cache: "no-store",
      headers: { authorization: `Bearer ${getHostKey() ?? ""}` },
      signal: deadline(REQUEST_TIMEOUT_MS),
    };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
      init.headers["content-type"] = "application/json";
    }
    const res = await fetch("api/rounds", init);
    let data = null;
    try {
      data = await res.json();
    } catch {}
    if (!res.ok) throw new Error(data?.error || `เซิร์ฟเวอร์ตอบ ${res.status}`);
    return data;
  }

  // ปุ่มและข้อความ: ข้อความว่าทำไมสุ่มไม่ได้มาก่อน ไม่งั้นแสดงข้อความจากการกดล่าสุด
  function renderControls() {
    const { canDraw, message } = drawAvailability(view);
    $("btn-draw").disabled = !canDraw;
    $("btn-simulate").disabled = view.busy || Boolean(view.error);
    $("btn-reset").disabled = view.busy;
    const text = message || view.notice.text;
    $("draw-message").textContent = text;
    $("draw-message").classList.toggle("is-error", Boolean(message) || (Boolean(text) && view.notice.isError));
  }

  function setMessage(text, isError = true) {
    view.notice = { text, isError };
    renderControls();
  }

  // ผู้ได้รางวัลที่ถูกลบจากรายชื่อสดแล้ว: แสดงแค่หมายเลขกับ "(ลบแล้ว)" ไม่ให้ชื่อที่ไม่เหมาะสมค้างบนโปรเจกเตอร์
  function winnerCell(w) {
    return el("td", w.removed ? { className: "is-removed" } : {}, el("span", { className: "pid", textContent: w.id }), " ", w.name);
  }

  function renderLists() {
    const crowned = crownedIds(view.eligible, room.history);
    $("code-label").textContent = codeInUse().label;
    $("eligible-count").textContent = String(view.eligible.length);
    $("eligible-list").replaceChildren(
      ...view.eligible.map((p) =>
        el("li", {},
          el("span", { className: "pid", textContent: p?.id ?? "?" }), " ", p?.name ?? "",
          ...(crowned.has(p?.id) ? [el("span", { className: "crown", textContent: "👑", title: "เคยได้รางวัลรอบจริงแล้ว" })] : [])),
      ),
    );
    $("history-body").replaceChildren(
      ...(room.history.length
        ? room.history.map((r) =>
            el("tr", {},
              el("td", { textContent: String(r.roundNo) }),
              el("td", {}, kindBadge(r.kind)),
              el("td", { textContent: r.prize }),
              winnerCell(winnerOnStage(r, room.entries))),
          )
        : [el("tr", {}, el("td", { colSpan: 4, className: "muted", textContent: "ยังไม่มีรอบที่จับไปแล้ว" }))]),
    );
  }

  // คำนวณผู้มีสิทธิ์ใหม่ด้วยโค้ดที่ใช้อยู่ (async) ผลที่มาช้ากว่ารอบล่าสุดถูกทิ้ง
  async function recompute() {
    const seq = ++computeSeq;
    let eligible = [];
    let error = null;
    try {
      eligible = await currentEligible(room.entries, room.history);
    } catch (e) {
      error = e.message;
    }
    if (seq !== computeSeq) return;
    view.eligible = eligible;
    view.error = error;
    renderLists();
    renderControls();
  }

  function hideSimulation() {
    $("sim-result").hidden = true;
  }

  // หมายเลขของผู้ได้รางวัลที่การ์ดในแผงแสดงอยู่ (null = แสดงคำแนะนำ)
  let shownWinnerId = null;

  function showWinner(round) {
    shownWinnerId = round.winnerId;
    $("winner").replaceChildren(
      el("p", { className: "winner-label", textContent: `ผู้ได้รางวัลรอบที่ ${round.roundNo}` }),
      el("p", { className: "winner-name", textContent: round.winnerName }),
      el("p", { className: "winner-prize", textContent: round.prize }),
      el("p", { className: "winner-meta" },
        el("span", { className: "pid", textContent: round.winnerId }), " · ", kindBadge(round.kind)),
    );
  }

  function showHint() {
    shownWinnerId = null;
    $("winner").replaceChildren(el("p", { className: "winner-hint", textContent: "กด “สุ่ม” เพื่อจับรางวัล" }));
  }

  async function draw(event) {
    event.preventDefault();
    if (view.busy) return;
    view.busy = true;
    setMessage("", false);
    hideSimulation();
    showHint();
    try {
      // ผู้มีสิทธิ์ ณ วินาทีที่กด จากรายชื่อสดและประวัติล่าสุดที่จอมี
      let eligible;
      try {
        eligible = await currentEligible(room.entries, room.history);
      } catch (e) {
        setMessage(e.message);
        return;
      }
      const winner = pickWinner(eligible);
      if (!winner) {
        setMessage(drawAvailability({ eligible }).message);
        return;
      }
      setMessage("กำลังบันทึกผล…", false);
      let saved;
      try {
        saved = await api("POST", {
          kind: $("round-kind").value,
          prize: $("prize").value.trim() || "ไม่ระบุ",
          winnerId: winner.id,
        });
      } catch (e) {
        const reason = e?.name === "TimeoutError" || e instanceof TypeError ? "ขาดการเชื่อมต่อ" : e.message;
        setMessage(`บันทึกผลไม่สำเร็จ (${reason}) ยังไม่ประกาศผู้ได้รางวัล ดูแผงประวัติก่อนกดสุ่มอีกครั้ง`);
        return;
      }
      setMessage("", false);
      // ใส่รอบลงประวัติที่จอมีทันที จนกว่าสถานะจากห้องรุ่นนี้ขึ้นไปจะมาแทน
      if (saved.version > room.version) {
        room.floor = Math.max(room.floor, saved.version);
        room.history = [...room.history, saved.round];
      }
      try {
        await revealHook({
          names: eligible.map((p) => p.name),
          eligible: eligible.map((p) => ({ id: p?.id, name: p?.name })),
          entries: room.entries.map((p) => ({ id: p.id, name: p.name })),
          winner: { id: winner.id, name: winner.name },
          round: saved.round,
        });
      } catch {
        // การแสดงผลพังไม่กระทบผล: รอบถูกบันทึกแล้ว ประกาศต่อ
      }
      // ผู้ได้รางวัลถูกลบระหว่างการแสดงผล (เช่นจากอีกแท็บ): ไม่ประกาศชื่อที่ถูกลบแล้ว
      if (winnerOnStage(saved.round, room.entries).removed) showHint();
      else showWinner(saved.round);
    } finally {
      view.busy = false;
      await recompute();
    }
  }

  async function reset() {
    if (view.busy) return;
    if (!confirm("เริ่มใหม่: ล้างประวัติรอบทั้งหมด (รายชื่อสดยังอยู่) ต้องการทำต่อไหม")) return;
    view.busy = true;
    setMessage("", false);
    try {
      const data = await api("DELETE");
      if (data.version > room.version) {
        room.floor = Math.max(room.floor, data.version);
        room.history = [];
      }
      hideSimulation();
      showHint();
      setMessage("", false);
    } catch (e) {
      setMessage(`ล้างประวัติไม่สำเร็จ: ${e?.name === "TimeoutError" || e instanceof TypeError ? "ขาดการเชื่อมต่อ" : e.message}`);
    } finally {
      view.busy = false;
      await recompute();
    }
  }

  // รอบจำลอง: ใช้โค้ดที่ใช้อยู่ในหน่วยความจำ ไม่เรียก API ของห้อง
  async function simulate() {
    if (view.busy) return;
    view.busy = true;
    setMessage("", false);
    try {
      const result = await simulateRounds({
        entries: room.entries,
        history: room.history,
        eligible: currentEligible,
        rounds: SIM_ROUNDS,
      });
      $("sim-summary").textContent = `มีคนได้ซ้ำ ${result.repeatWinners} คน คนที่ได้มากสุดได้ ${result.maxWins} ครั้ง`;
      $("sim-note").textContent = result.stoppedEarly
        ? `จำลองได้ ${result.rounds.length} รอบ แล้วหยุดเพราะไม่เหลือผู้มีสิทธิ์`
        : "";
      $("sim-list").replaceChildren(
        ...result.rounds.map((r) => el("li", {}, el("span", { className: "pid", textContent: r.winnerId }), " ", r.winnerName)),
      );
      $("sim-result").hidden = false;
    } catch (e) {
      setMessage(`จำลองไม่สำเร็จ: ${e.message}`);
    } finally {
      view.busy = false;
      // สถานะใหม่ที่มาระหว่างจำลองยังไม่ถูกคำนวณ (update ข้ามตอน busy)
      await recompute();
    }
  }

  $("draw-form").addEventListener("submit", draw);
  $("btn-reset").addEventListener("click", reset);
  $("btn-simulate").addEventListener("click", simulate);
  $("btn-sim-close").addEventListener("click", hideSimulation);

  return {
    update(state) {
      $("draw-area").hidden = false;
      // ข้ามสถานะที่เก่ากว่าที่จอรู้ (คำขอถามซ้ำที่ออกก่อนบันทึกรอบ) และสถานะเดิม
      if (state.version === room.version || state.version < room.floor) return;
      if (state.version < room.version) return;
      // ห้องถูกล้าง (ล้างทั้งห้อง ลบอัตโนมัติ หรือเริ่มใหม่จากจออื่น): เอาชื่อผู้ได้รางวัลและผลจำลองเก่าออกจากจอ
      if (!view.busy && state.history.length === 0 && room.history.length > 0) {
        showHint();
        hideSimulation();
      }
      // มีชื่อถูกลบ: ผลจำลองที่แสดงอยู่อาจมีชื่อนั้น ปิดผลจำลองไปเลย (ไม่ให้ชื่อที่ลบค้างบนจอ)
      if (room.entries.some((e) => !state.entries.some((n) => n.id === e.id))) hideSimulation();
      // ผู้ได้รางวัลบนการ์ดถูกลบจากรายชื่อ (เช่นชื่อไม่เหมาะสม): เอาชื่อออกจากการ์ดด้วย
      if (!view.busy && shownWinnerId && winnerOnStage({ winnerId: shownWinnerId }, state.entries).removed) showHint();
      room.version = state.version;
      room.entries = state.entries;
      room.history = state.history;
      if (!view.busy) recompute();
    },
    hide() {
      $("draw-area").hidden = true;
    },
    // ticket 05: คำนวณผู้มีสิทธิ์ใหม่เมื่อเปลี่ยนโค้ดที่ใช้อยู่ (ถ้ากำลังสุ่ม การสุ่มคำนวณใหม่เองตอนจบ)
    refresh() {
      if (!view.busy) recompute();
    },
  };
}
