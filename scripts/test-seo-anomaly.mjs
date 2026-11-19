import test from "node:test";
import assert from "node:assert/strict";
import { detectImpressionSpike } from "../lib/seo-anomaly.ts";
const day = (i, impressions, clicks) => ({ date: new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10), impressions, clicks });
test("flags impressions 3.5x with flat clicks", () => {
  const p = [...Array.from({ length: 30 }, (_, i) => day(i, 1500, 10)), ...Array.from({ length: 7 }, (_, i) => day(30 + i, 5300, 10))];
  const r = detectImpressionSpike(p);
  assert.equal(r.spike, true); assert.ok(r.ratio > 3);
});
test("does not flag when clicks grow with impressions", () => {
  const p = [...Array.from({ length: 30 }, (_, i) => day(i, 1500, 10)), ...Array.from({ length: 7 }, (_, i) => day(30 + i, 5300, 40))];
  assert.equal(detectImpressionSpike(p).spike, false);
});
test("ignores short history and tiny sites", () => {
  assert.equal(detectImpressionSpike(Array.from({ length: 10 }, (_, i) => day(i, 9000, 1))).spike, false);
  assert.equal(detectImpressionSpike(Array.from({ length: 40 }, (_, i) => day(i, i > 32 ? 300 : 20, 1))).spike, false);
});
