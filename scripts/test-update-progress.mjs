import test from "node:test";
import assert from "node:assert/strict";
import { deriveProgress, isActive, isFinished, fmtElapsed, SLOW_AFTER_SEC } from "../lib/update-progress.ts";
const base = { state: "available", message: "", current: "aaa", latest: "bbb", behind: 1, latestTitle: "t", checkedAt: "2026-11-21T00:00:00Z" };
const T0 = Date.parse("2026-11-21T00:00:00Z");
test("button pressed but server has not picked it up yet shows Queued, not an Update button", () => {
  const p = deriveProgress(base, "2026-11-21T00:00:00Z", T0 + 20000);
  assert.equal(p.stage, "queued"); assert.equal(p.elapsedSec, 20); assert.ok(isActive(p.stage));
});
test("stages come from the server while updating, counted from the button press", () => {
  for (const stage of ["starting", "building", "restarting"]) {
    const p = deriveProgress({ ...base, state: "updating", stage, startedAt: "2026-11-21T00:00:00Z", target: "bbb" }, null, T0 + 65000);
    assert.equal(p.stage, stage); assert.equal(fmtElapsed(p.elapsedSec), "1:05"); assert.equal(p.slow, false);
  }
});
test("unknown stage while updating falls back to starting", () => {
  assert.equal(deriveProgress({ ...base, state: "updating" }, null, T0).stage, "starting");
});
test("idle when current and nothing requested; error is surfaced", () => {
  assert.equal(deriveProgress({ ...base, state: "current", behind: 0 }, null, T0).stage, "idle");
  assert.equal(deriveProgress({ ...base, state: "error", message: "x" }, null, T0).stage, "error");
});
test("a stale request with nothing to update does not show Queued", () => {
  assert.equal(deriveProgress({ ...base, state: "current", behind: 0 }, "2026-11-21T00:00:00Z", T0).stage, "idle");
});
test("slow warning appears after 12 minutes", () => {
  const s = { ...base, state: "updating", stage: "building", startedAt: "2026-11-21T00:00:00Z" };
  assert.equal(deriveProgress(s, null, T0 + (SLOW_AFTER_SEC - 1) * 1000).slow, false);
  assert.equal(deriveProgress(s, null, T0 + (SLOW_AFTER_SEC + 1) * 1000).slow, true);
});
test("finished only after an active update was seen and the server is current again", () => {
  const cur = deriveProgress({ ...base, state: "current", behind: 0, current: "bbb" }, null, T0);
  assert.equal(isFinished(true, cur), true);
  assert.equal(isFinished(false, cur), false);
  assert.equal(isFinished(true, deriveProgress({ ...base, state: "updating", stage: "restarting" }, null, T0)), false);
});
