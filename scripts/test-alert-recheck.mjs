import test from "node:test";
import assert from "node:assert/strict";
import { oldDayFigure, nextStep, itemsOf, stillThere, recheckSecurity, emptyChecked, mergeEvidence, markOurs, checkLine, oneOff, adsQuiet, stoppedNow, withoutAwareness } from "../lib/alert-recheck-rules.ts";
import { securityAlerts, adminMessage } from "../lib/site-security-rules.ts";

const row = (x = {}) => ({ resolved: false, closedHow: null, quiet: false, day: "2026-12-01", lastDay: "2026-12-10", evidence: null, message: "", ...x });
const closed = (how, x = {}) => row({ resolved: true, closedHow: how, ...x });
const f = (evidence) => ({ type: "t", severity: "critical", message: "m", evidence }), day = "2026-12-20";
const site = (x = {}) => ({ at: "", published: ["post:1", "post:2"], leftPublished: [], admins: [{ id: 1, since: null }], plugins: [{ plugin: "seo/seo.php", active: true, version: "1" }], ...x });

test("an open alert closes only when the check confirms it is gone", () => {
  assert.equal(nextStep(row(), { gone: true, day }), "close");
  assert.equal(nextStep(row(), { day }), "none", "nothing learned: stays open");
  assert.equal(nextStep(row(), { still: true, day }), "none");
  assert.equal(nextStep(row(), { finding: f(), day }), "refresh");
});
test("a closed alert opens again when the problem is back, and only after a new reading", () => {
  for (const how of ["auto", "fixed"]) assert.equal(nextStep(closed(how), { finding: f(), day }), "reopen");
  assert.equal(nextStep(closed("fixed", { lastDay: day }), { finding: f(), day }), "none", "same day's data");
  assert.equal(nextStep(closed("fixed"), { still: true, day }), "reopen", "marked resolved, but the check still finds it");
  assert.equal(nextStep(closed("auto", { lastDay: "2026-01-01" }), { finding: f(), day }), "create", "a year later it is a new problem");
  assert.equal(nextStep(closed(null), { finding: f(), day }), "create", "closed before history was kept");
  assert.equal(nextStep(null, { finding: f(), day }), "create");
});
test("“This was us” stays quiet until the problem has gone once", () => {
  const q = closed("ours", { quiet: true });
  assert.equal(nextStep(q, { finding: f(), day }), "none");
  assert.equal(nextStep(q, { still: true, day }), "none");
  assert.equal(nextStep(q, { gone: true, day }), "unquiet");
  const e = markOurs("wp_new_admin", adminMessage(["5"]), { items: ["5"] });
  assert.deepEqual(e, { items: [], ours: ["5"] });
  const mine = closed("ours", { quiet: true, evidence: e });
  assert.equal(nextStep(mine, { finding: f({ items: ["5"] }), day }), "none");
  assert.equal(nextStep(mine, { finding: f({ items: ["9"] }), day }), "reopen", "another account is a new problem");
  assert.deepEqual(mergeEvidence(mine, { ...f({ items: ["9"] }), type: "wp_new_admin" }, { items: [], ours: ["5"] }), { items: ["9"], ours: ["5"] });
});
test("a deleted admin account closes its alert, also one raised before evidence was kept", () => {
  const old = new Map([["wp_new_admin", row({ message: adminMessage(["5", "7"]) })]]);
  let x = emptyChecked(); recheckSecurity(old, site(), x); assert.ok(x.gone.has("wp_new_admin"));
  x = emptyChecked(); recheckSecurity(old, site({ admins: [{ id: 7 }] }), x); assert.ok(x.still.has("wp_new_admin") && !x.gone.size); assert.deepEqual(x.items.get("wp_new_admin").items, ["7"]);
  x = emptyChecked(); recheckSecurity(old, site({ admins: null }), x); assert.ok(!x.gone.size && !x.still.size && !x.items.size, "the users could not be read");
});
test("plugins and pages are tested one by one", () => {
  assert.deepEqual(stillThere("wp_plugins_changed", ["added:seo", "added:gone", "stopped:wordfence"], site()), ["added:seo", "stopped:wordfence"]);
  assert.deepEqual(stillThere("wp_plugins_changed", ["stopped:seo"], site()), []);
  assert.deepEqual(stillThere("posts_unpublished", ["post:1", "page:9"], site()), ["page:9"]);
  assert.equal(stillThere("posts_unpublished", ["post:1"], site({ published: null })), null);
  assert.deepEqual(itemsOf("wp_plugins_changed", "New plugins installed: a, b. Security plugin switched off: w. Check that someone on the team did this.", null), ["added:a", "added:b", "stopped:w"]);
  assert.equal(itemsOf("wp_plugins_changed", "New plugins installed: a, b, c, d and 2 more. Check that someone on the team did this.", null), null, "a cut list is never guessed");
  assert.equal(itemsOf("posts_unpublished", "6 published posts and pages were taken down", null), null);
});
test("a new finding is added to what is still wrong", () => {
  const [a] = securityAlerts(site({ admins: [{ id: 1 }, { id: 5 }] }), site({ admins: [{ id: 1 }, { id: 5 }, { id: 9 }] }));
  assert.deepEqual(a.evidence, { items: ["9"] });
  assert.deepEqual(mergeEvidence(row({ evidence: { items: ["5"] } }), a, { items: ["5"], ours: [] }).items, ["5", "9"]);
  assert.equal(mergeEvidence(row({ evidence: { usual: 100 } }), f({ usual: 180 })).usual, 100, "the normal figure is the one from before the problem");
});
test("the line under an alert says what the last check could tell", () => {
  const d = () => "24 Dec", at = new Date();
  assert.ok(oneOff("ad_rule:x:1") && !oneOff("wp_new_admin"));
  assert.match(checkLine({ type: "site_down", checkState: "still", checkedAt: at }, d), /still there/);
  assert.match(checkLine({ type: "site_down", checkState: "unknown", checkedAt: at }, d), /stays open/);
  assert.match(checkLine({ type: "ad_rule:1", checkState: null, checkedAt: null }, d), /can't retest/);
});
test("an open alert about pages taken down is reworded with the names read today", () => {
  const old = new Map([["posts_unpublished", row({ message: "2 published posts and pages were taken down: /, /.", evidence: { items: ["page:8", "page:9"] } })]]);
  const x = emptyChecked(); recheckSecurity(old, site({ leftPublished: [{ key: "page:9", link: "https://x.com/?page_id=9", status: "draft", slug: "contact", title: "" }] }), x);
  assert.match(x.items.get("posts_unpublished").message, /\/contact\//);
  const y = emptyChecked(); recheckSecurity(old, site({ leftPublished: null }), y);
  assert.equal(y.items.get("posts_unpublished").message, undefined, "nothing read: the first message stays");
});
test("daily ad alerts close once no ads run; a failed read or a stopped account closes nothing", () => {
  const types = ["meta_low_ctr", "meta_stopped", "gads_cpc_spike", "ad_rule:1"], none = { read: true, spend: 0, impressions: 0 };
  assert.deepEqual(adsQuiet(types, "meta_", none), ["meta_low_ctr"]);
  assert.deepEqual(adsQuiet(types, "gads_", none), ["gads_cpc_spike"]);
  assert.deepEqual(adsQuiet(types, "gads_", { ...none, read: false }), []);
  assert.deepEqual(adsQuiet(types, "gads_", { ...none, impressions: 40 }), []);
});

test("a stopped account says since when, calms down after a week, and closes when the restart was too small to watch", () => {
  const x = { label: "Meta Ads", lastSpend: "2026-11-27", average: 0, minimum: 50, today: "2026-12-29", date: (d) => d };
  const old = stoppedNow({ day: "2026-12-01", lastDay: "2026-12-01" }, x);
  assert.equal(old.severity, "warning"); assert.match(old.message, /spent nothing since 2026-11-27/); assert.doesNotMatch(old.message, /yesterday/);
  assert.equal(stoppedNow({ day: "2026-12-26", lastDay: null }, { ...x, lastSpend: "2026-12-25" }).severity, "critical");
  assert.match(stoppedNow({ day: "2026-12-01", lastDay: null }, { ...x, lastSpend: "2026-12-20", average: 2 }).gone, /until 2026-12-20/);
  assert.ok("message" in stoppedNow({ day: "2026-12-01", lastDay: null }, { ...x, lastSpend: "2026-12-20", average: 400 }), "a real restart that stopped again");
});
test("awareness campaigns are taken out of clicks and cost per lead", () => {
  const all = { spend: 1500, impressions: 110000, clicks: 140, leads: 20, purchases: 3 }, day = { start: "2026-12-28", end: "2026-12-28" };
  const views = [{ date: "2026-12-28", spend: 500, impressions: 100000, clicks: 0, leads: 0 }, { date: "2026-12-27", spend: 900, impressions: 9000, clicks: 9, leads: 0 }];
  assert.deepEqual(withoutAwareness(all, views, day), { spend: 1000, impressions: 10000, clicks: 140, leads: 20, purchases: 3 });
  assert.deepEqual(withoutAwareness(all, [], day), all);
});
test("put away: quiet while it is the same, back when it is worse or returns after it was gone", () => {
  const away = (x) => row({ resolved: true, closedHow: "away", quiet: true, severity: "warning", message: "10 pages are not found (404): /a", ...x }), g = (message, severity = "warning", evidence) => ({ type: "broken_pages", severity, message, evidence });
  assert.equal(nextStep(away(), { finding: g("11 pages are not found (404): /a"), day }), "none");
  assert.equal(nextStep(away(), { still: true, day }), "none");
  assert.equal(nextStep(away(), { finding: g("25 pages are not found (404): /a"), day }), "reopen", "many more");
  assert.equal(nextStep(away({ message: "1 page is not found (404): /a" }), { finding: g("3 pages are not found (404): /a"), day }), "none", "a few more is not news");
  assert.equal(nextStep(away({ severity: "info" }), { finding: g("10 pages are not found (404): /a"), day }), "reopen", "more serious");
  assert.equal(nextStep(away(), { gone: true, day }), "unquiet");
  const plugins = away({ message: "New plugin installed: a.", evidence: { items: ["added:a"] } });
  assert.equal(nextStep(plugins, { finding: g("New plugin installed: a.", "warning", { items: ["added:a"] }), day }), "none");
  assert.equal(nextStep(plugins, { finding: g("New plugin installed: b.", "warning", { items: ["added:b"] }), day }), "reopen", "another plugin is news");
  const drop = away({ message: "Google rankings dropped", evidence: { items: ["8.8|pla"] } });
  assert.equal(nextStep(drop, { finding: g("x", "warning", { items: ["9.1|pla"] }), day }), "none", "the same keyword");
  assert.equal(nextStep(drop, { finding: g("x", "warning", { items: ["4|corn"] }), day }), "reopen");
});
test("one bad day's cost or click rate closes after a week without a repeat; days without leads need proof", () => {
  const r = (lastDay, x = {}) => row({ lastDay, ...x });
  assert.ok(oldDayFigure("meta_cpl_spike", r("2026-12-10"), "2026-12-18")); assert.ok(!oldDayFigure("meta_cpl_spike", r("2026-12-10"), "2026-12-17"));
  assert.ok(!oldDayFigure("meta_zero_leads", r("2026-12-10"), "2026-12-28")); assert.ok(!oldDayFigure("meta_cpl_spike", r("2026-12-10", { resolved: true }), "2026-12-28"));
});
