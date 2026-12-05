import test from "node:test";
import assert from "node:assert/strict";
import { scheduledOn, expectedDays, missedStreak, checkUpTo, heatRow, heatRows, progressPct, repeatingForMonth, newRepeating, eachDay } from "../lib/daily-work-rules.ts";
import { monthCycle } from "../lib/month-cycle.ts";
import { todayQueue } from "../lib/today-rules.ts";

// December 2026: the 1st is a Tuesday; the 5th is a Saturday.
const weekdays = { recurrence: "daily", repeatDays: [1, 2, 3, 4, 5], startDate: "2026-12-01", endDate: null };

test("which days repeating work is expected", () => {
  assert.equal(scheduledOn(weekdays, "2026-12-04"), true);
  assert.equal(scheduledOn(weekdays, "2026-12-05"), false); // Saturday
  assert.equal(scheduledOn(weekdays, "2026-11-30"), false); // before the start
  assert.equal(scheduledOn({ ...weekdays, endDate: "2026-12-10" }, "2026-12-11"), false);
  assert.equal(scheduledOn({ recurrence: "daily", repeatDays: [], startDate: "2026-12-01" }, "2026-12-06"), true);
  assert.equal(scheduledOn({ recurrence: "weekly", repeatDays: [], startDate: "2026-12-02" }, "2026-12-09"), true); // same weekday as the start
  assert.equal(scheduledOn({ recurrence: "monthly", startDate: "2026-10-31" }, "2026-11-30"), true); // 31st → last day
  assert.equal(scheduledOn({ recurrence: "none", startDate: "2026-12-01" }, "2026-12-01"), false);
  // Older tasks without a start date count from their due date.
  assert.equal(scheduledOn({ recurrence: "daily", startDate: null, dueDate: "2026-12-03" }, "2026-12-02"), false);
  assert.equal(expectedDays(weekdays, "2026-12-01", "2026-12-07").length, 5);
  assert.equal(expectedDays({ ...weekdays, status: "cancelled" }, "2026-12-01", "2026-12-07").length, 0);
});

test("missed days in a row skip weekends and stop at the last logged day", () => {
  const logged = new Set(["2026-12-01", "2026-12-02"]);
  assert.equal(missedStreak(weekdays, logged, "2026-12-04"), 2); // Thu + Fri
  assert.equal(missedStreak(weekdays, logged, "2026-12-06"), 2); // weekend adds nothing
  assert.equal(missedStreak(weekdays, logged, "2026-12-07"), 3);
  assert.equal(missedStreak(weekdays, new Set(["2026-12-04"]), "2026-12-04"), 0);
  // Never logged: counts back to the start, not before it.
  assert.equal(missedStreak(weekdays, new Set(), "2026-12-03"), 3);
});

test("a day counts as missed only from 7 PM", () => {
  assert.equal(checkUpTo("2026-12-04", 18), "2026-12-03");
  assert.equal(checkUpTo("2026-12-04", 19), "2026-12-04");
});

test("heatmap rows: expected vs logged per day", () => {
  const days = eachDay("2026-12-01", "2026-12-08");
  const a = { ...weekdays, id: "a" }, b = { ...weekdays, id: "b", repeatDays: [2] };
  const logs = new Map([["a", new Map([["2026-12-01", true], ["2026-12-02", false], ["2026-12-04", true]])], ["b", new Map()]]);
  const r = heatRow("Asha", [a, b], logs, days, "2026-12-07");
  // Tue 1: a logged, b missed → part. Wed 2: skipped still counts as logged. Thu 3: missed. Sat/Sun off. Mon 7 today, open. Tue 8 future.
  assert.deepEqual(r.cells, ["part", "done", "missed", "done", "off", "off", "open", "future"]);
  assert.equal(r.expected, 5);
  assert.equal(r.logged, 3);
  assert.equal(r.worked, 2);
  assert.equal(r.pct, 60);
  // After 7 PM today counts.
  assert.equal(heatRow("Asha", [a], logs, days, "2026-12-07", false).cells[6], "missed");
  const rows = heatRows([a, { ...b, id: "c" }], (t) => (t.id === "a" ? "x" : "y"), logs, days, "2026-12-07");
  assert.deepEqual(rows.map((x) => x.key), ["x", "y"]);
});

test("month progress counts repeating work by days", () => {
  assert.equal(progressPct({ tasks: 10, tasksDone: 5, days: 10, daysWorked: 5 }), 50);
  assert.equal(progressPct({ tasks: 0, tasksDone: 0, days: 4, daysWorked: 6 }), 100); // extra days don't push past 100
  assert.equal(progressPct({ tasks: 0, tasksDone: 0, days: 0, daysWorked: 0 }), null);
  const base = { month: "December", reportMonth: "November", planned: 0, done: 0, overdue: 0, waiting: 0, report: null };
  // Daily link building alone is a plan, not "0 planned".
  const [plan, work] = monthCycle({ ...base, repeating: { tasks: 2, days: 8, daysWorked: 6 } });
  assert.equal(plan.state, "done");
  assert.equal(plan.text, "2 repeating planned for December");
  assert.equal(work.text, "6 of 8 days logged");
  assert.equal(work.short, "75% done");
  assert.equal(work.late, true);
  const mixed = monthCycle({ ...base, planned: 4, done: 4, repeating: { tasks: 1, days: 3, daysWorked: 3 } });
  assert.equal(mixed[0].text, "4 tasks + 1 repeating planned for December");
  assert.equal(mixed[1].state, "done");
  assert.equal(mixed[1].short, "On track");
});

test("planning a month adds the repeating work a client's services include", () => {
  const rows = repeatingForMonth(["seo", "social"], "2026-12", "2026-12-05");
  assert.deepEqual(rows.map((r) => r.title), ["Backlinks", "Article submission"]);
  const links = rows[0];
  assert.equal(links.startDate, "2026-12-05");
  assert.equal(links.dueDate, "2026-12-08"); // next Tuesday
  assert.equal(links.endDate, "2026-12-31");
  assert.equal(links.target, 2);
  assert.deepEqual(repeatingForMonth(["google_ads"], "2026-12", "2026-12-05"), []);
  assert.equal(repeatingForMonth(["seo"], "2027-01", "2026-12-05")[0].startDate, "2027-01-01");
  // Already running (same title, or same service and type): not added again.
  assert.deepEqual(newRepeating(rows, [{ title: "backlinks", service: "seo", type: null }]).map((r) => r.title), ["Article submission"]);
  assert.deepEqual(newRepeating(rows, [{ title: "Article Submission", service: "seo", type: "Other" }]).map((r) => r.title), ["Backlinks"]);
  assert.equal(newRepeating(rows, [{ title: "Off-page links", service: "seo", type: "Backlinks / off-page" }]).length, 1);
});

test("missed daily work shows in Needs you", () => {
  const base = { q: "", alerts: 0, failedPosts: 0, myOverdue: 0, teamOverdue: 0, unassigned: 0, website: 0, adChanges: 0, reports: 0, social: 0, seoIdeas: 0, paidIdeas: 0 };
  const items = todayQueue({ ...base, myMissed: 1, teamMissed: 3 });
  assert.deepEqual(items.map((i) => [i.key, i.n]), [["my-missed", 1], ["team-missed", 2]]);
  assert.equal(items[0].href, "/tasks/daily");
  assert.equal(todayQueue(base).length, 0);
});
