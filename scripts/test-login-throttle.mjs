import test from "node:test";
import assert from "node:assert/strict";
import { isLocked, recordFailure, clearFailures } from "../lib/login-throttle.ts";
test("locks after 5 failures, expires after 15 min, clears on success", () => {
  const k = "t:1", t0 = 1_000_000;
  for (let i = 0; i < 4; i++) recordFailure(k, t0 + i);
  assert.equal(isLocked(k, t0 + 10), false);
  recordFailure(k, t0 + 5);
  assert.equal(isLocked(k, t0 + 10), true);
  assert.equal(isLocked(k, t0 + 16 * 60 * 1000), false);
  clearFailures(k);
  assert.equal(isLocked(k, t0 + 10), false);
});
