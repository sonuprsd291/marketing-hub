import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
const src = ts.transpileModule(readFileSync(new URL("../lib/evidence-floor.ts", import.meta.url), "utf8"), { compilerOptions: { module: "commonjs", target: "es2020" } }).outputText;
const m = { exports: {} }; new Function("module", "exports", src)(m, m.exports);
const { belowEvidenceFloor: f } = m.exports;
test("tiny changes dropped", () => {
  assert.equal(f("Lenovo page clicks fell from 7 to 2 clicks"), true);
  assert.equal(f("Clicks dropped 7 → 2 clicks, 40 impressions"), true);
});
test("real evidence kept", () => {
  assert.equal(f("Page has 1,200 impressions and 14 clicks"), false);
  assert.equal(f("Add FAQ schema to the repair page"), false);
  assert.equal(f("Clicks fell from 120 to 80 clicks"), false);
});
