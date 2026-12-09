// จอเวทีใช้โค้ดของคู่หรือโค้ดที่วาง (ticket 05): ตรรกะล้วน ไม่มี DOM เทสต์ใน Node ได้
//
// โค้ดที่ไม่ใช่โค้ดเดิมเชื่อไม่ได้ (ผู้เรียนเขียน) และหน้านี้ถือกุญแจวิทยากร จึง:
// - ไม่รันในหน้านี้เลย ส่งให้ runJob (กล่องปิดของเว็บกลาง src/sandbox.js) รันพร้อมเวลาจำกัด
// - ส่งเข้ากล่องปิดเฉพาะฟิลด์ของ Entry/Round (toSandboxInput) ไม่มีกุญแจหรือโทเคน
// - ผลที่ได้กลับมาเป็นแค่รายการ id ตรวจว่าอยู่ในรายชื่อสดทุกตัว แล้วคืนออบเจกต์ของหน้าเอง
// - ดึงไฟล์ของคู่เฉพาะชื่อ team-01..team-30 ไม่ส่งคุกกี้ ไม่ส่ง referrer ไม่ใช้แคช จำกัดขนาด
import { isPairName } from "./pair-name.js";
import { prepareCode, buildWorkerSource, outcomesFromJob, sanitizeOutcome, TIMEOUT_MESSAGE } from "./run-cases.js";
import { ORIGINAL_CODE, codeInUse, setCodeInUse } from "./stage-code.js";

export const PASTED_LABEL = "โค้ดที่วาง";
export const PAIR_FILE_PATH = "/src/eligibility.js";
export const MAX_SOURCE_BYTES = 100 * 1024;
export const RUN_TIMEOUT_MS = 2000;
const FETCH_TIMEOUT_MS = 8000;
const PASTE_HINT = "ลองวางโค้ดในช่องวางโค้ดด้านล่างแทน";
const NAME_MESSAGE = "ชื่อคู่ต้องเป็น team-01 ถึง team-30";
const NOT_CONFIGURED = `ยังไม่ได้ตั้งที่อยู่ Worker ของคู่ (PAIR_URL_TEMPLATE) ${PASTE_HINT}`;
const LOOPBACK = (host) => host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost");

/**
 * @typedef {import("./stage-code.js").Entry} Entry
 * @typedef {import("./stage-code.js").Round} Round
 * @typedef {import("./stage-code.js").EligibilityCode} EligibilityCode
 * @typedef {{status: string, message?: string, outcomes?: unknown[]}} SandboxJob  ผลดิบของกล่องปิด 1 งาน
 * @typedef {(source: string, input: {entries: Entry[], history: Round[]}, timeoutMs: number) => Promise<SandboxJob>} RunJob
 */

/**
 * ที่อยู่ eligibility.js ของคู่จากแม่แบบที่ Worker กลางตั้งไว้ เช่น "https://{team}.<subdomain>.workers.dev"
 * @param {string | null | undefined} template
 * @param {string} team
 * @returns {string}
 */
export function pairCodeUrl(template, team) {
  if (!isPairName(team)) throw new Error(NAME_MESSAGE);
  if (typeof template !== "string" || template.trim() === "") throw new Error(NOT_CONFIGURED);
  const bad = new Error(`ที่อยู่ Worker ของคู่ที่ตั้งไว้ (PAIR_URL_TEMPLATE) ไม่ถูกรูปแบบ ${PASTE_HINT}`);
  if (!template.includes("{team}")) throw bad;
  let url;
  try {
    url = new URL(template.trim().replaceAll("{team}", team));
  } catch {
    throw bad;
  }
  const okProtocol = url.protocol === "https:" || (url.protocol === "http:" && LOOPBACK(url.hostname));
  if (!okProtocol || url.username || url.password || url.search || url.hash) throw bad;
  url.pathname = url.pathname.replace(/\/+$/, "") + PAIR_FILE_PATH;
  return url.href;
}

async function readCapped(res, max) {
  const tooBig = () => new Error(`ไฟล์โค้ดใหญ่เกิน ${Math.round(max / 1024)} KB`);
  if (!res.body) {
    const text = await res.text();
    if (new TextEncoder().encode(text).length > max) throw tooBig();
    return text;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      reader.cancel().catch(() => {});
      throw tooBig();
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

/**
 * ดึงซอร์ส eligibility.js จาก Worker ของคู่ (ยังไม่รัน)
 * @param {string} team
 * @param {{template: string | null, fetch?: typeof fetch, timeoutMs?: number}} options
 * @returns {Promise<string>}  ถูกปฏิเสธด้วยข้อความไทยที่ชี้ไปที่ช่องวางโค้ด
 */
export async function fetchPairSource(team, { template, fetch: fetchImpl = globalThis.fetch, timeoutMs = FETCH_TIMEOUT_MS }) {
  const url = pairCodeUrl(template, team); // ตรวจชื่อคู่ก่อนเสมอ: ชื่อผิดไม่มีคำขอออก
  let res;
  try {
    res = await fetchImpl(url, {
      method: "GET",
      mode: "cors",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      redirect: "error",
      signal: typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(timeoutMs) : undefined,
    });
  } catch {
    throw new Error(`ดึงโค้ดของ ${team} ไม่สำเร็จ (เครือข่ายล่ม หรือ Worker ของคู่ไม่เปิดส่วนหัว CORS) ${PASTE_HINT}`);
  }
  if (!res.ok) {
    throw new Error(`Worker ของ ${team} ตอบ ${res.status} (ยังไม่ได้ deploy หรือไม่มี src/eligibility.js) ${PASTE_HINT}`);
  }
  const type = res.headers.get("content-type") ?? "";
  if (!/javascript|ecmascript/i.test(type)) {
    throw new Error(`ไฟล์ที่ได้จาก ${team} ไม่ใช่ JavaScript ${PASTE_HINT}`);
  }
  try {
    if (Number(res.headers.get("content-length")) > MAX_SOURCE_BYTES) throw new Error(`ไฟล์โค้ดใหญ่เกิน ${MAX_SOURCE_BYTES / 1024} KB`);
    return await readCapped(res, MAX_SOURCE_BYTES);
  } catch (e) {
    const reason = /ใหญ่เกิน/.test(e?.message) ? e.message : "อ่านไฟล์ไม่จบ";
    throw new Error(`ดึงโค้ดของ ${team} ไม่สำเร็จ: ${reason} ${PASTE_HINT}`);
  }
}

/**
 * ข้อมูลที่ส่งเข้ากล่องปิด: เฉพาะฟิลด์ของ Entry และ Round (ไม่มีฟิลด์อื่นติดไปโดยไม่ตั้งใจ)
 * @param {Entry[]} entries
 * @param {Round[]} history
 */
export function toSandboxInput(entries, history) {
  return {
    entries: entries.map(({ id, name, status }) => ({ id, name, status })),
    history: history.map(({ roundNo, kind, prize, winnerId, winnerName }) => ({ roundNo, kind, prize, winnerId, winnerName })),
  };
}

/**
 * แปลงผลจากกล่องปิดเป็นผู้มีสิทธิ์: ทุก id ต้องอยู่ในรายชื่อสด คืนออบเจกต์ของ entries เอง ตัด id ซ้ำ
 * @param {unknown} outcome  ผลกลาง 1 เคสจาก outcomesFromJob
 * @param {Entry[]} entries
 * @returns {Entry[]}
 */
export function eligibleFromOutcome(outcome, entries) {
  const o = sanitizeOutcome(outcome);
  if (o.kind === "timeout") throw new Error(TIMEOUT_MESSAGE);
  if (o.kind === "error") throw new Error(`เกิดข้อผิดพลาดตอนรัน: ${o.message}`);
  if (o.kind !== "array") throw new Error(o.message);
  const byId = new Map(entries.map((e) => [e.id, e]));
  const unknown = [...new Set(o.ids.filter((id) => !byId.has(id)))];
  if (unknown.length) {
    throw new Error(`ผลลัพธ์มี id ที่ไม่อยู่ในรายชื่อสด: ${unknown.slice(0, 5).join(", ")}${unknown.length > 5 ? " …" : ""}`);
  }
  return [...new Set(o.ids)].map((id) => byId.get(id));
}

/**
 * โค้ดที่ใช้คัดผู้มีสิทธิ์ซึ่งรันในกล่องปิดทุกครั้งที่ถูกเรียก (รายชื่อสดหรือประวัติเปลี่ยนก็รันใหม่)
 * @param {{label: string, source: string, runJob: RunJob, timeoutMs?: number}} options
 * @returns {EligibilityCode}  โยนข้อความไทยของเว็บกลางทันทีถ้าโค้ดไม่มี eligibleEntries หรือมี import
 */
export function createSandboxCode({ label, source, runJob, timeoutMs = RUN_TIMEOUT_MS }) {
  const prep = prepareCode(source);
  if (!prep.ok) throw new Error(prep.error);
  const workerSource = buildWorkerSource(prep.code);
  return Object.freeze({
    label,
    async eligible(entries, history) {
      const job = await runJob(workerSource, toSandboxInput(entries, history), timeoutMs);
      return eligibleFromOutcome(outcomesFromJob(job, 1)[0], entries);
    },
  });
}

/**
 * ตัวสลับโค้ดที่ใช้อยู่ของจอเวที ลองรันกับรายชื่อสดและประวัติจริงก่อน ผ่านแล้วจึงเปลี่ยน
 * ไม่ผ่านคงโค้ดเดิมที่ใช้อยู่ กดซ้อนกันผลล่าสุดชนะ
 * @param {{getState: () => ({entries: Entry[], history: Round[]} | null), getTemplate: () => Promise<string | null>,
 *          fetch?: typeof fetch, runJob: RunJob, onApplied: () => void}} options
 */
export function createCodeSwitcher({ getState, getTemplate, fetch: fetchImpl, runJob, onApplied }) {
  let seq = 0;
  const keep = (text) => `${text} (ยังใช้ ${codeInUse().label} อยู่)`;
  const stale = () => ({ ok: false, stale: true, message: "" });

  async function adopt(my, label, getSource) {
    try {
      const source = await getSource();
      if (my !== seq) return stale();
      const code = createSandboxCode({ label, source, runJob });
      const state = getState();
      if (!state) throw new Error("ยังไม่ได้รายชื่อสดจากห้อง รอสักครู่แล้วลองใหม่");
      const list = await code.eligible(structuredClone(state.entries), structuredClone(state.history));
      if (my !== seq) return stale();
      setCodeInUse(code);
      onApplied();
      return { ok: true, message: `ใช้${label === PASTED_LABEL ? "โค้ดที่วาง" : `โค้ดของ ${label} `}แล้ว ผู้มีสิทธิ์ ${list.length} คน` };
    } catch (e) {
      if (my !== seq) return stale();
      return { ok: false, message: keep(e?.message || String(e)) };
    }
  }

  return {
    /** @param {string} raw */
    useTeam(raw) {
      const my = ++seq;
      const team = typeof raw === "string" ? raw.trim().toLowerCase() : "";
      if (!isPairName(team)) return Promise.resolve({ ok: false, message: keep(NAME_MESSAGE) });
      return adopt(my, team, async () => fetchPairSource(team, { template: await getTemplate(), fetch: fetchImpl }));
    },
    /** @param {string} text */
    usePasted(text) {
      const my = ++seq;
      return adopt(my, PASTED_LABEL, async () => String(text ?? ""));
    },
    useOriginal() {
      ++seq;
      setCodeInUse(ORIGINAL_CODE);
      onApplied();
      return { ok: true, message: "กลับไปใช้โค้ดเดิมแล้ว" };
    },
  };
}
