import test from "node:test";
import assert from "node:assert/strict";
import { readWorkLog, canChange, weekOf, totalsBy, missingDays, dayProgress, timeLabel, earliestDay, EDIT_DAYS } from "../lib/work-log-rules.ts";

const today = "2026-12-09"; // a Wednesday
const base = { note: "Designed 3 Diwali posts", minutes: "60", day: today, service: "social", clientId: "", taskId: "", link: "" };

test("a normal entry reads cleanly with sensible defaults", () => {
  const r = readWorkLog(base, today);
  assert.deepEqual(r, { ok: { note: "Designed 3 Diwali posts", minutes: 60, day: today, service: "social", clientId: null, taskId: null, link: null } });
  assert.equal(readWorkLog({ ...base, day: "" }, today).ok.day, today, "blank date means today");
  assert.equal(readWorkLog({ ...base, service: "nonsense" }, today).ok.service, "other");
});

test("typed time wins over the time buttons and accepts the usual formats", () => {
  assert.equal(readWorkLog({ ...base, customMinutes: "1h 30m" }, today).ok.minutes, 90);
  assert.equal(readWorkLog({ ...base, minutes: "", customMinutes: "2h" }, today).ok.minutes, 120);
  assert.match(readWorkLog({ ...base, minutes: "", customMinutes: "" }, today).error, /how long/);
  assert.match(readWorkLog({ ...base, minutes: "", customMinutes: "25h" }, today).error, /how long/);
});

test("entries need a note, a real past date and a proper link", () => {
  assert.match(readWorkLog({ ...base, note: "   " }, today).error, /what you worked on/);
  assert.match(readWorkLog({ ...base, note: "x".repeat(2001) }, today).error, /2000/);
  assert.match(readWorkLog({ ...base, day: "2026-12-10" }, today).error, /future/);
  assert.match(readWorkLog({ ...base, day: "2026-02-30" }, today).error, /valid date/);
  assert.match(readWorkLog({ ...base, link: "drive.google.com/x" }, today).error, /http/);
  assert.equal(readWorkLog({ ...base, link: " https://drive.google.com/x " }, today).ok.link, "https://drive.google.com/x");
  assert.match(readWorkLog({ ...base, clientId: "abc" }, today).error, /client/);
});

test("team members can only log the last week; managers can backfill", () => {
  assert.equal(earliestDay(today, false), "2026-12-02");
  assert.ok("ok" in readWorkLog({ ...base, day: "2026-12-02" }, today));
  assert.match(readWorkLog({ ...base, day: "2026-12-01" }, today).error, new RegExp(`last ${EDIT_DAYS} days`));
  assert.ok("ok" in readWorkLog({ ...base, day: "2026-10-01" }, today, true));
});

test("people change only their own recent entries; managers change any", () => {
  const me = { id: "u1", manager: false };
  assert.equal(canChange({ userId: "u1", day: today }, me, today), true);
  assert.equal(canChange({ userId: "u1", day: "2026-11-30" }, me, today), false);
  assert.equal(canChange({ userId: "u2", day: today }, me, today), false);
  assert.equal(canChange({ userId: "u2", day: "2025-01-01" }, { id: "u1", manager: true }, today), true);
});

test("weeks run Monday to Sunday", () => {
  assert.deepEqual(weekOf(today), ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"]);
  assert.equal(weekOf("2026-12-13")[0], "2026-12-07", "Sunday belongs to the week before");
  assert.equal(weekOf("2026-12-14")[0], "2026-12-14");
});

test("totals add up per person and per day", () => {
  const rows = [{ u: "a", day: "2026-12-07", minutes: 60 }, { u: "a", day: "2026-12-07", minutes: 30 }, { u: "b", day: "2026-12-08", minutes: 45 }];
  const t = totalsBy(rows, (r) => r.u);
  assert.equal(t.byDay.get("a").get("2026-12-07"), 90);
  assert.equal(t.total.get("a"), 90);
  assert.equal(t.total.get("b"), 45);
});

test("missing days are past working days with nothing logged (Sunday and today don't count)", () => {
  const days = weekOf("2026-12-16"); // Mon 14 … Sun 20
  assert.deepEqual(missingDays(days, new Set(["2026-12-14"]), "2026-12-16"), ["2026-12-15"]);
  assert.deepEqual(missingDays(days, new Set(), "2026-12-21"), ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19"]);
});

test("labels and progress", () => {
  assert.equal(timeLabel(15), "15m");
  assert.equal(timeLabel(60), "1h");
  assert.equal(timeLabel(90), "1h 30m");
  assert.equal(dayProgress(240), 50);
  assert.equal(dayProgress(600), 100);
});
