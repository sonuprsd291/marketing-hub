import test from "node:test";
import assert from "node:assert/strict";
import { toneOf, toneClass, clientHue } from "../lib/tones.ts";

test("each area keeps one colour across routes and keys", () => {
  assert.equal(toneOf("/seo"), "green");
  assert.equal(toneOf("/seo/rankings?client=x"), "green");
  assert.equal(toneOf("ads"), "orange");
  assert.equal(toneOf("/ads/google"), "orange");
  assert.equal(toneOf("paid"), "orange");
  assert.equal(toneOf("/inbox"), "amber");
  assert.equal(toneOf("approvals"), "amber");
  assert.equal(toneClass("/tasks"), "tone-violet");
  assert.equal(toneOf("/something-new"), "slate");
});

test("client hue is stable, in range and avoids yellow-green", () => {
  for (const name of ["Demo — Sunrise Botanicals", "Gable Top Pak", "NSS", "", "a"]) {
    const h = clientHue(name);
    assert.equal(h, clientHue(`  ${name.toUpperCase()} `));
    assert.ok(h >= 0 && h < 360);
    assert.ok(h < 45 || h >= 105, `hue ${h}`);
  }
  assert.notEqual(clientHue("Alpha"), clientHue("Beta"));
});
