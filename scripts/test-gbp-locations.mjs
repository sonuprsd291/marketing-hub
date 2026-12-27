import test from "node:test";
import assert from "node:assert/strict";
import { configOf, lifetimeRating, locationId, pickPlaces, placeLabels, placeNames, placesOf, reviewLocation, withMain } from "../lib/gbp-locations-rules.ts";

const at = (id, extra = {}) => ({ location: `accounts/1/locations/${id}`, title: "Laptop Care", address: `Road ${id}, City ${id}, State`, ...extra });

test("a link saved before branches existed reads as one location, unchanged when written back", () => {
  const old = { location: "accounts/1/locations/7", title: "Shop", address: "", placeId: "P7", rating: "4.90", reviewCount: "12" };
  const places = placesOf(old);
  assert.equal(places.length, 1);
  assert.equal(places[0].placeId, "P7");
  assert.equal(configOf(places).locations, undefined);
  assert.equal(configOf(places).rating, "4.90");
});
test("several locations round-trip, main first and in the plain fields", () => {
  const config = configOf([at(1), at(2, { error: "Suspended" }), at(3)]);
  assert.equal(config.location, at(1).location);
  assert.ok(Object.values(config).every((v) => typeof v === "string"));
  assert.deepEqual(placesOf(config).map((p) => locationId(p.location)), ["1", "2", "3"]);
  assert.equal(placesOf(config)[1].error, "Suspended");
});
test("nothing linked, broken JSON and junk entries are handled", () => {
  assert.deepEqual(placesOf(null), []);
  assert.deepEqual(placesOf({}), []);
  assert.equal(placesOf({ ...at(1), locations: "{oops" }).length, 1);
  assert.equal(placesOf({ ...at(1), locations: JSON.stringify([null, { location: "x" }, at(1), at(2), at(2)]) }).length, 2);
  assert.throws(() => configOf([]), /at least one/);
});
test("changing the selection keeps the main one and what is already known", () => {
  const now = [at(2, { rating: "4.50", reviewCount: "10" }), at(1)];
  const next = pickPlaces(now, [at(1), at(2), at(3)]);
  assert.deepEqual(next.map((p) => locationId(p.location)), ["2", "1", "3"]);
  assert.equal(next[0].rating, "4.50");
  assert.deepEqual(pickPlaces(now, [at(1), at(3)]).map((p) => locationId(p.location)), ["1", "3"]);
});
test("another location can be made the main one, but only a linked one", () => {
  assert.deepEqual(withMain([at(1), at(2), at(3)], at(3).location).map((p) => locationId(p.location)), ["3", "1", "2"]);
  assert.throws(() => withMain([at(1)], at(9).location), /isn't linked/);
});
test("branches are named by city, and by area when a city has two", () => {
  const p = (id, address) => ({ ...at(id), address });
  const names = placeNames([p(1, "12 Main Road, Delhi, Delhi"), p(2, "7 Ram Road, Thane West, Mumbai, Maharashtra"), p(3, "22 Market Lane, Dadar, Mumbai, Maharashtra")]);
  assert.deepEqual([...names.values()], ["Delhi", "Thane West, Mumbai", "Dadar, Mumbai"]);
  assert.equal([...placeLabels([at(1)]).values()][0], "Laptop Care");
  assert.equal([...placeLabels([at(1), p(2, "")]).values()][1], "Laptop Care");
  assert.equal(new Set(placeNames([p(1, "Same, Pune, MH"), p(2, "Same, Pune, MH")]).values()).size, 1); // identical addresses can't be told apart
});
test("the joint rating counts every review once", () => {
  const r = lifetimeRating([{ rating: "5.00", reviewCount: "1" }, { rating: "4.00", reviewCount: "3" }, {}]);
  assert.deepEqual(r, { avg: 4.25, n: 4 });
  assert.equal(lifetimeRating([{}]), null);
});
test("a review knows its location", () => assert.equal(reviewLocation("accounts/1/locations/7/reviews/abc"), "accounts/1/locations/7"));
