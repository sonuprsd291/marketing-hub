import test from "node:test";
import assert from "node:assert/strict";
import { NO_FACTS, impactOf, isIdea, rankIdeas, restoredData, tidyPlan, topPerClient, staleReason } from "../lib/idea-queue-rules.ts";
import { movedOrGone } from "../lib/crawl-math.ts";
import { siteRates } from "../lib/ctr-benchmark.ts";
import { normPage } from "../lib/idea-dedupe.ts";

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
test("archived 14 days after it was made, or at once when its page is gone", () => {
  const old = idea("Old", { id: "old", createdAt: ago(14), lastOpenedAt: ago(1) }), day29 = idea("Nearly", { id: "d29", createdAt: ago(13.9) }), doing = idea("Doing", { id: "do", status: "approved", createdAt: ago(80), data: { changeId: "x" } });
  assert.deepEqual(tidyPlan([old, day29, doing], NO_FACTS, now).archive, [{ id: "old", why: "old" }]);
  const moved = idea("Moved", { id: "mv", data: { page: "https://a.in/moved" } }), state = (p) => (p.endsWith("/moved") ? "forwards" : null);
  assert.deepEqual(tidyPlan([moved, day29], NO_FACTS, now, new Set(), state).archive, [{ id: "mv", why: "forwards" }]);
  const p = tidyPlan([idea("Twin", { id: "t1", createdAt: ago(40) }), idea("Twin", { id: "t2", createdAt: ago(5) })], NO_FACTS, now);
  assert.deepEqual(p, { merge: [], archive: [{ id: "t1", why: "old" }] }, "an old idea never takes a fresh one with it");
});
test("a restored idea is shown again for 14 days, whatever its page does", () => {
  const back = (days) => idea("Back", { createdAt: ago(200), data: { page: "https://a.in/moved", restoredAt: ago(days).toISOString() } });
  assert.equal(staleReason(back(3), now, () => "gone"), null);
  assert.equal(staleReason(back(15), now), "old");
});
test("an approved idea nobody started is put away after 30 days; one with work on it stays", () => {
  const past = { status: "approved", createdAt: ago(35), lastOpenedAt: ago(35) };
  const list = [idea("Idle", { id: "idle", ...past }), idea("Opened lately", { id: "seen", ...past, lastOpenedAt: ago(1) }), idea("Put back", { id: "back", ...past, data: { restoredAt: ago(5).toISOString() } }), idea("Being built", { id: "work", ...past, data: { changeId: "x" } }), idea("Post", { id: "post", ...past, type: "social_idea", data: { channel: "social" } })];
  assert.deepEqual(tidyPlan(list, NO_FACTS, now).archive, [{ id: "idle", why: "idle" }, { id: "seen", why: "idle" }]);
  const at = ago(1).toISOString(), sent = (id, days) => idea(id, { id, createdAt: ago(days), data: { backToReview: { at, why: "x" }, restoredAt: at } });
  assert.deepEqual(tidyPlan([sent("older", 36), sent("newer", 20)], NO_FACTS, now).archive, [{ id: "older", why: "idle" }], "already old when it was sent back to review");
});
test("a page that only changed its spelling is still the page", () => {
  const c = (finalUrl, status = 200, hops = [{ url: "x", status: 301 }]) => ({ status, finalUrl, hops, error: "" });
  assert.equal(movedOrGone("http://a.in/x", c("https://www.a.in/x/")), null);
  assert.equal(movedOrGone("https://a.in/x", c("https://a.in/y")), "forwards");
  assert.equal(movedOrGone("https://a.in/x", c("https://a.in/x", 404, [])), "gone");
  assert.equal(movedOrGone("https://a.in/x", c("https://a.in/x", 503, [])), null, "a server error is not proof");
  assert.equal(movedOrGone("https://a.in/x", null), null, "never read");
});
test("a restored duplicate is left alone", () => {
  const data = restoredData({ page: "x", mergedInto: "a", mergedTitle: "A", putAwayAt: "t", putAwayWhy: "old" }, "merged", now);
  assert.deepEqual(data, { page: "x", restoredAt: now.toISOString(), keepSeparate: true });
  assert.deepEqual(restoredData({ putAwayAt: "t" }, "archived", now), { restoredAt: now.toISOString() });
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
test("a title is not blamed for what all pages of the site get", () => {
  const p = { clicks: 24, impressions: 1200, ctr: 2, position: 3, prevClicks: 24 }, one = idea("x", { type: "channel_opportunity", keywords: [], data: { channel: "seo", tool: "ctr", page: "https://a.example/one" } }), key = normPage("https://a.example/one");
  const rates = siteRates(Array.from({ length: 6 }, (_, i) => ({ page: `https://a.example/p${i}`, clicks: 20, impressions: 1000, position: 3 })));
  const alone = impactOf(one, { ...NO_FACTS, pages: new Map([[key, p]]) }), site = impactOf(one, { ...NO_FACTS, pages: new Map([[key, p]]), rates }); assert.ok(alone.score > 100); assert.ok(site.score < 25, String(site.score));
});
test("top 5 for each client", () => {
  const many = ["a", "b"].flatMap((c) => Array.from({ length: c === "a" ? 7 : 2 }, (_, i) => idea(`${c}${i}`, { clientId: c })));
  assert.deepEqual(topPerClient(many).map((i) => i.clientId).join(""), "aaaaabb");
});
