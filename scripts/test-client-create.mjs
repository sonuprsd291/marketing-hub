import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { newClientValues, normalizeWebsite, ClientInputError } from "../lib/client-create-rules.ts";

const bad = (input, re) => assert.throws(() => newClientValues({ name: "Acme", ...input }), (e) => e instanceof ClientInputError && re.test(e.message));

test("minimal client gets safe defaults", () => {
  const v = newClientValues({ name: "  Acme Foods " });
  assert.equal(v.name, "Acme Foods");
  assert.equal(v.businessType, "lead_gen");
  assert.equal(v.currency, "INR");
  assert.equal(v.services, null);
  assert.deepEqual(v.reporting, { sections: ["paid_ads", "seo", "analytics", "social", "alerts"], cadence: "both" });
  assert.equal(v.active, true);
});

test("automatic sending and publishing are never switched on", () => {
  const v = newClientValues({ name: "Acme", autoSendReports: true, autoPublishSocial: true });
  assert.equal(v.autoSendReports, false);
  assert.equal(v.autoPublishSocial, false);
});

test("name is required", () => assert.throws(() => newClientValues({ name: "   " }), /name is required/));

test("website is normalized and checked", () => {
  assert.equal(normalizeWebsite("example.com/"), "https://example.com");
  assert.equal(normalizeWebsite("http://www.example.com/shop/"), "http://www.example.com/shop");
  assert.equal(normalizeWebsite(""), null);
  bad({ website: "ftp://example.com" }, /not a valid website/);
  bad({ website: "localhost" }, /not a valid website/);
});

test("sitemaps must be on the client's website (subdomains fine)", () => {
  const v = newClientValues({ name: "Acme", website: "https://www.acme.in", sitemap_url: "https://acme.in/sitemap.xml, https://blog.acme.in/sitemap.xml" });
  assert.equal(v.sitemapUrl, "https://acme.in/sitemap.xml\nhttps://blog.acme.in/sitemap.xml");
  bad({ website: "https://acme.in", sitemap_url: "https://other.com/sitemap.xml" }, /sitemap/);
});

test("ecommerce gets ecommerce reporting by default", () => {
  assert.ok(newClientValues({ name: "Shop", business_type: "ecommerce" }).reporting.sections.includes("ecommerce"));
  bad({ business_type: "retail" }, /Business type/);
});

test("services, currency and emails are validated", () => {
  assert.deepEqual(newClientValues({ name: "A", services: ["seo", "seo", "social"] }).services, ["seo", "social"]);
  bad({ services: ["tiktok"] }, /Services/);
  assert.equal(newClientValues({ name: "A", currency: "usd" }).currency, "USD");
  bad({ currency: "rupees" }, /Currency/);
  assert.equal(newClientValues({ name: "A", report_emails: ["Ops@Acme.in", "ops@acme.in", "ceo@acme.in"] }).reportEmails, "ops@acme.in, ceo@acme.in");
  bad({ report_emails: ["not-an-email"] }, /email/);
});

test("account ids are cleaned and checked", () => {
  const v = newClientValues({ name: "A", ga4_property_id: "properties/123", meta_ad_account_id: "act_987", google_ads_customer_id: "123-456-7890", gsc_site_url: "sc-domain:acme.in", facebook_page_id: "111", instagram_account_id: "222" });
  assert.equal(v.ga4PropertyId, "123");
  assert.equal(v.metaAdAccountId, "987");
  assert.equal(v.googleAdsCustomerId, "1234567890");
  assert.equal(v.gscSiteUrl, "sc-domain:acme.in");
  bad({ google_ads_customer_id: "12345" }, /10 digits/);
  bad({ ga4_property_id: "G-ABC123" }, /GA4/);
  bad({ gsc_site_url: "acme.in" }, /Search Console/);
  bad({ facebook_page_id: "acme" }, /Facebook/);
});

test("client group equal to its own name is dropped", () => {
  assert.equal(newClientValues({ name: "Gable Top", client_group: "gable top" }).clientGroup, null);
  assert.equal(newClientValues({ name: "Brand B", client_group: "Gable Top" }).clientGroup, "Gable Top");
});

test("profile keeps known fields only, trimmed", () => {
  const v = newClientValues({ name: "A", profile: { offerings: " Paper cups ", audience: "", junk: "x" } });
  assert.deepEqual(v.businessProfile, { offerings: "Paper cups" });
});

test("budget limits must be zero or more", () => {
  assert.deepEqual(newClientValues({ name: "A", monthly_budget: 50000, cpl_max: 300 }).thresholds, { monthlyBudget: 50000, cplMax: 300 });
  bad({ monthly_budget: -1 }, /Monthly budget/);
});

test("connector: create_client is a change tool, needs manage_clients and never enables auto modes", () => {
  const route = readFileSync(new URL("../app/api/mcp/route.ts", import.meta.url), "utf8");
  const gate = route.indexOf('if (!hasWrite(who.scope) || mode === "off") return s;');
  const at = route.indexOf('registerTool("create_client"');
  assert.ok(gate > 0 && at > gate && at < route.indexOf('if (mode === "approve") {'));
  const write = readFileSync(new URL("../lib/mcp-write.ts", import.meta.url), "utf8");
  const fn = write.slice(write.indexOf("export async function createClientTool"), write.indexOf("export async function createSocialPost"));
  assert.match(fn, /allowChange\(w, "drafts", "manage_clients"\)/);
  assert.doesNotMatch(fn, /autoSendReports:\s*true|autoPublishSocial:\s*true/);
});
