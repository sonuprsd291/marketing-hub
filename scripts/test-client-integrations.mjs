/** When a saved link starts over as not read yet (lib/client-integrations-rules.ts). Saving it is tested on a real Postgres in e2e-suite-ads.mjs and e2e-linked-accounts.mjs. */
import test from "node:test";
import assert from "node:assert/strict";
import { isNewSource, pageSettings } from "../lib/client-integrations-rules.ts";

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

test("a Merchant Center or LinkedIn link starts over only when its account or page changes", () => {
  for (const [provider, id] of [["merchant", "accountId"], ["linkedin", "orgId"]]) {
    const over = (was, now) => isNewSource(provider, was, now);
    assert.equal(over({ [id]: "1", name: "One" }, { [id]: "2", name: "Two" }), true, `${provider}: another one`);
    assert.equal(over({ [id]: "1", name: "One" }, { [id]: "2", name: "One" }), true, `${provider}: another one with the same name`);
    assert.equal(over({ [id]: "1", name: "One" }, { [id]: "1", name: "One" }), false, `${provider}: the same one again`);
    assert.equal(over({ [id]: "1", name: "One" }, { [id]: "1", name: "New name" }), false, `${provider}: the same one under a new name`);
    assert.equal(over(undefined, { [id]: "1", name: "One" }), false, `${provider}: a first link`);
  }
});

test("a link that can't tell, or that keeps its figures apart by itself, never starts over", () => {
  assert.equal(isNewSource("indiamart", { forward: "1" }, { forward: "" }), false, "a key doesn't say whose account it opens");
  assert.equal(isNewSource("gbp", { location: "accounts/1/locations/1" }, { location: "accounts/1/locations/2" }), false, "figures and reviews are stored per location");
});

test("a sync that saves its own settings doesn't start its link over", () => {
  assert.equal(isNewSource("indiamart", { forward: "1", lastCall: "2026-12-01T10:00:00Z" }, { forward: "1", lastCall: "2026-12-01T10:15:00Z", pulledTo: "2026-12-01T10:15:00Z" }), false);
  assert.equal(isNewSource("linkedin", { orgId: "1", name: "Page" }, { orgId: "1", name: "Page", followers: "120" }), false);
});

test("the same LinkedIn page picked again keeps its followers, another page starts without", () => {
  const saved = { orgId: "1", name: "Page", vanity: "page", followers: "120", followersAt: "2026-12-01T01:30:00Z" };
  assert.deepEqual(pageSettings({ id: "1", name: "Page", vanity: "page" }, saved), saved);
  assert.deepEqual(pageSettings({ id: "1", name: "New name", vanity: null }, saved), { ...saved, name: "New name" });
  assert.deepEqual(pageSettings({ id: "2", name: "Other", vanity: null }, saved), { orgId: "2", name: "Other" });
  assert.deepEqual(pageSettings({ id: "1", name: "Page", vanity: "page" }), { orgId: "1", name: "Page", vanity: "page" }, "a first link");
});
