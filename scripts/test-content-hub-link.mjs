import test from "node:test";
import assert from "node:assert/strict";
import { hubLink, kindOfFormat, realDay, requestState } from "../lib/content-hub-rules.ts";
import { FORMATS } from "../lib/social-ideas-math.ts";

test("only a Content Hub address on the person's own computer becomes a link", () => {
  assert.equal(hubLink("http://localhost:4310/go/r12"), "http://localhost:4310/go/r12");
  for (const x of ["javascript:alert(1)", "https://evil.test/go/r1", "http://localhost:4310/api/x", "http://localhost:4310/go/r1?x=1", "http://localhost:4310@evil.test/go/r1", "", null, undefined]) assert.equal(hubLink(x), null, String(x));
});
test("days must exist", () => { assert.equal(realDay("2027-02-28"), "2027-02-28"); for (const x of ["2027-02-30", "28-02-2027", "", null]) assert.equal(realDay(x), null); });
test("every idea format has a kind", () => assert.deepEqual(FORMATS.map(kindOfFormat), ["reel", "carousel", "picture", "story"]));
test("a request says what became of it", () => {
  const items = new Map([["a", { stage: "check" }]]);
  assert.equal(requestState({ status: "open", itemRef: null }, items), "Waiting for Content Hub");
  assert.equal(requestState({ status: "taken", itemRef: "a" }, items), "To check in Content Hub");
  assert.equal(requestState({ status: "taken", itemRef: "b" }, items), "Archived or deleted in Content Hub");
});
