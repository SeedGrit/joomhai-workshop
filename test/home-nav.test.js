// หน้าแรก: ลิงก์ไปหน้าเข้าร่วม/จอเวทีแสดงเฉพาะบน Worker กลางและในเครื่อง ไม่แสดงบน Worker ของคู่
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { showsLiveLinks } from "../src/pair-name.js";

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

test("ลิงก์ join/stage: แสดงบน Worker กลาง localhost และ 127.0.0.1", () => {
  for (const host of ["joomhai-workshop.example.workers.dev", "localhost", "127.0.0.1"]) {
    assert.equal(showsLiveLinks(host), true, host);
  }
});

test("ลิงก์ join/stage: ซ่อนบน Worker ของคู่ team-XX", () => {
  for (const host of ["team-07.x.workers.dev", "team-01.abc.workers.dev", "team-30.abc.workers.dev"]) {
    assert.equal(showsLiveLinks(host), false, host);
  }
});

test("index.html: มีลิงก์ join และ stage ที่ซ่อนไว้ก่อน และ app.js เปิดให้เห็น", () => {
  const html = read("index.html");
  assert.match(html, /<a href="join"[^>]*\bhidden\b[^>]*>เข้าร่วมลุ้นรางวัล<\/a>/);
  assert.match(html, /<a href="stage"[^>]*\bhidden\b[^>]*>จอเวที \(QR\)<\/a>/);
  assert.match(html, /<a href="runner\.html">หน้ารันเคสทดสอบ →<\/a>/);
  assert.match(read("src/app.js"), /showsLiveLinks\(location\.hostname\)/);
  // CSS ไม่ทับ [hidden] ของลิงก์ในแถบหัว
  assert.match(read("src/style.css"), /\.topbar nav a\[hidden\]\s*\{\s*display:\s*none;?\s*\}/);
});
