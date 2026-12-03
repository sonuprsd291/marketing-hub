import test from "node:test";
import assert from "node:assert/strict";
import { looksLikeRestart } from "../lib/restart-error.ts";

test("update/restart errors are recognised; real server errors are not", () => {
  for (const m of ["Failed to fetch", "NetworkError when attempting to fetch resource.", "Load failed", "Connection closed.",
    "Loading chunk 4821 failed.", "Failed to fetch dynamically imported module: /_next/static/chunks/x.js",
    "Failed to find Server Action \"7f3a\". This request might be from an older or newer deployment."]) {
    assert.equal(looksLikeRestart({ message: m }), true, m);
  }
  assert.equal(looksLikeRestart({ name: "ChunkLoadError", message: "x" }), true);
  // Server Component errors carry a digest: always a real error
  assert.equal(looksLikeRestart({ message: "Failed to fetch", digest: "123" }), false);
  assert.equal(looksLikeRestart({ message: "Cannot read properties of undefined" }), false);
  assert.equal(looksLikeRestart(null), false);
});
