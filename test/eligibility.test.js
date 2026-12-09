// รันทุกไฟล์ใน cases/*.json กับ src/eligibility.js (หนึ่ง subtest ต่อหนึ่งเคส)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { eligibleEntries } from "../src/eligibility.js";
import { validateCases, runCases, describeResult } from "../src/run-cases.js";

const casesDir = new URL("../cases/", import.meta.url);
const files = readdirSync(casesDir).filter((f) => f.endsWith(".json")).sort();

if (files.length === 0) {
  test("ยังไม่มีไฟล์เคสใน cases/", { skip: "เพิ่มไฟล์ .json ใน cases/" }, () => {});
}

for (const file of files) {
  test(`cases/${file}`, async (t) => {
    const checked = validateCases(readFileSync(new URL(file, casesDir), "utf8"));
    if (!checked.ok) assert.fail(`ไฟล์เคสผิดรูปแบบ:\n${checked.errors.join("\n")}`);

    for (const result of runCases(eligibleEntries, checked.cases)) {
      await t.test(result.name, () => {
        if (!result.pass) assert.fail(`\n${describeResult(result)}`);
      });
    }
  });
}
