import test from "node:test";
import assert from "node:assert/strict";
import { canRestoreMedia, replacementProblem, neededSize, MAX_REPLACEMENT_BYTES, pagePath, byUse } from "../lib/missing-media-rules.ts";

test("only plugin 1.5 or later can restore images", () => {
  assert.equal(canRestoreMedia("1.4.0"), false); assert.equal(canRestoreMedia("1.5.0"), true);
  assert.equal(canRestoreMedia("2.0"), true); assert.equal(canRestoreMedia(null), false); assert.equal(canRestoreMedia("abc"), false);
});
test("uploads must be a real image type within the size limit", () => {
  assert.equal(replacementProblem({ size: 1000, type: "image/png", name: "a.png" }), null);
  assert.match(replacementProblem({ size: 0, type: "image/png", name: "a.png" }), /Choose an image/);
  assert.match(replacementProblem({ size: 1000, type: "image/svg+xml", name: "a.svg" }), /JPEG, PNG, WebP or GIF/);
  assert.match(replacementProblem({ size: MAX_REPLACEMENT_BYTES + 1, type: "image/jpeg", name: "a.jpg" }), /larger than 9 MB/);
});
test("tells the size to upload", () => { assert.equal(neededSize({ width: 2560, height: 1707 }), "2560 × 1707 px or larger"); assert.equal(neededSize({ width: 0, height: 0 }), "Any size"); });
test("shows the page address without the domain", () => {
  assert.equal(pagePath("https://example.com/products/burger-box/"), "/products/burger-box/");
  assert.equal(pagePath("https://example.com"), "/"); assert.equal(pagePath("https://example.com/?p=12"), "/?p=12");
  assert.equal(pagePath("https://example.com/%E0%A4%95/"), "/क/"); assert.equal(pagePath("not a url"), "not a url");
});
test("images on the most pages come first, unused and unknown after, otherwise in order", () => {
  const r = byUse([{ id: 1, uses: 0 }, { id: 2 }, { id: 3, uses: 2 }, { id: 4, uses: 1 }, { id: 5, uses: 2 }]);
  assert.deepEqual(r.map((m) => m.id), [3, 5, 4, 1, 2]);
});
