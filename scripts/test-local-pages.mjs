import test from "node:test";
import assert from "node:assert/strict";
import { MAX_SHARED, branchPages, cityOf, cityPages, pagesNaming, servedCities, sharedWording } from "../lib/local-pages-rules.ts";

const site = "https://care.example", u = (p) => `https://www.care.example${p}`;
const pages = [u("/"), u("/blog/laptop-repair-pune-tips"), u("/laptop-repair-pune"), u("/locations/thane-west/"), u("/services/screen-repair")];
const b = (location, address, website = u("/"), status = 200) => ({ location, label: location, address, website, status });

test("a place's own page is found by its address, never an article or part of another word", () => {
  assert.deepEqual(pagesNaming("Pune", pages), [u("/laptop-repair-pune")]);
  assert.deepEqual(pagesNaming("Thane West", pages), [u("/locations/thane-west/")]);
  assert.deepEqual(pagesNaming("Repa", pages), []); assert.deepEqual(pagesNaming("", pages), []);
  assert.equal(cityOf("22 Market Lane, Dadar, Mumbai, Maharashtra"), "Mumbai");
});
test("each branch: linked, exists, shared or missing", () => {
  const r = branchPages([b("1", "1 Road, Pune, Maharashtra"), b("2", "7 Ram Road, Thane West, Mumbai, Maharashtra"), b("3", "2 Lane, Delhi, Delhi", u("/delhi?utm_source=google")), b("4", "4 Lane, Dadar, Mumbai, Maharashtra"), b("5", "Vadodara, Gujarat", u("/gone"), 404)], pages, site);
  assert.deepEqual(r.map((x) => x.state), ["exists", "exists", "linked", "missing", "missing"]);
  assert.equal(r[2].page, u("/delhi")); assert.equal(r[1].page, u("/locations/thane-west/"));
  const same = branchPages([b("1", "A, Delhi, Delhi", u("/contact")), b("2", "B, Agra, Uttar Pradesh", "https://care.example/contact/")], pages, site);
  assert.deepEqual(same.map((x) => x.state), ["shared", "shared"]);
  // Two branches in one city can't both claim the city's page.
  assert.deepEqual(branchPages([b("1", "1 Road, Pune, Maharashtra"), b("2", "9 Road, Pune, Maharashtra")], pages, site).map((x) => x.state), ["missing", "missing"]);
});
test("cities served: no countries, states, sentences or branch cities", () => {
  assert.deepEqual(servedCities(["Pune, Mumbai and Nashik", "India; Maharashtra", "No export. We serve offices in every large town of the region", "pune"], ["Mumbai"]), ["Pune", "Nashik"]);
  assert.deepEqual(cityPages([{ city: "Nashik", searches: 90 }, { city: "Pune", searches: 400 }, { city: "Surat", searches: 5 }], pages).map((c) => [c.city, !!c.page]), [["Nashik", false], ["Pune", true]]);
});
test("a page that only swaps the city name counts as a copy", () => {
  const text = (city, n) => `Laptop repair in ${city} for homes and offices. Our team checks the device, tells you the price first and repairs it after you agree. ${n} branches help customers every day.`;
  assert.equal(sharedWording(text("Navi Mumbai", 3), text("Pune", 5), ["Pune", "Navi Mumbai"]), 1);
  assert.ok(sharedWording("The Pune branch sits beside the station, with two hours of free parking and a waiting room for people who need the laptop back the same evening.", text("Delhi", 2), ["Pune", "Delhi"]) < MAX_SHARED);
  assert.equal(sharedWording("", "x", []), 0);
});
