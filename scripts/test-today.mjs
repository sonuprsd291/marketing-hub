import test from "node:test";
import assert from "node:assert/strict";
import { todayQueue, todaySummary, todayTiles, clientsToWatch, greeting, rankToday, toneOf, WEIGHT } from "../lib/today-rules.ts";

const names = { a: "Asha Foods", b: "Bright Dental", c: "Coral Homes" };
const base = { names };

test("an empty day has no items and says so", () => {
  assert.deepEqual(todayQueue(base), []);
  assert.equal(todaySummary([]), "All clear. Nothing needs you right now.");
});

test("one list across clients: one line per client and kind, each labelled with its client", () => {
  const items = todayQueue({ ...base, approvals: { website: [{ clientId: "a", n: 2 }, { clientId: "b", n: 5 }] } });
  assert.deepEqual(items.map((i) => [i.client, i.title]), [["Bright Dental", "5 website changes to approve"], ["Asha Foods", "2 website changes to approve"]]);
  assert.equal(items[0].href, "/inbox?client=b&tab=website", "the link opens that client's approvals");
});

test("money and broken data first, then late work, then approvals, then optional reviews", () => {
  const items = todayQueue({
    ...base,
    ideas: 7, unassigned: 2,
    approvals: { reports: [{ clientId: "a", n: 1 }], "ad-changes": [{ clientId: "c", n: 1 }], reviews: [{ clientId: "b", n: 2 }] },
    overdue: [{ clientId: "b", n: 3, mine: 1 }],
    alerts: [{ clientId: "a", n: 3, critical: 1, latest: "Spend stopped on Meta" }],
    syncs: [{ clientId: "c", sources: ["Google Ads"] }],
    failedPosts: [{ clientId: "b", n: 1 }],
  });
  assert.deepEqual(items.map((i) => i.kind), ["critical-alerts", "sync", "failed-posts", "alerts", "my-overdue", "team-overdue", "ad-changes", "reviews", "reports", "unassigned", "ideas"]);
  assert.deepEqual([...new Set(items.map((i) => i.tone))], ["urgent", "work", "approve", "review"]);
  assert.match(items[0].detail, /^Spend stopped on Meta/);
  assert.equal(items[0].href, "/dashboard?client=a&tab=alerts", "alerts open the Alerts tab for that client");
  assert.equal(items[3].title, "2 open alerts", "critical alerts are not counted twice");
});

test("a broken sync names the sources and links to the client's connections", () => {
  const [s] = todayQueue({ ...base, syncs: [{ clientId: "a", sources: ["Meta Ads", "Search Console"], anchor: "channels" }] });
  assert.equal(s.title, "Data stopped syncing: Meta Ads, Search Console");
  assert.equal(s.tone, "urgent");
  assert.equal(s.href, "/clients/a/edit#channels");
  assert.equal(todayQueue({ ...base, syncs: [{ clientId: "a", sources: ["IndiaMART"], anchor: "lead-sources" }] })[0].href, "/clients/a/edit#lead-sources");
});

test("overdue work splits yours from the team's, and agency-internal tasks are labelled Agency", () => {
  const items = todayQueue({ ...base, overdue: [{ clientId: null, n: 2, mine: 2 }, { clientId: "a", n: 4, mine: 1 }] });
  assert.deepEqual(items.map((i) => [i.kind, i.n, i.client]), [["my-overdue", 2, "Agency"], ["my-overdue", 1, "Asha Foods"], ["team-overdue", 3, "Asha Foods"]]);
  assert.equal(items[0].title, "2 of your tasks are overdue");
  assert.equal(items[1].title, "1 of your tasks is overdue");
  assert.equal(items[1].href, "/tasks?client=a&show=overdue&who=me&view=list");
});

test("agency-wide lines are not labelled as one client", () => {
  assert.equal(todayQueue({ ...base, unassigned: 2 })[0].client, "All clients");
});

test("one client selected: only its items, no client label, and services it doesn't buy are left out", () => {
  const items = todayQueue({
    ...base, clientId: "a", services: { seo: false, paid: true, social: false },
    approvals: { website: [{ clientId: "a", n: 2 }], "ad-changes": [{ clientId: "a", n: 1 }, { clientId: "b", n: 9 }], social: [{ clientId: "a", n: 1 }], reviews: [{ clientId: "a", n: 1 }] },
    alerts: [{ clientId: "b", n: 1, critical: 1 }],
  });
  assert.deepEqual(items.map((i) => i.kind), ["ad-changes"]);
  assert.equal(items[0].client, null);
  assert.equal(items[0].n, 1);
});

test("review replies and reports read naturally", () => {
  const items = todayQueue({ ...base, approvals: { reviews: [{ clientId: "a", n: 1 }], reports: [{ clientId: "b", n: 2 }] } });
  assert.deepEqual(items.map((i) => i.title), ["1 review reply to approve", "2 client reports ready to send"]);
  assert.equal(items[0].href, "/local?client=a&part=reviews#gbp-reviews");
  assert.equal(items[1].href, "/reports?client=b");
});

test("Google profile edits open that part of Approvals", () => {
  const [i] = todayQueue({ ...base, approvals: { profile: [{ clientId: "a", n: 2 }] } });
  assert.equal(i.title, "2 Google profile edits to approve"); assert.equal(i.href, "/inbox?client=a&tab=profile"); assert.equal(i.tone, "approve");
});

test("bigger piles first within a kind, then client name, so the order is stable", () => {
  const mk = (client, n) => ({ key: client, kind: "website", tone: "approve", n, clientId: client, client, title: "", detail: "", href: "", action: "" });
  assert.deepEqual(rankToday([mk("Zed", 1), mk("Amb", 1), mk("Mid", 4)]).map((i) => i.client), ["Mid", "Amb", "Zed"]);
});

test("every kind has a tone that matches its weight", () => {
  for (const k of Object.keys(WEIGHT)) assert.ok(["urgent", "work", "approve", "review"].includes(toneOf(k)), k);
  assert.equal(toneOf("sync"), "urgent");
  assert.equal(toneOf("reports"), "approve");
  assert.equal(toneOf("ideas"), "review");
});

test("the summary says what to do in one plain sentence", () => {
  const items = todayQueue({ ...base, alerts: [{ clientId: "a", n: 2, critical: 1 }], overdue: [{ clientId: "a", n: 1, mine: 1 }], approvals: { website: [{ clientId: "b", n: 4 }] }, ideas: 2 });
  assert.equal(todaySummary(items), "2 things to fix, 4 to approve and 1 late task.");
  assert.equal(todaySummary(todayQueue({ ...base, ideas: 2 })), "Nothing urgent. A few things to look at when you can.");
});

test("Home shows four counts, and each opens the page where that work is done", () => {
  const items = todayQueue({ ...base, alerts: [{ clientId: "a", n: 2, critical: 1 }], syncs: [{ clientId: "b", sources: ["Google Ads"] }], approvals: { website: [{ clientId: "b", n: 4 }] }, ideas: 2 });
  assert.deepEqual(todayTiles(items).map((t) => [t.label, t.n, t.text, t.href]), [
    ["To fix", 3, "Alerts and broken connections · 2 clients", "/dashboard?show=fix"],
    ["To approve", 4, "Drafts waiting for a yes · 1 client", "/inbox"],
    ["Late tasks", 0, "Everything is on time", "/tasks?show=overdue&view=list"],
    ["When you can", 2, "Ideas and unassigned tasks", "/dashboard?show=review"],
  ]);
  assert.equal(todayTiles(items, "a")[1].href, "/inbox?client=a");
});

test("clients to watch: only real falls, the biggest three, never small numbers", () => {
  const row = (id, results, clicks = [0, 0]) => ({ id, name: id, result: "Leads", results, clicks });
  const watch = clientsToWatch([row("a", [60, 100]), row("small", [1, 9]), row("ok", [95, 100]), row("b", [80, 100], [50, 400]), row("seo", [100, 100], [300, 600]), row("late", [100, 100], [80, 100]), row("c", [83, 100])]);
  assert.deepEqual(watch.map((w) => [w.id, w.label, w.drop]), [["seo", "Google clicks", 50], ["a", "Leads", 40], ["b", "Leads", 20]]);
  // Missing data is not a fall, and does not hide a real one next to it. A real 0 is.
  const NONE = undefined, some = clientsToWatch([row("stopped", [NONE, 100], [NONE, 400]), row("new", [100, NONE], [400, NONE]), row("clicks", [NONE, 100], [100, 400]), row("zero", [0, 100])]);
  assert.deepEqual(some, [{ id: "zero", name: "zero", label: "Leads", drop: 100, now: 0, before: 100 }, { id: "clicks", name: "clicks", label: "Google clicks", drop: 75, now: 100, before: 400 }]);
});

test("greeting follows the time of day", () => {
  assert.equal(greeting(8), "Good morning");
  assert.equal(greeting(14), "Good afternoon");
  assert.equal(greeting(20), "Good evening");
});
