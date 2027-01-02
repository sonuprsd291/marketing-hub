import test from "node:test";
import assert from "node:assert/strict";
import { checkAdCopy } from "../lib/ad-copy-check.ts";
import { judgePaid } from "../lib/seo-outcome-math.ts";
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
