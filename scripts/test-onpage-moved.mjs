import test from "node:test";
import assert from "node:assert/strict";
import { movedTo, movedMessage, movedRefusal, MOVED_PREFIX } from "../lib/onpage/verify.ts";

test("the same page is not a move", () => {
  for (const [from, to] of [
    ["https://ex.com/a/", "https://ex.com/a/?dbs_verify=1"], ["https://ex.com/a/", "https://www.ex.com/a"], ["http://ex.com/A/", "https://ex.com/a/"],
    ["https://ex.com", "https://ex.com/"], ["https://ex.com/caf%C3%A9", "https://ex.com/café"], ["https://ex.com/100%", "https://ex.com/100%"],
    ["https://ex.com/a", null], ["https://ex.com/a", ""], ["not a url", "https://ex.com/"],
  ]) assert.equal(movedTo(from, to), null, `${from} → ${to}`);
});

test("a language folder, a shop address or a password page is not a move", () => {
  assert.equal(movedTo("https://ex.com/products/tea", "https://ex.com/en-in/products/tea"), null);
  assert.equal(movedTo("https://ex.com/", "https://ex.com/en/"), null);
  assert.equal(movedTo("https://tea.myshopify.com/products/tea", "https://tea.com/products/tea"), null);
  assert.equal(movedTo("https://ex.com/products/tea", "https://ex.com/password"), null);
  assert.equal(movedTo("https://ex.com/a", "https://ex.com/wp-login.php?redirect_to=a"), null);
});

test("another page is a move, shown without the cache-buster", () => {
  assert.equal(movedTo("https://ex.com/old-post/", "https://ex.com/?dbs_verify=123"), "https://ex.com/");
  assert.equal(movedTo("https://ex.com/long-old-post/", "https://ex.com/short/"), "https://ex.com/short/");
  assert.equal(movedTo("https://ex.com/tea", "https://ex.com/blog/tea"), "https://ex.com/blog/tea");
  assert.equal(movedTo("https://ex.com/a", "https://other.com/a"), "https://other.com/a");
  assert.equal(movedTo("https://ex.com/products/tea", "https://ex.com/en-in/products/coffee"), "https://ex.com/en-in/products/coffee");
});

test("messages name the page to change instead", () => {
  assert.ok(movedMessage("https://ex.com/new").startsWith(`${MOVED_PREFIX} https://ex.com/new`));
  assert.match(movedRefusal("https://ex.com/old", "https://ex.com/new"), /^\/old redirects to https:\/\/ex\.com\/new/);
});
