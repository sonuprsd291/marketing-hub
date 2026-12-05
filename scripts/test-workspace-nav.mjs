import test from "node:test";
import assert from "node:assert/strict";
import { clientLinks, clientLinkOf, reportTabOf, isReportPath, showsWorkspaceBar, REPORT_TABS, clientInitials } from "../lib/workspace-nav.ts";

const id = "11111111-2222-4333-8444-555555555555";
test("the client header only holds the client's own pages; Setup only for people who can edit clients", () => {
  assert.deepEqual(clientLinks(id, true).map((t) => t.key), ["overview", "setup"]);
  assert.deepEqual(clientLinks(id, false).map((t) => t.key), ["overview"]);
  assert.equal(clientLinks(id, true)[1].href, `/clients/${id}/edit`);
  assert.equal(clientLinkOf(`/clients/${id}`, id), "overview");
  assert.equal(clientLinkOf(`/clients/${id}/edit`, id), "setup");
  assert.equal(clientLinkOf("/seo", id), null);
});

test("report pages form one Reports area", () => {
  assert.deepEqual(REPORT_TABS.map((t) => t.key), ["client", "seo", "ads", "work"]);
  assert.equal(reportTabOf("/reports/xyz"), "client");
  assert.equal(reportTabOf("/tasks/report"), "work");
  assert.equal(reportTabOf("/tasks/abc"), null);
  assert.ok(isReportPath("/ads/reports") && !isReportPath("/ads/google"));
});

test("the bar stays out of agency-wide pages", () => {
  for (const p of ["/clients", "/clients/new", "/settings", "/settings/team", "/dashboard"]) assert.equal(showsWorkspaceBar(p), false, p);
  for (const p of ["/seo", "/tasks", `/clients/${id}`, "/reports"]) assert.equal(showsWorkspaceBar(p), true, p);
});

test("client initials are the same everywhere", () => {
  assert.equal(clientInitials("Demo — Sunrise Botanicals"), "DS");
  assert.equal(clientInitials("acme"), "A");
  assert.equal(clientInitials("  "), "•");
});

test("breadcrumbs use the same words as the menu", async () => {
  const { breadcrumbName } = await import("../lib/workspace-nav.ts");
  assert.equal(breadcrumbName("/approvals", null), "Approvals / Website changes");
  assert.equal(breadcrumbName("/seo/approvals", "SEO / To approve"), "Approvals / Website changes");
  assert.equal(breadcrumbName("/clients/abc", null), "Overview");
  assert.equal(breadcrumbName("/clients/abc/edit", null), "Client setup");
  assert.equal(breadcrumbName("/ads/reports", "Ads / Ads report"), "Reports / Ads report");
  assert.equal(breadcrumbName("/tasks/report", null), "Reports / Work report");
  assert.equal(breadcrumbName("/ads/opportunities", "Ads / Ad ideas"), "Approvals / Ad ideas");
  assert.equal(breadcrumbName("/ads/google", "Ads / Google Ads"), "Ads / Google Ads");
  assert.equal(breadcrumbName("/inbox", null), "Approvals");
  assert.equal(breadcrumbName("/something-new", null), "Something new");
});

test("old website-approval links land on the Approvals page, keeping client and message", async () => {
  const { websiteApprovalsRedirect } = await import("../lib/workspace-nav.ts");
  assert.equal(websiteApprovalsRedirect({}), "/inbox?tab=website");
  assert.equal(websiteApprovalsRedirect({ client: "c1", ok: "Saved", tab: "x" }), "/inbox?client=c1&ok=Saved&tab=website");
});
