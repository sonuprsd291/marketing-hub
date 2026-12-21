import test from "node:test";
import assert from "node:assert/strict";
import { queryType, sopQuestions, parseAutocomplete, asQuestion, typeCoverage, pageFacts, onPageChecks, richContentChecks, answerFirst, wordingHits, profileWords, qualityChecklist, passed, answeredOnPage } from "../lib/seo-sop-content.ts";

const para = (n, w = "cups") => Array.from({ length: n }, () => w).join(" ");
const html = `<!doctype html><html><head><title>Paper Cups Supplier in Delhi | Acme Packaging Co</title>
<meta name="description" content="${"Paper cups supplier for hotels and offices in Delhi NCR. ".repeat(3).slice(0, 150)}">
<link rel="canonical" href="https://acme.in/paper-cups/"><meta property="og:title" content="Paper cups"><meta property="og:description" content="d"><meta property="og:image" content="https://acme.in/i.webp">
<script type="application/ld+json">{"@type":"Service"}</script></head><body><header><a href="/x">nav</a></header><main>
<h1>Paper cups supplier in Delhi</h1><p>Acme is a paper cups supplier for hotels and offices. Updated 2026.</p>
<ul><li>MOQ 500</li></ul>
<h2>Paper cups for hotels</h2><p>${para(45)}</p>
<h2>How to order paper cups</h2><p>${para(50)}</p>
<h2>Paper cups vs plastic cups</h2><p>${para(5)}</p><table><tr><td>a</td></tr></table>
<h2>FAQ</h2><h3>What is the minimum order?</h3><p>500 cups.</p><h3>Do you deliver to Noida?</h3><p>Yes, within 3 days.</p>
<p><a href="/contact/">Get a quote</a> <a href="/paper-products/">Pillar</a> <a href="/blog/a">a</a></p>
<img src="/a.webp" alt="cup" width="10" height="10"><img src="/b.webp">
</main><footer>f</footer></body></html>`;

test("question types and the SOP checklist", () => {
  assert.equal(queryType("How much does it cost?"), "cost");
  assert.equal(queryType("paper cups vs plastic cups"), "compare");
  assert.equal(queryType("Do you deliver to Noida?"), "logistics");
  assert.equal(queryType("Is it FSSAI certified?"), "trust");
  assert.equal(queryType("How do I get a quote?"), "next");
  assert.equal(queryType("What is a paper cup?"), "what");
  const qs = sopQuestions("paper cups", "plastic cups");
  assert.equal(new Set(qs.map((q) => q.type)).size, 9, "all nine types");
  assert.ok(qs.some((q) => q.question.includes("plastic cups")));
  assert.deepEqual(parseAutocomplete(["paper cups", ["paper cups price", "<b>paper</b> cups near me", 5]]), ["paper cups price", "paper cups near me"]);
  assert.deepEqual(parseAutocomplete({}), []);
  assert.equal(asQuestion("how are paper cups made"), "How are paper cups made?");
});

test("type coverage: covered, partial, missing, not relevant", () => {
  const cov = typeCoverage([
    { question: "a", type: "cost", source: "sop", placement: "h2", answered: true },
    { question: "b", type: "trust", source: "sop", placement: "not_relevant", answered: false },
    { question: "c", type: "logistics", source: "sop", placement: "open_fact", answered: false },
    { question: "d", type: "how", source: "sop", placement: "faq", answered: false },
  ]);
  const by = Object.fromEntries(cov.map((c) => [c.type, c.status]));
  assert.equal(by.cost, "covered"); assert.equal(by.trust, "not_relevant"); assert.equal(by.logistics, "covered"); assert.equal(by.how, "partial"); assert.equal(by.what, "missing");
});

test("page facts and on-page standards", () => {
  const f = pageFacts(html, "https://acme.in/paper-cups/");
  assert.equal(f.titleCount, 1); assert.equal(f.metaCount, 1); assert.equal(f.h1Count, 1);
  assert.equal(f.faq.length, 2);
  assert.ok(f.links.some((l) => l.endsWith("/contact/")));
  assert.ok(!f.links.some((l) => l.endsWith("/x")), "header nav links are not content links");
  assert.equal(f.cta, true);
  const checks = Object.fromEntries(onPageChecks(f, "paper cups supplier").map((c) => [c.key, c.ok]));
  assert.equal(checks.title_keyword, true); assert.equal(checks.meta_one, true); assert.equal(checks.h1_one, true); assert.equal(checks.h1_keyword, true);
  assert.equal(checks.canonical, true); assert.equal(checks.og, true); assert.equal(checks.alt, false); assert.equal(checks.first100, true);
  const two = pageFacts(html.replace("</title>", "</title><meta name=\"description\" content=\"x\">"), "https://acme.in/paper-cups/");
  assert.equal(onPageChecks(two, "paper cups").find((c) => c.key === "meta_one").ok, false, "theme + plugin both print a meta");
  const af = answerFirst(f);
  assert.equal(af.good, 2);
  const rich = Object.fromEntries(richContentChecks(f, { primary: "paper cups supplier", pageType: "service", pillarUrl: "https://acme.in/paper-products/", contactUrl: "https://acme.in/contact/" }).map((c) => [c.key, c.ok]));
  assert.equal(rich.key_facts, true); assert.equal(rich.how, true); assert.equal(rich.compare, true); assert.equal(rich.pillar_link, true); assert.equal(rich.faq, false);
  assert.equal(answeredOnPage("What is the minimum order?", f), true);
  assert.equal(answeredOnPage("Is it compostable?", f), false);
});

test("off-offer wording and unproven claims", () => {
  const hits = wordingHits("We are the best in Delhi for wholesale paper cups, 100% certified.", { offOffer: ["wholesale"], banned: ["cheapest"], proof: "" });
  assert.deepEqual(hits.map((h) => h.kind).sort(), ["claim", "claim", "claim", "off_offer"]);
  assert.equal(wordingHits("ISO certified plant", { offOffer: [], banned: [], proof: "ISO 22000 certified" }).length, 0);
  assert.deepEqual(profileWords("Never claim medical benefits; wholesale, DIY kits\nThis is a long sentence that should not be a word"), ["medical benefits", "wholesale", "diy kits"]);
});

test("quality check before publishing", () => {
  const f = pageFacts(html, "https://acme.in/paper-cups/");
  const q = qualityChecklist({ facts: f, primary: "paper cups supplier", pageType: "service", hiddenQueries: [{ question: "x", type: "cost", source: "sop", placement: "h2", answered: true }], wording: [], schemaOk: true, changesApproved: true, backupTaken: true, live: { http200: true, indexingSubmitted: true }, pillarUrl: "https://acme.in/paper-products/", contactUrl: "https://acme.in/contact/" });
  const by = Object.fromEntries(q.map((c) => [c.key, c.ok]));
  assert.equal(by.queries, true); assert.equal(by.wording, true); assert.equal(by.images, false, "one image has no alt");
  assert.equal(q.length, 9);
  const empty = qualityChecklist({ facts: null, primary: "", pageType: "blog", hiddenQueries: [], wording: [], schemaOk: null, changesApproved: false, backupTaken: false, live: null });
  assert.equal(passed(empty).ok, 0);
});
