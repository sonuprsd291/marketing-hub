import test from "node:test";
import assert from "node:assert/strict";
import { movedTo, movedMessage, MOVED_PREFIX } from "../lib/onpage/verify.ts";

test("same page is not a move (protocol, www, slash, query ignored)", () => {
  assert.equal(movedTo("https://ex.com/a/", "https://ex.com/a/?dbs_verify=1"), null);
  assert.equal(movedTo("https://ex.com/a/", "https://www.ex.com/a"), null);
  assert.equal(movedTo("http://ex.com/A/", "https://ex.com/a/"), null);
  assert.equal(movedTo("https://ex.com/a/", null), null);
  assert.equal(movedTo("https://ex.com/a/", ""), null);
});

test("redirect to another page is reported without the cache-buster", () => {
  assert.equal(movedTo("https://ex.com/dairy-in-gabletop-pak/", "https://ex.com/?dbs_verify=123"), "https://ex.com/");
  assert.equal(movedTo("https://ex.com/long-old-post/", "https://ex.com/short/"), "https://ex.com/short/");
});

test("moved message is recognisable", () => {
  assert.ok(movedMessage("https://ex.com/").startsWith(MOVED_PREFIX));
});
