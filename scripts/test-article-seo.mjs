import test from "node:test";
import assert from "node:assert/strict";
import { articleSeo, fitText, firstParagraph, slugify } from "../lib/article-seo.ts";

test("uses the writer's SEO title, description and slug", () => {
  const r = articleSeo({ title: "Long article title", html: "<p>x</p>", seoTitle: "PLA Bottles for Hotels", metaDescription: "Why hotels switch to PLA bottles.", slug: "pla-bottles-hotels" });
  assert.deepEqual(r, { seoTitle: "PLA Bottles for Hotels", metaDescription: "Why hotels switch to PLA bottles.", slug: "pla-bottles-hotels" });
});
test("falls back to the title and the first paragraph", () => {
  const html = "<h2>Intro</h2><p>Short.</p><p>Plant-based PLA bottles give hotels a way to serve water without PET, and guests notice the difference straight away when they check in.</p>";
  const r = articleSeo({ title: "How Plant-Based PLA Bottles Help Luxury Hotels Cut Plastic Waste Across India", html });
  assert.ok(r.seoTitle.length <= 60 && !/\s$/.test(r.seoTitle));
  assert.match(r.metaDescription, /^Plant-based PLA bottles/); assert.ok(r.metaDescription.length <= 155);
  assert.equal(r.slug, "how-plant-based-pla-bottles-help-luxury-hotels-cut-plastic-waste-across-india");
});
test("a bad slug from the writer is replaced", () => assert.equal(articleSeo({ title: "Café Guide 2026", html: "", slug: "Bad Slug!" }).slug, "cafe-guide-2026"));
test("text is cut at a word boundary", () => { assert.equal(fitText("one two three four", 9), "one two"); assert.equal(slugify("  A — B  "), "a-b"); });
test("first paragraph skips headings and short lines in Markdown", () => assert.match(firstParagraph("# Title\n\nToo short\n\nThis paragraph is long enough to describe what the whole article is about for search."), /^This paragraph/));
