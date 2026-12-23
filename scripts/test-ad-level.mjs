import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import ts from "typescript";
const require = createRequire(import.meta.url);
const { judgeRows, byCreative, creativeInfo, withVideoImpressions, rankingOf, smallRows } = require("../lib/ad-level-math.ts");
const { METRICS, metric, metricsFor, toneOf, groupsFor, sortByMetric, parseStandards, readStandards, columnsFor } = require("../lib/ad-metrics.ts");
const zero = { reach: 500, outbound: 0, lpv: 0, videoPlays: 0, videoImpressions: 0, thruplays: 0, p50: 0, p100: 0, watchSeconds: 0, formLeads: 0, siteLeads: 0, carts: 0, cartValue: 0, checkouts: 0, checkoutValue: 0, purchases: 0, revenue: 0 };
const row = (id, spend, leads, extra = {}) => ({ id, name: id, status: "ACTIVE", campaignId: "c1", campaign: "C1", adsetId: "s1", adset: "S1", ...zero, spend, impressions: 1000, clicks: 10, leads, creativeKey: id, thumbnail: null, format: null, ...extra });

test("each ad is judged against its own campaign", () => {
  const v = judgeRows([row("good", 500, 20), row("costly", 1500, 10), row("none", 900, 0), row("new", 50, 0), row("few", 60, 1), row("other", 5000, 10, { campaignId: "c2" }), row("other2", 5000, 10, { campaignId: "c2" })], false);
  assert.deepEqual(Object.fromEntries(v), { good: "best", costly: "costly", none: "no_results", new: "early", few: "early", other: "average", other2: "average" });
});
test("no verdict without a fair comparison", () => {
  assert.equal(judgeRows([row("only", 5000, 50)], false).get("only"), null);
  assert.equal(judgeRows([row("a", 900, 0), row("b", 900, 2)], false).get("a"), null);
});
test("shops are judged on purchases, not leads", () => {
  const v = judgeRows([row("a", 500, 0, { purchases: 10 }), row("b", 500, 40)], true);
  assert.equal(v.get("a"), "best"); assert.equal(v.get("b"), "no_results");
});
test("same media across ads is one creative", () => {
  const list = byCreative([row("a", 100, 2, { creativeKey: "v" }), row("b", 300, 3, { creativeKey: "v", thumbnail: "https://x/y.jpg" }), row("c", 50, 1)]);
  assert.equal(list.length, 2);
  assert.deepEqual([list[0].name, list[0].ads, list[0].spend, list[0].leads, list[0].thumbnail], ["b", 2, 400, 5, "https://x/y.jpg"]);
});
test("sorting puts rows without a value last and leaves the input alone", () => {
  const rows = [row("none", 900, 0), row("dear", 400, 2), row("cheap", 100, 2)];
  assert.deepEqual(sortByMetric(rows, "cpl").map((r) => r.id), ["cheap", "dear", "none"]);
  assert.equal(rows[0].id, "none");
});
const val = (k, r) => Math.round(metric(k).value(r) * 100) / 100;
test("the sales funnel uses each step's own base", () => {
  const r = row("shop", 34385.87, 0, { impressions: 203525, reach: 93876, clicks: 4178, outbound: 4160, lpv: 3894, carts: 569, checkouts: 431, purchases: 104, revenue: 39434.98 });
  assert.deepEqual(Object.fromEntries(["frequency", "cpm", "cpc", "ctr", "lpvRate", "cartRate", "checkoutRate", "buyRate", "cartBuyRate", "saleLpRate", "roas", "aov"].map((k) => [k, val(k, r)])),
    { frequency: 2.17, cpm: 168.95, cpc: 8.23, ctr: 2.05, lpvRate: 93.61, cartRate: 14.61, checkoutRate: 75.75, buyRate: 24.13, cartBuyRate: 18.28, saleLpRate: 2.67, roas: 1.15, aov: 379.18 });
  assert.equal(toneOf(metric("ctr"), r), "good"); assert.equal(toneOf(metric("buyRate"), r), "weak");
});
test("ads that stay inside Meta get form conversion, not landing page rates", () => {
  const r = row("form", 21654, 310, { impressions: 171944, clicks: 1421, outbound: 31, lpv: 102, formLeads: 310 });
  for (const k of ["lpvRate", "costLpv", "outboundCtr", "leadLpRate", "saleLpRate"]) assert.equal(metric(k).value(r), null, k);
  assert.equal(val("formRate", r), 21.82);
});
test("hook rate counts video ads only, hold rate is ThruPlays over 3-second plays", () => {
  const ads = [row("v", 1, 0, { videoPlays: 300, thruplays: 90 }), row("img", 1, 0, { videoPlays: 1, impressions: 9000 })];
  const [camp] = withVideoImpressions([row("c1", 2, 0, { videoPlays: 301, thruplays: 90, impressions: 10000 })], ads, (c, a) => a.campaignId === c.id);
  assert.equal(camp.videoImpressions, 1000); assert.equal(val("hook", camp), 30.1); assert.equal(val("hold", camp), 29.9);
  assert.equal(metric("costThruplay").value(camp), null);
  const [img] = withVideoImpressions([ads[1]], ads, (x, a) => a.id === x.id);
  assert.equal(metric("hold").value(img), null); assert.equal(metric("hook").value(img), null);
});
const rated = (k, r, cur) => toneOf(metricsFor(cur).find((m) => m.key === k), r);
test("costs use the standard for the client's market, not the client's own numbers", () => {
  const at = (spend, cur) => rated("cpl", row("x", spend, 10), cur);
  assert.deepEqual([at(1500, "INR"), at(3000, "INR"), at(5000, "INR")], ["good", null, "weak"]);
  assert.deepEqual([at(200, "USD"), at(270, "USD"), at(400, "USD")], ["good", null, "weak"]);
  assert.equal(at(150, "gbp"), "good");
  assert.equal(at(1500, "JPY"), null, "no standard rather than a wrong one");
});
test("rates and ROAS use one standard everywhere", () => {
  const r = row("x", 1000, 0, { purchases: 10, revenue: 2600, clicks: 16 });
  for (const cur of ["INR", "USD", "JPY"]) assert.deepEqual([rated("roas", r, cur), rated("ctr", r, cur)], ["good", "good"]);
});
test("every standard has good on the right side of weak, and every rate has one", () => {
  for (const cur of ["INR", "USD", "AED"]) for (const m of metricsFor(cur)) {
    if (m.good !== undefined) assert.ok(m.lower ? m.good < m.weak : m.good > m.weak, m.key);
    if (["crmMatch", "crmReturn"].includes(m.key)) continue; // No published figure: it depends on the client.
    if (["pct", "x", "dec", "sec"].includes(m.fmt) || m.money) assert.notEqual(m.good, undefined, m.key);
  }
  assert.deepEqual(METRICS.filter((m) => m.fmt === "money" && !m.money).map((m) => m.key), ["spend", "costQualified", "costWon", "wonValue", "cartValue", "checkoutValue", "revenue", "aov"]);
});
test("too little data is not judged", () => {
  assert.equal(rated("ctr", row("x", 10, 0, { impressions: 200, clicks: 0 }), "INR"), null);
  assert.equal(rated("cpl", row("x", 10, 1), "INR"), null);
});
test("only the groups a client needs are shown", () => {
  assert.deepEqual(groupsFor([row("a", 1, 2)], false), ["delivery", "landing", "leads"]);
  assert.deepEqual(groupsFor([row("a", 1, 0, { videoImpressions: 5 })], true), ["delivery", "video", "landing", "sales"]);
});
test("Meta rankings are simplified", () => {
  assert.deepEqual(["ABOVE_AVERAGE", "AVERAGE", "BELOW_AVERAGE_35", "UNKNOWN", undefined].map(rankingOf), ["above", "average", "below", null, null]);
});
test("creative details: shared key, format, https pictures only", () => {
  assert.deepEqual(creativeInfo("1", { id: "9", video_id: "v1", thumbnail_url: "https://x/t.jpg" }), { creativeKey: "v1", thumbnail: "https://x/t.jpg", format: "Video" });
  assert.equal(creativeInfo("1", { id: "9", image_hash: "h", image_url: "javascript:alert(1)" }).thumbnail, null);
  assert.deepEqual(creativeInfo("1", { id: "9", image_hash: "h", object_story_spec: { link_data: { child_attachments: [{}, {}] } } }), { creativeKey: "9", thumbnail: null, format: "Carousel" });
  assert.equal(creativeInfo("1").creativeKey, "ad:1");
});

const metaWith = (reply) => {
  const calls = [], m = { exports: {} };
  const src = ts.transpileModule(readFileSync(new URL("../lib/integrations/meta.ts", import.meta.url), "utf8"), { compilerOptions: { module: "commonjs", target: "es2022" } }).outputText;
  const mocks = { "../settings": { getIntegration: async () => ({ accessToken: "x" }) }, "./http": { jsonFetch: async (_s, url, init) => { const u = new URL(url); calls.push(u); return reply(u, init); } } };
  new Function("module", "exports", "require", src)(m, m.exports, (id) => mocks[id]);
  return { api: m.exports, calls };
};
test("Meta is asked for the exact dates and level", async () => {
  const { api, calls } = metaWith(() => ({ data: [{ ad_id: "7", ad_name: "Ad", adset_id: "5", adset_name: "Set", campaign_id: "3", campaign_name: "Camp", reach: "80", outbound_clicks: [{ action_type: "outbound_click", value: "3" }], video_thruplay_watched_actions: [{ action_type: "video_view", value: "12" }], video_avg_time_watched_actions: [{ action_type: "video_view", value: "4" }], quality_ranking: "AVERAGE", spend: "10", impressions: "100", inline_link_clicks: "4", actions: [{ action_type: "video_view", value: "30" }, { action_type: "lead", value: "2" }, { action_type: "onsite_conversion.lead_grouped", value: "2" }, { action_type: "omni_add_to_cart", value: "6" }], action_values: [{ action_type: "omni_add_to_cart", value: "600" }] }] }));
  const [r] = await api.metaLevelInsights("1", "ad", "2026-01-01", "2026-01-07");
  assert.equal(calls[0].searchParams.get("level"), "ad");
  assert.deepEqual(JSON.parse(calls[0].searchParams.get("time_range")), { since: "2026-01-01", until: "2026-01-07" });
  assert.deepEqual([r.id, r.adset, r.campaignId, r.reach, r.videoPlays, r.leads, r.clicks], ["7", "Set", "3", 80, 30, 2, 4]);
  assert.deepEqual([r.outbound, r.thruplays, r.watchSeconds, r.formLeads, r.carts, r.cartValue, r.checkouts, r.rankings.quality], [3, 12, 120, 2, 6, 600, 0, "AVERAGE"]);
  const [set] = await api.metaLevelInsights("1", "adset", "2026-01-01", "2026-01-07");
  assert.equal(set.id, "5"); assert.ok(!calls[1].searchParams.get("fields").includes("ad_name"));
});
test("ads still load when Meta refuses the rankings", async () => {
  const { api, calls } = metaWith((u) => { if (u.searchParams.get("fields").includes("quality_ranking")) throw new Error("no"); return { data: [{ ad_id: "1" }] }; });
  assert.equal((await api.metaLevelInsights("1", "ad", "2026-01-01", "2026-01-07")).length, 1); assert.equal(calls.length, 2);
});
/** Answers a batch the way Graph v26 does: one { code, body } per object, and a refusal for the removed `ids` lookup. */
const batchReply = (answer) => (u, init) => {
  if (u.searchParams.has("ids")) throw new Error("[meta] 400: The ids query parameter is deprecated in v26.0+.");
  return JSON.parse(init.body.get("batch")).map((b) => {
    assert.equal(b.method, "GET");
    const r = new URL(b.relative_url, "https://x/"), out = answer(r.pathname.slice(1), r.searchParams.get("fields"));
    return out && { code: out.error ? 400 : 200, body: JSON.stringify(out) };
  });
};
const many = (n) => Array.from({ length: n }, (_, i) => String(i + 1));
test("objects are read in batches of 50, without the ids lookup Graph v26 removed", async () => {
  const { api, calls } = metaWith(batchReply((id) => ({ id })));
  const out = await api.metaObjects(many(120), "effective_status");
  assert.equal(calls.length, 3); assert.equal(Object.keys(out.found).length, 120); assert.equal(out.found["7"].id, "7"); assert.equal(out.problem, null);
  assert.deepEqual(await api.metaObjects([], "x"), { found: {}, problem: null }); assert.equal(calls.length, 3);
});
test("one refused or unanswered ad does not cost the others their picture", async () => {
  const { api } = metaWith(batchReply((id) => (id === "7" ? { error: { message: "No permission EAAabc123" } } : id === "9" ? null : { id })));
  const out = await api.metaObjects(many(40), "a{b,c}", "b");
  assert.equal(Object.keys(out.found).length, 38); assert.equal(out.found["7"], undefined); assert.equal(out.problem, "No permission [hidden]");
});
test("only failed objects are asked again, with simpler fields", async () => {
  const asked = [], { api, calls } = metaWith(batchReply((id, f) => { asked.push(`${id}:${f}`); return id === "2" && f === "full" ? { error: { message: "no" } } : { id, f }; }));
  const { found } = await api.metaObjects(["1", "2"], "full", "simple", "least");
  assert.deepEqual([found["1"].f, found["2"].f], ["full", "simple"]); assert.deepEqual(asked, ["1:full", "2:full", "2:simple"]); assert.equal(calls.length, 2);
});
test("if batching is refused, objects are read one by one, and a full refusal stops early", async () => {
  const one = metaWith((u, init) => { if (init) throw new Error("[meta] 400: No batch"); return { id: u.pathname.split("/").pop() }; });
  const out = await one.api.metaObjects(many(12), "a");
  assert.equal(Object.keys(out.found).length, 12); assert.equal(out.found["12"].id, "12"); assert.equal(out.problem, "No batch");
  const none = metaWith(() => { throw new Error("no"); });
  assert.deepEqual((await none.api.metaObjects(many(50), "a", "b")).found, {}); assert.equal(none.calls.length, 3);
});
test("the team's standards replace the published ones: client first, then agency", () => {
  const cpm = (a, c) => { const m = metricsFor("INR", a, c).find((x) => x.key === "cpm"); return [m.good, m.weak, m.custom]; };
  const agency = { cpm: { good: 90, weak: 180 } }, own = { cpm: { good: 60, weak: 120 } };
  assert.deepEqual(cpm({}, {}), [150, 250, undefined]);
  assert.deepEqual(cpm(agency, {}), [90, 180, "agency"]); assert.deepEqual(cpm(agency, own), [60, 120, "client"]);
});
test("the standards form keeps only changed values and explains mistakes", () => {
  const read = (o) => readStandards((k) => o[k] ?? "", metricsFor("INR"));
  assert.deepEqual(read({ good_cpm: "150", weak_cpm: "250", good_ctr: "2", weak_ctr: "1" }), { standards: { ctr: { good: 2, weak: 1 } }, problem: null });
  assert.match(read({ good_cpm: "300", weak_cpm: "200" }).problem, /CPM: the good value must be lower/);
  assert.match(read({ good_ctr: "2" }).problem, /two numbers/); assert.match(read({ good_ctr: "-2", weak_ctr: "-3" }).problem, /above 0/);
});
test("saved standards are cleaned when read", () => {
  assert.deepEqual(parseStandards('{"cpm":{"good":90,"weak":180},"ctr":{"good":1,"weak":2},"spend":{"good":2,"weak":1},"x":{"good":1,"weak":2},"cpc":"1"}'), { cpm: { good: 90, weak: 180 } });
  for (const bad of [null, "", "nope", "null", "[]"]) assert.deepEqual(parseStandards(bad), {});
});

test("every metric is still reachable in a tab, and the summary stays short", () => {
  const groups = ["delivery", "video", "landing", "leads", "quality", "sales"], keys = new Set(groups.flatMap((g) => columnsFor(g, true, groups)).flatMap((c) => [c.key, ...(c.under ?? [])]));
  assert.deepEqual(METRICS.map((m) => m.key).filter((k) => !keys.has(k)), []);
  for (const k of keys) assert.ok(metric(k), k);
  for (const shop of [true, false]) assert.ok(columnsFor("summary", shop, groups).length <= 9);
  assert.ok(columnsFor("summary", true, groups).some((c) => c.key === "roas")); assert.ok(!columnsFor("summary", false, ["delivery"]).some((c) => c.key === "hook"));
});
test("tiny rows fold away only when they don't matter", () => {
  const rows = [row("a", 9000, 9), row("b", 100, 0), row("c", 50, 0)], early = new Map([["b", "early"], ["c", "early"]]);
  assert.deepEqual(smallRows(rows, early).map((r) => r.id), ["b", "c"]);
  assert.deepEqual(smallRows(rows.slice(1), early), [], "all rows are small");
  assert.deepEqual(smallRows([row("a", 500, 9), ...rows.slice(1)], early), [], "too much of the spend");
});
