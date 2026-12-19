import test from "node:test";
import assert from "node:assert/strict";
import { feedToken, tokenMatches, importFormula } from "../lib/sheet-feed-math.ts";

test("token depends on secret, client and nonce", () => {
  const t = feedToken("s".repeat(40), "c1", "n1");
  assert.equal(t.length, 40);
  assert.notEqual(t, feedToken("s".repeat(40), "c2", "n1"));
  assert.notEqual(t, feedToken("s".repeat(40), "c1", "n2"));
  assert.notEqual(t, feedToken("x".repeat(40), "c1", "n1"));
});

test("token check", () => {
  const t = feedToken("s".repeat(40), "c1", "n1");
  assert.equal(tokenMatches(t, t), true);
  assert.equal(tokenMatches(t, t.slice(0, -1) + "0" === t ? t.slice(0, -1) + "1" : t.slice(0, -1) + "0"), false);
  assert.equal(tokenMatches(t, ""), false);
  assert.equal(tokenMatches(t, null), false);
  assert.equal(importFormula("https://hub/x?a=1"), '=IMPORTDATA("https://hub/x?a=1")');
});
