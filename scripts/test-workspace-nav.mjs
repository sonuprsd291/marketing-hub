import test from "node:test";
import assert from "node:assert/strict";
import { clientSections, clientSectionOf, agencySectionOf, AGENCY_SECTIONS, IDEA_TABS, ideaTabOf, taskTabOf, movedHref, reportTabOf, isReportPath, REPORT_TABS, clientInitials } from "../lib/workspace-nav.ts";

const id = "11111111-2222-4333-8444-555555555555";
const all = { seo: true, paid: true, social: true };

test("one menu: the agency part first, then the client's sections in work order", () => {
  assert.deepEqual(AGENCY_SECTIONS.map((x) => x.label), ["Today", "Approvals", "Tasks", "Reports", "Clients", "Settings"]);
  assert.deepEqual(clientSections(id, all, true).map((t) => t.key), ["overview", "results", "seo", "local", "ads", "social", "content", "ideas", "setup"]);
  assert.deepEqual(clientSections(id, { seo: false, paid: true, social: false }, true).map((t) => t.key), ["overview", "results", "ads", "content", "ideas", "setup"], "Local comes with SEO (Google Business Profile)");
  assert.deepEqual(clientSections(id, { ...all, store: true }, true).slice(0, 3).map((t) => t.key), ["overview", "results", "profit"], "Orders & profit only for clients with a connected store");
  assert.ok(!clientSections(id, all, false).some((t) => t.key === "setup"), "editors and viewers don't get Setup");
  assert.deepEqual(clientSections(null, all, true).map((t) => t.key), ["seo", "local", "ads", "social", "content", "ideas"], "no client: only the services, across clients");
  assert.equal(clientSections(id, all, true)[0].href, `/clients/${id}`);
});

test("every page lights up exactly one place in the menu", () => {
  const client = {
    [`/clients/${id}`]: "overview", [`/clients/${id}/edit`]: "setup", "/results": "results", "/profit": "profit", "/local": "local",
    "/seo": "seo", "/seo/technical": "seo", "/seo/indexing": "seo", "/seo/approvals": null, "/seo/reports": null,
    "/seo/opportunities": "ideas", "/ads/opportunities": "ideas", "/social/opportunities": "ideas", "/ideas": "ideas",
    "/ads": "ads", "/ads/google": "ads", "/ads/shopping": "ads", "/ads/reports": null, "/social/calendar": "social", "/social/linkedin": "social",
    "/content": "content", "/content/new": "content", "/content/abc": "content", "/tasks": null, "/inbox": null, "/dashboard": null,
  };
  for (const [path, key] of Object.entries(client)) assert.equal(clientSectionOf(path, id), key, path);
  const agency = { "/dashboard": "/dashboard", "/inbox": "/inbox", "/seo/approvals": "/inbox", "/approvals": "/inbox", "/tasks": "/tasks", "/tasks/abc": "/tasks", "/worklog": "/tasks", "/tasks/report": "/reports", "/reports/abc": "/reports", "/seo/reports": "/reports", "/alerts": "/dashboard", "/clients": "/clients", "/clients/new": "/clients", [`/clients/${id}`]: null, "/settings/team": "/settings", "/seo": null, "/local": null };
  for (const [path, href] of Object.entries(agency)) assert.equal(agencySectionOf(path), href, path);
  for (const path of [...Object.keys(client), ...Object.keys(agency)]) assert.ok(!(clientSectionOf(path, id) && agencySectionOf(path)), `${path} lights up twice`);
});

test("Ideas and Tasks are areas made of pages that live elsewhere", () => {
  assert.deepEqual(IDEA_TABS.map((t) => t.href), ["/seo/opportunities", "/ads/opportunities", "/social/opportunities"]);
  assert.equal(ideaTabOf("/ads/opportunities"), "paid");
  assert.equal(ideaTabOf("/ads/google"), null);
  assert.equal(taskTabOf("/worklog"), "done");
  assert.equal(taskTabOf("/tasks/abc"), "board");
  assert.equal(taskTabOf("/tasks/report"), null, "the work report belongs to Reports");
});

test("moved pages keep the client and any message", () => {
  assert.equal(movedHref("/local", {}), "/local");
  assert.equal(movedHref("/local", { client: "c1", ok: "Saved", x: ["a", "b"] }), "/local?client=c1&ok=Saved&x=a");
  assert.equal(movedHref("/local", { client: "c1", tab: "x" }, ["tab"]), "/local?client=c1");
});

test("report pages form one Reports area", () => {
  assert.deepEqual(REPORT_TABS.map((t) => t.key), ["client", "seo", "ads", "work"]);
  assert.equal(reportTabOf("/reports/xyz"), "client");
  assert.equal(reportTabOf("/tasks/report"), "work");
  assert.equal(reportTabOf("/tasks/abc"), null);
  assert.ok(isReportPath("/ads/reports") && !isReportPath("/ads/google"));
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
  assert.equal(breadcrumbName("/ads/opportunities", "Ads / Ad ideas"), "Ideas / Ad ideas");
  assert.equal(breadcrumbName("/results", null), "Leads & sales");
  assert.equal(breadcrumbName("/local", null), "Local / Google Business Profile");
  assert.equal(breadcrumbName("/ads/google", "Ads / Google Ads"), "Ads / Google Ads");
  assert.equal(breadcrumbName("/inbox", null), "Approvals");
  assert.equal(breadcrumbName("/something-new", null), "Something new");
});

test("old website-approval links land on the Approvals page, keeping client and message", async () => {
  const { websiteApprovalsRedirect } = await import("../lib/workspace-nav.ts");
  assert.equal(websiteApprovalsRedirect({}), "/inbox?tab=website");
  assert.equal(websiteApprovalsRedirect({ client: "c1", ok: "Saved", tab: "x" }), "/inbox?client=c1&ok=Saved&tab=website");
});

test("the work log is the Done tab of Tasks", async () => {
  const { breadcrumbName } = await import("../lib/workspace-nav.ts");
  assert.equal(breadcrumbName("/worklog", null), "Tasks / Done (work log)");
});
