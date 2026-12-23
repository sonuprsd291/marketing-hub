import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { AD_STEPS, adAuto, adHref, adNext, adStepStates, tickHolds } from "../lib/ad-workflow-steps.ts";
import { channelPage } from "../lib/channel-navigation.ts";

const TODAY = "2026-12-23"; // a Wednesday
const good = {
  meta: { offered: true, connected: true }, google: { offered: true, connected: true }, currency: "INR", ecommerce: false, budget: 50000, projected: 50000, daysGone: 22,
  goal: 150, ownGoal: false, metaLimit: 500, googleLimit: 500, missingProfile: 0, spend30: 40000, results30: 200, meta7: { spend: 7000, results: 40 }, google7: { spend: 3000, results: 10 }, spend3: 4000,
  stale: [], lastData: "22 Dec", fresh: true, tasks: 6, creativeTasks: 1, creativeDone: 1, copy: 2, alerts: 0, changes: 0, ideas: 0, rules: 1, report: "sent", reportMonth: "November",
};
const f = (x = {}) => ({ ...good, ...x }), tick = (at = "2026-12-22T06:00:00Z", more = {}) => ({ at, by: "Asha", ...more });
const everything = Object.fromEntries(AD_STEPS.flatMap((s) => s.items.map((i) => [`${s.key}.${i.key}`, tick()])));
const states = (x, ticks = {}) => adStepStates(f(x), ticks, TODAY), step = (list, k) => list.find((s) => s.step.key === k), item = (list, id) => step(list, id.split(".")[0]).items.find((i) => i.id === id);

test("seven steps in order, with unique items and links to pages that exist", () => {
  assert.deepEqual(AD_STEPS.map((s) => s.title), ["Set up", "Plan", "Create", "Launch", "Check", "Improve", "Review"]);
  for (const s of AD_STEPS) { assert.equal(new Set(s.items.map((i) => i.key)).size, s.items.length); for (const i of s.items) { assert.ok(i.act && i.act !== i.label, i.key); const path = i.href.split(/[?#]/)[0]; assert.ok(path.startsWith("/clients/{id}") || channelPage(path) || path === "/ads/standards" || existsSync(`app/(app)${path}/page.tsx`), i.href); } }
  assert.equal(adHref("/ads", "x"), "/ads?client=x"); assert.equal(adHref("/clients/{id}/edit#channels", "x"), "/clients/x/edit#channels");
});
test("ticks last for their week or month, by India time", () => {
  assert.ok(tickHolds(tick("2020-01-01T00:00:00Z"), "once", TODAY));
  assert.ok(tickHolds(tick("2026-11-30T19:00:00Z"), "month", TODAY), "00:30 on 1 December in India"); assert.ok(!tickHolds(tick("2026-11-30T18:00:00Z"), "month", TODAY));
  assert.ok(tickHolds(tick("2026-12-20T19:00:00Z"), "week", TODAY), "Monday in India"); assert.ok(!tickHolds(tick("2026-12-20T18:00:00Z"), "week", TODAY), "still Sunday");
  assert.ok(!tickHolds(undefined, "once", TODAY)); assert.ok(!tickHolds(tick("rubbish"), "once", TODAY));
});
test("a healthy client with everything ticked has nothing to do", () => {
  const s = states({}, everything);
  assert.ok(s.every((x) => x.status === "done")); assert.deepEqual(adNext(s), []);
});
test("problems come first and say how to fix them", () => {
  const s = states({ projected: 70000, meta7: { spend: 7000, results: 5 }, results30: 0 }, everything), open = states({ projected: 70000, meta7: { spend: 7000, results: 5 }, results30: 0 });
  assert.ok(s.every((x) => x.problems === 0), "handled problems stay quiet for the period");
  assert.deepEqual(adNext(open).map((n) => n.item.id), ["setup.tracking", "check.pace", "check.cost"]);
  assert.match(item(open, "check.cost").detail, /Meta ₹1,400 per lead \(limit ₹500\)/); assert.equal(item(open, "check.cost").href, "/ads/rules");
  assert.match(item(open, "check.pace").detail, /140%/); assert.match(item(open, "check.pace").how, /Lower the budget/);
});
test("a new client follows the series; weekly steps wait until ads run", () => {
  const fresh = { meta: { offered: true, connected: false }, google: { offered: false, connected: false }, budget: null, missingProfile: 5, spend30: 0, results30: 0, meta7: { spend: 0, results: 0 }, google7: { spend: 0, results: 0 }, spend3: 0, lastData: null, fresh: false, tasks: 0, copy: 0, creativeTasks: 0, creativeDone: 0, rules: 0, report: null };
  const s = states(fresh);
  assert.deepEqual(adNext(s, 9).map((n) => n.step.key), ["setup", "plan", "create", "launch", "review"]); assert.equal(adNext(s)[0].item.id, "setup.account"); assert.equal(adNext(s)[0].item.status, "problem");
  assert.equal(step(s, "check").status, "idle"); assert.equal(step(s, "launch").problems, 0, "no ads yet is not a fault"); assert.ok(!item(s, "improve.terms"), "no Google steps for a Meta-only client");
});
test("while ads run, this week's work comes before the month's", () => {
  assert.deepEqual(adNext(states()).map((n) => n.step.key), ["setup", "check", "improve"]);
  assert.deepEqual(adNext(states({}, { "setup.tested": tick() }), 9).map((n) => n.step.key), ["check", "improve", "plan", "create", "launch", "review"]);
});
test("not needed counts as done, and the Hub's own tick can't be undone by hand", () => {
  const s = states({ copy: 0 }, { "create.copy": tick(undefined, { skip: true }), "setup.budget": tick() });
  assert.equal(item(s, "create.copy").status, "skipped"); assert.match(item(s, "create.copy").detail, /Not needed, Asha/); assert.equal(step(s, "create").done, 2);
  assert.equal(item(s, "setup.budget").ticked, false);
});
test("costs are judged only with a limit and enough spend", () => {
  const cost = (x) => adAuto("check.cost", f(x)), none = { spend: 0, results: 0 };
  assert.equal(cost({ meta7: { spend: 900, results: 0 }, google7: none }).problem, undefined); assert.equal(cost({ meta7: { spend: 1000, results: 0 }, google7: none }).problem, true);
  const g = cost({ meta7: none, googleLimit: null }); assert.equal(g.ok, false); assert.equal(g.problem, undefined); assert.match(g.detail, /no limit set/);
  assert.equal(cost({ meta7: none, google7: { spend: 9000, results: 1 } }).href, undefined, "ad rules are Meta only");
});
test("stopped ads are a problem, old data is not mistaken for stopped ads", () => {
  assert.equal(adAuto("launch.live", f({ spend3: 0 })).problem, true); assert.equal(adAuto("launch.live", f({ spend3: 0, stale: ["Meta"] })).problem, undefined); assert.equal(adAuto("check.data", f({ stale: ["Meta"] })).problem, true);
  const paused = adAuto("check.data", f({ lastData: "2 Dec", fresh: false })); assert.equal(paused.ok, false); assert.equal(paused.problem, undefined);
  assert.equal(adAuto("check.pace", f({ daysGone: 1, projected: 200000 })).ok, true);
});
