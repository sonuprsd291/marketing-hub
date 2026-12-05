import test from "node:test";
import assert from "node:assert/strict";
import { leadSourcesLabel, sortLeadRows } from "../lib/leads-overview.ts";

test("lead sources read as plain names, Business Suite first", () => {
  assert.equal(leadSourcesLabel(["indiamart", "dbs_suite", "gbp"]), "Business Suite + IndiaMART");
  assert.equal(leadSourcesLabel(["indiamart"]), "IndiaMART");
  assert.equal(leadSourcesLabel(["gbp", "merchant"]), "Not connected");
});

test("clients with the most leads come first, ties by name", () => {
  const rows = [{ name: "B", leads: 2 }, { name: "C", leads: 9 }, { name: "A", leads: 2 }];
  assert.deepEqual(sortLeadRows(rows).map((r) => r.name), ["C", "A", "B"]);
  assert.deepEqual(rows.map((r) => r.name), ["B", "C", "A"], "doesn't change the input");
});
