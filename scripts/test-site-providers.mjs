import test from "node:test";
import assert from "node:assert/strict";
import { visibleProviders } from "../lib/site-providers.ts";

test("shows only the matching connection for each website type", () => {
  assert.deepEqual(visibleProviders("shopify"), ["shopify"]);
  assert.deepEqual(visibleProviders("wordpress"), ["wordpress"]);
  assert.deepEqual(visibleProviders("woocommerce"), ["wordpress"]);
  assert.deepEqual(visibleProviders("custom"), []);
});
test("shows both when the type is not set", () => {
  assert.deepEqual(visibleProviders(null), ["shopify", "wordpress"]);
  assert.deepEqual(visibleProviders(undefined), ["shopify", "wordpress"]);
});
test("a connected provider stays visible so it can be disconnected", () => {
  assert.deepEqual(visibleProviders("shopify", ["wordpress"]), ["shopify", "wordpress"]);
  assert.deepEqual(visibleProviders("custom", ["shopify"]), ["shopify"]);
});
