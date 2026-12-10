// จอเวที: สุ่มจากรายชื่อสด แผงผู้มีสิทธิ์ (มงกุฎ) ประวัติรางวัล และรอบจำลอง (ticket 03)
// src/stage.js เรียก initDraw() ครั้งเดียว แล้วส่งสถานะจอเวทีทุกครั้งที่ถามสำเร็จผ่าน update()
//
// เลือกผู้ได้รางวัลและบันทึกรอบที่ห้อง จอสาธารณะประกาศผลจากสถานะห้อง
import { pickWinners } from "./draw.js";
import { roundWinners } from "./round.js";
import { codeInUse, currentEligible } from "./stage-code.js";
import { crownedIds, drawAvailability, eligiblePeople, SIM_ROUNDS, simulateRounds, winnersOnStage } from "./stage-logic.js";

const $ = (id) => document.getElementById(id);
const REQUEST_TIMEOUT_MS = 10000;
const deadline = (ms) => (typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(ms) : undefined);

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children);
  return node;
}

/**
 * @param {{getHostKey: () => string | null, onRoomChange: (state: Object) => void, onRoomReset: () => void}} options
 * @returns {{update(state: {version: number, entries: Object[], history: Object[]}): void, hide(): void, refresh(): void}}
 */
export function initDraw({ getHostKey, onRoomChange, onRoomReset }) {
  // version = รุ่นของสถานะจากห้องที่จอใช้อยู่, floor = รุ่นต่ำสุดที่ยอมรับ (รุ่นที่การบันทึก/ล้างของจอนี้ตอบกลับ)
  const room = { version: -1, floor: -1, entries: [], history: [], revealing: false, showingSimulation: false };
  // notice = ข้อความจากการกดล่าสุด (เช่น บันทึกผลไม่สำเร็จ) คงอยู่จนกดครั้งถัดไป
  const view = { eligible: [], error: null, busy: false, notice: { text: "", isError: false } };
  const countInput = $("winner-count");
  let computeSeq = 0;

  async function api(method, body, resource = "rounds") {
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
    const res = await fetch(`api/${resource}`, init);
    let data = null;
    try {
      data = await res.json();
    } catch {}
    if (!res.ok) throw new Error(data?.error || `เซิร์ฟเวอร์ตอบ ${res.status}`);
    return data;
  }

  // ปุ่มและข้อความ: ข้อความว่าทำไมสุ่มไม่ได้มาก่อน ไม่งั้นแสดงข้อความจากการกดล่าสุด
  function renderControls() {
    const count = countInput.valueAsNumber;
    const { canDraw, message } = drawAvailability({ ...view, count });
    const lastRound = room.history.at(-1);
    countInput.max = String(Math.max(1, view.eligible.length));
    countInput.disabled = view.busy;
    $("btn-draw").textContent = `สุ่มรอบ ${(lastRound?.roundNo ?? 0) + 1}`;
    $("btn-draw").disabled = !canDraw;
    $("btn-simulate").disabled = !canDraw;
    $("btn-reset").disabled = view.busy;
    const canReplay = lastRound && winnersOnStage(lastRound, room.entries).some(({ removed }) => !removed);
    $("btn-replay").disabled = view.busy || (room.revealing && !room.showingSimulation) || !canReplay;
    $("btn-dismiss").disabled = view.busy || !room.revealing;
    const text = view.notice.text || message;
    $("draw-message").textContent = text;
    $("draw-message").classList.toggle("is-error", view.notice.text ? view.notice.isError : Boolean(message));
  }

  function setMessage(text, isError = true) {
    view.notice = { text, isError };
    renderControls();
  }

  // ผู้ได้รางวัลที่ถูกลบจากรายชื่อสดแล้ว: แสดงแค่หมายเลขกับ "(ลบแล้ว)" ไม่ให้ชื่อที่ไม่เหมาะสมค้างบนโปรเจกเตอร์
  function identifiedName({ id, name, removed }) {
    return el("span", removed ? { className: "is-removed" } : {}, el("span", { className: "pid", textContent: id }), " ", name);
  }

  function winnerList(winners) {
    return el("ul", { className: "round-winners" }, ...winners.map((winner) => el("li", {}, identifiedName(winner))));
  }

  function renderLists() {
    const crowned = crownedIds(view.eligible, room.history);
    $("code-label").textContent = codeInUse().label;
    $("eligible-count").textContent = String(view.eligible.length);
    $("eligible-list").replaceChildren(
      ...view.eligible.map((p) =>
        el("li", {},
          el("span", { className: "pid", textContent: p?.id ?? "?" }), " ", p?.name ?? "",
          ...(crowned.has(p?.id) ? [el("span", { className: "crown", textContent: "👑", title: "เคยได้รางวัล" })] : [])),
      ),
    );
    $("history-body").replaceChildren(
      ...(room.history.length
        ? room.history.map((r) =>
            el("tr", {},
              el("td", { textContent: String(r.roundNo) }),
              el("td", { textContent: r.prize }),
              el("td", {}, winnerList(winnersOnStage(r, room.entries)))),
          )
        : [el("tr", {}, el("td", { colSpan: 3, className: "muted", textContent: "ยังไม่มีรอบที่จับไปแล้ว" }))]),
    );
  }

  // คำนวณผู้มีสิทธิ์ใหม่ด้วยโค้ดที่ใช้อยู่ (async) ผลที่มาช้ากว่ารอบล่าสุดถูกทิ้ง
  async function recompute() {
    const seq = ++computeSeq;
    let eligible = [];
    let error = null;
    try {
      const allowed = await currentEligible(room.entries, room.history);
      eligible = eligiblePeople(room.entries, allowed);
    } catch (e) {
      error = e.message;
    }
    if (seq !== computeSeq) return;
    view.eligible = eligible;
    view.error = error;
    renderLists();
    renderControls();
  }

  async function draw(event) {
    event.preventDefault();
    if (view.busy) return;
    const count = countInput.valueAsNumber;
    const prize = $("prize").value.trim() || "ไม่ระบุ";
    view.busy = true;
    setMessage("", false);
    try {
      // ผู้มีสิทธิ์ ณ วินาทีที่กด จากรายชื่อสดและประวัติล่าสุดที่จอมี
      let eligible;
      try {
        const allowed = await currentEligible(room.entries, room.history);
        eligible = eligiblePeople(room.entries, allowed);
      } catch (e) {
        setMessage(e.message);
        return;
      }
      const { canDraw, message } = drawAvailability({ eligible, count });
      if (!canDraw) {
        setMessage(message);
        return;
      }
      const winners = pickWinners(eligible, count);
      setMessage("กำลังบันทึกผล…", false);
      let saved;
      try {
        saved = await api("POST", {
          kind: "real",
          prize,
          winnerIds: winners.map(({ id }) => id),
          eligibleIds: eligible.map(({ id }) => id),
        });
      } catch (e) {
        const reason = e?.name === "TimeoutError" || e instanceof TypeError ? "ขาดการเชื่อมต่อ" : e.message;
        setMessage(`บันทึกผลไม่สำเร็จ (${reason}) ยังไม่ประกาศผู้ได้รางวัล ดูแผงประวัติก่อนกดสุ่มอีกครั้ง`);
        return;
      }
      setMessage(`บันทึกรอบ ${saved.round.roundNo} แล้ว · ดูผลบนจอเวที`, false);
      // ใส่รอบลงประวัติที่จอมีทันที จนกว่าสถานะจากห้องรุ่นนี้ขึ้นไปจะมาแทน
      if (saved.version > room.version) {
        room.floor = Math.max(room.floor, saved.version);
        room.history = [...room.history, saved.round];
        room.revealing = true;
        room.showingSimulation = false;
      }
    } finally {
      view.busy = false;
      await recompute();
    }
  }

  async function reset() {
    if (view.busy) return;
    if (!confirm("เริ่มใหม่และล้างทั้งห้อง?\n\nล้างรายชื่อและประวัติรางวัล กลับไปใช้โค้ดเดิม และให้ทุกคนเข้าร่วมใหม่เพื่อเริ่มรอบ 1\nย้อนกลับไม่ได้")) return;
    view.busy = true;
    setMessage("", false);
    try {
      const state = await api("POST", undefined, "clear-room");
      room.floor = Math.max(room.floor, state.version);
      onRoomReset();
      onRoomChange(state);
      countInput.value = countInput.defaultValue;
      $("prize").value = $("prize").defaultValue;
      setMessage("ล้างทั้งห้องและกลับไปใช้โค้ดเดิมแล้ว · ให้ทุกคนสแกนเข้าร่วมใหม่", false);
    } catch (e) {
      setMessage(`ล้างห้องไม่สำเร็จ: ${e?.name === "TimeoutError" || e instanceof TypeError ? "ขาดการเชื่อมต่อ" : e.message}`);
    } finally {
      view.busy = false;
      await recompute();
    }
  }

  async function setStageResult(show) {
    if (view.busy) return;
    view.busy = true;
    setMessage("", false);
    try {
      const { version } = await api(show ? "POST" : "DELETE", undefined, "reveal");
      if (version > room.version) {
        room.floor = Math.max(room.floor, version);
        room.revealing = show;
        room.showingSimulation = false;
      }
      setMessage(show ? "ขึ้นผลรอบล่าสุดบนจอเวทีแล้ว" : "จอเวทีกลับหน้ารอแล้ว", false);
    } catch (e) {
      setMessage(`อัปเดตจอเวทีไม่สำเร็จ: ${e.message}`);
    } finally {
      view.busy = false;
      await recompute();
    }
  }

  // ทดลองด้วยโค้ดที่ใช้อยู่ ส่งเฉพาะผลไปจอเวที
  async function simulate() {
    if (view.busy) return;
    const count = countInput.valueAsNumber;
    view.busy = true;
    setMessage("กำลังทดลองสุ่ม…", false);
    try {
      const expectedVersion = Math.max(room.version, room.floor);
      const result = await simulateRounds({
        entries: room.entries,
        history: room.history,
        eligible: currentEligible,
        rounds: SIM_ROUNDS,
        count,
      });
      const winnerIdsByDraw = result.rounds.map((round) => roundWinners(round).map(({ id }) => id));
      const { version } = await api("POST", { expectedVersion, winnerIdsByDraw }, "simulation");
      if (version > room.version) {
        room.floor = Math.max(room.floor, version);
        room.revealing = true;
        room.showingSimulation = true;
      }
      setMessage("ส่งผลทดลองไปจอเวทีแล้ว", false);
    } catch (e) {
      setMessage(`จำลองไม่สำเร็จ: ${e.message}`);
    } finally {
      view.busy = false;
      // สถานะใหม่ที่มาระหว่างจำลองยังไม่ถูกคำนวณ (update ข้ามตอน busy)
      await recompute();
    }
  }

  $("draw-form").addEventListener("submit", draw);
  countInput.addEventListener("input", renderControls);
  $("btn-reset").addEventListener("click", reset);
  $("btn-replay").addEventListener("click", () => setStageResult(true));
  $("btn-dismiss").addEventListener("click", () => setStageResult(false));
  $("btn-simulate").addEventListener("click", simulate);

  return {
    update(state) {
      $("draw-area").hidden = false;
      // ข้ามสถานะที่เก่ากว่าที่จอรู้ (คำขอถามซ้ำที่ออกก่อนบันทึกรอบ) และสถานะเดิม
      if (state.version === room.version || state.version < room.floor) return;
      if (state.version < room.version) return;
      room.version = state.version;
      room.entries = state.entries;
      room.history = state.history;
      room.revealing = Boolean(state.revealing);
      room.showingSimulation = Boolean(state.showingSimulation);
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
