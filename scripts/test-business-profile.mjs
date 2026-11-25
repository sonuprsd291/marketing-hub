import test from "node:test";
import assert from "node:assert/strict";
import { PROFILE_FIELDS, parseBusinessProfile, missingProfile, profileProgress, profileContext } from "../lib/business-profile.ts";

test("parses submitted fields, trims, drops empties and caps length", () => {
  const form = { profile_offerings: "  Gable-top carton water \r\n 200 ml ", profile_audience: "   ", profile_avoid: "x".repeat(5000) };
  const p = parseBusinessProfile((n) => form[n]);
  assert.equal(p.offerings, "Gable-top carton water \n 200 ml");
  assert.equal("audience" in p, false);
  assert.equal(p.avoid.length, 1200);
});
test("essentials are tracked and reported by label", () => {
  const essentials = PROFILE_FIELDS.filter((f) => f.essential);
  assert.ok(essentials.length >= 5);
  assert.equal(missingProfile(null).length, essentials.length);
  const full = Object.fromEntries(essentials.map((f) => [f.key, "x"]));
  assert.deepEqual(missingProfile(full), []);
  assert.deepEqual(profileProgress({ offerings: "a" }), { done: 1, total: essentials.length });
});
test("AI context labels each filled field and marks hard rules", () => {
  const lines = profileContext({ offerings: "Bridal makeup", avoid: "No price claims\nNo competitor names", markets: "" });
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^What you sell \(write only about these\): Bridal makeup$/);
  assert.match(lines[1], /^Never say or do \(hard rule, never violate\): No price claims; No competitor names$/);
  assert.deepEqual(profileContext(null), []);
});
test("the shared profile fields are industry-neutral", () => {
  const text = JSON.stringify(PROFILE_FIELDS.map((f) => [f.label, f.hint, f.placeholder]));
  assert.doesNotMatch(text, /carton|bottle|water/i);
});
