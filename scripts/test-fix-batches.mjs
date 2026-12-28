import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { batchWait, FIX_BATCH, nextBatch } from "../lib/fix-batch-rules.ts";

const rows = (kind, severity, n) => Array.from({ length: n }, (_, i) => ({ id: `${kind}${i}`, kind, severity }));
test("a batch is one problem type, worst first, never more than ten", () => {
  const b = nextBatch([...rows("missing_meta", "medium", 120), ...rows("http_error", "high", 15), ...rows("missing_alt", "low", 60)]);
  assert.equal(b.length, FIX_BATCH); assert.ok(b.every((r) => r.kind === "http_error")); assert.equal(b[0].id, "http_error0", "pages keep their order");
  assert.equal(nextBatch([...rows("missing_meta", "medium", 3), ...rows("title_long", "medium", 7)])[0].kind, "title_long", "then the biggest type");
  assert.deepEqual(nextBatch([]), []);
});
test("the next batch waits for the last one", () => {
  assert.equal(batchWait({ queued: 0, undecided: 0 }), null);
  assert.match(batchWait({ queued: 1, undecided: 0 }), /1 fix is still being prepared/);
  assert.match(batchWait({ queued: 0, undecided: 10 }), /Approve or reject/);
  assert.equal(batchWait({ queued: 0, undecided: 4 }), null);
});
test("no button or job queues everything at once", () => {
  assert.doesNotMatch(readFileSync("components/technical-seo.tsx", "utf8"), /Fix all/);
  assert.match(readFileSync("lib/seo-autopilot.ts", "utf8"), /queueNextFixes\(c\.id\)/);
});
