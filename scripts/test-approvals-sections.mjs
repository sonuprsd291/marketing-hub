import { test } from "node:test";
import assert from "node:assert/strict";
import { INBOX_SECTIONS, sectionOffered } from "../lib/inbox-sections.ts";

test("Approvals holds only things that go live", () => {
  assert.deepEqual(INBOX_SECTIONS.map((s) => s.tab), ["website", "paid-changes", "reports", "reviews", "profile", "social", "creators"]);
  assert.ok(INBOX_SECTIONS.every((s) => s.kind === "approve"), "ideas live in Ideas, not Approvals");
});

test("review replies are approved from Local, and only for SEO clients", () => {
  const reviews = INBOX_SECTIONS.find((s) => s.tab === "reviews");
  assert.equal(reviews.href, "/local?part=reviews#gbp-reviews");
  assert.equal(sectionOffered(reviews, ["seo"]), true);
  assert.equal(sectionOffered(reviews, ["meta_ads"]), false);
  assert.equal(sectionOffered(reviews, null), true);
});
