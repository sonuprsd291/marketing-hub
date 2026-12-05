import test from "node:test";
import assert from "node:assert/strict";
import { SETUP_TABS, SETUP_SECTIONS, setupTabFor } from "../lib/client-setup-tabs.ts";

test("client setup has four tabs in a fixed order", () => {
  assert.deepEqual(SETUP_TABS.map((t) => t.id), ["profile", "connections", "automation", "delete"]);
});

test("old #links open the tab that holds the section", () => {
  const cases = { "#business": "profile", "#reporting": "profile", "#onboarding": "profile", "#channels": "connections", "#site-connections": "connections", "#lead-sources": "connections", "#onpage-routes": "connections",
    "#autopilot": "automation", "#paid-autopilot": "automation", "#paid-limits": "automation", "#alert-thresholds": "automation", "#automation": "automation", "#danger": "delete" };
  for (const [hash, tab] of Object.entries(cases)) assert.equal(setupTabFor(hash), tab, hash);
});

test("tab ids open themselves; unknown or empty hashes open Profile", () => {
  assert.equal(setupTabFor("#connections"), "connections");
  assert.equal(setupTabFor("delete"), "delete");
  assert.equal(setupTabFor(""), "profile");
  assert.equal(setupTabFor("#nope"), "profile");
});

test("every section is on a real tab and listed once", () => {
  const ids = SETUP_SECTIONS.map((s) => s[0]);
  assert.equal(new Set(ids).size, ids.length);
  for (const [, , tab] of SETUP_SECTIONS) assert.ok(SETUP_TABS.some((t) => t.id === tab), tab);
});
