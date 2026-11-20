import test from "node:test";
import assert from "node:assert/strict";
import { articleChecks, genericHeadings } from "../lib/editorial-policy.ts";

const good = `Direct answer about white label water.\n\n## How much does white label water cost per bottle?\n- a\n- b\n\n| Option | Cost |\n|---|---|\n| A | 1 |\n\n## Frequently asked questions\n### Is it legal?\nYes. [one](https://a.com/1) [two](https://a.com/2) [three](https://a.com/3) ` + "word ".repeat(1100);
test("generic headings are detected", () => {
  assert.deepEqual(genericHeadings("## Introduction\n## Conclusion\n### Benefits\n## How much does white label water cost?"), ["Introduction", "Conclusion", "Benefits"]);
});
test("rich article passes every check", () => {
  const checks = articleChecks(good, "white label water", "x".repeat(140));
  assert.deepEqual(checks.filter((c) => !c.pass).map((c) => c.label), []);
});
test("thin generic article fails the right checks", () => {
  const failed = articleChecks("## Introduction\nShort text about water.", "white label water", "short").filter((c) => !c.pass).map((c) => c.label);
  for (const l of ["At least 1,000 words", "Specific headings (no generic ones)", "Comparison table", "FAQ section for answer engines", "3+ internal links"]) assert.ok(failed.includes(l), l);
});
