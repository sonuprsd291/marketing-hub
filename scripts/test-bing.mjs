import test from "node:test";
import assert from "node:assert/strict";
import { bingDate, hostOf, matchSite } from "../lib/integrations/bing.ts";

test("Bing dates parse from the .NET format", () => {
  assert.equal(bingDate("/Date(1700000000000)/"), "2023-11-14");
  assert.equal(bingDate("/Date(1700000000000-0700)/"), "2023-11-14");
  assert.equal(bingDate("nonsense"), null);
});
test("sites match a client website by host, ignoring www and scheme", () => {
  const sites = [{ url: "https://www.gabletoppak.com/", verified: true }, { url: "https://other.com/", verified: true }];
  assert.equal(hostOf("gabletoppak.com"), "gabletoppak.com");
  assert.equal(matchSite(sites, "https://gabletoppak.com/page")?.url, "https://www.gabletoppak.com/");
  assert.equal(matchSite(sites, "https://nomatch.com"), null);
  assert.equal(matchSite(sites, ""), null);
});
