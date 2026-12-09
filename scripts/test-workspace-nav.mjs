import test from "node:test";
import assert from "node:assert/strict";
import { workspaceTabs, workspaceTabOf, reportTabOf, isReportPath, showsWorkspaceBar, REPORT_TABS, clientInitials } from "../lib/workspace-nav.ts";

const id = "11111111-2222-4333-8444-555555555555";
const all = { seo: true, paid: true, social: true };

test("a client's tabs follow the services the agency provides", () => {
  assert.deepEqual(workspaceTabs(id, all, true).map((t) => t.key), ["overview", "seo", "ads", "social", "tasks", "approvals", "reports", "setup"]);
  assert.deepEqual(workspaceTabs(id, { seo: true, paid: false, social: false }, true).map((t) => t.key), ["overview", "seo", "tasks", "approvals", "reports", "setup"]);
  assert.ok(!workspaceTabs(id, all, false).some((t) => t.key === "setup"), "editors and viewers don't get Setup");
  assert.equal(workspaceTabs(id, all, true)[0].href, `/clients/${id}`);
});

test("every page lands on the right tab", () => {
  const cases = {
    [`/clients/${id}`]: "overview", [`/clients/${id}/edit`]: "setup", "/alerts": "overview",
    "/seo": "seo", "/seo/technical": "seo", "/seo/article-drafting": "seo", "/seo/approvals": "approvals", "/seo/opportunities": "approvals", "/seo/reports": "reports",
    "/ads": "ads", "/ads/google": "ads", "/ads/opportunities": "approvals", "/ads/reports": "reports",
    "/social/calendar": "social", "/social/opportunities": "approvals",
    "/tasks": "tasks", "/tasks/abc": "tasks", "/tasks/report": "reports",
    "/inbox": "approvals", "/reports": "reports", "/reports/abc": "reports",
  };
  for (const [path, tab] of Object.entries(cases)) assert.equal(workspaceTabOf(path, id), tab, path);
  assert.equal(workspaceTabOf("/dashboard", id), null);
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

test("the work log is a team page with its own name", async () => {
  const { breadcrumbName } = await import("../lib/workspace-nav.ts");
  assert.equal(showsWorkspaceBar("/worklog"), false);
  assert.equal(breadcrumbName("/worklog", null), "Work log");
});
