import { test } from "node:test";
import assert from "node:assert/strict";
import { isIsoDate, addDays, addMonths, monthTitle, monthGrid, inRange, dateLabel, quickPicks, istToday } from "../lib/date-picker-rules.ts";

test("date maths crosses months and years", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
  assert.equal(addMonths("2026-12-09", 1), "2027-01-01");
  assert.equal(addMonths("2026-01-31", -1), "2025-12-01");
  assert.equal(monthTitle("2026-12-09"), "December 2026");
});

test("isIsoDate rejects junk and impossible days", () => {
  assert.ok(isIsoDate("2026-12-09"));
  assert.ok(!isIsoDate("2026-02-30"));
  assert.ok(!isIsoDate("09/12/2026"));
  assert.ok(!isIsoDate(""));
});

test("month grid starts on Monday and holds 6 weeks", () => {
  const g = monthGrid("2026-12-09");
  assert.equal(g.length, 42);
  assert.equal(g[0], "2026-11-30"); // 1 Dec 2026 is a Tuesday
  assert.ok(g.includes("2026-12-31"));
  assert.equal(monthGrid("2026-06-15")[0], "2026-06-01"); // 1 Jun 2026 is a Monday
});

test("range and labels", () => {
  assert.ok(inRange("2026-12-09", "2026-12-02", "2026-12-09"));
  assert.ok(!inRange("2026-12-10", null, "2026-12-09"));
  assert.ok(!inRange("2026-12-01", "2026-12-02", null));
  const today = "2026-12-09";
  assert.equal(dateLabel(today, today), "Today");
  assert.equal(dateLabel("2026-12-08", today), "Yesterday");
  assert.equal(dateLabel("2026-12-10", today), "Tomorrow");
  assert.equal(dateLabel("2026-12-15", today), "Tue, 15 Dec");
  assert.equal(dateLabel("2027-01-04", today), "Mon, 4 Jan 2027");
});

test("quick picks fit the field and its limits", () => {
  const today = "2026-12-09"; // Wednesday
  assert.deepEqual(quickPicks("future", today).map((p) => p.day), ["2026-12-09", "2026-12-10", "2026-12-14", "2026-12-16"]);
  assert.deepEqual(quickPicks("past", today, "2026-12-08", today).map((p) => p.label), ["Today", "Yesterday"]);
  assert.deepEqual(quickPicks("future", today, "2026-12-10").map((p) => p.label), ["Tomorrow", "Next Monday", "In a week"]);
});

test("istToday uses India time", () => {
  assert.equal(istToday(new Date("2026-12-09T20:00:00Z")), "2026-12-10");
  assert.equal(istToday(new Date("2026-12-09T10:00:00Z")), "2026-12-09");
});
