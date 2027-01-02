import test from "node:test";
import assert from "node:assert/strict";
import { addServices, hideName, pickPlace } from "../lib/mcp-local-rules.ts";

const P = [{ id: "1", label: "Care · Delhi", short: "Delhi", address: "1 Main Road, Delhi" }, { id: "2", label: "Care · Thane", short: "Thane", address: "2 Ram Road, Mumbai" }, { id: "3", label: "Care · Dadar", short: "Dadar", address: "3 Lane, Mumbai" }];
test("a branch is named, never guessed", () => {
  assert.equal(pickPlace(P, "2", true).id, "2"); assert.equal(pickPlace(P, "delhi", true).id, "1"); assert.equal(pickPlace(P, "ram road", true).id, "2");
  assert.throws(() => pickPlace(P, "mumbai", true), /More than one/); assert.throws(() => pickPlace(P, "Pune", true), /No linked location/); assert.throws(() => pickPlace(P, "·", true), /No linked location/);
  assert.throws(() => pickPlace(P, undefined, true), /Say which location/); assert.equal(pickPlace(P, undefined, false).id, "1"); assert.equal(pickPlace(P.slice(1, 2), undefined, true).id, "2");
  assert.throws(() => pickPlace([], undefined, false), /No Google Business Profile/);
});
test("a reviewer's name is hidden, other words stay", () => {
  assert.equal(hideName("Thank you, Asha! Glad ashan helped, asha.", "Asha Rao"), "Thank you, [name]! Glad ashan helped, [name].");
  assert.equal(hideName("Dear Asha Rao, thanks", "Asha Rao"), "Dear [name], thanks"); assert.equal(hideName("धन्यवाद राहुल जी", "राहुल"), "धन्यवाद [name] जी");
  assert.equal(hideName("Good work. Ramesh", "K.Ramesh"), "Good work. [name]"); assert.equal(hideName("Good work. Asha", "asha.rao98"), "Good work. [name]");
  assert.equal(hideName("Thanks", null), "Thanks"); assert.equal(hideName("a (b", "("), "a (b");
});
test("typed services never drop one that is already there", () => {
  assert.equal(addServices("Screen repair | Old text\nData recovery", "screen repair | New text\nBattery change | Same day"), "screen repair | New text\nData recovery\nBattery change | Same day");
});
