// ห้อง: รายชื่อสดของคาบ (หนึ่งห้องต่อการ deploy)
//
// เป็นฟังก์ชันล้วนบนสถานะห้อง + ตัวรับคำขอ HTTP ที่รับ "ที่เก็บ" เข้ามา
// - ตอนเทสต์และ node tools/serve.mjs ใช้ memoryStore()
// - บน Cloudflare ใช้ที่เก็บของ Durable Object (ดู worker/index.js)
//
// สัญญา API (JSON ทั้งหมด)
//   POST /api/join   {name, token}  → 200 {id, name}  | 400/409/413 {error}
//   GET  /api/state                 → 200 {count, entries: {id, name}[], reveal?}  (ใครก็อ่านได้: จอ QR โชว์ชื่อเล่นสด
//                                     ไม่มีโทเคนเครื่องหรือเวลาเข้าร่วม · เจ้าของสั่ง 7 ธ.ค. Q16 แก้)
//   GET  /api/stage  (Authorization: Bearer <กุญแจวิทยากร>)
//                                   → 200 {version, count, entries: Entry[], history: Round[]} | 401 {error}
//   ส่วนคุมรายชื่อและลบอัตโนมัติ (ticket 02) ดูหัวข้อ "คุมรายชื่อและลบอัตโนมัติ" ด้านล่าง
//   แบบรีวิว (POST /api/review, GET/DELETE /api/reviews) อยู่ใน worker/reviews.js เก็บแยกคีย์ ไม่ถูกลบพร้อมห้อง
// ticket ถัดไปเพิ่มเส้นทางใน ROUTES (บันทึกรอบ ลบชื่อ ล้างประวัติ ล้างห้อง) และ alarm ลบอัตโนมัติ

import { checkNickname } from "../src/nickname.js";
import { makeRound, roundWinners } from "../src/round.js";
import { SIM_ROUNDS, winStats } from "../src/stage-logic.js";
import { reviewRoutes } from "./reviews.js";

export const MAX_ENTRIES = 200;
const MAX_BODY_BYTES = 2048;
const MAX_ROUND_BODY_BYTES = 4096;
const MAX_SIMULATION_BODY_BYTES = 48 * 1024;
const STATE_KEY = "room";
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

const MESSAGES = {
  badJson: "ข้อมูลที่ส่งมาอ่านไม่ได้ ลองโหลดหน้าใหม่แล้วกดอีกครั้ง",
  badToken: "ไม่พบรหัสเครื่อง ลองโหลดหน้าใหม่แล้วกดอีกครั้ง",
  tooLarge: "ข้อมูลที่ส่งมายาวเกินไป",
  full: `ห้องเต็มแล้ว (รับผู้ร่วมสนุกได้ ${MAX_ENTRIES} คน)`,
  unauthorized: "ต้องเปิดจอเวทีด้วยลิงก์วิทยากร (กุญแจไม่มีหรือไม่ถูกต้อง)",
  notFound: "ไม่พบเส้นทางนี้",
  methodNotAllowed: "เมธอดนี้ใช้กับเส้นทางนี้ไม่ได้",
};

// ---- สถานะห้อง (ฟังก์ชันล้วน) ----

/**
 * @typedef {Object} StoredEntry  รายการในที่เก็บ (มีโทเคนเครื่อง ห้ามส่งออกนอกห้อง)
 * @property {string} id        หมายเลข เช่น "L001"
 * @property {string} name      ชื่อเล่นหลังทำความสะอาด
 * @property {string} token     โทเคนเครื่อง
 * @property {number} joinedAt  เวลาเข้าร่วม (ms)
 *
 * @typedef {Object} RoomState
 * @property {number} seq          หมายเลขล่าสุดที่แจกไปแล้ว (ไม่ย้อนกลับแม้ชื่อถูกลบ)
 * @property {number} version      รุ่นของสถานะ เพิ่มทุกครั้งที่ข้อมูลเปลี่ยน
 * @property {number|null} firstJoinAt  เวลาเข้าร่วมครั้งแรกของห้อง (ใช้ลบอัตโนมัติ 24 ชั่วโมง)
 * @property {StoredEntry[]} entries  เรียงตามหมายเลข
 * @property {Object[]} history    รอบคนเดียวเหมือน Round ของโจทย์ รอบหลายคนใช้ winners
 * @property {{id: number, eligibleIds: string[]}|{id: number, simulation: string[][]}|null} [reveal] ผลที่กำลังแสดงบนจอเวที
 */

/** @returns {RoomState} */
export function emptyRoom() {
  return { seq: 0, version: 0, firstJoinAt: null, entries: [], history: [] };
}

export function formatId(seq) {
  return `L${String(seq).padStart(3, "0")}`;
}

/** เข้าร่วม: คืน {state, status, body} โดยไม่แก้สถานะเดิม */
export function joinRoom(state, { name, token }, at) {
  const existing = state.entries.find((e) => e.token === token);
  if (existing) return { state, status: 200, body: { id: existing.id, name: existing.name } };

  const checked = checkNickname(name);
  if (!checked.ok) return { state, status: 400, body: { error: checked.error } };
  if (state.entries.length >= MAX_ENTRIES) return { state, status: 409, body: { error: MESSAGES.full } };

  const seq = state.seq + 1;
  const entry = { id: formatId(seq), name: checked.name, token, joinedAt: at };
  const next = {
    ...state,
    seq,
    version: state.version + 1,
    firstJoinAt: state.firstJoinAt ?? at,
    entries: [...state.entries, entry],
  };
  return { state: next, status: 200, body: { id: entry.id, name: entry.name } };
}

/** รายชื่อสดเรียงตามหมายเลข เหลือแค่หมายเลขและชื่อเล่น (ไม่มีโทเคนเครื่องและเวลาเข้าร่วม) */
function idsAndNames(state) {
  return [...state.entries]
    .sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)))
    .map(({ id, name }) => ({ id, name }));
}

function currentReveal(state) {
  if (!state.reveal) return null;
  const entries = new Map(state.entries.map(({ id, name }) => [id, { id, name }]));
  const { id, simulation } = state.reveal;
  if (simulation) {
    const draws = simulation.map((ids) => ids.map((winnerId) => entries.get(winnerId)).filter(Boolean));
    const history = state.history.filter(({ kind }) => kind === "real")
      .map((round) => roundWinners(round).map(({ id }) => id).filter((winnerId) => entries.has(winnerId)));
    const winnerIdsByDraw = [...history, ...draws.map((winners) => winners.map(({ id }) => id))];
    return { id, type: "simulation", draws, limit: SIM_ROUNDS, ...winStats(winnerIdsByDraw) };
  }
  const round = state.history.at(-1);
  if (!round) return null;
  const winners = roundWinners(round).map(({ id }) => entries.get(id)).filter(Boolean);
  if (!winners.length) return null;
  const { eligibleIds } = state.reveal;
  const { kind, prize, roundNo } = round;
  return { id, kind, prize, roundNo, winners, eligibleIds: eligibleIds.filter((id) => entries.has(id)) };
}

/** สถานะสาธารณะ: รายชื่อสดและผลที่กำลังขึ้นเวที */
export function publicView(state) {
  const entries = idsAndNames(state);
  const reveal = currentReveal(state);
  return { count: entries.length, entries, ...(reveal ? { reveal } : {}) };
}

/** สถานะจอเวที: รายการรูปเดียวกับ Entry ของโจทย์ ไม่มีโทเคน */
export function stageView(state) {
  const entries = idsAndNames(state).map((entry) => ({ ...entry, status: "active" }));
  const reveal = currentReveal(state);
  return {
    version: state.version, count: entries.length, entries, history: state.history.map((r) => ({ ...r })),
    ...(reveal ? { revealing: true } : {}),
    ...(reveal?.type === "simulation" ? { showingSimulation: true } : {}),
  };
}

// ---- บันทึกรอบและล้างประวัติ (ticket 03) ----
//
//   POST   /api/rounds  (กุญแจวิทยากร) {kind, prize, winnerId} หรือ {kind, prize, winnerIds}
//                       → 200 {version, round: Round} | 400/401/409/413 {error}
//          เซิร์ฟเวอร์ตรวจหมายเลขทุกคนในรายชื่อสด แล้วเติมเลขรอบและชื่อเอง
//   DELETE /api/rounds  (กุญแจวิทยากร) ล้างเฉพาะประวัติ (คำขอจากเวอร์ชันก่อน)
//                       → 200 {version, history: []} | 401 {error}
//   POST   /api/reveal  (กุญแจวิทยากร) ขึ้นผลรอบล่าสุดในประวัติบนจอเวที
//   DELETE /api/reveal  (กุญแจวิทยากร) คืนจอเวทีสู่หน้า QR และคงประวัติรอบ
//   POST   /api/simulation (กุญแจวิทยากร) ขึ้นผลทดลองสุ่มบนจอโดยไม่เพิ่มประวัติ

export const MAX_PRIZE_CHARS = 60;
export const MAX_ROUNDS = 500;
const ROUND_MESSAGES = {
  badKind: "รูปแบบรอบไม่รองรับ กรุณาโหลดหน้าควบคุมใหม่",
  badPrize: `ชื่อรางวัลต้องยาว 1–${MAX_PRIZE_CHARS} ตัวอักษร`,
  badWinner: "ไม่พบหมายเลขผู้ได้รางวัลในรายชื่อสด (อาจถูกลบไปแล้ว) ลองสุ่มใหม่",
  badWinnerList: "ต้องส่งหมายเลขผู้ได้รางวัลอย่างน้อยหนึ่งคนและไม่ซ้ำกัน",
  badEligibleList: "รายชื่อผู้มีสิทธิ์สำหรับแสดงบนจอเวทีไม่ถูกต้อง",
  tooManyRounds: `บันทึกรอบได้ไม่เกิน ${MAX_ROUNDS} รอบ กด "เริ่มใหม่" เพื่อล้างทั้งห้อง`,
};

/** บันทึกรอบ: คืน {state, status, body} โดยไม่แก้สถานะเดิม */
export function recordRound(state, { kind, prize, winnerId, winnerIds, eligibleIds }) {
  const reject = (status, error) => ({ state, status, body: { error } });
  if (kind !== "real") return reject(400, ROUND_MESSAGES.badKind);
  const cleanPrize = typeof prize === "string" ? prize.trim() : "";
  const prizeLength = [...cleanPrize].length;
  if (prizeLength < 1 || prizeLength > MAX_PRIZE_CHARS) return reject(400, ROUND_MESSAGES.badPrize);
  const ids = winnerIds === undefined ? [winnerId] : winnerIds;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_ENTRIES || new Set(ids).size !== ids.length) {
    return reject(400, ROUND_MESSAGES.badWinnerList);
  }
  const entriesById = new Map(state.entries.map((entry) => [entry.id, entry]));
  const winners = ids.map((id) => entriesById.get(id));
  if (winners.some((winner) => !winner)) return reject(400, ROUND_MESSAGES.badWinner);
  if (eligibleIds !== undefined && (!Array.isArray(eligibleIds) || eligibleIds.length > MAX_ENTRIES || eligibleIds.some((id) => typeof id !== "string"))) {
    return reject(400, ROUND_MESSAGES.badEligibleList);
  }
  if (state.history.length >= MAX_ROUNDS) return reject(409, ROUND_MESSAGES.tooManyRounds);

  const roundNo = state.history.reduce((max, r) => Math.max(max, r.roundNo), 0) + 1;
  const round = makeRound(roundNo, kind, cleanPrize, winners);
  const version = state.version + 1;
  const pool = [...new Set([...(eligibleIds ?? []), ...ids])].filter((id) => entriesById.has(id));
  const next = { ...state, version, history: [...state.history, round], reveal: { id: version, eligibleIds: pool } };
  return { state: next, status: 200, body: { version: next.version, round: { ...round } } };
}

/** ล้างเฉพาะประวัติ รองรับคำขอจากเวอร์ชันก่อน */
export function clearHistory(state) {
  const next = { ...state, version: state.version + 1, history: [], reveal: null };
  return { state: next, status: 200, body: { version: next.version, history: [] } };
}

function showSimulation(state, { expectedVersion, winnerIdsByDraw }) {
  const reject = (status, error) => ({ state, status, body: { error } });
  if (expectedVersion !== state.version) {
    return reject(409, "รายชื่อหรือผลบนจอเปลี่ยนระหว่างทดลอง กรุณากดลองอีกครั้ง");
  }
  const knownIds = new Set(state.entries.map(({ id }) => id));
  if (!Array.isArray(winnerIdsByDraw) || winnerIdsByDraw.length > SIM_ROUNDS ||
      winnerIdsByDraw.some((ids) => !Array.isArray(ids) || !ids.length || ids.length > MAX_ENTRIES ||
        new Set(ids).size !== ids.length || ids.some((id) => !knownIds.has(id)))) {
    return reject(400, "ข้อมูลผลทดลองสุ่มไม่ถูกต้อง");
  }
  const version = state.version + 1;
  const next = { ...state, version, reveal: { id: version, simulation: winnerIdsByDraw } };
  return { state: next, status: 200, body: { version } };
}

/** เส้นทางของการบันทึกรอบ ใช้ exclusive/load/save/isHost ตัวเดียวกับห้อง */
function roundRoutes({ exclusive, load, save, isHost }) {
  const unauthorized = () => json(401, { error: MESSAGES.unauthorized });
  const mutate = (change) =>
    exclusive(async () => {
      const state = await load();
      const result = change(state);
      if (result.state !== state) await save(result.state);
      return json(result.status, result.body);
    });
  return {
    "/api/rounds": {
      POST: async (request) => {
        if (!(await isHost(request))) return unauthorized();
        const body = await readJson(request, MAX_ROUND_BODY_BYTES);
        if (body.error) return body.error;
        return mutate((state) => recordRound(state, body.value));
      },
      DELETE: async (request) => {
        if (!(await isHost(request))) return unauthorized();
        return mutate(clearHistory);
      },
    },
    "/api/reveal": {
      POST: async (request) => {
        if (!(await isHost(request))) return unauthorized();
        return mutate((state) => {
          if (!state.reveal?.simulation && currentReveal(state)) return { state, status: 200, body: { version: state.version } };
          const round = state.history.at(-1);
          if (round) {
            const version = state.version + 1;
            const next = { ...state, version, reveal: { id: version, eligibleIds: roundWinners(round).map(({ id }) => id) } };
            if (currentReveal(next)) return { state: next, status: 200, body: { version } };
          }
          return { state, status: 409, body: { error: "ไม่มีผลรอบล่าสุดที่ยังแสดงบนจอเวทีได้" } };
        });
      },
      DELETE: async (request) => {
        if (!(await isHost(request))) return unauthorized();
        return mutate((state) => {
          const next = state.reveal ? { ...state, version: state.version + 1, reveal: null } : state;
          return { state: next, status: 200, body: { version: next.version } };
        });
      },
    },
    "/api/simulation": {
      POST: async (request) => {
        if (!(await isHost(request))) return unauthorized();
        const body = await readJson(request, MAX_SIMULATION_BODY_BYTES);
        if (body.error) return body.error;
        return mutate((state) => showSimulation(state, body.value));
      },
    },
  };
}

// ---- จบส่วนบันทึกรอบ (ticket 03) ----

// ---- ที่เก็บ ----

/**
 * ที่เก็บในหน่วยความจำ (เทสต์และเซิร์ฟเวอร์ในเครื่อง) ส่วน Durable Object ใช้ ctx.storage ที่มี get/put แบบเดียวกัน
 * นาฬิกาปลุก (setAlarm/getAlarm/deleteAlarm) แค่จำเวลาไว้ ผู้ใช้เรียก room.alarmIfDue() เองตามนาฬิกาที่ส่งเข้าห้อง
 */
export function memoryStore() {
  const map = new Map();
  let alarmAt = null;
  return {
    async setAlarm(time) {
      alarmAt = Number(time);
    },
    async getAlarm() {
      return alarmAt;
    },
    async deleteAlarm() {
      alarmAt = null;
    },
    async get(key) {
      return map.has(key) ? structuredClone(map.get(key)) : undefined;
    },
    async put(key, value) {
      map.set(key, structuredClone(value));
    },
  };
}

// ---- HTTP ----

// ตัวช่วย HTTP ด้านล่าง (json readJson hostChecker serialQueue routeRequest) ใช้ร่วมกับ Worker แบบรีวิว (worker/review-box.js)

export function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

/** อ่าน body ไม่เกิน limit ไบต์ (หยุดอ่านทันทีที่เกิน แม้ไม่มี content-length) คืน null ถ้าเกิน */
async function readLimited(request, limit) {
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  return bytes;
}

export async function readJson(request, limit = MAX_BODY_BYTES) {
  const declared = Number(request.headers.get("content-length"));
  if (declared > limit) return { error: json(413, { error: MESSAGES.tooLarge }) };
  const bytes = await readLimited(request, limit);
  if (bytes === null) return { error: json(413, { error: MESSAGES.tooLarge }) };
  try {
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("not object");
    return { value };
  } catch {
    return { error: json(400, { error: MESSAGES.badJson }) };
  }
}

const encoder = new TextEncoder();

/** เทียบกุญแจแบบเวลาคงที่: hash ทั้งสองฝั่งให้ยาวเท่ากันก่อน แล้ว XOR ทุกไบต์ */
async function sameSecret(given, expected) {
  const [a, b] = await Promise.all(
    [given, expected].map(async (s) => new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(s)))),
  );
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function bearer(request) {
  const m = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "");
  return m ? m[1] : null;
}

export const BAD_TOKEN_MESSAGE = MESSAGES.badToken;

/** ตัวตรวจกุญแจวิทยากร/ผู้จัดจาก Authorization: Bearer ถ้า hostKey ว่าง ไม่มีใครผ่าน */
export function hostChecker(hostKey) {
  return async function isHost(request) {
    const given = bearer(request);
    if (!hostKey || given === null) return false;
    return sameSecret(given, hostKey);
  };
}

/** คิวทำคำขอทีละคำขอ ให้อ่าน-แก้-เขียนสถานะไม่ทับกัน */
export function serialQueue() {
  let queue = Promise.resolve();
  return (fn) => {
    const run = queue.then(fn, fn);
    queue = run.catch(() => {});
    return run;
  };
}

/** ส่งคำขอไปตามตาราง {พาธ: {เมธอด: handler}} ไม่มีพาธ = 404 ไม่มีเมธอด = 405 (JSON ทั้งคู่) */
export function routeRequest(routes, request) {
  const { pathname } = new URL(request.url);
  const route = Object.hasOwn(routes, pathname) ? routes[pathname] : null;
  if (!route) return json(404, { error: MESSAGES.notFound });
  const handler = Object.hasOwn(route, request.method) ? route[request.method] : null;
  if (!handler) {
    const res = json(405, { error: MESSAGES.methodNotAllowed });
    res.headers.set("allow", Object.keys(route).join(", "));
    return res;
  }
  return handler(request);
}

/**
 * สร้างห้อง
 * @param {Object} options
 * @param {{get(key: string): Promise<any>, put(key: string, value: any): Promise<void>}} options.store
 * @param {string} [options.hostKey]  กุญแจวิทยากร ถ้าว่าง จอเวทีเปิดไม่ได้
 * @param {() => number} [options.now]  นาฬิกา (ms)
 */
export function createRoom({ store, hostKey = "", now = Date.now }) {
  // ทำคำขอทีละคำขอ ให้อ่าน-แก้-เขียนสถานะไม่ทับกัน
  const exclusive = serialQueue();

  // ห้องที่ครบ 24 ชั่วโมงแล้วถูกมองว่าว่างทันที แม้นาฬิกาปลุกยังไม่ดัง
  // และสั่งลบในที่เก็บจริงตามคิว (ไม่รอ: load อาจถูกเรียกใน exclusive อยู่แล้ว alarm() ตรวจซ้ำกับสถานะล่าสุดก่อนลบ)
  const load = async () => {
    const raw = (await store.get(STATE_KEY)) ?? emptyRoom();
    const state = expireIfDue(raw, now());
    if (state !== raw) alarm().catch(() => {});
    return state;
  };
  const save = (state) => store.put(STATE_KEY, state);

  const isHost = hostChecker(hostKey);

  const ROUTES = {
    ...moderationRoutes({ exclusive, load, save, isHost, store }),
    "/api/join": {
      POST: async (request) => {
        const body = await readJson(request);
        if (body.error) return body.error;
        const { name, token } = body.value;
        if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) return json(400, { error: MESSAGES.badToken });
        return exclusive(async () => {
          const state = await load();
          const result = joinRoom(state, { name, token }, now());
          if (result.state !== state) await save(result.state);
          await scheduleDeletion(store, state, result.state);
          return json(result.status, result.body);
        });
      },
    },
    "/api/state": {
      GET: async () => json(200, publicView(await load())),
    },
    "/api/stage": {
      GET: async (request) => {
        if (!(await isHost(request))) return json(401, { error: MESSAGES.unauthorized });
        return json(200, stageView(await load()));
      },
    },
  };
  // ticket 03: บันทึกรอบและล้างประวัติ
  Object.assign(ROUTES, roundRoutes({ exclusive, load, save, isHost }));
  // แบบรีวิว: คีย์ของตัวเองในที่เก็บเดียวกัน ใช้คิว exclusive เดียวกับห้อง
  Object.assign(ROUTES, reviewRoutes({
    store, exclusive, isHost, readJson, json, now, tokenPattern: TOKEN_PATTERN, badTokenMessage: MESSAGES.badToken,
  }));

  /** ปลุกลบอัตโนมัติ: Durable Object เรียกผ่าน Room.alarm() ลบเมื่อครบ 24 ชั่วโมง ถ้ายังไม่ถึงก็ตั้งปลุกใหม่ */
  const alarm = () =>
    exclusive(async () => {
      const raw = (await store.get(STATE_KEY)) ?? emptyRoom();
      const next = expireIfDue(raw, now());
      if (next !== raw) await save(next);
      else if (raw.firstJoinAt !== null) await store.setAlarm?.(raw.firstJoinAt + RETENTION_MS);
    });

  return {
    alarm,
    /** แทนนาฬิกาปลุกของ Durable Object สำหรับที่เก็บในหน่วยความจำ: ปลุกถ้าถึงเวลาตามนาฬิกาของห้อง คืน true ถ้าปลุก */
    async alarmIfDue() {
      const at = (await store.getAlarm?.()) ?? null;
      if (at === null || at > now()) return false;
      await store.deleteAlarm();
      await alarm();
      return true;
    },
    /** @param {Request} request */
    async fetch(request) {
      return routeRequest(ROUTES, request);
    },
  };
}

// ==== คุมรายชื่อและลบอัตโนมัติ (ticket 02) ====
//
//   POST /api/remove-entry {id}  (กุญแจวิทยากร) → 200 สถานะจอเวที | 400/401/404 {error}
//   POST /api/clear-room         (กุญแจวิทยากร) → 200 สถานะจอเวที (ว่าง) | 401 {error}
//        ล้างรายชื่อสด ประวัติ และตัวนับหมายเลข (คนถัดไปได้ L001) แต่รุ่นของสถานะเพิ่มต่อ ไม่กลับเป็น 0
//   POST /api/my-entry {token}   → 200 {id, name} | 400/404 {error}  หน้าเข้าร่วมถามว่าเครื่องนี้ยังอยู่ในรายชื่อไหม
//
// ลบอัตโนมัติ: 24 ชั่วโมงหลังการเข้าร่วมครั้งแรกของห้อง ลบรายชื่อสดและประวัติทั้งหมด
// - บน Cloudflare ใช้นาฬิกาปลุกของ Durable Object: เข้าร่วมครั้งแรกเรียก ctx.storage.setAlarm(firstJoinAt + 24 ชม.)
//   แล้ว runtime เรียก Room.alarm() → room.alarm() (worker/index.js)
// - ที่เก็บในหน่วยความจำจำเวลาปลุกไว้ เทสต์และ tools/serve.mjs เรียก room.alarmIfDue() ตามนาฬิกาที่ส่งเข้าห้อง
// - ทุกคำขออ่านผ่าน expireIfDue() ด้วย ห้องที่ครบเวลาจึงว่างทันทีแม้นาฬิกาปลุกพลาด และคำขอนั้นสั่งลบในที่เก็บจริงด้วย

export const RETENTION_MS = 24 * 60 * 60 * 1000;
const ID_PATTERN = /^L\d{3,6}$/;

const MODERATION_MESSAGES = {
  badId: "หมายเลขไม่ถูกต้อง (รูปแบบ L001)",
  entryNotFound: "ไม่พบหมายเลขนี้ในรายชื่อสด อาจถูกลบไปแล้ว",
  notJoined: "เครื่องนี้ยังไม่อยู่ในรายชื่อสด เข้าร่วมใหม่ได้",
};

/** ห้องว่างหลังล้าง: รายชื่อ ประวัติ ตัวนับหมายเลข และเวลาเข้าร่วมครั้งแรกหายหมด แต่รุ่นเพิ่มต่อเพื่อให้จอเวทีวาดใหม่ */
export function clearRoom(state) {
  return { ...emptyRoom(), version: state.version + 1 };
}

/** ครบ 24 ชั่วโมงหลังเข้าร่วมครั้งแรกแล้ว → ห้องว่าง ไม่งั้นคืนสถานะเดิม (ออบเจกต์เดิม) */
export function expireIfDue(state, at) {
  if (state.firstJoinAt === null || at - state.firstJoinAt < RETENTION_MS) return state;
  return clearRoom(state);
}

/** ลบชื่อหนึ่งชื่อ ตัวนับหมายเลขไม่ย้อน หมายเลขนี้จึงไม่ถูกแจกซ้ำ */
export function removeEntry(state, id) {
  if (!state.entries.some((e) => e.id === id)) return { state, status: 404, body: { error: MODERATION_MESSAGES.entryNotFound } };
  const next = { ...state, version: state.version + 1, entries: state.entries.filter((e) => e.id !== id) };
  return { state: next, status: 200 };
}

/** ห้องเพิ่งได้คนแรก → ตั้งปลุกลบที่ 24 ชั่วโมง ห้องถูกล้าง → ยกเลิกปลุก */
async function scheduleDeletion(store, before, after) {
  if (before.firstJoinAt === after.firstJoinAt) return;
  if (after.firstJoinAt === null) await store.deleteAlarm?.();
  else await store.setAlarm?.(after.firstJoinAt + RETENTION_MS);
}

function moderationRoutes({ exclusive, load, save, isHost, store }) {
  const unauthorized = () => json(401, { error: MESSAGES.unauthorized });
  return {
    "/api/remove-entry": {
      POST: async (request) => {
        if (!(await isHost(request))) return unauthorized();
        const body = await readJson(request);
        if (body.error) return body.error;
        const { id } = body.value;
        if (typeof id !== "string" || !ID_PATTERN.test(id)) return json(400, { error: MODERATION_MESSAGES.badId });
        return exclusive(async () => {
          const state = await load();
          const result = removeEntry(state, id);
          if (result.status !== 200) return json(result.status, result.body);
          await save(result.state);
          return json(200, stageView(result.state));
        });
      },
    },
    "/api/clear-room": {
      POST: async (request) => {
        if (!(await isHost(request))) return unauthorized();
        return exclusive(async () => {
          const state = await load();
          const next = clearRoom(state);
          await save(next);
          await store.deleteAlarm?.();
          return json(200, stageView(next));
        });
      },
    },
    "/api/my-entry": {
      POST: async (request) => {
        const body = await readJson(request);
        if (body.error) return body.error;
        const { token } = body.value;
        if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) return json(400, { error: MESSAGES.badToken });
        const mine = (await load()).entries.find((e) => e.token === token);
        if (!mine) return json(404, { error: MODERATION_MESSAGES.notJoined });
        return json(200, { id: mine.id, name: mine.name });
      },
    },
  };
}
