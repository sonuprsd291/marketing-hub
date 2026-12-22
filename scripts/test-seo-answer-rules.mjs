import test from "node:test";
import assert from "node:assert/strict";
import { answered } from "../lib/seo-answer-rules.ts";
import { pageFacts, onPageChecks, richContentChecks, answeredOnPage } from "../lib/seo-sop-content.ts";
import { schemaAudit, buildSchema } from "../lib/seo-sop-site.ts";

const page = {
  about: "Gable Top Packaging & Cartons for Water Brands. Gable top packaging for branded water",
  passages: [
    { heading: "", text: "Gable top packaging for branded water. Get a quote." },
    { heading: "What is a gable top carton?", text: "A gable top carton is a paperboard pack with a folded, sealed top and a cap." },
    { heading: "What sizes do gable top cartons come in?", text: "Cartons come in 250, 330, 500, 600 and 750 ml." },
    { heading: "What is the difference between gable top and Tetra Pak cartons?", text: "A gable top has a folded roof; Tetra Pak is a trade name for another pack." },
    { heading: "Are gable top cartons recyclable?", text: "Yes, where paper carton recycling exists." },
    { heading: "How fast can I launch my own water brand in cartons?", text: "Three to five weeks: plan 3–5 weeks from artwork approval." },
    { heading: "What does it cost to manufacture paper water bottles in India?", text: "The price depends on size, water type and the minimum order." },
  ],
};
const is = (q) => answered(q, page);

test("answered: the page speaks to what is asked", () => {
  for (const q of ["What is a gable top carton?", "What is gable top carton?", "What is gable top?", "What is the minimum order for gable top packaging?", "How much does gable top packaging cost?", "What affects the price of gable top packaging?", "What is the difference between gable top and tetra pak?", "Are gable top cartons recyclable?", "How do I get a quote or sample for gable top packaging?", "How long does it take from artwork approval?"]) assert.equal(is(q), true, q);
});
test("not answered: the product's name alone is not an answer", () => {
  for (const q of ["Who is gable top packaging for?", "What is included in gable top packaging?", "How does gable top packaging work?", "What are the limits of gable top packaging?", "Is gable top packaging safe and reliable? Who else uses it?", "Where do you deliver gable top packaging, and how long does it take?", "What is gable top packaging?", "How to put together a gable box?", "What certifications do gable top cartons have?", "Is gable top carton better than pet bottle?", "What is the name of this box?", "Where to get it?", ""]) assert.equal(is(q), false, q);
});

const wrap = (head, body) => `<!doctype html><html><head><title>Water in cartons | Acme</title><meta name="description" content="d">${head}</head><body><main><h1>Water in cartons</h1>${body}</main></body></html>`;
const url = "https://acme.in/water/";

test("title count: icon titles, comments and code are not page titles", () => {
  const f = pageFacts(wrap("<!-- <title>old</title> --><script>var a='<title>x</title>'</script>", `<svg><title>Water</title><path/></svg><svg role="img"><title>Dairy</title></svg><p>Hi</p>`), url);
  assert.equal(f.titleCount, 1); assert.equal(f.metaCount, 1);
  assert.equal(onPageChecks(f, "water").find((c) => c.key === "title_one").detail, "1 title tag");
  assert.equal(pageFacts(wrap("<title>Second</title>", ""), url).titleCount, 2, "a real second title is still found");
});

const faqLd = (qs) => `<script type="application/ld+json">${JSON.stringify({ "@type": "FAQPage", mainEntity: qs.map(([name, text]) => ({ "@type": "Question", name, acceptedAnswer: { "@type": "Answer", text } })) })}</script>`;
const texts = (html, pageType = "service") => schemaAudit(html, { url, pageType, visibleFaq: pageFacts(html, url).faq }).findings.map((f) => f.text).join("\n");

test("FAQ match: links, bold, quotes and several paragraphs are the same answer", () => {
  const html = wrap(faqLd([["What's the MOQ?", "It's set by size. See our contact page. We reply within a day."], ["Do you print logos?", "Yes – on four panels."], ["Is it safe?", "Yes, it is food grade."]]),
    `<h3>What&#8217;s the MOQ?</h3><p>It&rsquo;s set by <strong>size</strong>. See our <a href="/contact/">contact page</a>.</p><p>We reply within a day.</p><button>Do you print logos?</button><div>Yes &ndash; on four panels.</div><div class="q">Is it safe?</div><div>Yes, it is food grade.</div>`);
  assert.doesNotMatch(texts(html), /FAQPage/);
});
test("FAQ match: a missing question and a changed answer are still found", () => {
  const t = texts(wrap(faqLd([["What is the MOQ?", "It is 500 cartons."], ["Old question?", "Gone."]]), "<h3>What is the MOQ?</h3><p>It is 1,000 cartons.</p>"));
  assert.match(t, /1 FAQPage question is not on the page/); assert.match(t, /1 FAQPage answer differs from the visible answer \(e\.g\. “What is the MOQ\?”\)/);
});
test("FAQ count: each question once, sections are not FAQ, more than 12 is a note", () => {
  const qs = Array.from({ length: 14 }, (_, i) => `<h3>Question number ${i}?</h3><p>Answer ${i}.</p>`).join("");
  const f = pageFacts(wrap("", `<h2>What is a carton?</h2><p>Section text.</p>${qs}<h3>Question number 1?</h3><p>Again.</p>`), url);
  assert.equal(f.faq.length, 14);
  const c = richContentChecks(f, { primary: "water", pageType: "service" }).find((x) => x.key === "faq");
  assert.equal(c.ok, true); assert.match(c.detail, /more than the 5–10/);
  assert.equal(richContentChecks(pageFacts(wrap("", ""), url), { primary: "water", pageType: "service" }).find((x) => x.key === "faq").ok, false);
});

test("city pages: Service or LocalBusiness is right, and a branch is not a second Organization", () => {
  const ld = (g) => `<script type="application/ld+json">${JSON.stringify({ "@graph": g })}</script>`;
  const org = { "@type": "Organization", "@id": "https://acme.in/#organization" }, crumb = { "@type": "BreadcrumbList" };
  assert.equal(texts(wrap(ld([org, crumb, { "@type": "Service" }]), ""), "location"), "");
  assert.equal(texts(wrap(ld([org, crumb, { "@type": "LocalBusiness", "@id": "https://acme.in/kochi/#branch" }]), ""), "location"), "");
  assert.match(texts(wrap(ld([org, crumb]), ""), "location"), /Missing Service or LocalBusiness schema for a location page/);
  assert.match(texts(wrap(ld([org, { "@type": "Organization", name: "Other" }, crumb, { "@type": "Service" }]), ""), "location"), /2 different Organization/);
  const built = buildSchema({ pageType: "location", url, name: "n", description: "d", siteUrl: "https://acme.in", orgName: "Acme", breadcrumbs: [{ name: "Home", url: "https://acme.in/" }] });
  assert.equal(texts(wrap(ld(built["@graph"]), ""), "location"), "", "the Hub's own city schema passes its own check");
});

test("answers far down a long page count, and answers come from the page's own text", () => {
  const html = wrap("", `<h2>About</h2><p>${"word ".repeat(6000)}</p><h3>What is the minimum order?</h3><p>500 cartons.</p>`);
  assert.equal(answeredOnPage("What is the minimum order for water in cartons?", pageFacts(html, url)), true);
});
