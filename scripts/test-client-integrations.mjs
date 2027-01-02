/** When a saved link starts over as not read yet (lib/client-integrations-rules.ts). Saving it is tested on a real Postgres in e2e-suite-ads.mjs, e2e-link-source.mjs and e2e-indiamart.mjs. */
import test from "node:test";
import assert from "node:assert/strict";
import { isNewSource, withNotes } from "../lib/client-integrations-rules.ts";

const CRM = { url: "https://crm.example.com" }, MOVED = { url: "https://crm.example.org" };

test("a Business Suite link starts over only when its address changes", () => {
  const over = (was, now) => isNewSource("dbs_suite", was, now);
  assert.equal(over(CRM, MOVED), true, "another address");
  assert.equal(over({ ...CRM, label: "Sales" }, { ...MOVED, label: "Sales" }), true, "another address under the same label");
  assert.equal(over(CRM, { ...CRM }), false, "the same address with a new key: a key is not part of the settings");
  assert.equal(over(CRM, { ...CRM, label: "Sales" }), false, "the same address with a label");
  assert.equal(over({ ...CRM, label: "Sales" }, { ...CRM, label: "Service" }), false, "the same address with a new label");
  assert.equal(over({ ...CRM, label: "Sales" }, CRM), false, "the same address without its label");
  assert.equal(over(undefined, CRM), false, "a first link: nothing was read yet");
});

test("a Merchant Center or LinkedIn link starts over only when it is another account or page", () => {
  for (const [provider, key] of [["merchant", "accountId"], ["linkedin", "orgId"]]) {
    const over = (was, now) => isNewSource(provider, was, now), ONE = { [key]: "1001", name: "One" }, TWO = { [key]: "1002", name: "Two" };
    assert.equal(over(ONE, TWO), true, `${provider}: another one`);
    assert.equal(over(ONE, { ...TWO, name: "One" }), true, `${provider}: another one under the same name`);
    assert.equal(over(ONE, { ...ONE }), false, `${provider}: the same one again`);
    assert.equal(over(ONE, { ...ONE, name: "New name" }), false, `${provider}: the same one under a new name`);
    assert.equal(over(undefined, ONE), false, `${provider}: a first link, nothing was read yet`);
  }
});

test("the followers stay with the page they were read from", () => {
  const ONE = { orgId: "1001", name: "One" }, TWO = { orgId: "1002", name: "Two" }, noted = { followers: "900", followersAt: "2026-12-01T10:00:00Z" };
  assert.deepEqual(withNotes("linkedin", { ...ONE, ...noted }, ONE), { ...ONE, ...noted }, "the same page again");
  assert.deepEqual(withNotes("linkedin", { ...ONE, ...noted }, { ...ONE, name: "New name" }), { ...ONE, ...noted, name: "New name" });
  assert.deepEqual(withNotes("linkedin", { ...ONE, ...noted }, { ...ONE, followers: "901" }), { ...ONE, ...noted, followers: "901" }, "a newer count");
  assert.deepEqual(withNotes("linkedin", { ...ONE, ...noted }, TWO), TWO, "another page");
  assert.deepEqual(withNotes("linkedin", ONE, ONE), ONE, "nothing noted yet");
  assert.deepEqual(withNotes("linkedin", undefined, ONE), ONE, "a first link");
  // What a person leaves out of the other settings is meant to go
  assert.deepEqual(withNotes("dbs_suite", { ...CRM, label: "Sales" }, CRM), CRM);
  assert.deepEqual(withNotes("merchant", { accountId: "1001", name: "One" }, { accountId: "1001", name: "New name" }), { accountId: "1001", name: "New name" });
});

test("an IndiaMART link starts over only for another account (formSettings in lib/indiamart-rules.ts)", () => {
  const first = { accountAt: "2026-06-01T10:00:00Z", keyAt: "2026-06-01T10:00:00Z" };
  assert.equal(isNewSource("indiamart", first, { accountAt: "2026-12-01T10:00:00Z", keyAt: "2026-12-01T10:00:00Z" }), true);
  assert.equal(isNewSource("indiamart", first, { ...first, keyAt: "2026-12-01T10:00:00Z" }), false, "a renewed key");
  assert.equal(isNewSource("indiamart", { forward: "1" }, { forward: "1", keyAt: "2026-12-01T10:00:00Z" }), false, "a renewed key of a link from before this was kept");
});

test("a sync that saves its own settings doesn't start its link over", () => {
  assert.equal(isNewSource("indiamart", { forward: "1", lastCall: "2026-12-01T10:00:00Z" }, { forward: "1", lastCall: "2026-12-01T10:15:00Z", pulledTo: "2026-12-01T10:15:00Z" }), false);
  assert.equal(isNewSource("linkedin", { orgId: "1", name: "Page" }, { orgId: "1", name: "Page", followers: "120" }), false);
});
