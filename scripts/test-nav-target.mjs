import test from "node:test";
import assert from "node:assert/strict";
import { navTarget } from "../lib/nav-target.ts";

const here = "https://hub.example.com/seo/rankings?client=abc";
const left = { button: 0, modifier: false };

test("in-app links to another page count as navigation", () => {
  assert.equal(navTarget("/tasks?client=abc", here, left)?.pathname, "/tasks");
  assert.equal(navTarget("/seo/rankings?client=abc&tab=x", here, left)?.search, "?client=abc&tab=x");
  assert.equal(navTarget("https://hub.example.com/ads", here, left)?.pathname, "/ads");
});

test("same page, hashes, other sites, API and special links do not", () => {
  assert.equal(navTarget("/seo/rankings?client=abc", here, left), null);
  assert.equal(navTarget("/seo/rankings?client=abc#top", here, left), null);
  assert.equal(navTarget("#section", here, left), null);
  assert.equal(navTarget("https://example.org/", here, left), null);
  assert.equal(navTarget("/api/reports/1", here, left), null);
  for (const href of ["mailto:a@b.c", "tel:123", "javascript:void(0)", "", null]) assert.equal(navTarget(href, here, left), null);
});

test("new-tab clicks, downloads and opted-out links do not", () => {
  assert.equal(navTarget("/tasks", here, { button: 1, modifier: false }), null);
  assert.equal(navTarget("/tasks", here, { button: 0, modifier: true }), null);
  assert.equal(navTarget("/tasks", here, { ...left, target: "_blank" }), null);
  assert.equal(navTarget("/tasks", here, { ...left, target: "_self" })?.pathname, "/tasks");
  assert.equal(navTarget("/tasks", here, { ...left, download: true }), null);
  assert.equal(navTarget("/tasks", here, { ...left, optOut: true }), null);
});
