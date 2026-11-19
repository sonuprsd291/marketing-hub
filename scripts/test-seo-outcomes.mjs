import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
const src = ts.transpileModule(readFileSync(new URL("../lib/seo-outcome-math.ts", import.meta.url), "utf8"), { compilerOptions: { module: "commonjs", target: "es2020" } }).outputText;
const m = { exports: {} }; new Function("module", "exports", src)(m, m.exports);
const { judgeOutcome, outcomeWindows } = m.exports;
const s = (clicks, impressions, ctr) => ({ clicks, impressions, ctr, position: 8 });
test("ctr fix judged on CTR", () => {
  assert.equal(judgeOutcome("ctr_fix", s(10, 1000, 1), s(14, 1000, 1.4)), "improved");
  assert.equal(judgeOutcome("ctr_fix", s(10, 1000, 1), s(8, 1000, 0.8)), "worse");
  assert.equal(judgeOutcome("ctr_fix", s(10, 1000, 1), s(10, 1000, 1.05)), "no_change");
});
test("refresh judged on clicks; tiny data excluded", () => {
  assert.equal(judgeOutcome("refresh", s(100, 2000, 5), s(130, 2100, 6)), "improved");
  assert.equal(judgeOutcome("refresh", s(2, 40, 5), s(5, 60, 8)), "not_enough_data");
});
test("windows wait 17 days", () => {
  const done = "2026-11-01T00:00:00Z";
  assert.equal(outcomeWindows(done, new Date("2026-11-10T00:00:00Z")), null);
  const w = outcomeWindows(done, new Date("2026-11-20T00:00:00Z"));
  assert.equal(w.before.start, "2026-10-18");
  assert.equal(w.after.end, "2026-11-15");
  assert.equal(outcomeWindows(done, new Date("2026-11-20T00:00:00Z"), 28), null);
  assert.equal(outcomeWindows(done, new Date("2026-12-05T00:00:00Z"), 28).after.end, "2026-11-29");
});
