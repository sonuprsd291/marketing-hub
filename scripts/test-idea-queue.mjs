import test from "node:test";
import assert from "node:assert/strict";
import { NO_FACTS, impactOf, isIdea, rankIdeas, restoredData, tidyPlan, topPerClient } from "../lib/idea-queue-rules.ts";

const now = new Date("2026-12-24T07:00:00Z"), ago = (d) => new Date(now.getTime() - d * 86400000);
let k = 0;
const idea = (title, o = {}) => { const id = o.id ?? `i${++k}`; return { id, clientId: "c", type: "channel_opportunity", title, keywords: [], status: "new", createdAt: ago(3), lastOpenedAt: ago(3), ...o, data: { channel: "seo", kind: "opportunity", ...o.data } }; };
const facts = { pages: new Map([["shop.example/clay-pots", { clicks: 5, impressions: 4000, ctr: 0.1, position: 4, prevClicks: 5 }], ["shop.example/stands", { clicks: 40, impressions: 900, ctr: 4.4, position: 9, prevClicks: 50 }], ["shop.example/tiny", { clicks: 0, impressions: 4, ctr: 0, position: 30, prevClicks: 0 }]]),
  searches: new Map([["clay pot care", { monthly: 900, impressions: 0 }], ["pot care", { monthly: 900, impressions: 0 }], ["stand sizes", { monthly: null, impressions: 60 }]]) };
const page = (p, tool) => ({ data: { page: `https://shop.example/${p}`, tool } });

test("shop: the same job on one page is one idea; another job on that page stays", () => {
  const a = idea("New title & meta for /clay-pots", { id: "a", type: "ctr_fix", data: { kind: undefined, page: "https://www.shop.example/clay-pots/" } }), b = idea("Improve CTR on clay pots", { id: "b", createdAt: ago(1), ...page("clay-pots", "ctr") }), c = idea("Add links to clay pots", { id: "c1", ...page("clay-pots", "links") });
  assert.deepEqual(tidyPlan([a, b, c], facts, now), { merge: [{ id: "a", into: "b" }], archive: [] });
});
test("local service: articles for the same search in other words join; a different search doesn't", () => {
  const art = (id, title, kw) => idea(title, { id, keywords: [kw], data: { tool: "article" } });
  const p = tidyPlan([art("a", "How to service a pump", "pump service at home"), art("b", "Pump servicing guide", "service of pumps at home"), art("c", "Pump noise", "pump noise at night")], NO_FACTS, now);
  assert.equal(p.merge.length, 1); assert.ok(!p.merge.some((m) => m.id === "c" || m.into === "c"));
});
test("B2B ads: findings join only on the same topic, and never across channels", () => {
  const paid = (id, title, severity, extra = {}) => idea(title, { id, data: { channel: "paid", finding: { severity }, ...extra } });
  const p = tidyPlan([paid("a", "Tired ad: “Bulk”", "medium"), paid("b", "Tired ad: “Bulk”", "high"), paid("c", "Tired ad: “Samples”", "medium"), idea("Tired ad: “Bulk”", { id: "s" })], NO_FACTS, now);
  assert.deepEqual(p.merge, [{ id: "a", into: "b" }]);
});
test("work already approved keeps its place, and an idea that breaks the client's rules never hides a clean one", () => {
  const big = idea("Improve CTR", { id: "big", ...page("clay-pots", "ctr") }), going = idea("Title work", { id: "going", status: "approved", ...page("clay-pots", "ctr") });
  assert.deepEqual(tidyPlan([big, going], facts, now).merge, [{ id: "big", into: "going" }]);
  const same = idea("Improve CTR", { id: "same", createdAt: ago(9), ...page("clay-pots", "ctr") });
  assert.deepEqual(tidyPlan([big, same], facts, now, new Set(["big"])).merge, [{ id: "big", into: "same" }]);
});
test("archived only after 30 days unopened; opening one, or its duplicate, keeps it", () => {
  const old = idea("Old", { id: "old", lastOpenedAt: ago(30) }), day29 = idea("Nearly", { id: "d29", lastOpenedAt: ago(29.9) }), madeLongAgo = idea("Opened", { id: "op", createdAt: ago(90), lastOpenedAt: ago(2) }), doing = idea("Doing", { id: "do", status: "approved", lastOpenedAt: ago(80) });
  assert.deepEqual(tidyPlan([old, day29, madeLongAgo, doing], NO_FACTS, now).archive, ["old"]);
  const p = tidyPlan([idea("Twin", { id: "t1", createdAt: ago(40), lastOpenedAt: ago(2) }), idea("Twin", { id: "t2", createdAt: ago(35), lastOpenedAt: ago(35) })], NO_FACTS, now);
  assert.equal(p.merge.length, 1); assert.deepEqual(p.archive, []);
});
test("a restored duplicate is left alone", () => {
  const data = restoredData({ page: "x", mergedInto: "a", mergedTitle: "A", putAwayAt: "t" }, "merged");
  assert.deepEqual(data, { page: "x", keepSeparate: true });
  assert.deepEqual(restoredData({ putAwayAt: "t" }, "archived"), {});
  assert.deepEqual(tidyPlan([idea("Twin"), idea("Twin", { data: { keepSeparate: true } })], NO_FACTS, now).merge, []);
});
test("finished drafts waiting for approval are never merged or archived", () => {
  const drafts = [{ type: "ad_copy", data: {} }, { type: "refresh", data: { kind: "refresh", article: "x" } }, { type: "ctr_rewrite", data: { kind: "ctr_rewrite", automation: true } }, { type: "gmb_draft", data: { kind: "gmb" } }, { type: "channel_opportunity", data: { automation: true } }, { type: "social_idea", data: { postId: "p" } }];
  for (const d of drafts) assert.equal(isIdea(d), false, d.type);
  assert.deepEqual(tidyPlan(drafts.map((d) => ({ ...idea("Same"), ...d, lastOpenedAt: ago(99) })), NO_FACTS, now), { merge: [], archive: [] });
});
test("ranked by the client's own numbers; no numbers is said, not guessed, and comes last", () => {
  const list = [idea("No data", { createdAt: ago(0) }), idea("Tiny page", page("tiny", "ctr")), idea("Stands", page("stands", "refresh")), idea("Pots title", page("clay-pots", "ctr")), idea("Care", { keywords: ["clay pot care", "pot care"], data: { tool: "article" } })];
  const r = rankIdeas(list, facts);
  assert.deepEqual(r.map((i) => i.title).slice(0, 3), ["Pots title", "Care", "Stands"]);
  assert.deepEqual(r.slice(3).map((i) => i.impact.level), ["unknown", "unknown"]);
  assert.match(r.find((i) => i.title === "Care").impact.why, /About 900 searches/, "close variants are not added up");
  assert.equal(impactOf(idea("x", { type: "social_idea", data: { channel: "social", score: 80 } }), NO_FACTS).level, "high");
});
test("top 5 for each client", () => {
  const many = ["a", "b"].flatMap((c) => Array.from({ length: c === "a" ? 7 : 2 }, (_, i) => idea(`${c}${i}`, { clientId: c })));
  assert.deepEqual(topPerClient(many).map((i) => i.clientId).join(""), "aaaaabb");
});
