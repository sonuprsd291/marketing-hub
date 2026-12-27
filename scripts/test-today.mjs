import test from "node:test";
import assert from "node:assert/strict";
import { todayQueue, todaySummary, greeting, rankToday, toneOf, WEIGHT } from "../lib/today-rules.ts";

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
  assert.match(items[0].detail, /Latest: Spend stopped on Meta/);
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

test("a few unplanned clients get a line each; many get one line", () => {
  const few = todayQueue({ ...base, unplanned: ["a", "b"], month: "December" });
  assert.deepEqual(few.map((i) => [i.client, i.title, i.href]), [["Asha Foods", "December isn't planned yet", "/tasks?client=a"], ["Bright Dental", "December isn't planned yet", "/tasks?client=b"]]);
  const many = todayQueue({ ...base, unplanned: ["a", "b", "c", "d"], month: "December" });
  assert.equal(many.length, 1);
  assert.equal(many[0].title, "4 clients have no plan for December");
  assert.equal(many[0].client, "All clients");
  assert.equal(todayQueue({ ...base, unassigned: 2 })[0].client, "All clients", "agency-wide lines are not labelled as one client");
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

test("Google profile edits open the client's Profile tab", () => {
  const [i] = todayQueue({ ...base, approvals: { profile: [{ clientId: "a", n: 2 }] } });
  assert.equal(i.title, "2 Google profile edits to approve"); assert.equal(i.href, "/local?client=a&part=profile#waiting"); assert.equal(i.tone, "approve");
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

test("the summary counts lines and how many clients they cover", () => {
  const items = todayQueue({ ...base, alerts: [{ clientId: "a", n: 1, critical: 1 }], approvals: { website: [{ clientId: "b", n: 1 }] }, ideas: 2 });
  assert.equal(todaySummary(items), "Across 2 clients: 1 urgent, 1 waiting on you, 1 to review when you can.");
});

test("greeting follows the time of day", () => {
  assert.equal(greeting(8), "Good morning");
  assert.equal(greeting(14), "Good afternoon");
  assert.equal(greeting(20), "Good evening");
});
