import test from "node:test";
import assert from "node:assert/strict";
import { isStale, otherPages, pageAddress } from "../lib/page-address.ts";

test("a picked or typed page becomes a full address", () => {
  const s = "https://shop.example";
  assert.equal(pageAddress("  ", s), null);
  assert.equal(pageAddress("https://shop.example/a?b=1", s), "https://shop.example/a?b=1");
  assert.equal(pageAddress("/about", s), "https://shop.example/about"); assert.equal(pageAddress("/about", "shop.example"), "https://shop.example/about");
  assert.equal(pageAddress("shop.example/about", s), "https://shop.example/about");
  for (const x of ["about us", "about", "//other.example/x", "javascript:alert(1)", "https://"]) assert.throws(() => pageAddress(x, s), /isn't a page address/, x);
  assert.throws(() => pageAddress("/about", null), /isn't a page address/);
});
test("the chosen page is never listed twice", () => {
  assert.deepEqual(otherPages(["https://www.a.example/x/", "https://a.example/y"], "https://a.example/x"), ["https://a.example/y"]);
  assert.equal(otherPages(["https://a.example/x"], "").length, 1);
});
test("a list older than a day is reread", () => {
  const now = Date.parse("2026-12-23T10:00:00Z");
  assert.equal(isStale(null, now), true); assert.equal(isStale("2026-12-23T01:00:00Z", now), false); assert.equal(isStale("2026-12-21T01:00:00Z", now), true);
});
