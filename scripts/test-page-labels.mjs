/** Schema: the Hub adds only what a page lacks, never drops a label it put there before, and says what only a person can correct. */
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { all, draw, load, parts, real, words } from "./fixtures/screen.mjs";
import { memoryDb } from "./fixtures/memory-db.mjs";

const require = createRequire(import.meta.url), site = require("../lib/seo-sop-site.ts"), plan = require("../lib/schema-plan.ts");
const { schemaAudit, schemaTypesOn, missingLabels, schemaBlocks } = site, { schemaPlan, businessPlan, hubBlock, hubsOwn, keepLabels, nodesIn, labelRows, labelNext, finding, toDraft } = plan;
const ORIGIN = "https://garden.example", url = `${ORIGIN}/lawn-care/`, faq = [["Do you work at weekends?", "Yes, on Saturdays."], ["Is the first visit free?", "Yes, within the city."], ["Do you bring tools?", "We bring everything."]].map(([q, a]) => ({ q, a }));
const ld = (o, cls = "") => `<script type="application/ld+json"${cls ? ` class="${cls}"` : ""}>${typeof o === "string" ? o : JSON.stringify(o)}</script>`, hub = (...nodes) => ld({ "@context": "https://schema.org", "@graph": nodes }, "dbs-seo-schema");
const page = (head, body = "") => `<html><head>${head}</head><body><h1>Lawn care</h1>${body}</body></html>`, asked = faq.map((x) => `<h3>${x.q}</h3><p>${x.a}</p>`).join("");
const input = (more = {}) => ({ pageType: "service", url, name: "Lawn care", description: "Mowing and feeding.", siteUrl: ORIGIN, orgName: "Garden", serviceType: "Lawn care", faq: [], breadcrumbs: [{ name: "Home", url: `${ORIGIN}/` }, { name: "Lawn care", url }], ...more });
const kinds = (json) => nodesIn(json).map((n) => n["@type"]), business = { "@type": "Organization", "@id": `${ORIGIN}/#business`, name: "Garden" }, service = { "@type": "Service", name: "Lawn care" };
const audit = (html, pageType = "service", visibleFaq = []) => schemaAudit(html, { url, pageType, visibleFaq }), said = (...a) => audit(...a).findings.map((f) => f.text).join("\n");

test("only what is missing is added: no second service, article or breadcrumbs", () => {
  const r = schemaPlan(page(ld([business, service])), input()); assert.deepEqual([r.adds, kinds(r.after), r.before], [["BreadcrumbList"], ["BreadcrumbList"], ""]);
  assert.equal(schemaPlan(page(ld([service, { "@type": "BreadcrumbList" }])), input()).after, null, "nothing to draft when nothing is missing");
  assert.deepEqual(schemaPlan(page(ld({ "@type": "Product", offers: {} })), input()).adds, ["BreadcrumbList"], "a page that describes a product gets no service beside it");
  assert.deepEqual(schemaPlan(page(""), input({ faq })).adds, ["BreadcrumbList", "Service", "FAQPage"]); assert.deepEqual(schemaPlan(page(""), input({ faq: faq.slice(0, 2) })).adds, ["BreadcrumbList", "Service"]);
  assert.deepEqual(schemaPlan(page(""), input({ pageType: "contact" })).after, null);
});
test("labels written another way count too: microdata, RDFa and the main part of a page", () => {
  assert.deepEqual(schemaTypesOn(page(`${ld({ "@type": "WebPage", breadcrumb: { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem" }] }, mainEntity: { "@type": "Service" } })}`)), ["WebPage", "Service", "BreadcrumbList"]);
  assert.equal(schemaPlan(page("", `<div itemscope itemtype="https://schema.org/Service">x</div><ol vocab="https://schema.org/" typeof="BreadcrumbList"><li property="itemListElement" typeof="ListItem">x</li></ol>`), input()).after, null);
  assert.deepEqual(schemaTypesOn(page(ld({ "@type": "Organization", hasOfferCatalog: { "@type": "OfferCatalog", itemListElement: [{ "@type": "Offer", itemOffered: { "@type": "Service" } }] } }))), ["Organization"], "a list of services on every page doesn't describe this one");
  assert.deepEqual(schemaTypesOn(page(`<script>var x='<div itemtype="https://schema.org/Product">'</script>`)), []);
});
test("what the Hub added before stays in the next block, also what a person wrote into it", () => {
  const mine = { "@type": "Service", "@id": `${url}#service`, name: "Typed by a person" }, html = page(ld(business) + hub(mine, { "@type": "VideoObject", name: "Tour" })), r = schemaPlan(html, input());
  assert.deepEqual(kinds(r.after), ["Service", "VideoObject", "BreadcrumbList"]); assert.match(r.after, /Typed by a person/); assert.equal(r.before, hubBlock(html)); assert.deepEqual(r.adds, ["BreadcrumbList"]);
  const draft = JSON.stringify({ "@graph": [{ "@type": "BreadcrumbList" }, { "@type": "Service" }] }); assert.equal(schemaPlan(page(""), input(), draft).after, null, "a waiting draft already holds them");
  assert.deepEqual(kinds(schemaPlan(page("", asked), input({ faq }), draft).after), ["BreadcrumbList", "Service", "FAQPage"], "and is not replaced by less");
  assert.deepEqual(kinds(schemaPlan(page(ld(JSON.stringify(service)), ""), input()).after), ["BreadcrumbList"]);
});
test("a block typed by hand keeps what the Hub added before, and replaces what it says itself", () => {
  const before = JSON.stringify({ "@graph": [{ "@type": "BreadcrumbList" }, service] }), typed = JSON.stringify({ "@context": "https://schema.org", "@type": "Service", name: "Typed" }), r = nodesIn(keepLabels(typed, before));
  assert.deepEqual(r.map((n) => [n["@type"], n.name]), [["BreadcrumbList", undefined], ["Service", "Typed"]]); assert.equal(keepLabels(typed, null), typed, "left as it was typed when there is nothing to keep"); assert.equal(keepLabels(typed, "{broken"), typed);
  const c = (status, route, after) => ({ status, route, after }); assert.equal(hubsOwn([c("rejected", "wordpress", "a"), c("rolled_back", "wordpress", "b"), c("verified", "manual", "c"), c("verified", "wordpress", "d"), c("verified", "wordpress", "e")]), "d");
  assert.equal(hubsOwn([c("approved", "wordpress", "x"), c("verified", "wordpress", "d")]), "x"); assert.equal(hubsOwn([c("manual", "manual", "m")]), "m"); assert.equal(hubsOwn([c("verified", "manual", "c")]), null, "what a person put on the page by hand is the page's own");
});
test("the Hub's own questions follow the page, those of a plugin are left alone", () => {
  const old = { "@type": "FAQPage", "@id": `${url}#faq`, mainEntity: [{ "@type": "Question", name: faq[0].q, acceptedAnswer: { "@type": "Answer", text: "No." } }] }, own = [service, { "@type": "BreadcrumbList" }, old];
  const r = schemaPlan(page(hub(...own), asked), input({ faq })); assert.deepEqual(r.adds, ["FAQPage"]); assert.deepEqual(kinds(r.after), ["Service", "BreadcrumbList", "FAQPage"]); assert.match(r.after, /Yes, on Saturdays/); assert.doesNotMatch(r.after, /"No\."/);
  assert.equal(schemaPlan(page(ld(own), asked), input({ faq })).after, null); assert.equal(schemaPlan(page(hub(...own)), input({ faq: [] })).after, null, "no questions read is no reason to change them");
});
test("one business: the page's own @id is used, and its label goes into the same block", () => {
  const r = schemaPlan(page(ld(business)), input()); assert.deepEqual(nodesIn(r.after).find((n) => n["@type"] === "Service").provider, { "@id": `${ORIGIN}/#business` });
  assert.equal(nodesIn(schemaPlan(page(""), input()).after).find((n) => n["@type"] === "Service").provider.name, "Garden", "named when the page doesn't name it");
  const o = { siteUrl: ORIGIN, name: "Garden", sameAs: ["https://linkedin.example/garden"] }, home = page(ld([business, { "@type": "WebSite" }]) + hub({ "@type": "WebPage", "@id": `${ORIGIN}/#webpage` })), b = businessPlan(home, o);
  assert.deepEqual(kinds(b.after), ["WebPage", "Organization"]); assert.equal(nodesIn(b.after)[1]["@id"], `${ORIGIN}/#business`); assert.deepEqual(kinds(businessPlan(page(""), o).after), ["Organization", "WebSite"]);
  assert.equal(nodesIn(businessPlan(home, { ...o, name: "New" }, b.after).after).length, 2, "drafting it twice changes it, it doesn't add another");
});
test("a rating is only wrong when visitors can't see it", () => {
  const rated = (v, n) => ld({ "@type": "Service", aggregateRating: { "@type": "AggregateRating", ratingValue: v, reviewCount: n } });
  assert.match(said(page(rated("4.9", 127))), /gives the service 4\.9 stars from 127 reviews, and the page doesn't show that/); assert.doesNotMatch(said(page(rated("4.9", 127), "<p>Rated 4.9 out of 5 (127 reviews)</p>")), /stars/);
  assert.match(said(page(rated(4.9, 127), "<p>14.9 km, 1270 reviews</p>")), /stars/); assert.match(said(page(rated("5", 3), "<p>Call 5 days a week, 3 people, no stars.</p>")), /^(?!.*stars from)/, "both numbers and the word are there"); assert.doesNotMatch(said(page(rated("5.0", "1,204"), "<p>★ 5 (1,204)</p>")), /stars/);
  assert.match(said(page(ld({ "@type": "Product", offers: {}, review: { reviewBody: "Lovely work, and on time as well." } }))), /gives the product reviews/); assert.doesNotMatch(said(page(ld({ "@type": "Product", offers: {}, review: [{ reviewBody: "Lovely work, and on time as well." }] }), "<blockquote>Lovely work, and on time as well.</blockquote>")), /reviews/);
});
test("findings are in plain words, name who prints them and say each thing once", () => {
  const f = audit(page(ld("{broken", "yoast-schema-graph") + ld({ "@type": "Product", name: "a" }, "rank-math-schema") + ld({ "@type": "Product", name: "b" }, "rank-math-schema"))).findings;
  assert.deepEqual(f.map((x) => [x.kind, x.from]), [["broken", "Yoast SEO"], ["price", "Rank Math"], ["missing", undefined]]); assert.ok(!/JSON|node|@id|schema/i.test(f.map((x) => x.text).join(" ")));
  assert.equal(schemaBlocks(page(hub(service)))[0].by, "the Hub");
  assert.deepEqual([finding({ severity: "high", text: "Product has aggregateRating: remove it unless it comes from real, visible reviews." }).kind, finding({ severity: "medium", text: "Missing Service schema for a service page." }).kind], ["rating", "missing"], "results saved before are understood");
  assert.deepEqual(missingLabels("about", [], 0), []); assert.deepEqual(missingLabels("product", [], 0), [{ type: "Product", hub: false }, { type: "BreadcrumbList", hub: true }]); assert.deepEqual(missingLabels("location", ["Dentist", "BreadcrumbList"], 0), []); assert.deepEqual(missingLabels("faq", [], 0), [{ type: "FAQPage", hub: false }]);
});

// ─── The list and the one next step ─────────────────────
const READ = "2026-12-20T10:00:00.000Z", one = (id, schema, more = {}) => ({ id, url: `${ORIGIN}/${id}/`, pageType: "service", audit: schema ? { readAt: READ, http: 200, faq: [], schema: { types: [], findings: [], ...schema } } : {}, ...more });
const whole = { types: ["Service", "BreadcrumbList"] }, rating = { severity: "high", kind: "rating", text: "It gives the service 4.9 stars." }, change = (status, more = {}) => ({ id: "c", status, after: JSON.stringify({ "@graph": [{ "@type": "BreadcrumbList" }, { "@type": "Service" }] }), route: "wordpress", appliedAt: null, verifiedAt: null, ...more });
const rowsOf = (pages, changes = {}, real = false) => labelRows(pages, (p) => changes[p.id] ?? [], real), next = (pages, changes, o = {}) => labelNext(rowsOf(pages, changes, o.real), !!o.tested)?.kind;
test("what is wrong comes first, then what is missing, then what waits", () => {
  const ok = one("ok", whole), bad = one("bad", { ...whole, findings: [rating] }), lacks = one("lacks", { types: ["Service"] }), fresh = one("fresh");
  assert.equal(next([]), "pages"); assert.equal(next([fresh, one("b")]), "read"); assert.equal(next([bad, lacks, fresh]), "wrong"); assert.equal(next([bad, lacks], {}, { real: true }), "add", "real reviews are not wrong");
  assert.equal(next([ok, lacks], { lacks: [change("draft")] }), "approve"); assert.equal(next([ok, fresh]), "read"); assert.equal(next([ok]), "test"); assert.equal(next([ok], {}, { tested: true }), undefined);
  assert.equal(next([one("x", { ...whole, findings: [{ severity: "medium", kind: "price", text: "…" }] })], {}, { tested: true }), undefined, "a small thing stays in the list and doesn't block");
});
test("a page that got its labels after it was read is not listed as missing them", () => {
  const p = one("lacks", { types: [], adds: ["BreadcrumbList", "Service"] }), live = (at) => rowsOf([p], { lacks: [change("verified", { appliedAt: new Date(at) })] })[0];
  assert.deepEqual([live("2026-12-21").adds, toDraft(live("2026-12-21")), live("2026-12-21").have], [[], false, ["BreadcrumbList", "Service"]]); const lost = live("2026-12-19"); assert.deepEqual([lost.adds, toDraft(lost), lost.wrong.map((f) => f.text)], [[], false, ["Added by the Hub on 19 Dec 2026, but not on the page now: the service and breadcrumbs. Clear the website's cache, then read the page again."]], "a second draft would change nothing");
  const hand = rowsOf([p], { lacks: [change("verified", { route: "manual", appliedAt: new Date("2026-12-19") })] })[0]; assert.deepEqual([hand.adds, hand.wrong], [["Service", "BreadcrumbList"], []], "someone took it off again: it can be added again");
  assert.equal(toDraft(rowsOf([p], { lacks: [change("manual")] })[0]), false); assert.equal(toDraft(rowsOf([p], { lacks: [change("rejected")] })[0]), true); assert.equal(rowsOf([one("f", null, { audit: { readAt: READ, error: "timed out" } })])[0].read, "failed");
});

// ─── Drafting ───────────────────────────────────────────
const C = "11111111-1111-4111-8111-111111111111", client = { id: C, name: "Garden", website: ORIGIN, websiteType: "wordpress", businessProfile: {} };
const any = { ...parts };
async function drafting(html, changes = []) {
  const m = memoryDb({ seoPages: [{ id: "p", clientId: C, url, pageType: "service", title: null, primaryKeyword: "lawn care", serviceId: null, audit: {}, indexing: {} }], seoChanges: changes.map((x, i) => ({ id: `c${i}`, clientId: C, url, field: "schema", target: {}, route: "wordpress", status: "draft", createdAt: new Date(2026, 11, i + 1), ...x })), seoHiddenQueries: [], seoServices: [], seoWorkflow: [{ clientId: C, audits: {}, ticks: {} }], clients: [client] });
  const made = [], api = load("lib/seo-sop.ts", {
    "drizzle-orm": m.orm, "./db": { db: m.db, ...m.columns }, "./safe-fetch": { safeFetch: async (u) => { if (html === null) throw new Error("no answer"); return { status: 200, url: u, text: async () => html, headers: new Map() }; } }, "./onpage/changes": { proposeChange: async (p) => { made.push(p); return p; }, hubSchema: async () => hubsOwn([...m.rows.seoChanges].reverse()) },
    "./seo-sop-site": site, "./schema-plan": plan, "./onpage/fields": real("lib/onpage/fields.ts"), "./page-workbench-rules": real("lib/page-workbench-rules.ts"), "./seo-sop-content": real("lib/seo-sop-content.ts"), "./hack-check-rules": real("lib/hack-check-rules.ts"), "./area-rules": real("lib/area-rules.ts"),
  }, { loose: true });
  return { api, made, rows: m.rows };
}
test("a draft is written from the page as it is now, and keeps what is live or waiting", async () => {
  const a = await drafting(page(ld(service))), r = await a.api.proposeSchema(client, "p"); assert.deepEqual(r.adds, ["BreadcrumbList"]); assert.deepEqual([kinds(a.made[0].after), a.made[0].before], [["BreadcrumbList"], ""]); assert.match(a.made[0].reason, /^Adds labels for breadcrumbs, written from what the page says\.\nThe labels the page already has stay: Service\.$/); assert.ok(a.rows.seoPages[0].audit.schema, "the page's own result is brought up to date");
  const video = JSON.stringify({ "@graph": [{ "@type": "VideoObject" }] }), b = await drafting(page(""), [{ status: "verified", after: video }]); await b.api.proposeSchema(client, "p"); assert.deepEqual(kinds(b.made[0].after), ["VideoObject", "BreadcrumbList", "Service"], "a cached page doesn't show the live block, and it is kept all the same");
  const w = await drafting(page(""), [{ status: "verified", after: video }, { status: "draft", after: JSON.stringify({ "@graph": [{ "@type": "BreadcrumbList" }, { "@type": "Service" }] }) }]); assert.equal(await w.api.proposeSchema(client, "p"), null);
  const gone = await drafting(page(""), [{ status: "rolled_back", after: video }]); await gone.api.proposeSchema(client, "p"); assert.deepEqual(kinds(gone.made[0].after), ["BreadcrumbList", "Service"], "what was rolled back stays away");
});
test("a page that gives no answer is not drafted for, and keeps its last result", async () => {
  const a = await drafting(null); a.rows.seoPages[0].audit = { readAt: READ, snapshot: { h1: "x" }, schema: { types: [], findings: [] } };
  await assert.rejects(a.api.proposeSchema(client, "p"), /\/lawn-care\/ could not be read, so nothing was drafted/); assert.equal(a.made.length, 0); assert.equal(a.rows.seoPages[0].audit.readAt, READ);
});

// ─── The screen ─────────────────────────────────────────
async function screen(pages, { changes = {}, ticks = {}, audits = {} } = {}) {
  const s = load("components/page-labels.tsx", { ...any, "@/lib/dates": real("lib/dates.ts"), "@/lib/format": real("lib/format.ts"), "@/lib/seo-pages": real("lib/seo-pages.ts"), "@/lib/website-type": real("lib/website-type.ts"), "@/lib/page-workbench-rules": real("lib/page-workbench-rules.ts"), "@/lib/seo-sop-keywords": real("lib/seo-sop-keywords.ts"), "@/lib/seo-sop-site": site, "@/lib/schema-plan": plan,
    "@/lib/queries": { findClient: async () => client, selectedClientId: async () => C }, "@/lib/seo-sop": { workbook: async () => ({ pages, wf: { audits, ticks } }), pageLabels: async () => rowsOf(pages, changes, !!audits.realReviews) }, "@/app/(app)/seo/sop-actions/actions": { proposeSchema: "one", proposeAllSchema: "all", readPage: "read", readAllPages: "readAll", markReviewsReal: "real", tickItem: "tick" } });
  return draw(await s.PageLabels({ searchParams: Promise.resolve({}) }));
}
const folds = (t) => all(t, "details").filter((d) => "id" in d.props).map((d) => `${words(all(d, "summary")[0])}${d.props.open ? " *" : ""}`), acts = (t) => all(t, "form").map((f) => f.props.action);
test("the screen: one next step, each page under what it needs, buttons only where they do something", async () => {
  const pages = [one("good", whole), one("lacks", { types: ["Service"] }), one("waits", { types: ["Service"] }), one("bad", { ...whole, findings: [{ ...rating, from: "Yoast SEO" }] }), one("shop", { types: ["BreadcrumbList"] }, { pageType: "product" }), one("fresh"), one("down", null, { audit: { readAt: READ, http: 503 } })];
  const t = await screen(pages, { changes: { waits: [change("draft")] } }), w = words(t); assert.match(w, /Do this next: Correct wrong labels on 1 page/);
  assert.deepEqual(folds(t), ["Wrong on the page | 1 page *", "Missing, and the Hub can add it | 1 page *", "On the way | 1 page", "Missing, and only the website can add it | 1 page", "Couldn't be read | 1 page", "Not read yet | 1 page", "In order | 1 page"]);
  assert.match(w, /4\.9 stars\. Printed by Yoast SEO\./); assert.match(w, /\/lacks\/ ↗ Service page Breadcrumbs\./i); assert.match(w, /real price and stock/); assert.match(w, /answered HTTP 503\./); assert.equal(acts(t).filter((a) => a === "one").length, 1); assert.equal(acts(t).filter((a) => a === "real").length, 1);
});
test("all in order is one line; an untouched client sees one button, no empty boxes", async () => {
  const done = await screen([one("good", whole)], { ticks: { "schema.rich_results": { at: READ, by: "Asha" } } }); assert.ok(!/Do this next/.test(words(done))); assert.match(words(done), /Every label is in place on 1 page\. 1 page of your Keyword Review read, the oldest reading is from 20 Dec 2026\./); assert.match(words(done), /✓ Tested by Asha on 20 Dec 2026/);
  const fresh = await screen([one("a"), one("b")]); assert.match(words(fresh), /Read your 2 pages/); assert.deepEqual([folds(fresh), acts(fresh)], [[], ["readAll"]]); const none = await screen([]); assert.match(words(none), /Choose the pages first/); assert.deepEqual(acts(none), []);
  const said = await screen([one("bad", { ...whole, findings: [rating] })], { audits: { realReviews: { at: READ, by: "Asha" } } }); assert.match(words(said), /Ratings are not checked: Asha said on 20 Dec 2026/); assert.ok(!/stars/.test(words(said)));
});
