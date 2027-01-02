import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { AD_PHASES, AD_STEPS, adAuto, adHref, adNext, adPhaseRow, adPhaseStates, adPlace, adStepStates, adSteps, tickHolds } from "../lib/ad-workflow-steps.ts";
import { channelPage } from "../lib/channel-navigation.ts";

const TODAY = "2026-12-23"; // a Wednesday
const on = { offered: true, connected: true, data30: true, spend30: 20000, results30: 100, spend7: 5000, results7: 25, spend3: 2000, limit: 500, last: "22 Dec", stale: false };
const none = { ...on, data30: false, spend30: 0, results30: 0, spend7: 0, results7: 0, spend3: 0, last: null }, off = { ...none, offered: false, connected: false };
const good = { meta: on, google: on, currency: "INR", ecommerce: false, budget: 50000, projected: 50000, daysGone: 22, goal: 150, ownGoal: false, missingProfile: 0, copy: 2, alerts: 0, changes: 0, ideas: 0, rules: 1, report: "sent", reportMonth: "November" };
const f = (x = {}) => ({ ...good, ...x }), tick = (at = "2026-12-22T06:00:00Z", more = {}) => ({ at, by: "Asha", ...more });
const everything = Object.fromEntries(AD_STEPS.flatMap((s) => s.items.map((i) => [i.id, tick()])));
const states = (x, ticks = {}) => adStepStates(f(x), ticks, TODAY), step = (list, k) => list.find((s) => s.step.key === k), item = (list, id) => list.flatMap((s) => s.items).find((i) => i.id === id);

test("every step is a real page in one phase, with unique items and working links", () => {
  assert.deepEqual(AD_PHASES.map((p) => `${p.n} ${p.title}`), ["1 Set up", "2 Create", "3 Campaigns", "4 Improve"]);
  assert.deepEqual(AD_PHASES.flatMap((p) => p.steps), AD_STEPS.map((s) => s.key), "phases show the steps in number order");
  const ids = AD_STEPS.flatMap((s) => s.items.map((i) => i.id)); assert.equal(new Set(ids).size, ids.length);
  for (const s of AD_STEPS) {
    assert.equal(channelPage(s.href)?.label, s.title, "one name per page"); assert.equal(adPlace(s.href).step, s.key);
    for (const i of s.items) { const path = (i.href ?? s.href).split(/[?#]/)[0]; assert.ok(path.startsWith("/clients/{id}") || channelPage(path) || existsSync(`app/(app)${path}/page.tsx`), path); }
  }
  assert.equal(adPlace("/ads"), null); assert.equal(adPlace("/ads/workflow"), null); assert.deepEqual([adPlace("/ads/shopping").phase.key, adPlace("/ads/shopping").step], ["campaigns", null]);
  assert.equal(adHref("/ads", "x"), "/ads?client=x"); assert.equal(adHref("/clients/{id}/edit#channels", "x"), "/clients/x/edit#channels");
});
test("steps the client doesn't need are left out, and the numbers have no gaps", () => {
  assert.deepEqual(adSteps({ meta: false, google: true }).map((s) => `${s.n} ${s.key}`), ["1 accounts", "2 goals", "3 write", "4 google", "5 changes", "6 report"]);
  const row = (o) => { const r = adPhaseRow(AD_PHASES[2], o); return [...r.steps.map((s) => s.title), ...r.more.map((m) => m.label)]; };
  assert.deepEqual(row({ meta: true, google: false }), ["Meta Ads"]); assert.deepEqual(row({ meta: true, google: true }), ["Meta Ads", "Google Ads", "Shopping"]);
});
test("ticks last for their week or month, by India time", () => {
  assert.ok(tickHolds(tick("2020-01-01T00:00:00Z"), "once", TODAY));
  assert.ok(tickHolds(tick("2026-11-30T19:00:00Z"), "month", TODAY), "00:30 on 1 December in India"); assert.ok(!tickHolds(tick("2026-11-30T18:00:00Z"), "month", TODAY));
  assert.ok(tickHolds(tick("2026-12-20T19:00:00Z"), "week", TODAY), "Monday in India"); assert.ok(!tickHolds(tick("2026-12-20T18:00:00Z"), "week", TODAY), "still Sunday");
  assert.ok(!tickHolds(undefined, "once", TODAY)); assert.ok(!tickHolds(tick("rubbish"), "once", TODAY));
});
test("a healthy client with everything ticked has nothing to do", () => {
  const s = states({}, everything);
  assert.ok(s.every((x) => x.status === "done")); assert.deepEqual(adNext(s), []); assert.ok(adPhaseStates(s).every((p) => p.done === p.total && !p.open));
});
test("problems come first and say how to fix them", () => {
  const bad = { projected: 70000, meta: { ...on, spend7: 7000, results7: 5 } }, s = states(bad);
  assert.ok(states(bad, everything).every((x) => x.problems === 0), "handled problems stay quiet for the period");
  assert.deepEqual(adNext(s).slice(0, 3).map((n) => n.item.id), ["meta.cost", "check.pace", "setup.tested"]);
  assert.match(item(s, "meta.cost").detail, /₹1,400 per lead \(limit ₹500\)/); assert.match(item(s, "check.pace").detail, /140%/); assert.match(item(s, "check.pace").how, /Lower the budget/);
  assert.equal(adPhaseStates(s)[2].open.id, "meta.cost");
  assert.equal(adNext(states({ meta: { ...on, results30: 0 }, google: { ...on, results30: 0 } }), 1)[0].item.id, "setup.tracking");
});
test("leads can't be checked yet: nothing connected, no data and no spend are three different reasons", () => {
  const why = (meta, google) => adAuto("setup.tracking", f({ meta, google })).detail.replace(/, so nothing to check yet$/, "");
  assert.equal(why({ ...none, connected: false }, off), "No ad account connected");
  assert.equal(why(none, off), "No ad data in the last 30 days"); assert.equal(why({ ...none, last: "12 Nov" }, none), "No ad data in the last 30 days", "the latest data is older");
  assert.equal(why({ ...none, last: "22 Dec", data30: true }, none), "No ad spend in the last 30 days", "data arrived and nothing was spent");
});
test("a new client follows the steps; weekly checks wait until ads run", () => {
  const s = states({ meta: { ...none, connected: false }, google: off, budget: null, missingProfile: 5, copy: 0, rules: 0, report: null });
  assert.equal(adNext(s)[0].item.id, "setup.account"); assert.equal(adNext(s)[0].item.status, "problem");
  assert.equal(item(s, "check.ads").status, "idle"); assert.equal(item(s, "check.pace").status, "idle"); assert.equal(item(s, "meta.live").status, "open", "no ads yet is not a fault"); assert.equal(item(s, "improve.terms"), undefined);
  assert.equal(step(s, "meta").total, 1, "waiting checks are not counted as work left");
});
test("not needed counts as done, and the Hub's own tick can't be undone by hand", () => {
  const s = states({ copy: 0 }, { "create.copy": tick(undefined, { skip: true }), "setup.budget": tick() });
  assert.equal(item(s, "create.copy").status, "skipped"); assert.match(item(s, "create.copy").detail, /Not needed, Asha/); assert.equal(step(s, "write").done, 1);
  assert.equal(item(s, "setup.budget").ticked, false);
});
test("each platform is judged on its own numbers, only with a limit and enough spend", () => {
  const cost = (x) => adAuto("google.cost", f({ google: { ...on, ...x } }));
  assert.equal(cost({ spend7: 900, results7: 0 }).problem, undefined); assert.equal(cost({ spend7: 1000, results7: 0 }).problem, true);
  const g = cost({ limit: null }); assert.equal(g.ok, false); assert.equal(g.problem, undefined); assert.match(g.detail, /no limit set/);
  assert.equal(adAuto("meta.cost", f({ google: { ...on, spend7: 9000, results7: 1 } })).ok, true);
  assert.equal(adAuto("google.data", f({ google: { ...none, connected: false } })).go, "Connect account");
});
test("stopped ads are a problem, old data is not mistaken for stopped ads", () => {
  const meta = (id, x) => adAuto(id, f({ meta: { ...on, ...x } }));
  assert.equal(meta("meta.live", { spend3: 0 }).problem, true); assert.equal(meta("meta.live", { spend3: 0, stale: true }).problem, undefined); assert.equal(meta("meta.data", { stale: true }).problem, true);
  assert.equal(meta("meta.data", { ...none, last: "2 Dec" }).problem, undefined, "paused is fine"); assert.equal(adAuto("check.pace", f({ daysGone: 1, projected: 200000 })).ok, true);
});
