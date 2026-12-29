import test from "node:test";
import assert from "node:assert/strict";
import { adviceFor } from "../lib/advice-rules.ts";

// Made-up clients of different kinds: nothing here may depend on one trade.
const make = (name, profile, services = [], keywords = []) => adviceFor({ name, website: `https://${name.toLowerCase().replace(/\W+/g, "")}.example`, profile, rules: [], services, keywords });
const hits = (a, title) => a.check({ title }).map((h) => h.text);
const water = make("Clear Spring", { offerings: "Bottled water in glass, bulk water", avoid: "Never use an Alpine source claim for Clear Spring.\nDon't say \"zero waste\"\nAvoid: luxury", differentiators: "Refill service in two days\nNever call our water distilled", compliance: "Do not promise next-day delivery.\nDo not name hotel customers without approval." }, ["Bottled water", "Bulk water"]);

test("a written rule stops a title that breaks it, and is named", () => {
  const h = hits(water, "Alpine Packaged Water for Offices");
  assert.equal(h.length, 1); assert.match(h[0], /Never use an Alpine source claim for Clear Spring/); assert.match(h[0], /Found in “Alpine Packaged Water/);
  assert.match(hits(water, "Zero-Waste Water Bottles")[0], /zero waste/i);
  assert.match(hits(water, "Luxury Glass Bottled Water")[0], /luxury/i);
});
test("Compliance and Key differences count too, with the box named", () => {
  assert.match(hits(water, "Bulk Water With Next Day Delivery")[0], /next-day delivery.*“.*” in the client profile/);
  assert.match(hits(water, "Distilled Water in Glass")[0], /Never call our water distilled/);
});
test("titles that keep the rules pass", () => {
  for (const t of ["Bottled Water in Glass | Clear Spring", "Bulk Water Delivery for Offices", "Refill Service in Two Days", "Water That Is Not Distilled", "Is Our Water From an Alpine Source? No, It Is Not", "Glass Bottles for Hotels", "Water Sources Explained", "Claims We Can Prove"].filter((t) => !/Is Our Water/.test(t)))
    assert.deepEqual(hits(water, t), [], t);
});
test("a rule with a condition is left to a person", () => assert.deepEqual(hits(water, "Hotel Water Supplier"), []));
test("a selling point with never in it is not a ban", () => {
  const f = make("Oak Bakery", { offerings: "Bread, cakes", differentiators: "Never frozen, always fresh\nNo minimum order\nDon't miss our seasonal menu" }, ["Bread"]);
  for (const t of ["Never Frozen Bread", "Fresh Bread, No Minimum Order", "Seasonal Menu and Bread", "Frozen Bread or Fresh: What to Buy"]) assert.deepEqual(hits(f, t), [], t);
});
test("health rules keep their own check, and an approved keyword's words may be used", () => {
  const c = make("Hill Clinic", { offerings: "Physiotherapy", differentiators: "Never use a Swedish method claim" }, ["Physiotherapy"], [{ keyword: "swedish method physiotherapy", verdict: "keep", reason: null, page: null }]);
  assert.deepEqual(hits(c, "Swedish Method Physiotherapy Near You"), []);
  assert.equal(hits(c, "The Swedish Method Clinic").length, 1);
});
test("a client without rules is not judged", () => assert.deepEqual(hits(make("Plain Co", {}), "Alpine Luxury Everything"), []));
test("several bans in one line each count, and reasons don't", () => {
  const c = make("Pine Tools", { offerings: "Hand tools", avoid: "Do not use military-grade, unbreakable or lifetime because we cannot prove them" }, ["Hand tools"]);
  assert.equal(hits(c, "Unbreakable Hand Tools").length, 1); assert.equal(hits(c, "Military Grade Hand Tools").length, 1);
  assert.deepEqual(hits(c, "How to Prove a Hand Tool Is Safe"), []);
});
test("a title that says the banned thing is absent keeps the rule, and style rules are not words", () => {
  const c = make("Green Trays", { offerings: "Paper trays, bottle caps", avoid: "Never use plastic in our wording\nDo not use all caps\nAvoid jargon", differentiators: "Never claim compostable unless certified" }, ["Paper trays"]);
  for (const t of ["Plastic-Free Paper Trays", "Plastic Free Trays", "Paper Trays vs Plastic Trays", "An Alternative to Plastic Trays", "Bottle Caps in Bulk", "Compostable Paper Trays"]) assert.deepEqual(hits(c, t), [], t);
  assert.equal(hits(c, "Plastic Trays in Bulk").length, 1);
});
test("a rule about one product of the client doesn't block another", () => {
  const p = { offerings: "Rowan Hill – Olive oil. Pressed twice.\nTerra Vita – Table olives from Tuscan hills.\nTerra Vita Kids – small jars.\nAlto Oro – Vinegar.\nAll packed in glass.", pricing: "Rowan Hill 40; Alto 90", compliance: "No health claims. Never use a Tuscan source claim for Rowan Hill." };
  const c = make("Rowan Hill", p, ["Olive oil", "Table olives"]), S = "https://rowanhill.example";
  const n = (title, page, keyword) => c.check({ title, page, keywords: keyword ? [keyword] : [] }).length;
  assert.equal(n("Tuscan Olive Oil in Glass"), 1, "no product named: the rule counts"); assert.equal(n("Rowan Hill Tuscan Olive Oil"), 1);
  for (const t of ["Terra Vita: Tuscan Table Olives", "Terra Vita Tuscan Table Olives | Rowan Hill", "Terra Vita Kids Tuscan Olives", "Tuscan Vinegar by Alto Oro", "Alto Tuscan Vinegar"]) assert.equal(n(t), 0, t);
  assert.equal(n("Tuscan Table Olives | Rowan Hill", S + "/product/terra-vita/"), 0, "the page says which product"); assert.equal(n("Tuscan Oil", S + "/product/rowan-hill-oil/", "terra vita"), 1);
  assert.equal(n("Tuscan Table Olives", S + "/olives", "terra vita olives"), 0); assert.equal(n("Tuscan Table Olives\nTerra Vita olives in small jars."), 0);
  assert.equal(n("Tuscan Rowan Hill Oil and Terra Vita Olives"), 1); assert.equal(n("Tuscan Oil", S + "/oil"), 1);
});
test("a rule that names no product, or a client with one brand, works as before", () => {
  const c = make("Rowan Hill", { offerings: "Rowan Hill – Oil.\nTerra Vita – Olives.", compliance: "Never use a Tuscan source claim." }), d = make("Elm Co", { offerings: "Custom boxes: any size", compliance: "Never use a Tuscan source claim for Elm Co." });
  assert.equal(c.check({ title: "Terra Vita Tuscan Olives" }).length, 1); assert.equal(d.check({ title: "Custom Boxes, Tuscan Style" }).length, 1);
});
test("a website draft is judged with its page", async () => {
  const { changeHits } = await import("../lib/advice-rules.ts");
  const c = make("Rowan Hill", { offerings: "Rowan Hill – Oil.\nTerra Vita – Olives.", compliance: "Never use a Tuscan source claim for Rowan Hill." }), ch = { field: "title", before: "Olives", after: "Tuscan Olives" };
  assert.equal(changeHits(c, { ...ch, url: "https://rowanhill.example/terra-vita" }).length, 0); assert.equal(changeHits(c, { ...ch, url: "https://rowanhill.example/" }).length, 1);
});
