// ตรวจไฟล์เคส รันเคส และเทียบผล — ใช้ร่วมกันทั้ง node --test และหน้า runner (ไม่มี DOM)

const STATUSES = ["active", "withdrawn"];
const KINDS = ["rehearsal", "real"];
const MAX_ERRORS = 30;

export const TIMEOUT_MESSAGE = "ใช้เวลานานเกินไป (อาจวนไม่จบ)";
export const NOT_FOUND_MESSAGE = "ไม่พบฟังก์ชันชื่อ eligibleEntries";

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isNonEmptyString = (v) => typeof v === "string" && v.trim() !== "";
const show = (v) => (v === undefined ? "ไม่มีค่า" : JSON.stringify(v));

/**
 * ตรวจรูปแบบไฟล์เคส รับได้ทั้งข้อความ JSON และค่าที่ parse แล้ว
 * @returns {{ ok: true, cases: any[] } | { ok: false, errors: string[] }}
 */
export function validateCases(input) {
  let data = input;
  if (typeof input === "string") {
    if (input.trim() === "") return { ok: false, errors: ["ยังไม่ได้ใส่เคสทดสอบ"] };
    try {
      data = JSON.parse(input);
    } catch (e) {
      return {
        ok: false,
        errors: [`JSON อ่านไม่ได้: ${e.message} (ลองตรวจเครื่องหมาย , " [ ] { } ให้ครบ)`],
      };
    }
  }
  if (!Array.isArray(data)) {
    return { ok: false, errors: ["ไฟล์เคสต้องเป็นอาร์เรย์ [ {...}, {...} ] ของเคส"] };
  }
  if (data.length === 0) return { ok: false, errors: ["ยังไม่มีเคสในอาร์เรย์"] };

  const errors = [];
  data.forEach((c, i) => {
    const label =
      `เคสที่ ${i + 1}` + (isObject(c) && isNonEmptyString(c.name) ? ` ("${c.name}")` : "");
    const err = (field, msg) => errors.push(`${label} · ${field}: ${msg}`);

    if (!isObject(c)) {
      errors.push(`${label}: ต้องเป็นออบเจกต์ { "name": ..., "entries": ..., "history": ..., "expectEligibleIds": ... }`);
      return;
    }
    if (!isNonEmptyString(c.name)) err("name", `ต้องเป็นข้อความชื่อเคส (ตอนนี้เป็น ${show(c.name)})`);

    const ids = new Set();
    if (!Array.isArray(c.entries)) {
      err("entries", `ต้องเป็นอาร์เรย์ของผู้ลงทะเบียน (ตอนนี้เป็น ${show(c.entries)})`);
    } else {
      c.entries.forEach((e, j) => {
        const f = `entries ตัวที่ ${j + 1}`;
        if (!isObject(e)) return err(f, "ต้องเป็นออบเจกต์ { id, name, status }");
        if (!isNonEmptyString(e.id)) err(`${f} · id`, `ต้องเป็นข้อความ เช่น "P001" (ตอนนี้เป็น ${show(e.id)})`);
        else if (ids.has(e.id)) err(`${f} · id`, `"${e.id}" ซ้ำกับรายการก่อนหน้า รหัสผู้ร่วมสนุกต้องไม่ซ้ำกันในเคสเดียวกัน ชื่อเล่นซ้ำได้`);
        else ids.add(e.id);
        if (typeof e.name !== "string") err(`${f} · name`, `ต้องเป็นข้อความ (ตอนนี้เป็น ${show(e.name)})`);
        if (!STATUSES.includes(e.status)) {
          err(`${f} · status`, `ต้องเป็น "active" หรือ "withdrawn" (ตอนนี้เป็น ${show(e.status)})`);
        }
      });
    }

    if (!Array.isArray(c.history)) {
      err("history", `ต้องเป็นอาร์เรย์ของรอบที่ผ่านมา ถ้ายังไม่มีให้ใส่ [] (ตอนนี้เป็น ${show(c.history)})`);
    } else {
      c.history.forEach((r, j) => {
        const f = `history ตัวที่ ${j + 1}`;
        if (!isObject(r)) return err(f, "ต้องเป็นออบเจกต์ { roundNo, prize, winnerId, winnerName }");
        if ("kind" in r && !KINDS.includes(r.kind)) {
          err(`${f} · kind`, "เว้นช่องประเภทของรอบออกได้");
        }
        if (!isNonEmptyString(r.winnerId)) {
          err(`${f} · winnerId`, `ต้องใส่รหัสผู้ได้รางวัลเป็นข้อความ เช่น "P001" (ตอนนี้เป็น ${show(r.winnerId)}) ถ้ายังไม่มีประวัติให้ใช้ "history": []`);
        }
        if ("roundNo" in r && typeof r.roundNo !== "number") err(`${f} · roundNo`, `ต้องเป็นตัวเลข (ตอนนี้เป็น ${show(r.roundNo)})`);
        if ("prize" in r && typeof r.prize !== "string") err(`${f} · prize`, `ต้องเป็นข้อความ (ตอนนี้เป็น ${show(r.prize)})`);
        if ("winnerName" in r && typeof r.winnerName !== "string") err(`${f} · winnerName`, `ต้องเป็นข้อความ (ตอนนี้เป็น ${show(r.winnerName)})`);
      });
    }

    if (!Array.isArray(c.expectEligibleIds)) {
      err("expectEligibleIds", `ต้องเป็นอาร์เรย์ของ id เช่น ["P001"] ถ้าไม่มีใครมีสิทธิ์ให้ใส่ [] (ตอนนี้เป็น ${show(c.expectEligibleIds)})`);
    } else {
      const seen = new Set();
      c.expectEligibleIds.forEach((id, j) => {
        const f = `expectEligibleIds ตัวที่ ${j + 1}`;
        if (typeof id !== "string") return err(f, `ต้องเป็นข้อความ id (ตอนนี้เป็น ${show(id)})`);
        if (seen.has(id)) err(f, `"${id}" ซ้ำ`);
        seen.add(id);
        if (Array.isArray(c.entries) && !ids.has(id)) err(f, `ไม่มี "${id}" ใน entries ของเคสนี้`);
      });
    }
  });

  if (errors.length > MAX_ERRORS) {
    const rest = errors.length - MAX_ERRORS;
    errors.length = MAX_ERRORS;
    errors.push(`…และอีก ${rest} ข้อ`);
  }
  if (errors.length) return { ok: false, errors };
  // เติมค่าเดิมให้โค้ดที่อ่าน kind ยังรันได้กับเคสที่เขียนตามโจทย์ใหม่
  const cases = data.map((c) => ({
    ...c,
    history: c.history.map((round) => ("kind" in round ? round : { ...round, kind: "real" })),
  }));
  return { ok: true, cases };
}

/**
 * แปลงค่าที่ฟังก์ชันคืนมาเป็นผลกลาง ๆ ที่ส่งข้าม worker ได้
 * ต้องไม่อ้างถึงอะไรนอกฟังก์ชัน เพราะหน้า runner คัดลอกซอร์สนี้ไปใส่ใน worker
 * @returns {{ kind: "array", ids: string[] } | { kind: "fail", message: string }}
 */
export function normalizeReturn(value) {
  if (value && typeof value.then === "function") {
    return { kind: "fail", message: "ฟังก์ชันต้องคืนอาร์เรย์ทันที ไม่ใช่ Promise (ห้ามใช้ async)" };
  }
  if (!Array.isArray(value)) {
    const type = value === null ? "null" : typeof value;
    return { kind: "fail", message: "ฟังก์ชันต้องคืนค่าเป็นอาร์เรย์ของ entry (ได้ " + type + ")" };
  }
  const ids = [];
  for (let i = 0; i < value.length; i++) {
    const item = value[i];
    if (!item || typeof item !== "object" || typeof item.id !== "string") {
      return {
        kind: "fail",
        message: "ผลลัพธ์ตัวที่ " + (i + 1) + " ไม่ใช่ entry (ต้องเป็นออบเจกต์ที่มี id แบบเดียวกับใน entries)",
      };
    }
    ids.push(item.id);
  }
  return { kind: "array", ids };
}

/**
 * ตรวจผลกลางที่มาจาก worker (เชื่อไม่ได้) ให้เป็นรูปแบบที่ถูกต้อง
 * @returns {{ kind: "array", ids: string[] } | { kind: "fail" | "error", message: string } | { kind: "timeout" }}
 */
export function sanitizeOutcome(o) {
  const text = (v) => String(v ?? "").slice(0, 500);
  if (!isObject(o)) return { kind: "fail", message: "ไม่ได้ผลลัพธ์จากโค้ด" };
  if (o.kind === "array" && Array.isArray(o.ids) && o.ids.every((id) => typeof id === "string")) {
    return { kind: "array", ids: o.ids.map((id) => id.slice(0, 100)) };
  }
  if (o.kind === "fail" || o.kind === "error") return { kind: o.kind, message: text(o.message) };
  if (o.kind === "timeout") return { kind: "timeout" };
  return { kind: "fail", message: "ไม่ได้ผลลัพธ์จากโค้ด" };
}

/**
 * เทียบผลของเคสเดียว (เทียบแบบเซต ไม่สนลำดับ)
 * @returns {{ name: string, expectedIds: string[], pass: boolean, actualIds: string[] | null,
 *             missing: string[], extra: string[], error: string | null }}
 */
export function evaluateOutcome(testCase, outcome) {
  const expectedIds = [...testCase.expectEligibleIds];
  const base = { name: testCase.name, expectedIds, pass: false, actualIds: null, missing: [], extra: [], error: null };
  const o = sanitizeOutcome(outcome);
  if (o.kind === "timeout") return { ...base, error: TIMEOUT_MESSAGE };
  if (o.kind === "error") return { ...base, error: `เกิดข้อผิดพลาดตอนรัน: ${o.message}` };
  if (o.kind === "fail") return { ...base, error: o.message };

  const actual = new Set(o.ids);
  const expected = new Set(expectedIds);
  const dupes = [...new Set(o.ids.filter((id, i) => o.ids.indexOf(id) !== i))];
  const missing = expectedIds.filter((id) => !actual.has(id));
  const extra = [...actual].filter((id) => !expected.has(id));
  return {
    ...base,
    actualIds: o.ids,
    missing,
    extra,
    pass: dupes.length === 0 && missing.length === 0 && extra.length === 0,
    error: dupes.length ? `มี id ซ้ำในผลลัพธ์: ${dupes.join(", ")}` : null,
  };
}

/** เรียกฟังก์ชันกับเคสเดียว ส่งสำเนาข้อมูลเพื่อไม่ให้เคสหนึ่งแก้ข้อมูลของอีกเคส */
export function callCase(fn, testCase) {
  try {
    return normalizeReturn(fn(structuredClone(testCase.entries), structuredClone(testCase.history)));
  } catch (e) {
    return { kind: "error", message: e && e.name ? `${e.name}: ${e.message}` : String(e) };
  }
}

/** รันทุกเคสกับฟังก์ชันในเครื่องนี้ (ใช้ใน node --test) */
export function runCases(fn, cases) {
  return cases.map((c) => evaluateOutcome(c, callCase(fn, c)));
}

/** ข้อความอธิบายผลที่ไม่ผ่าน */
export function describeResult(r) {
  const list = (ids) => (ids.length ? ids.join(", ") : "(ไม่มีใคร)");
  const lines = [`คาดหวัง: ${list(r.expectedIds)}`];
  if (r.actualIds) lines.push(`ได้จริง: ${list(r.actualIds)}`);
  if (r.missing.length) lines.push(`ขาด: ${r.missing.join(", ")}`);
  if (r.extra.length) lines.push(`เกิน: ${r.extra.join(", ")}`);
  if (r.error) lines.push(`ข้อผิดพลาด: ${r.error}`);
  return lines.join("\n");
}

/**
 * เตรียมโค้ดที่วางมา: ตัด ``` ของ markdown, ตัด export, ตรวจว่ามี eligibleEntries
 * @returns {{ ok: true, code: string } | { ok: false, error: string }}
 */
export function prepareCode(raw) {
  let code = String(raw ?? "");
  if (code.trim() === "") return { ok: false, error: "ยังไม่ได้วางโค้ด" };

  if (code.includes("```")) {
    const blocks = [...code.matchAll(/```[^\n]*\n([\s\S]*?)(?:```|$)/g)].map((m) => m[1]);
    code = blocks.find((b) => /\beligibleEntries\b/.test(b)) ?? blocks[0] ?? code.replace(/```[^\n]*/g, "");
  }

  if (!/(\bfunction\s*\*?\s*eligibleEntries\s*\(|\b(?:const|let|var)\s+eligibleEntries\s*=)/.test(code)) {
    return { ok: false, error: `${NOT_FOUND_MESSAGE} (ต้องมี function eligibleEntries(entries, history) { ... })` };
  }
  if (/^\s*import(?:\s+[\w*{$"']|\s*[{*"'])/m.test(code)) {
    return { ok: false, error: "โค้ดต้องอยู่ในไฟล์เดียว ห้ามมี import" };
  }

  code = code
    .replace(/^(\s*)export\s+default\s+(?=(?:async\s+)?function\b)/gm, "$1")
    .replace(/^(\s*)export\s+(?=(?:async\s+)?function\b|const\b|let\b|var\b|class\b)/gm, "$1")
    .replace(/^\s*export\s*\{[^}]*\}\s*;?[ \t]*$/gm, "")
    .replace(/^\s*export\s+default\s+[\w$]+\s*;?[ \t]*$/gm, "");
  return { ok: true, code };
}

/**
 * สร้างซอร์สของ worker ที่รันโค้ดนักเรียน (ใช้ใน iframe sandbox)
 * worker รับเคสทาง postMessage แล้วส่งผลกลับทีละเคส
 */
export function buildWorkerSource(code) {
  return [
    normalizeReturn.toString(),
    "var __fn, __loadError = null;",
    "try {",
    "  __fn = (function () { var module = { exports: {} }, exports = module.exports; return (function () {",
    code,
    "\n;return typeof eligibleEntries === 'function' ? eligibleEntries : (module.exports && typeof module.exports.eligibleEntries === 'function' ? module.exports.eligibleEntries : undefined);",
    "  })(); })();",
    "} catch (e) { __loadError = e && e.name ? e.name + ': ' + e.message : String(e); }",
    "self.onmessage = function (ev) {",
    "  var cases = ev.data;",
    "  if (__loadError !== null) { self.postMessage({ type: 'loadError', message: __loadError }); return; }",
    "  if (typeof __fn !== 'function') { self.postMessage({ type: 'notFound' }); return; }",
    "  for (var i = 0; i < cases.length; i++) {",
    "    var outcome;",
    "    try { outcome = normalizeReturn(__fn(structuredClone(cases[i].entries), structuredClone(cases[i].history))); }",
    "    catch (e) { outcome = { kind: 'error', message: e && e.name ? e.name + ': ' + e.message : String(e) }; }",
    "    self.postMessage({ type: 'case', index: i, outcome: outcome });",
    "  }",
    "  self.postMessage({ type: 'end' });",
    "};",
  ].join("\n");
}

/**
 * แปลงผลรวมของ 1 งานจาก sandbox เป็นผลกลางรายเคส
 * job = { status: "ok" | "timeout" | "loadError" | "notFound" | "workerError", message, outcomes }
 */
export function outcomesFromJob(job, caseCount) {
  const status = isObject(job) ? job.status : "timeout";
  const message = isObject(job) ? String(job.message ?? "").slice(0, 500) : "";
  const raw = isObject(job) && Array.isArray(job.outcomes) ? job.outcomes : [];
  const all = (o) => Array.from({ length: caseCount }, () => o);

  if (status === "loadError") return all({ kind: "fail", message: `โค้ดมีข้อผิดพลาด: ${message}` });
  if (status === "notFound") return all({ kind: "fail", message: NOT_FOUND_MESSAGE });
  if (status === "workerError") {
    return all({ kind: "fail", message: `เบราว์เซอร์นี้เปิดตัวรันแยกไม่ได้ ลองใช้ Chrome หรือ Firefox (${message})` });
  }
  return Array.from({ length: caseCount }, (_, i) => {
    if (raw[i] != null) return sanitizeOutcome(raw[i]);
    return status === "ok" ? { kind: "fail", message: "ไม่ได้ผลลัพธ์จากโค้ด" } : { kind: "timeout" };
  });
}
