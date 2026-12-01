import test from "node:test";
import assert from "node:assert/strict";
import { isStaleBuildError } from "../lib/stale-build.ts";

test("errors from a tab opened before a redeploy are recognised", () => {
  assert.ok(isStaleBuildError(Object.assign(new Error("x"), { name: "UnrecognizedActionError" })));
  assert.ok(isStaleBuildError(new Error('Server Action "7f3a" was not found on the server.')));
  assert.ok(isStaleBuildError(new Error("Failed to find Server Action \"abc\". This request might be from an older or newer deployment.")));
  assert.ok(isStaleBuildError(Object.assign(new Error("Loading chunk 123 failed."), { name: "ChunkLoadError" })));
});

test("ordinary errors are not treated as a redeploy", () => {
  assert.ok(!isStaleBuildError(new Error("Only waiting changes can be rejected.")));
  assert.ok(!isStaleBuildError(null));
  assert.ok(!isStaleBuildError("Server Action"));
});
