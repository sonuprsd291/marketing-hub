import test from "node:test";
import assert from "node:assert/strict";
import { wordCount, placeholders, shopWording, draftProblems, thinDraftSchema } from "../lib/thin-content-policy.ts";

const body = (n) => "## What it is\n" + "Clean drinking water for offices and homes. ".repeat(n);
const draft = (markdown) => thinDraftSchema.parse({ title: "Packaged drinking water supplier", description: "x".repeat(130), h1: "Packaged drinking water", markdown, steps: ["Paste the body into the page editor."] });

test("word count ignores [ADD] markers", () => assert.equal(wordCount("Bottles in 500 ml [ADD: minimum order quantity] sizes"), 5));
test("placeholders are listed once, in order", () => assert.deepEqual(placeholders("[ADD: MOQ] a [ADD: delivery area] b [ADD: MOQ]"), ["MOQ", "delivery area"]));
test("shop wording is caught on a normal page", () => assert.deepEqual(shopWording("Buy Now and Add to Cart"), ["buy now", "add to cart"]));
test("a long structured draft passes", () => assert.deepEqual(draftProblems(draft(body(80)), 198), []));
test("short draft fails", () => assert.match(draftProblems(draft(body(12)), 198).join(" "), /only \d+ words/));
test("draft must be longer than the current page", () => assert.match(draftProblems(draft(body(80)), 900).join(" "), /longer than the current page/));
test("H1 in body and missing H2 are rejected", () => {
  const p = draftProblems(draft("# Title\n" + "Clean drinking water for offices. ".repeat(100)), 100).join(" ");
  assert.match(p, /H2 sections/); assert.match(p, /H1 inside the body/);
});
test("ecommerce wording is rejected", () => assert.match(draftProblems(draft(body(80) + "\nBuy now."), 100).join(" "), /not a shop page/));
