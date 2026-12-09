// จอเวทีสาธารณะเปิดการแสดงเมื่อห้องบันทึกผลรอบใหม่แล้ว
import { celebrate, currentMode } from "./reveal.js";
import { nameWidth, playRun, RUN_LIMIT_MS } from "./stage-run.js";
import { settleWithin } from "./reel.js";

const SHOWING = "is-showing";
const SIM_STEP_MS = 260;
const CONFETTI_COLORS = ["#F1D78D", "#EFDEB0", "#F6F8FF", "#B9C2D9", "#4686D2"];

function el(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function winnerName(name) {
  const node = el("span", "winner-name", name);
  node.style.setProperty("--name-chars", String(nameWidth(name)));
  return node;
}

function showWinners(box, { winners, roundNo, prize }) {
  const group = winners.length > 1;
  const label = `ผู้ได้รางวัลรอบ ${roundNo}${group ? ` · ${winners.length} คน` : ""}`;
  let names;
  if (group) {
    names = el("ul", "winner-group");
    names.tabIndex = 0;
    names.setAttribute("aria-label", "รายชื่อผู้ได้รางวัล");
    for (const { id, name } of winners) {
      const item = document.createElement("li");
      item.append(winnerName(name), el("span", "pid", id));
      names.append(item);
    }
  } else {
    names = winnerName(winners[0].name);
  }
  const meta = el("p", "winner-meta");
  if (!group) meta.append(el("span", "pid", winners[0].id));
  box.classList.toggle("has-group", group);
  box.classList.add("has-winner");
  box.replaceChildren(el("p", "winner-label", label), names, el("p", "winner-prize", prize), meta);
}

function showSimulation(box, { draws, limit, repeatWinners, maxWins }, animate, signal) {
  const result = el("section", "sim-result");
  const heading = el("header", "sim-heading");
  const progress = el("span", "sim-progress", `0 / ${limit}`);
  progress.setAttribute("aria-live", "off");
  heading.append(el("h2", "sim-label", `ทดลองสุ่ม ${limit} ครั้ง`), progress);

  const list = el("ol", "sim-list");
  list.setAttribute("role", "list");
  list.setAttribute("aria-label", "ผลการทดลองสุ่มแต่ละครั้ง");
  list.setAttribute("aria-live", "off");
  list.tabIndex = 0;
  list.hidden = draws.length === 0;
  result.append(heading, el("p", "sim-note", "การทดลองนี้ไม่มีการแจกของ"), list);

  const stats = el("div", "sim-stats");
  stats.setAttribute("aria-label", "สรุปผล นับรวมผลที่จับไปแล้ว");
  for (const [value, label] of [[`${repeatWinners} คน`, "ได้ซ้ำ"], [`${maxWins} ครั้ง`, "มากที่สุดต่อคน"]]) {
    const stat = el("p", "sim-stat");
    stat.append(el("strong", "", value), el("span", "", label));
    stats.append(stat);
  }
  const summary = el("footer", "sim-summary");
  if (draws.length < limit) summary.append(el("p", "sim-note", `ทดลองได้ ${draws.length} ครั้ง ผู้มีสิทธิ์เหลือไม่พอ`));
  summary.append(stats, el("p", "sim-note", "นับรวมผลที่จับไปแล้ว"));
  box.classList.add("has-simulation");
  box.replaceChildren(result);

  let shown = 0;
  function appendDraw() {
    const winners = draws[shown];
    const row = el("li", "sim-row");
    const number = el("span", "sim-number", String(++shown).padStart(2, "0"));
    number.setAttribute("aria-hidden", "true");
    row.append(number, el("span", "", winners.map(({ name, id }) => `${name} (${id})`).join(" · ") || "ลบรายชื่อแล้ว"));
    list.append(row);
    progress.textContent = `${shown} / ${limit}`;
    return row;
  }

  if (!animate) {
    while (shown < draws.length) appendDraw();
    result.append(summary);
    return;
  }

  let timer;
  function stop() {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", finishWhenHidden);
    signal.removeEventListener("abort", stop);
  }

  function finishWhenHidden() {
    if (!document.hidden) return;
    stop();
    while (shown < draws.length) appendDraw();
    result.append(summary);
  }

  function revealNext() {
    list.lastElementChild?.classList.remove("sim-row-current");
    if (shown === draws.length) {
      stop();
      summary.classList.add("sim-summary-enter");
      result.append(summary);
      list.scrollTop = list.scrollHeight;
      return;
    }
    appendDraw().classList.add("sim-row-current");
    list.scrollTop = list.scrollHeight;
    timer = setTimeout(revealNext, SIM_STEP_MS);
  }

  signal.addEventListener("abort", stop, { once: true });
  document.addEventListener("visibilitychange", finishWhenHidden);
  revealNext();
}

export function initStageReveal(box) {
  const close = el("button", "show-close", "กลับหน้ารอ");
  close.type = "button";
  close.hidden = true;
  const key = el("kbd", "", "Esc");
  key.setAttribute("aria-hidden", "true");
  close.append(" ", key);
  document.body.append(close);

  let currentId;
  let animation;
  let displayedIds = [];
  let displayedWinners = [];
  let scrollBack = 0;

  function closeShow() {
    const hadFocus = box.contains(document.activeElement) || document.activeElement === close;
    animation?.abort();
    animation = undefined;
    if (box.hidden) return;
    document.body.classList.remove(SHOWING);
    box.hidden = true;
    close.hidden = true;
    box.replaceChildren();
    box.classList.remove("has-winner", "has-group", "is-running", "has-simulation");
    box.removeAttribute("aria-busy");
    window.scrollTo(0, scrollBack);
    if (hadFocus) {
      const heading = document.querySelector(".stage-intro h1");
      heading.focus({ preventScroll: true });
    }
  }

  close.addEventListener("click", closeShow);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !box.hidden) closeShow();
  });

  async function openShow(result, entries, animate) {
    animation?.abort();
    animation = undefined;
    if (box.hidden) {
      scrollBack = window.scrollY;
      window.scrollTo(0, 0);
      box.hidden = false;
      close.hidden = false;
      document.body.classList.add(SHOWING);
    }
    box.classList.remove("has-winner", "has-group", "is-running", "has-simulation");
    box.removeAttribute("aria-busy");
    displayedIds = entries.map(({ id }) => id);
    if (result.type === "simulation") {
      const controller = new AbortController();
      animation = controller;
      showSimulation(box, result, animate && currentMode(result.limit).reel && result.draws.length > 0, controller.signal);
      return;
    }
    displayedWinners = result.winners.map(({ id }) => id);
    if (!animate) {
      showWinners(box, result);
      return;
    }

    const eligibleIds = new Set(result.eligibleIds);
    const eligible = entries.filter(({ id }) => eligibleIds.has(id));
    const mode = currentMode(eligible.length);
    const controller = new AbortController();
    animation = controller;
    if (mode.confetti) {
      try {
        await settleWithin(
          playRun(box, { entries, eligible, winner: result.winners[0], winners: result.winners, roundNo: result.roundNo }, controller.signal),
          RUN_LIMIT_MS + 2000,
        );
      } catch {
        // ประกาศผลที่บันทึกแล้วแม้เอฟเฟกต์ขัดข้อง
      }
    }
    if (controller.signal.aborted) return;
    animation = undefined;
    showWinners(box, result);
    celebrate(mode, { pieces: 180, colors: CONFETTI_COLORS });
    if (!document.hidden) close.focus({ preventScroll: true });
  }

  return {
    update(result, entries) {
      const nextId = result?.id ?? null;
      if (nextId !== currentId) {
        const animate = currentId !== undefined;
        currentId = nextId;
        if (result) openShow(result, entries, animate);
        else closeShow();
        return;
      }
      if (!result || box.hidden) return;
      // ถ้าลบชื่อระหว่างสุ่ม ให้หยุดตารางและขึ้นผลที่ยังอยู่ในรายชื่อทันที
      const ids = new Set(entries.map(({ id }) => id));
      if (result.type === "simulation") {
        if (displayedIds.some((id) => !ids.has(id))) openShow(result, entries, false);
        return;
      }
      if (displayedWinners.length !== result.winners.length || (animation && displayedIds.some((id) => !ids.has(id)))) {
        openShow(result, entries, false);
      }
    },
  };
}
