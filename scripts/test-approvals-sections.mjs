import { test } from "node:test";
import assert from "node:assert/strict";
import { APPROVAL_GROUPS, INBOX_SECTIONS, approvalGroups, sectionOffered } from "../lib/inbox-sections.ts";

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

test("every section sits in exactly one category", () => {
  assert.deepEqual(APPROVAL_GROUPS.flatMap((g) => g.tabs).sort(), INBOX_SECTIONS.map((s) => s.tab).sort());
});

test("a category adds up its sections and opens on the one with something waiting", () => {
  const n = { profile: 3, social: 2, creators: 1 };
  const all = approvalGroups(null, (t) => n[t] ?? 0);
  assert.deepEqual(all.map((g) => [g.label, g.n, g.open]), [["Website", 0, "website"], ["Google profile", 3, "profile"], ["Social media", 3, "social"], ["Ads", 0, "paid-changes"], ["Reports", 0, "reports"]]);
  assert.deepEqual(approvalGroups(["meta_ads"], () => 0).map((g) => g.key), ["ads", "reports"], "only what the client buys");
});
