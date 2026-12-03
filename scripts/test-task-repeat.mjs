import test from "node:test";
import assert from "node:assert/strict";
import { nextDue, fromRepeatChoice, repeatChoice, recurrenceLabel, parseEntryLinks, loggedOn, isRepeating, MAX_ENTRY_LINKS } from "../lib/task-rules.ts";

// 2026-12-03 is a Thursday.
const t = (o) => ({ dueDate: null, recurrence: "none", repeatDays: [], ...o });

test("daily work is due again tomorrow once today's work is logged", () => {
  assert.equal(nextDue(t({ recurrence: "daily", dueDate: "2026-12-03" }), "2026-12-03"), "2026-12-04");
  // Logged late: the next day is after today, not after the missed due date.
  assert.equal(nextDue(t({ recurrence: "daily", dueDate: "2026-11-28" }), "2026-12-03"), "2026-12-04");
  // Logged early for a task due later: the next day follows the due date.
  assert.equal(nextDue(t({ recurrence: "daily", dueDate: "2026-12-05" }), "2026-12-03"), "2026-12-06");
});

test("weekday-only work skips the weekend", () => {
  const weekdays = t({ recurrence: "daily", repeatDays: [1, 2, 3, 4, 5], dueDate: "2026-12-04" });
  assert.equal(nextDue(weekdays, "2026-12-04"), "2026-12-07"); // Fri → Mon
  assert.equal(nextDue(weekdays, "2026-12-05"), "2026-12-07"); // logged on Saturday → Mon
});

test("chosen days of the week and monthly repeats", () => {
  const monThu = t({ recurrence: "weekly", repeatDays: [1, 4], dueDate: "2026-12-03" });
  assert.equal(nextDue(monThu, "2026-12-03"), "2026-12-07"); // Thu → Mon
  assert.equal(nextDue(monThu, "2026-12-07"), "2026-12-10"); // Mon → Thu
  // Plain weekly with no days ticked keeps the due date's weekday.
  assert.equal(nextDue(t({ recurrence: "weekly", dueDate: "2026-12-03" }), "2026-12-03"), "2026-12-10");
  // Monthly keeps the day of month and skips months already missed.
  assert.equal(nextDue(t({ recurrence: "monthly", dueDate: "2026-10-15" }), "2026-12-03"), "2026-12-15");
  assert.equal(nextDue(t({ recurrence: "monthly", dueDate: "2026-12-15" }), "2026-12-03"), "2027-01-15");
  assert.equal(nextDue(t({ recurrence: "none", dueDate: "2026-12-03" }), "2026-12-03"), null);
});

test("the form's repeat choice round-trips to what is saved", () => {
  assert.deepEqual(fromRepeatChoice("daily"), { recurrence: "daily", repeatDays: [] });
  assert.deepEqual(fromRepeatChoice("weekdays"), { recurrence: "daily", repeatDays: [1, 2, 3, 4, 5] });
  assert.deepEqual(fromRepeatChoice("days", [4, 1, 1, 9]), { recurrence: "weekly", repeatDays: [1, 4] });
  assert.deepEqual(fromRepeatChoice("monthly"), { recurrence: "monthly", repeatDays: [] });
  assert.deepEqual(fromRepeatChoice("none"), { recurrence: "none", repeatDays: [] });
  assert.deepEqual(fromRepeatChoice("bogus"), { recurrence: "none", repeatDays: [] });
  assert.throws(() => fromRepeatChoice("days", []), /Tick at least one day/);
  for (const [choice, days] of [["daily", []], ["weekdays", []], ["days", [1, 4]], ["monthly", []], ["none", []]]) {
    const saved = fromRepeatChoice(choice, days);
    assert.equal(repeatChoice(saved).choice, choice, choice);
  }
  // Tasks saved before this change as plain weekly show their due weekday ticked.
  assert.deepEqual(repeatChoice(t({ recurrence: "weekly", dueDate: "2026-12-03" })), { choice: "days", days: [4] });
});

test("repeat labels are plain English", () => {
  assert.equal(recurrenceLabel(t({ recurrence: "daily" })), "Every day");
  assert.equal(recurrenceLabel(t({ recurrence: "daily", repeatDays: [1, 2, 3, 4, 5] })), "Weekdays");
  assert.equal(recurrenceLabel(t({ recurrence: "weekly", repeatDays: [1, 4] })), "Mon, Thu");
  assert.equal(recurrenceLabel(t({ recurrence: "monthly" })), "Every month");
  assert.equal(recurrenceLabel(t({ recurrence: "none" })), null);
  assert.ok(isRepeating(t({ recurrence: "daily" })) && !isRepeating(t({})));
});

test("work entry links come one per line, deduplicated, and must be real links", () => {
  assert.deepEqual(parseEntryLinks("https://a.com/post\n  https://b.com/listing , https://a.com/post\n\n"), [{ url: "https://a.com/post", label: null }, { url: "https://b.com/listing", label: null }]);
  assert.deepEqual(parseEntryLinks(""), []);
  assert.throws(() => parseEntryLinks("https://ok.com\nnot a link"), /not a full web address/);
  assert.throws(() => parseEntryLinks("javascript:alert(1)"), /not a full web address/);
  assert.throws(() => parseEntryLinks(Array.from({ length: MAX_ENTRY_LINKS + 1 }, (_, i) => `https://x.com/${i}`).join("\n")), /up to/);
  assert.ok(loggedOn([{ day: "2026-12-03" }], "2026-12-03") && !loggedOn([{ day: "2026-12-02" }], "2026-12-03"));
});
