import test from "node:test";
import assert from "node:assert/strict";
import { parseAutopilot, autopilotReady, approvalKind, failMarkerKey, digestMarkerKey, autopilotKey } from "../lib/seo-autopilot-policy.ts";

test("autopilot is off unless explicitly enabled", () => {
  const off = { approve: false, live: false }, modes = { technical: off, ctr: off, refresh: off, articles: off, links: off, products: off };
  const base = { refresh: false, gmb: false, technical: false, links: false, products: false, ideas: false, modes };
  assert.deepEqual(parseAutopilot(null), base);
  assert.deepEqual(parseAutopilot("not json"), base);
  assert.deepEqual(parseAutopilot('{"refresh":"yes","gmb":true}'), { ...base, gmb: true });
  // Auto go-live always includes auto-approve.
  assert.deepEqual(parseAutopilot('{"modes":{"ctr":{"live":true}}}').modes.ctr, { approve: true, live: true });
});
test("weekly run waits for Monday 09:00 and may catch up later in the week", () => {
  assert.equal(autopilotReady("2026-11-16", "2026-11-16", 8), false);
  assert.equal(autopilotReady("2026-11-16", "2026-11-16", 9), true);
  assert.equal(autopilotReady("2026-11-18", "2026-11-16", 2), true);
});
test("approval kinds map every automated draft type", () => {
  assert.equal(approvalKind({ type: "refresh", data: { kind: "refresh" } }), "refresh");
  assert.equal(approvalKind({ type: "ctr_rewrite", data: { kind: "ctr_rewrite" } }), "ctr");
  assert.equal(approvalKind({ type: "gmb_draft", data: { kind: "gmb" } }), "gmb");
  assert.equal(approvalKind({ type: "blog", data: { kind: "article" } }), "article");
  assert.equal(approvalKind({ type: "technical_report", data: { kind: "technical" } }), "technical");
  assert.equal(approvalKind({ type: "ad_copy", data: {} }), null);
});
test("markers are scoped per client, kind and week", () => {
  assert.notEqual(failMarkerKey("a", "refresh", "w1"), failMarkerKey("a", "gmb", "w1"));
  assert.notEqual(failMarkerKey("a", "refresh", "w1"), failMarkerKey("b", "refresh", "w1"));
  assert.notEqual(digestMarkerKey("w1"), digestMarkerKey("w2"));
  assert.ok(autopilotKey("a").endsWith(":a"));
});
