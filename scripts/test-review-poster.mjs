import test from "node:test";
import assert from "node:assert/strict";
import { POSTER, posterHtml } from "../lib/review-poster.ts";
import { askProblems, targetProgress } from "../lib/review-rules.ts";

test("the poster never asks for good reviews or offers anything, in either language", () => {
  for (const t of Object.values(POSTER)) { const all = [t.head, t.line, ...t.steps].join(" "); assert.deepEqual(askProblems(all), []); assert.doesNotMatch(all, /star|★|happy|best|discount|gift|5/i); }
});
test("names are escaped", () => {
  const h = posterHtml({ business: "<b>A & B</b>", place: null, qr: "<svg/>", lang: "en", otherLangHref: "/x?a=1&b=2" });
  assert.ok(h.includes("&lt;b&gt;A &amp; B&lt;/b&gt;") && !h.includes("<b>A &")); assert.ok(h.includes("<svg/>"));
});
test("the monthly target says how many are left and whether the pace is right", () => {
  const at = (d) => new Date(`2026-12-${d}T10:00:00Z`);
  assert.deepEqual(targetProgress(7, 20, at("27")), { left: 13, daysLeft: 4, onTrack: false, text: "13 to go in 4 days." });
  assert.equal(targetProgress(10, 20, at("15")).onTrack, true); assert.equal(targetProgress(0, 20, at("01")).onTrack, true);
  assert.equal(targetProgress(20, 20, at("15")).text, "Target reached."); assert.equal(targetProgress(19, 20, at("31")).text, "1 to go today.");
});
