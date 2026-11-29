import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
const load = (f) => { const src = ts.transpileModule(readFileSync(new URL(`../lib/${f}`, import.meta.url), "utf8"), { compilerOptions: { module: "commonjs", target: "es2020" } }).outputText; const m = { exports: {} }; new Function("module", "exports", src)(m, m.exports); return m.exports; };
import { checkAdCopy } from "../lib/ad-copy-check.ts";
const { judgePaid } = load("seo-outcome-math.ts");
test("ad copy limits and risky claims", () => {
  assert.equal(checkAdCopy({ headlines: ["Short headline"] }, "google").length, 0);
  assert.equal(checkAdCopy({ headlines: ["x".repeat(31)] }, "google")[0].problem.includes("max 30"), true);
  assert.ok(checkAdCopy({ primaryTexts: ["Guaranteed fairer skin in 7 days"] }, "meta").length >= 2);
  assert.equal(checkAdCopy({ headlines: ["x".repeat(35)] }, "meta").length, 0);
});
test("paid verdict uses cost per result with evidence floor", () => {
  const t = (spend, leads) => ({ spend, leads, clicks: 0, impressions: 0, revenue: 0 });
  assert.equal(judgePaid(t(1000, 20), t(900, 25)), "improved");
  assert.equal(judgePaid(t(1000, 20), t(1200, 20)), "worse");
  assert.equal(judgePaid(t(1000, 20), t(1000, 20)), "no_change");
  assert.equal(judgePaid(t(1000, 4), t(1000, 20)), "not_enough_data");
});
