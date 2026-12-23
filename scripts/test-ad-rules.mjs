import test from "node:test";
import assert from "node:assert/strict";
import { addDays, buildHistory, comparesFor, daysNeeded, matchOn, reachKey, readRule, sayCondition, sayIn, sayRule, saySimulation, simulate, starterRules, suggestRules, ruleIdeas } from "../lib/ad-rules-math.ts";
import { METRICS, metricsFor } from "../lib/ad-metrics.ts";

const END = "2026-12-20", g = { metrics: metricsFor("INR"), costKey: "cpl" }, shop = { ...g, costKey: "cpa" }, say = sayIn("INR");
const zero = { impressions: 0, reach: null, clicks: 0, outbound: 0, lpv: 0, videoPlays: 0, videoImpressions: 0, thruplays: 0, p50: 0, p100: 0, watchSeconds: 0, leads: 0, formLeads: 0, siteLeads: 0, carts: 0, cartValue: 0, checkouts: 0, checkoutValue: 0, purchases: 0, revenue: 0 };
/** `n` days ending at `end`, the same numbers each day. */
const days = (id, n, v, end = END) => Array.from({ length: n }, (_, i) => ({ ...zero, id, name: `Ad ${id}`, adsetId: `s${id}`, adset: `Set ${id}`, campaignId: "c1", campaign: "Soap", date: addDays(end, -i), ...v }));
const hist = (rows, extra, start = addDays(END, -89)) => buildHistory(rows, start, END, extra);
const cond = (field, op, v, by = "value", d = 7) => ({ field, op, v, with: by, days: d });
const spec = (groups, action = { type: "pause" }, more = {}) => { const r = readRule({ level: "ad", groups, action, cooldown: 3, ...more }, g.metrics); assert.equal(r.problem, null); return r.spec; };
const catches = (s, h, id = "1", goals = g, day = h.days.length - 1) => !!matchOn(s, h, h.items[s.level].find((x) => x.id === id), day, goals);

test("every Meta metric can be used in a rule, with only the compares that make sense", () => {
  for (const m of METRICS) assert.ok(readRule({ groups: [[cond(m.key, "gte", 1)]], action: { type: "alert" } }, g.metrics).spec, m.key);
  assert.deepEqual(comparesFor("cpl", g.metrics), ["value", "good", "weak", "cost_goal", "change"]);
  assert.deepEqual(comparesFor("leads", g.metrics), ["value", "change"]);
  assert.deepEqual(comparesFor("age", g.metrics), ["value"]);
});
test("impossible rules are refused in plain words", () => {
  const bad = (r) => readRule({ level: "ad", action: { type: "pause" }, groups: [[cond("spend", "gte", 1)]], ...r }, g.metrics).problem;
  assert.match(bad({ groups: [] }), /at least one/); assert.match(bad({ groups: [[cond("nope", "gte", 1)]] }), /Choose a number/);
  assert.match(bad({ groups: [[cond("spend", "gte", NaN)]] }), /enter a number/); assert.match(bad({ groups: [[{ ...cond("spend", "gte", 1), v: null }]] }), /enter a number/);
  assert.match(bad({ groups: [[cond("spend", "gte", 1, "value", 90)]] }), /1 to 60/); assert.match(bad({ groups: [[cond("leads", "gte", 100, "good")]] }), /compared/);
  assert.match(bad({ action: { type: "budget_up", pct: 20 } }), /no budget of their own/); assert.match(bad({ level: "adset", action: { type: "budget_down", pct: 100 } }), /budget by/);
  assert.match(bad({ cooldown: 0 }), /1 to 60/); assert.ok(readRule(null).problem);
  assert.equal(readRule({ groups: [[cond("spend", "constructor", 1)]], action: { type: "toString" } }).spec.action.type, "alert");
});
test("spend against the cost goal, with no results", () => {
  const s = spec([[cond("spend", "gte", 200, "cost_goal"), cond("leads", "eq", 0)]]); // goal ₹150 → ₹300
  assert.ok(catches(s, hist(days("1", 7, { spend: 50 })))); assert.ok(!catches(s, hist(days("1", 7, { spend: 40 }))));
  assert.ok(!catches(s, hist([...days("1", 6, { spend: 60 }), ...days("1", 1, { spend: 60, leads: 1 }, addDays(END, -6))])));
  assert.ok(catches(s, hist([...days("1", 7, { spend: 60 }), ...days("1", 1, { spend: 60, leads: 1 }, addDays(END, -7))])), "a lead outside the period doesn't count");
});
test("a missing goal or value never matches", () => {
  const none = { metrics: metricsFor("JPY"), costKey: "cpl" }, h = hist(days("1", 7, { spend: 5000 }));
  assert.ok(!catches(spec([[cond("spend", "gte", 200, "cost_goal")]]), h, "1", none));
  assert.ok(!catches(spec([[cond("cpl", "lte", 9999)]], undefined, { enough: false }), h), "no leads means no cost per lead, not a cheap one");
});
test("and / or groups, and waiting for enough data", () => {
  const h = hist(days("1", 7, { spend: 100, leads: 0.5, impressions: 500, clicks: 1 }));
  assert.ok(catches(spec([[cond("spend", "gte", 9999)], [cond("spend", "gte", 700)]]), h)); assert.ok(!catches(spec([[cond("spend", "gte", 9999), cond("spend", "gte", 700)]]), h));
  const cpl = [[cond("cpl", "gte", 200)]];
  assert.ok(!catches(spec(cpl), h), "3.5 leads is too few"); assert.ok(catches(spec(cpl, undefined, { enough: false }), h));
});
test("change compares with the same number of days before", () => {
  const h = hist([...days("1", 7, { spend: 10, impressions: 1000, clicks: 10 }), ...days("1", 7, { spend: 10, impressions: 1000, clicks: 20 }, addDays(END, -7))]);
  assert.ok(catches(spec([[cond("ctr", "lte", 25, "change")]]), h)); assert.ok(!catches(spec([[cond("ctr", "lte", 60, "change")]]), h)); assert.ok(!catches(spec([[cond("ctr", "gte", 25, "change")]]), h));
  assert.equal(daysNeeded(spec([[cond("ctr", "lte", 25, "change")]])), 14);
});
test("frequency uses Meta's reach for the exact period, never added-up days", () => {
  const rows = days("1", 7, { spend: 10, impressions: 1000, reach: 900 }), s = spec([[cond("frequency", "gte", 3)]]);
  assert.ok(!catches(s, hist(rows))); assert.ok(catches(s, hist(rows, { reach: { [reachKey("ad", 7, "1", END)]: 2000 } })));
});
test("ad sets and campaigns add up their ads", () => {
  const h = hist([...days("1", 7, { spend: 10 }), ...days("2", 7, { spend: 20 })]), s = spec([[cond("spend", "eq", 210)]], { type: "alert" }, { level: "campaign" });
  assert.ok(catches(s, h, "c1")); assert.equal(h.items.adset.length, 2);
});
test("filters, stopped ads and turning back on", () => {
  const h = hist(days("1", 7, { spend: 10 })), any = [[cond("spend", "gte", 1)]];
  assert.ok(catches(spec(any, undefined, { campaign: "soap" }), h)); assert.ok(!catches(spec(any, undefined, { campaign: "lead" }), h)); assert.ok(!catches(spec(any, undefined, { exclude: "ad 1" }), h));
  const off = hist(days("1", 5, { spend: 10 }, addDays(END, -3)));
  assert.ok(!catches(spec(any), off)); assert.ok(catches(spec(any, { type: "turn_on" }), off)); assert.ok(!catches(spec(any, { type: "turn_on" }), h));
});
test("month pace needs a budget", () => {
  const spend = Object.fromEntries(days("1", 40, {}).map((d) => [d.date, 100])), s = spec([[cond("pace", "gte", 110)]]), rows = days("1", 7, { spend: 100 });
  assert.ok(catches(s, hist(rows, { spend, monthlyBudget: 2500 }))); assert.ok(!catches(s, hist(rows, { spend, monthlyBudget: 3100 }))); assert.ok(!catches(s, hist(rows)));
});
test("a simulation counts only what happened after the rule acted", () => {
  const h = hist(days("1", 20, { spend: 100 })), sim = simulate(spec([[cond("spend", "gte", 300), cond("leads", "eq", 0)]]), h, 30, g);
  assert.equal(sim.events.length, 1, "a paused ad is caught once"); assert.equal(sim.events[0].date, addDays(END, -17)); assert.deepEqual(sim.after, { spend: 1700, results: 0, revenue: 0, other: 0, crm: 0, qualified: 0 });
  assert.equal(sim.all.spend, 2000); assert.equal(sim.now, 1);
  assert.match(saySimulation(spec([[cond("spend", "gte", 300)]]), sim, g, say), /paused 1 ad\. After that, it spent ₹1,700 and brought 0 leads\./);
  const alert = simulate(spec([[cond("spend", "gte", 300)]], { type: "alert" }, { cooldown: 5 }), h, 30, g);
  assert.equal(alert.events.length, 4); assert.equal(alert.after.spend, 1700, "repeat catches aren't added twice");
});
test("suggestions come from the client's results, and only when those back them", () => {
  const wasted = hist([...days("1", 60, { spend: 100 }), ...days("2", 60, { spend: 100, leads: 2 })]);
  const list = suggestRules(wasted, 60, g, [], false), stop = list.find((s) => s.key === "no_results");
  assert.ok(stop); assert.ok(stop.waste > 3000); assert.equal(stop.sim.items, 1); assert.ok(list.some((s) => s.key === "winner"), "₹50 leads are worth more budget");
  assert.ok(!suggestRules(wasted, 60, g, [stop.spec], false).some((s) => s.key === "no_results"), "already have it");
  // Looks bad early, then pays off: stopping it would have hurt.
  const late = hist([...days("1", 40, { spend: 100, leads: 3 }), ...days("1", 20, { spend: 100 }, addDays(END, -40))]);
  assert.ok(!suggestRules(late, 60, g, [], false).some((s) => s.key === "no_results"));
  assert.deepEqual(suggestRules(wasted, 60, { metrics: metricsFor("JPY"), costKey: "cpl" }, [], false), [], "no goal, no claim");
});
test("a sales ad in a lead client's account is not called waste", () => {
  assert.ok(!suggestRules(hist(days("1", 60, { spend: 100, purchases: 1 })), 60, g, [], false).some((s) => s.spec.action.type === "pause"));
});
test("ready rules are valid, and rules read as plain sentences", () => {
  for (const e of [true, false]) { for (const i of ruleIdeas(e)) assert.equal(readRule(i.spec, g.metrics).problem, null, i.name); assert.equal(new Set(starterRules(e).map((x) => x.key)).size, starterRules(e).length); }
  assert.equal(sayRule(starterRules(false)[0].spec, g, say), "For each ad: if Spend is at least 200% of the cost per lead goal, ₹300 (last 7 days) and Leads is exactly 0 (last 7 days) and Purchases is exactly 0 (last 7 days), pause the ad.");
  assert.match(sayCondition(cond("roas", "lt", 100, "weak"), shop, say), /ROAS is less than its weak limit, 1\.50x/);
});
