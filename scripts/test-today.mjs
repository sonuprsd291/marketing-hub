import test from "node:test";
import assert from "node:assert/strict";
import { todayQueue, todaySummary, greeting } from "../lib/today-rules.ts";

const none = { q: "", alerts: 0, failedPosts: 0, myOverdue: 0, teamOverdue: 0, unassigned: 0, website: 0, adChanges: 0, reports: 0, social: 0, seoIdeas: 0, paidIdeas: 0 };

test("an empty day has no items and says so", () => {
  assert.deepEqual(todayQueue(none), []);
  assert.equal(todaySummary([]), "All clear. Nothing needs you right now.");
});

test("broken things come first, then late work, then approvals, then reviews", () => {
  const items = todayQueue({ ...none, seoIdeas: 3, reports: 1, alerts: 2, myOverdue: 1, failedPosts: 1, unassigned: 4 });
  assert.deepEqual(items.map((i) => i.key), ["failed-posts", "alerts", "my-overdue", "reports", "unassigned", "seo-ideas"]);
  assert.equal(todaySummary(items), "2 urgent, 2 waiting on you, 2 to review when you can.");
});

test("team overdue counts only other people's tasks", () => {
  assert.equal(todayQueue({ ...none, myOverdue: 2, teamOverdue: 2 }).find((i) => i.key === "team-overdue"), undefined);
  assert.equal(todayQueue({ ...none, myOverdue: 2, teamOverdue: 5 }).find((i) => i.key === "team-overdue").n, 3);
});

test("links keep the selected client and plural wording reads right", () => {
  const [one] = todayQueue({ ...none, q: "?client=abc", myOverdue: 1 });
  assert.equal(one.href, "/tasks?client=abc&who=me&due=overdue&view=list");
  assert.equal(one.title, "1 of your tasks is overdue");
  assert.equal(todayQueue({ ...none, myOverdue: 3 })[0].title, "3 of your tasks are overdue");
  assert.equal(todayQueue({ ...none, alerts: 1 })[0].href, "/alerts");
  assert.equal(todayQueue({ ...none, reports: 2 })[0].href, "/reports?status=draft");
});

test("services the client doesn't buy are left out", () => {
  const items = todayQueue({ ...none, website: 2, adChanges: 1, social: 1, services: { seo: false, paid: true, social: false } });
  assert.deepEqual(items.map((i) => i.key), ["ad-changes"]);
});

test("unplanned months are flagged as late work", () => {
  const [all] = todayQueue({ ...none, unplanned: 3, month: "December" });
  assert.equal(all.title, "3 clients have no plan for December");
  assert.equal(all.tone, "work");
  const [one] = todayQueue({ ...none, unplanned: 1, month: "December", clientId: "abc" });
  assert.equal(one.title, "December isn't planned yet");
  assert.equal(one.href, "/clients/abc");
});

test("greeting follows the time of day", () => {
  assert.equal(greeting(8), "Good morning");
  assert.equal(greeting(14), "Good afternoon");
  assert.equal(greeting(20), "Good evening");
});

test("drafted social posts are approvals; social ideas are optional reviews", () => {
  const items = todayQueue({ ...none, social: 2, socialIdeas: 5 });
  assert.deepEqual(items.map((i) => [i.key, i.tone]), [["social", "approve"], ["social-ideas", "review"]]);
  assert.equal(items[0].title, "2 social posts to approve");
});
