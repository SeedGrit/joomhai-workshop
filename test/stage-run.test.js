// จอสุ่มของจอเวที (ดีไซน์ YWC21): ไฮไลต์เป็นแค่การแสดง ต้องหยุดที่ผู้ได้รางวัลที่ส่งเข้าไปเสมอ
// และกระโดดเฉพาะผู้ที่โค้ดที่ใช้อยู่บอกว่ามีสิทธิ์ (src/stage-run.js)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RUN_HOLD_MS, RUN_LIMIT_MS, RUN_MS, drawCells, gridShape, highlightSteps, nameWidth, runTimes } from "../src/stage-run.js";

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

// ตัวสุ่มที่กำหนดได้ (mulberry32) ให้ผลซ้ำได้ทุกครั้ง
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const people = (n, name = (i) => `คน${i + 1}`) =>
  Array.from({ length: n }, (_, i) => ({ id: `L${String(i + 1).padStart(3, "0")}`, name: name(i) }));

function checkRun(cells, winnerId, seed) {
  const steps = highlightSteps(cells, winnerId, { random: seeded(seed) });
  assert.ok(steps.length >= 1);
  const last = steps.at(-1);
  assert.equal(cells[last.index].id, winnerId, `seed ${seed}: ต้องหยุดที่ ${winnerId}`);
  for (const step of steps) assert.ok(cells[step.index]?.eligible, `seed ${seed}: ไฮไลต์ช่องที่ไม่มีสิทธิ์ (${step.index})`);
  for (let i = 1; i < steps.length; i++) {
    assert.ok(steps[i].at > steps[i - 1].at, "เวลาต้องเดินหน้า");
    if (cells.filter((c) => c.eligible).length > 1) assert.notEqual(steps[i].index, steps[i - 1].index, "ช่องติดกันซ้ำ ดูเหมือนค้าง");
  }
  return steps;
}

for (const size of [1, 2, 3, 40, 200]) {
  test(`ไฮไลต์: ผู้ร่วมสนุก ${size} คน ทุกคนมีสิทธิ์ → หยุดที่ผู้ได้รางวัลที่ส่งเข้าไปเสมอ`, () => {
    const entries = people(size);
    for (let seed = 1; seed <= 60; seed++) {
      const winner = entries[(seed * 7) % size];
      const cells = drawCells(entries, entries, winner);
      assert.equal(cells.length, size);
      const steps = checkRun(cells, winner.id, seed);
      if (size >= 2) {
        assert.ok(steps.length >= 20, "มีหลายคนต้องวิ่งจริง");
        assert.ok(Math.abs(steps.at(-1).at - RUN_MS) <= 1, "หยุดที่ราว 5 วินาที");
      } else assert.deepEqual(steps, [{ index: 0, at: 0 }]);
    }
  });
}

test("ไฮไลต์: ชื่อเล่นซ้ำกันทั้งห้อง ยังหยุดที่หมายเลขของผู้ได้รางวัล ไม่ใช่คนชื่อเดียวกัน", () => {
  const entries = people(40, () => "มะลิ");
  for (let seed = 1; seed <= 40; seed++) {
    const winner = entries[(seed * 13) % 40];
    checkRun(drawCells(entries, entries, winner), winner.id, seed);
  }
  const two = [{ id: "L001", name: "ต้น" }, { id: "L002", name: "ต้น" }];
  const steps = checkRun(drawCells(two, two, two[1]), "L002", 5);
  assert.equal(steps.at(-1).index, 1);
});

test("ไฮไลต์: กระโดดเฉพาะผู้มีสิทธิ์ตามโค้ดที่ใช้ ผู้ได้รางวัลรอบก่อนที่ถูกคัดออกขึ้นในตารางแต่ไม่ถูกไฮไลต์", () => {
  const entries = people(30);
  const out = new Set(["L002", "L010", "L011"]);
  const eligible = entries.filter((e) => !out.has(e.id));
  for (let seed = 1; seed <= 40; seed++) {
    const winner = eligible[(seed * 5) % eligible.length];
    const cells = drawCells(entries, eligible, winner);
    assert.equal(cells.length, 30, "ตารางแสดงผู้ร่วมสนุกทุกคน");
    assert.deepEqual(cells.filter((c) => !c.eligible).map((c) => c.id), [...out]);
    checkRun(cells, winner.id, seed);
  }
});

test("ไฮไลต์: เหลือผู้มีสิทธิ์คนเดียวในห้อง 40 คน → ไฮไลต์คนนั้นทันที", () => {
  const entries = people(40);
  const winner = entries[17];
  const cells = drawCells(entries, [winner], winner);
  assert.deepEqual(highlightSteps(cells, winner.id), [{ index: 17, at: 0 }]);
});

test("ไฮไลต์: ผู้มีสิทธิ์ซ้ำหรือไม่อยู่ในรายชื่อสด (โค้ดที่วางสร้างขึ้นเอง) ผู้ได้รางวัลยังอยู่ในตารางและเป็นช่องสุดท้าย", () => {
  const entries = people(5);
  const ghost = { id: "X999", name: "ผี" };
  const eligible = [entries[0], entries[0], ghost];
  const cells = drawCells(entries, eligible, ghost);
  assert.equal(cells.length, 6, "หมายเลขซ้ำเหลือช่องเดียว ผู้มีสิทธิ์นอกรายชื่อต่อท้าย");
  assert.equal(cells.at(-1).id, "X999");
  for (let seed = 1; seed <= 20; seed++) checkRun(cells, "X999", seed);
  // ผู้ได้รางวัลไม่อยู่ในผู้มีสิทธิ์ที่ส่งมาเลย ก็ยังถูกเพิ่มและหยุดที่คนนี้
  const lone = drawCells(entries, [], entries[3]);
  assert.deepEqual(lone.filter((c) => c.eligible).map((c) => c.id), ["L004"]);
  assert.deepEqual(highlightSteps(lone, "L004"), [{ index: 3, at: 0 }]);
});

test("ไฮไลต์: ตัวสุ่มคืนค่าขอบ (0 และเกือบ 1) ยังหยุดที่ผู้ได้รางวัล", () => {
  for (const random of [() => 0, () => 0.9999999999]) {
    for (const size of [2, 3, 40]) {
      const entries = people(size);
      const cells = drawCells(entries, entries, entries[size - 1]);
      const steps = highlightSteps(cells, entries[size - 1].id, { random });
      assert.equal(steps.at(-1).index, size - 1);
      for (let i = 1; i < steps.length; i++) assert.notEqual(steps[i].index, steps[i - 1].index);
    }
  }
});

test("ไฮไลต์: เริ่มเร็วแล้วชะลอ จบราว 5 วินาที และมีเพดานเวลาที่การแสดงต้องจบแน่", () => {
  const times = runTimes();
  assert.equal(times[0], 0);
  assert.equal(times.at(-1), RUN_MS);
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  assert.ok(gaps[0] <= 120, "ช่วงแรกเร็ว");
  assert.ok(gaps.at(-2) >= 300, "ช่วงท้ายช้า");
  assert.ok(RUN_MS >= 4500 && RUN_MS <= 5500);
  assert.ok(RUN_LIMIT_MS > RUN_MS + RUN_HOLD_MS);
});

test("ตารางสุ่ม: จอใหญ่ 6 คอลัมน์ มือถือ 4 คอลัมน์ คนเยอะเพิ่มคอลัมน์ไม่ให้แถวล้น", () => {
  assert.deepEqual(gridShape(30), { cols: 6, rows: 5 });
  assert.deepEqual(gridShape(40), { cols: 6, rows: 7 });
  assert.deepEqual(gridShape(30, { narrow: true }), { cols: 4, rows: 8 });
  assert.deepEqual(gridShape(1), { cols: 6, rows: 1 });
  const big = gridShape(200);
  assert.ok(big.cols <= 12 && big.rows * big.cols >= 200);
});

test("ความกว้างชื่อ: สระบนล่างและวรรณยุกต์ไม่นับ", () => {
  assert.equal(nameWidth("มะลิ"), 3);
  assert.equal(nameWidth("น้ำ"), 2);
  assert.equal(nameWidth(""), 1);
});

test("จอสุ่มไม่เลือกผู้ได้รางวัลเอง: stage-run.js ไม่สุ่มด้วย crypto/pickWinner ไม่เรียก API และวาดชื่อเป็นข้อความล้วน", () => {
  const js = read("src/stage-run.js");
  assert.doesNotMatch(js, /pickWinner|cryptoRandomInt|fetch\(|api\//);
  assert.doesNotMatch(js, /innerHTML|insertAdjacentHTML|outerHTML/);
  // จอเวทีรับผู้ได้รางวัลที่บันทึกแล้วจากสถานะสาธารณะ
  const reveal = read("src/stage-reveal.js");
  assert.match(reveal, /winner: result\.winners\[0\]/);
  assert.doesNotMatch(reveal, /pickWinner|cryptoRandomInt|innerHTML|insertAdjacentHTML|outerHTML/);
  assert.match(read("src/stage.js"), /stageReveal\.update\(state\.reveal, entries\)/);
  const draw = read("src/stage-draw.js");
  assert.match(draw, /pickWinners\(eligible, count\)[\s\S]*await api\("POST",[\s\S]*winnerIds: winners\.map/);
});
