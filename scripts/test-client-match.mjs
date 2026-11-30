import test from "node:test";
import assert from "node:assert/strict";
import { domainOf, domainLabel, nameScore, proposeMatches, pickValue, parsePick, SLOTS } from "../lib/client-match-rules.ts";

const ALL = SLOTS;
const client = { name: "Acme Tools Pvt Ltd", website: "https://www.acmetools.co.in/" };
const find = (r, slot) => r.proposals.find((p) => p.slot === slot);

test("domain and brand label", () => {
  assert.equal(domainOf("https://www.Acme.co.in/shop"), "acme.co.in");
  assert.equal(domainOf("sc-domain:acme.com"), "acme.com");
  assert.equal(domainOf("acme.com"), "acme.com");
  assert.equal(domainOf(""), null);
  assert.equal(domainLabel("shop.acme-tools.co.in"), "acmetools");
  assert.equal(domainLabel("acmetools.com"), "acmetools");
});

test("name score: exact, website name, contains, overlap, none", () => {
  assert.equal(nameScore("ACME TOOLS", "Acme Tools Pvt Ltd", "acmetools").strength, "strong");
  assert.equal(nameScore("acmetools", "Different Name", "acmetools").strength, "strong");
  assert.equal(nameScore("Acme Tools - Search", "Acme Tools", null).strength, "likely");
  assert.equal(nameScore("Bolt Hardware", "Acme Tools", "acmetools"), null);
  assert.equal(nameScore("", "Acme", null), null);
});

test("Search Console: matched by domain only; domain property wins", () => {
  const r = proposeMatches(client, { gscSites: [{ siteUrl: "https://www.acmetools.co.in/" }, { siteUrl: "sc-domain:acmetools.co.in" }, { siteUrl: "https://other.com/" }] }, ALL);
  const p = find(r, "gsc");
  assert.equal(p.assetId, "sc-domain:acmetools.co.in");
  assert.equal(p.strength, "strong");
  assert.match(p.why, /acmetools\.co\.in/);
  assert.equal(proposeMatches({ name: "Acme", website: null }, { gscSites: [{ siteUrl: "sc-domain:acme.com" }] }, ALL).proposals.length, 0);
});

test("every proposal explains why it matched", () => {
  const r = proposeMatches(client, {
    gscSites: [{ siteUrl: "sc-domain:acmetools.co.in" }],
    ga4: [{ id: "123", name: "acmetools.co.in - GA4" }, { id: "999", name: "Bolt Hardware" }],
    googleAds: [{ id: "1", name: "Agency MCC", manager: true }, { id: "2", name: "Acme Tools" }],
    metaAdAccounts: [{ account_id: "55", name: "Acme Tools Ads" }],
    pages: [{ id: "p1", name: "Acme Tools", instagram_business_account: { id: "ig1", username: "acmetools" } }],
    gbp: [{ name: "accounts/1/locations/9", title: "Acme Tools Store", address: "Pune", websiteUri: "https://acmetools.co.in" }],
    merchant: [{ id: "777", name: "Acme Tools" }],
    linkedin: [{ id: "42", name: "Something", vanity: "acme-tools" }],
  }, ALL);
  assert.deepEqual(r.proposals.map((p) => p.slot), ["gsc", "ga4", "google_ads", "meta_ads", "facebook", "instagram", "gbp", "merchant", "linkedin"]);
  for (const p of r.proposals) assert.ok(p.why.length > 10, `${p.slot} has a reason`);
  assert.equal(find(r, "ga4").assetId, "123");
  assert.equal(find(r, "google_ads").assetId, "2", "manager accounts are never proposed");
  assert.equal(find(r, "instagram").assetId, "ig1");
  assert.match(find(r, "instagram").why, /Facebook Page/);
  assert.match(find(r, "gbp").why, /website/);
  assert.deepEqual(find(r, "gbp").config, { location: "accounts/1/locations/9", title: "Acme Tools Store", address: "Pune" });
  assert.deepEqual(find(r, "merchant").config, { accountId: "777", name: "Acme Tools" });
  assert.equal(find(r, "linkedin").config.orgId, "42");
});

test("only the open slots are proposed", () => {
  const r = proposeMatches(client, { googleAds: [{ id: "2", name: "Acme Tools" }], metaAdAccounts: [{ account_id: "55", name: "Acme Tools" }] }, ["meta_ads"]);
  assert.deepEqual(r.proposals.map((p) => p.slot), ["meta_ads"]);
});

test("accounts linked to another client are never proposed", () => {
  const r = proposeMatches(client, { googleAds: [{ id: "2", name: "Acme Tools" }] }, ALL, { google_ads: new Set(["2"]) });
  assert.equal(find(r, "google_ads"), undefined);
  const fb = proposeMatches(client, { pages: [{ id: "p1", name: "Acme Tools" }] }, ALL, { facebook: new Set(["p1"]) });
  assert.equal(find(fb, "facebook"), undefined);
  assert.match(fb.notes[0].text, /another client/);
});

test("a tie is not guessed; it becomes a note", () => {
  const r = proposeMatches(client, { metaAdAccounts: [{ account_id: "1", name: "Acme Tools" }, { account_id: "2", name: "Acme Tools" }] }, ALL);
  assert.equal(find(r, "meta_ads"), undefined);
  assert.equal(r.notes[0].slot, "meta_ads");
  assert.match(r.notes[0].text, /Pick one by hand/);
});

test("unrelated accounts give no proposals", () => {
  const r = proposeMatches(client, { googleAds: [{ id: "9", name: "Bolt Hardware" }], pages: [{ id: "x", name: "Zeta Foods" }] }, ALL);
  assert.equal(r.proposals.length, 0);
});

test("weak name overlap is proposed as possible, not strong", () => {
  const r = proposeMatches({ name: "Sharma Dental Clinic", website: null }, { metaAdAccounts: [{ account_id: "5", name: "Sharma Dental" }] }, ALL);
  assert.equal(find(r, "meta_ads").strength, "likely");
});

test("form value round-trips ids with colons and slashes", () => {
  const p = { slot: "gbp", assetId: "accounts/1/locations/9" };
  assert.deepEqual(parsePick(pickValue(p)), p);
  assert.deepEqual(parsePick("gsc|sc-domain:a.com"), { slot: "gsc", assetId: "sc-domain:a.com" });
  assert.equal(parsePick("bogus|x"), null);
  assert.equal(parsePick("gsc|"), null);
  assert.equal(parsePick("nopipe"), null);
});
