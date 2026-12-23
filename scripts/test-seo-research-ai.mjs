import test from "node:test";
import assert from "node:assert/strict";
import { cleanResearch, researchPrompt, RESEARCH_SYSTEM } from "../lib/seo-research-ai-rules.ts";

const groups = [{ keywords: ["desk lamp", "lamp desk"], searches: 900 }, { keywords: ["floor lamp in pune"], searches: 50 }, { keywords: ["lamp oil"], searches: 10 }];
const clean = (items) => cleanResearch({ items }, groups, ["s1", "s2"], "K", "T");

test("the AI gets the client's services, rules and past decisions, corrections marked", () => {
  const p = researchPrompt("Brand: X", [{ name: "Lamps", segments: ["offices"], alternatives: ["candles"], areas: ["Pune"] }], ["oil"], [{ keyword: "lamp shade", verdict: "exclude", reason: "not_sold", corrected: true }], groups);
  assert.match(p, /1\. Lamps \(for: offices\) \(areas: Pune\) \(compared with, not sold: candles\)/); assert.match(p, /Always excluded for this client: oil/);
  assert.match(p, /- lamp shade → exclude \(.+\) \[corrected\]/); assert.match(p, /1\. desk lamp \| lamp desk\n2\. floor lamp in pune/);
  assert.ok(!p.includes("900"), "search numbers aren't sent, so none can come back");
  assert.match(RESEARCH_SYSTEM, /Never state or guess how often/);
});

test("a full answer is read as given", () => {
  const a = clean([{ n: 2, verdict: "keep", sure: true, main: "floor lamp in pune", intent: "transactional", service: 2, area: "Pune", why: " wants  a lamp " }]).get(1);
  assert.deepEqual(a, { fit: "yes", verdict: "keep", reason: null, sure: true, why: "wants a lamp", intent: "transactional", service: "s2", area: "pune", main: "floor lamp in pune", key: "K", at: "T" });
});

test("anything unclear becomes Not sure, and made-up values are dropped", () => {
  const m = clean([{ n: 1, verdict: "exclude", sure: true, reason: "no_volume", main: "made up", intent: "nonsense", service: 9, area: "delhi", searches: 5000 }, { n: 1, verdict: "keep", sure: true }, { n: 2, verdict: "keep", sure: "yes" }, { n: 3, verdict: "hold", sure: true }, { n: 7, verdict: "keep" }]);
  const a = m.get(0); assert.equal(a.sure, false, "no allowed reason, so not sure"); assert.deepEqual([a.main, a.intent, a.service, a.area, "searches" in a], ["desk lamp", null, null, null, false]);
  assert.equal(m.get(1).sure, false); assert.equal(m.get(2).sure, false, "hold is never sure"); assert.equal(m.size, 3);
  for (const bad of [null, "x", {}, { items: "x" }, [null]]) assert.equal(cleanResearch(bad, groups, [], "K", "T").size, 0);
});
