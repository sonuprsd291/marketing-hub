import test from "node:test";
import assert from "node:assert/strict";
import { dueLiveChecks, monthlyLiveCost, cleanKeywordConfig, LIVE_MOVE_TRIGGER } from "../lib/keyword-data-math.ts";

const today = "2026-12-19";

test("main keywords are due every day, others only on their cycle", () => {
  const due = dueLiveChecks([
    { id: "m", main: true, lastLive: "2026-12-18", moved: null },
    { id: "fresh", main: false, lastLive: "2026-12-16", moved: 1 },
    { id: "old", main: false, lastLive: "2026-12-12", moved: null },
    { id: "never", main: false, lastLive: null, moved: null },
  ], today, 7);
  assert.deepEqual(due, ["m", "never", "old"]);
});

test("a Search Console move brings a check forward", () => {
  assert.deepEqual(dueLiveChecks([{ id: "a", main: false, lastLive: "2026-12-17", moved: -LIVE_MOVE_TRIGGER }], today, 7), ["a"]);
  assert.deepEqual(dueLiveChecks([{ id: "a", main: false, lastLive: "2026-12-17", moved: 2 }], today, 7), []);
});

test("nothing is checked twice in a day; a 1-day cycle checks everything", () => {
  assert.deepEqual(dueLiveChecks([{ id: "m", main: true, lastLive: today, moved: null }], today, 7), []);
  assert.deepEqual(dueLiveChecks([{ id: "a", main: false, lastLive: "2026-12-18", moved: 0 }], today, 1), ["a"]);
});

test("tiered checks cost about a quarter of daily checks", () => {
  const daily = monthlyLiveCost(150, 0, 1, 30), tiered = monthlyLiveCost(20, 130, 7, 30);
  assert.ok(tiered < daily * 0.35, `${tiered} vs ${daily}`);
});

test("config keeps cycle and per-client limit within bounds", () => {
  const c = cleanKeywordConfig({ clientCapUsd: "-3", otherEveryDays: "90" });
  assert.equal(c.clientCapUsd, 0);
  assert.equal(c.otherEveryDays, 30);
  assert.equal(cleanKeywordConfig({}).otherEveryDays, 7);
});
