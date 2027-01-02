/** Which clicks and views in Google's Shopping report belong to which product (lib/merchant-views-rules.ts). What can't be told is unknown, not 0. Every id here is made up. */
import test from "node:test";
import assert from "node:assert/strict";
import { unknownViews, viewsPerProduct } from "../lib/merchant-views-rules.ts";

const ONE = "shopify_IN_1_1", TWO = "shopify_IN_1_2", THREE = "shopify_IN_2_1", LIST = [ONE, TWO, THREE], lower = (id) => id.toLowerCase();
/** What each product on the list gets, from a report of clicks by the id Google wrote there: ten views for each click. */
const match = (ids, report, seen) => [...viewsPerProduct(ids, new Map(Object.entries(report).map(([id, clicks]) => [id, { clicks, impressions: clicks * 10 }])), seen)];
const clicks = (...a) => match(...a).map(([, v]) => v && v.clicks);

test("the same spelling: each product has its own clicks and views", () => {
  assert.deepEqual(match(LIST, { [ONE]: 3, [TWO]: 2, [THREE]: 1 }), [[ONE, { clicks: 3, impressions: 30 }], [TWO, { clicks: 2, impressions: 20 }], [THREE, { clicks: 1, impressions: 10 }]]);
});

test("other capitals in the report: the same products", () => {
  for (const write of [lower, (id) => id.toUpperCase()]) assert.deepEqual(clicks(LIST, { [write(ONE)]: 3, [write(TWO)]: 2, [write(THREE)]: 1 }), [3, 2, 1]);
  assert.deepEqual(clicks(LIST.map(lower), { [ONE]: 3, [TWO]: 2, [THREE]: 1 }), [3, 2, 1], "capitals in the report and not on the list");
  assert.deepEqual(clicks(LIST, { [ONE]: 3, [lower(ONE)]: 4, [lower(TWO)]: 2 }), [7, 2, 0], "one product written in two ways: both rows are its own");
});

test("two products whose ids differ only in capitals never get the same views", () => {
  const twins = (report, ids = ["Item-a", "Item-A", "Other"]) => clicks(ids, { other: 5, ...report });
  assert.deepEqual(twins({ "Item-a": 3, "Item-A": 1 }), [3, 1, 5], "the report keeps capitals: each has its own");
  assert.deepEqual(twins({ "Item-a": 3 }), [3, 0, 5], "and no row is no views");
  assert.deepEqual(twins({ "item-a": 4 }), [null, null, 5], "one row in lower case can be for either of them, or for both");
  assert.deepEqual(twins({ "Item-a": 3, "item-a": 1 }), [null, null, 5]);
  assert.deepEqual(twins({}), [0, 0, 5], "neither was seen");
  const plain = ["item-a", "Item-A", "Other"];
  assert.deepEqual(twins({ "item-a": 3, "Item-A": 1 }, plain), [3, 1, 5]);
  assert.deepEqual(twins({ "item-a": 4 }, plain), [null, null, 5], "also when one of the two is in lower case on the list");
  assert.deepEqual(clicks(["Item-a", "Item-A"], { "item-a": 4 }), [null, null], "and when there is no other product");
});

test("the same id twice on the list is one product, sold in two countries", () => {
  assert.deepEqual(match([ONE, ONE, TWO], { [lower(ONE)]: 3 }), [[ONE, { clicks: 3, impressions: 30 }], [TWO, { clicks: 0, impressions: 0 }]]);
});

test("a product without a row has no views, as long as others match", () => {
  assert.deepEqual(clicks(LIST, { [lower(TWO)]: 2 }), [0, 2, 0]);
  assert.deepEqual(clicks(LIST, { [lower(TWO)]: 2, "an-item-since-removed": 90 }), [0, 2, 0]);
});

test("views, and none of them for a product on the list: unknown for every one, not 0", () => {
  assert.deepEqual(clicks(LIST, { "online:en:IN:1": 3, "online:en:IN:2": 2 }), [null, null, null]);
  assert.deepEqual(clicks(LIST, { "online:en:IN:1": 3, [ONE]: 0 }), [null, null, null], "a row with no clicks and no views is no match");
  assert.deepEqual(clicks(LIST, {}, true), [null, null, null], "the account had views, and the report names no item for them");
  assert.deepEqual(clicks(LIST, { [lower(ONE)]: 3 }, true), [3, 0, 0]);
});

test("no views at all in these days: a real 0 for every product", () => {
  assert.deepEqual(clicks(LIST, {}), [0, 0, 0]);
  assert.deepEqual(clicks(LIST, {}, false), [0, 0, 0]);
  assert.deepEqual(clicks([], { [ONE]: 3 }), []);
});

test("why they are unknown, in a sentence", () => {
  assert.equal(unknownViews([3, 0, 0]), null);
  assert.match(unknownViews([null, null]), /^Shopping clicks and views per product are unknown: Google's report and its product list have no item ID in common\.$/);
  assert.equal(unknownViews([]), unknownViews([null]), "no product on the list: none that matches");
  assert.match(unknownViews([3, null, null, 0]), /^Shopping clicks and views are unknown for items whose IDs differ only in capital letters: /);
});
