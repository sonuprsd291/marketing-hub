import test from "node:test";
import assert from "node:assert/strict";
import { canBePost, cleanBrand, cleanDesign, coverCrop, fileSlug, fitText, MAX_SCENES, mediaIdsOf, newDesign, pickVideoType, safeArea, sceneAt, textOn, totalSeconds, wrapText, DEFAULT_BRAND } from "../lib/studio-rules.ts";

const A = "b11a0d23-b727-4065-9205-2b43731c8ddd", B = "4fea2b22-6f9f-4cf8-8425-f3a9fdbdffae";
const measure = (s) => s.length * 10;

test("a design is always valid, whatever was saved", () => {
  for (const raw of [null, "x", [], { scenes: "no" }, { scenes: [null] }]) assert.equal(cleanDesign(raw, "graphic").scenes.length, 1);
  const d = cleanDesign({ size: "huge", layout: 5, brand: "red", accent: "#ABCDEF", logoId: "../etc", cta: "x".repeat(99), scenes: [{ headline: 4, seconds: 99, photoId: A }, {}] }, "video");
  assert.deepEqual([d.size, d.layout, d.brand, d.accent, d.logoId, d.cta.length], ["story", "bold", DEFAULT_BRAND.brand, "#abcdef", null, 40]);
  assert.deepEqual(d.scenes, [{ headline: "", sub: "", seconds: 8, photoId: A }, { headline: "", sub: "", seconds: 3, photoId: null }]);
  assert.equal(cleanDesign({ scenes: Array(20).fill({}) }, "video").scenes.length, MAX_SCENES);
  assert.equal(cleanDesign({ scenes: [{}, {}] }, "graphic").scenes.length, 1, "a graphic is one picture");
});

test("new pieces start with the client's brand", () => {
  const b = cleanBrand({ brand: "#112233", logoId: B }, "Gable");
  assert.deepEqual(b, { brand: "#112233", accent: DEFAULT_BRAND.accent, logoId: B, footer: "Gable" });
  assert.equal(cleanBrand({ footer: "" }, "Gable").footer, "", "a cleared name stays cleared");
  assert.equal(newDesign("video", b).scenes.length, 3);
  assert.equal(newDesign("graphic", b).logoId, B);
});

test("clean-up keeps every photo and logo a design uses", () => {
  assert.deepEqual(mediaIdsOf(cleanDesign({ logoId: A, scenes: [{ photoId: B }, { photoId: B }, {}] }, "video")), [A, B]);
  assert.deepEqual(mediaIdsOf(null), []);
});

test("only feed-size graphics can become a social post", () => {
  assert.ok(canBePost("graphic", "portrait") && canBePost("graphic", "square") && canBePost("graphic", "wide"));
  assert.ok(!canBePost("graphic", "story") && !canBePost("video", "square"));
});

test("the timeline finds the scene and holds the last frame", () => {
  const s = [{ seconds: 2 }, { seconds: 3 }];
  assert.equal(totalSeconds(s), 5);
  assert.deepEqual(sceneAt(s, -1), { index: 0, at: 0 });
  assert.deepEqual(sceneAt(s, 2), { index: 1, at: 0 });
  assert.deepEqual(sceneAt(s, 4.5), { index: 1, at: 2.5 });
  assert.deepEqual(sceneAt(s, 9), { index: 1, at: 3 });
});

test("full-screen pieces keep words clear of the app's own buttons", () => {
  assert.ok(safeArea("story").top > 0.1 && safeArea("story").bottom > 0.15);
  assert.deepEqual(safeArea("portrait"), { top: 0, bottom: 0 });
});

test("text wraps, keeps line breaks and never loses letters", () => {
  assert.deepEqual(wrapText("one two three", 70, measure), ["one two", "three"]);
  assert.deepEqual(wrapText("a\nb", 70, measure), ["a", "b"]);
  assert.deepEqual(wrapText("abcdefghij kl", 40, measure), ["abcd", "efgh", "ij", "kl"]);
  assert.deepEqual(wrapText("   ", 40, measure), []);
  const fit = fitText("word ".repeat(12), { w: 200, h: 100 }, { start: 60, min: 10, lineHeight: 1 }, (s, size) => s.length * size * 0.5);
  assert.ok(fit.size < 60 && fit.lines.length * fit.size <= 100);
  assert.equal(fitText("word ".repeat(500), { w: 50, h: 10 }, { start: 20, min: 10, lineHeight: 1 }, (s, size) => s.length * size).size, 10, "stops at the smallest size");
});

test("photos fill the box from the middle without stretching", () => {
  assert.deepEqual(coverCrop(200, 100, 50, 50), { sx: 50, sy: 0, sw: 100, sh: 100 });
  const z = coverCrop(100, 100, 50, 50, 2);
  assert.deepEqual(z, { sx: 25, sy: 25, sw: 50, sh: 50 });
});

test("text stays readable on any brand colour", () => {
  assert.equal(textOn("#16306b"), "#ffffff");
  assert.equal(textOn("#ffb020"), "#0f172a");
});

test("video prefers the MP4 that Instagram accepts, and never calls another codec MP4-ready", () => {
  assert.equal(pickVideoType(() => true).ext, "mp4");
  assert.equal(pickVideoType((t) => t.startsWith("video/webm")).ext, "webm");
  assert.equal(pickVideoType((t) => t === "video/mp4"), null, "plain mp4 can mean VP9, which Instagram rejects");
  assert.equal(pickVideoType(() => false), null);
});

test("file names are safe", () => {
  assert.equal(fileSlug("  Diwali Offer: 20% off! "), "diwali-offer-20-off");
  assert.equal(fileSlug("नमस्ते"), "content");
});
