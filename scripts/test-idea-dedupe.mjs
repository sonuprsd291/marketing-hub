import test from "node:test";
import assert from "node:assert/strict";
import { freshIdeas, ideaKeys, normPage, normTitle } from "../lib/idea-dedupe.ts";

test("pages and titles are compared loosely", () => {
  assert.equal(normPage("https://www.site.com/Dairy/?utm=x#top"), "site.com/dairy");
  assert.equal(normPage("http://site.com/dairy"), "site.com/dairy");
  assert.equal(normTitle("New title & meta for /dairy-in-gabletop-pak/"), "dairy in gabletop pak");
  assert.equal(normTitle("Rewrite title and meta: /dairy-in-gabletop-pak"), "dairy in gabletop pak");
  assert.equal(normTitle("The Rise of Custom Branded Water!"), "the rise of custom branded water");
});

test("an idea for a page already in the list is not added again, whatever it is called", () => {
  const existing = [{ type: "ctr_fix", title: "New title & meta for /dairy/", data: { page: "https://site.com/dairy/" } }];
  const fresh = freshIdeas([
    { type: "channel_opportunity", title: "Improve CTR on the dairy page", data: { page: "https://www.site.com/dairy", tool: "ctr" } },
    { type: "channel_opportunity", title: "Refresh the cartons guide", data: { page: "https://site.com/cartons" } },
  ], existing);
  assert.deepEqual(fresh.map((f) => f.title), ["Refresh the cartons guide"]);
});

test("the same article topic is not suggested twice, by either generator", () => {
  const existing = [{ type: "blog", title: "How Sponsored Water Advertising Can Boost Your Brand", data: {} }];
  const fresh = freshIdeas([
    { type: "channel_opportunity", title: "How sponsored water advertising can boost your brand.", data: { tool: "article" } },
    { type: "blog", title: "Custom branded water for hotels", data: {} },
  ], existing);
  assert.deepEqual(fresh.map((f) => f.title), ["Custom branded water for hotels"]);
});

test("repeats inside one batch are kept once", () => {
  const batch = [
    { type: "blog", title: "Water for events", data: {} },
    { type: "blog", title: "Water for Events!", data: {} },
    { type: "ctr_fix", title: "New title & meta for /a/", data: { page: "https://s.com/a" } },
    { type: "refresh", title: "Refresh /a", data: { page: "https://s.com/a/" } },
  ];
  assert.deepEqual(freshIdeas(batch, []).map((f) => f.title), ["Water for events", "New title & meta for /a/"]);
});

test("ideas without a page are known by topic only", () => {
  assert.deepEqual(ideaKeys({ type: "blog", title: "Hello", data: null }), ["topic:hello"]);
  assert.deepEqual(ideaKeys({ type: "ctr_fix", title: "x", data: { page: "https://s.com/a" } }), ["topic:x", "page:s.com/a"]);
});
