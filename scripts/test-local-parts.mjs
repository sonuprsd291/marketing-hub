import test from "node:test";
import assert from "node:assert/strict";
import { LOCAL_GROUPS, localNext, localPageName, localPart, localPlace } from "../lib/local-parts.ts";

test("old addresses still open the right page", () => {
  for (const p of ["profile", "photos", "posts", "products", "reviews", "searches", "pages"]) assert.equal(localPart(p, false, false), p);
  assert.equal(localPart(null, false, false), "overview"); assert.equal(localPart("nonsense", false, true), "overview");
  assert.equal(localPart(undefined, true, false), "posts", "links to a step of the older writing tool"); assert.equal(localPart("reviews", true, false), "reviews");
});
test("map ranking opens only with live results", () => { assert.equal(localPart("map", false, false), "overview"); assert.equal(localPart("map", false, true), "map"); });
test("every page has one name, one address and a short text", () => {
  const all = LOCAL_GROUPS.flatMap((g) => g.parts);
  for (const k of ["key", "label"]) assert.equal(new Set(all.map((p) => p[k])).size, all.length);
  for (const p of all) assert.ok(p.text.length > 20 && p.text.length < 130, p.key);
  assert.equal(localPlace("competitors").group.key, "reviews"); assert.equal(localPlace("overview"), null);
  assert.equal(localPageName("competitors"), "Local / Reviews / Competitors"); assert.equal(localPageName("overview"), "Local / Overview");
});
test("next step: approvals first, then reviews, then the profile", () => {
  const none = { details: 0, photos: 0, posts: 0 }, fix = { title: "No hours", todo: "Add them.", branch: "Pune", loc: "2", edit: "hours" };
  assert.deepEqual([localNext({ drafts: { ...none, photos: 1 }, replies: 3, fixes: [fix] })].map((n) => [n.title, n.part, n.hash]), [["1 draft waits for approval", "photos", "waiting"]]);
  assert.equal(localNext({ drafts: { details: 1, photos: 0, posts: 2 }, replies: 0, fixes: [] }).title, "3 drafts wait for approval");
  assert.equal(localNext({ drafts: none, replies: 1, fixes: [fix] }).title, "Reply to 1 review"); assert.equal(localNext({ drafts: none, replies: 10, fixes: [] }).title, "Reply to 10 or more reviews");
  assert.deepEqual(localNext({ drafts: none, replies: 0, fixes: [fix] }), { title: "No hours", text: "Pune: Add them.", loc: "2", part: "profile", edit: "hours", hash: "hours", action: "Fix it" });
  assert.equal(localNext({ drafts: none, replies: 0, fixes: [{ ...fix, edit: undefined }] }).hash, "gbp-check");
  assert.equal(localNext({ drafts: none, replies: 0, fixes: [] }), null);
});
