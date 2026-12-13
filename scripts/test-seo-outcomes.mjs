import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
const src = ts.transpileModule(readFileSync(new URL("../lib/seo-outcome-math.ts", import.meta.url), "utf8"), { compilerOptions: { module: "commonjs", target: "es2020" } }).outputText;
const m = { exports: {} }; new Function("module", "exports", src)(m, m.exports);
const { judgeOutcome, judgeDetail, outcomeWindows } = m.exports;
const s = (clicks, impressions, ctr, position = 8) => ({ clicks, impressions, ctr, position });
test("ctr fix judged on CTR when the ranking held", () => {
  assert.equal(judgeOutcome("ctr_fix", s(30, 3000, 1), s(60, 3000, 2)), "improved");
  assert.equal(judgeOutcome("ctr_fix", s(60, 3000, 2), s(30, 3000, 1)), "worse");
  assert.equal(judgeOutcome("ctr_fix", s(30, 3000, 1), s(33, 3000, 1.1)), "no_change");
  assert.equal(judgeDetail("ctr_fix", s(30, 3000, 1), s(60, 3000, 2)).basis, "ctr");
});
test("small CTR moves on small pages are not called wins", () => {
  assert.equal(judgeOutcome("ctr_fix", s(10, 1000, 1), s(14, 1000, 1.4)), "no_change"); // the old rule said improved
  assert.equal(judgeOutcome("ctr_fix", s(5, 200, 2.5), s(9, 200, 4.5)), "not_enough_data");
});
test("ranking moved: judged on clicks, with a note", () => {
  const j = judgeDetail("ctr_fix", s(30, 3000, 1, 9), s(60, 3000, 2, 6));
  assert.equal(j.basis, "clicks"); assert.match(j.note, /ranking moved/);
});
test("refresh judged on clicks; tiny data excluded", () => {
  assert.equal(judgeOutcome("refresh", s(100, 2000, 5), s(140, 2100, 6.7)), "improved");
  assert.equal(judgeOutcome("refresh", s(2, 40, 5), s(5, 60, 8)), "not_enough_data");
});
test("a site-wide rise is not credited to the change", () => {
  const site = { before: { clicks: 1000, impressions: 50000 }, after: { clicks: 1400, impressions: 60000 } };
  const j = judgeDetail("refresh", s(100, 2000, 5), s(140, 2100, 6.7), site);
  assert.equal(j.verdict, "no_change"); assert.equal(j.expected, 140);
  // and a page that held steady while the site fell did well
  assert.equal(judgeOutcome("refresh", s(100, 2000, 5), s(100, 2000, 5), { before: { clicks: 1000, impressions: 50000 }, after: { clicks: 600, impressions: 40000 } }), "improved");
});
test("windows skip the first week and wait for Search Console", () => {
  const done = "2026-11-01T00:00:00Z";
  assert.equal(outcomeWindows(done, new Date("2026-12-08T00:00:00Z")), null);
  const w = outcomeWindows(done, new Date("2026-12-09T00:00:00Z"));
  assert.deepEqual(w, { before: { start: "2026-10-04", end: "2026-10-31" }, after: { start: "2026-11-09", end: "2026-12-06" } });
  assert.equal(outcomeWindows(done, new Date("2026-11-24T00:00:00Z"), 14), null);
  assert.deepEqual(outcomeWindows(done, new Date("2026-11-25T00:00:00Z"), 14).after, { start: "2026-11-09", end: "2026-11-22" });
  assert.deepEqual(outcomeWindows(done, new Date("2026-11-18T00:00:00Z"), 14, 0).after, { start: "2026-11-02", end: "2026-11-15" }); // paid: no gap
});
