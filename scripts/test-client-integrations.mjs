/** When a saved link starts over as not read yet (lib/client-integrations-rules.ts). Saving it is tested on a real Postgres in e2e-suite-ads.mjs. */
import test from "node:test";
import assert from "node:assert/strict";
import { isNewSource } from "../lib/client-integrations-rules.ts";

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

test("a sync that saves its own settings doesn't start its link over", () => {
  assert.equal(isNewSource("indiamart", { forward: "1", lastCall: "2026-12-01T10:00:00Z" }, { forward: "1", lastCall: "2026-12-01T10:15:00Z", pulledTo: "2026-12-01T10:15:00Z" }), false);
  assert.equal(isNewSource("linkedin", { orgId: "1", name: "Page" }, { orgId: "1", name: "Page", followers: "120" }), false);
});
