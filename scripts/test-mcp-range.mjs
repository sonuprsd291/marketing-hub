import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { yearBefore, dataGap, changePct } from "../lib/mcp-range-math.ts";

test("the same day last year, with 29 February handled", () => {
  assert.equal(yearBefore("2026-12-01"), "2025-12-01");
  assert.equal(yearBefore("2024-02-29"), "2023-02-28");
  assert.equal(yearBefore("2025-02-28"), "2024-02-28");
});
test("days before the first saved figure are missing, not zero", () => {
  const prev = { start: "2025-12-01", end: "2025-12-26" };
  assert.equal(dataGap("2025-12-01", prev), null);
  assert.match(dataGap("2025-12-10", prev), /starts on 2025-12-10, so .* is incomplete/);
  assert.match(dataGap("2026-03-01", prev), /starts on 2026-03-01, after/);
  assert.match(dataGap(null, prev), /no saved data/);
});
test("change needs a figure to compare with", () => {
  assert.equal(changePct(150, 100), 50); assert.equal(changePct(5, 0), null); assert.equal(changePct(null, 4), null);
});
test("the button and the connector plan a month with the same code", () => {
  for (const f of ["app/(app)/tasks/actions.ts", "lib/mcp-tasks.ts"]) assert.match(fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8"), /await planClientMonth\(\{/, f);
});
