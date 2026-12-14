import test from "node:test";
import assert from "node:assert/strict";
import { articleChecks, genericHeadings } from "../lib/editorial-policy.ts";

const good = `Direct answer about white label water.\n\n## How much does white label water cost per bottle?\n- a\n- b\n\n| Option | Cost |\n|---|---|\n| A | 1 |\n\n## Frequently asked questions\n### Is it legal?\nYes. [one](https://a.com/1) [two](https://a.com/2) [three](https://a.com/3) ` + "Lead time is 3 weeks; minimum order 10,000 cartons; fill volume 200 ml; shelf life 12 months; price 4 to 6 rupees; sizes 200, 250 and 1000 ml. " + "word ".repeat(1100);
test("generic headings are detected", () => {
  assert.deepEqual(genericHeadings("## Introduction\n## Conclusion\n### Benefits\n## How much does white label water cost?"), ["Introduction", "Conclusion", "Benefits"]);
});
test("rich article passes every check", () => {
  const checks = articleChecks(good, "white label water", "x".repeat(140));
  assert.deepEqual(checks.filter((c) => !c.pass).map((c) => c.label), []);
});
test("thin generic article fails the right checks", () => {
  const failed = articleChecks("## Introduction\nShort text about water.", "white label water", "short").filter((c) => !c.pass).map((c) => c.label);
  for (const l of ["Specific headings (no generic ones)", "Links to related pages on the site", "Meta description: 120–160 characters"]) assert.ok(failed.includes(l), l);
  // Length, tables, FAQ sections and number counts are not ranking factors and are no longer checked.
  for (const l of ["At least 1,000 words", "Comparison table", "FAQ section for answer engines", "Concrete numbers and ranges (8+)"]) assert.ok(!failed.includes(l), l);
});
test("unfilled fact markers fail the checks", () => {
  const failed = articleChecks(good + " [VERIFY: licence number]", "white label water", "x".repeat(140)).filter((c) => !c.pass).map((c) => c.label);
  assert.deepEqual(failed, ["No facts left to verify"]);
});
test("a complete short answer (no table, no FAQ, ~600 words) is not blocked", () => {
  const short = ("Minimum order is 10,000 cartons with a 3 week lead time after artwork approval of 200 ml packs. " + "word ".repeat(40) + "\n").repeat(10);
  const q = articleQuality(short);
  assert.equal(q.blocking, false);
  assert.deepEqual(q.problems, []);
});

import { articleQuality, articleDraft, articleOutput, ARTICLE_MIN_CHARS } from "../lib/editorial-policy.ts";
test("the generic carton-water style article is flagged as thin and filler-heavy", () => {
  const generic = "Choosing the right partner is crucial. Ensure quality. Leverage white label solutions to elevate your brand. Ensure compliance. It is crucial to ensure capacity.\n\n| Criteria | Importance Level | Notes |\n|---|---|---|\n| Quality | High | Essential |\n| Capacity | Medium | Important |\n| Compliance | High | Legal |\n" + "word ".repeat(300);
  const q = articleQuality(generic);
  assert.equal(q.blocking, true);
  assert.equal(q.ratingOnly, true);
  assert.ok(q.problems.length >= 3);
});
test("a specific article has no quality problems", () => {
  const specific = ("Minimum order is 10,000 cartons with a 3 week lead time after artwork approval of 200 ml packs. " + "word ".repeat(40) + "\n").repeat(40);
  assert.deepEqual(articleQuality(specific).problems, []);
});
test("a short draft parses for the corrective pass and is marked blocking", () => {
  const draft = { title: "Useful guide", seoTitle: "Useful guide title", metaDescription: "A practical guide with useful facts.", slug: "useful-guide", article: "Short draft. ".repeat(60) };
  assert.equal(articleDraft.safeParse(draft).success, true);
  assert.equal(articleOutput.safeParse(draft).success, false);
  const q = articleQuality(draft.article);
  assert.equal(q.short, true);
  assert.equal(q.blocking, true);
  assert.equal(ARTICLE_MIN_CHARS, 1200);
});
