/** The client's words in a report written without the AI: plain, honest about missing data, and free of anything meant for the AI or the team. */
import test from "node:test";
import assert from "node:assert/strict";
import { clientLines, clientNumbers, withoutAiNotes } from "../lib/report-plain-rules.ts";
import { clientFallback, toneSignals } from "../lib/report-tone-rules.ts";
import { renderReportHtml, summaryHtml } from "../lib/report-html.ts";
import { emptyTotals } from "../lib/metrics.ts";

const t = (o = {}) => ({ ...emptyTotals(), ...o });
const base = (o = {}) => ({ type: "weekly", client: { name: "Acme", currency: "INR", website: null, businessType: "lead_gen" }, period: { start: "2026-11-23", end: "2026-11-29" }, previous: { start: "2026-11-16", end: "2026-11-22" }, seoPeriod: { start: "2026-11-20", end: "2026-11-26" }, social: { published: 0 }, alerts: [], ...o });
const only = (o) => { const l = clientLines(base(o)); assert.equal(l.length, 1, l.join("\n")); return l[0]; };
const shop = { name: "Acme", currency: "INR", website: null, businessType: "ecommerce" };
const health = { now: 82, before: 70, fixed: 4, open: 3, scanned: true }, none = { pages: 0, compared: 0, clicks: 0, improved: 0, worse: 0, unclear: 0 };

test("search, website and ads read as sentences with the change in brackets", () => {
  assert.equal(only({ seo: { cur: t({ clicks: 150, impressions: 7900, positionSum: 7900 * 12.3 }), prev: t({ clicks: 100, impressions: 8000, positionSum: 8000 * 13.1 }), topKeywords: [] } }), "**Google search:** 150 clicks (+50.0%), shown 7,900 times (−1.3%), average position 12.3 (was 13.1).");
  assert.equal(only({ analytics: { cur: t({ sessions: 1200, users: 900, conversions: 1 }), prev: t({ sessions: 1200, users: 800, conversions: 0 }) } }), "**Website:** 1,200 visits (no change) from 900 visitors, and 1 goal completion such as calls, forms or purchases (none the week before).");
  assert.equal(only({ meta: { cur: t({ spend: 5000, leads: 12, clicks: 120, impressions: 10000 }), prev: t({ spend: 4000, leads: 10, clicks: 90, impressions: 9000 }), campaigns: [{ name: "Diwali", spend: 3000, clicks: 80, impressions: 6000, leads: 1, revenue: 0 }] } }), "**Meta Ads:** ₹5,000 spent (+25.0%), 12 enquiries (+20.0%) at ₹417 each (was ₹400). 1.20% of ad views led to a click. Largest campaign: Diwali (₹3,000 spent, 1 result).");
  assert.equal(only({ social: { published: 1 } }), "**Social media:** 1 post published.");
});
test("a shop reads about purchases, and an overlap between ad platforms is said once", () => {
  const cur = t({ spend: 2000, purchases: 10, purchaseRevenue: 10000 }), prev = t({ spend: 2000, purchases: 5, purchaseRevenue: 5000 });
  assert.equal(only({ client: shop, googleAds: { cur, prev, campaigns: [] } }), "**Google Ads:** ₹2,000 spent (no change), 10 purchases (+100.0%) worth ₹10,000 at ₹200 each (was ₹400). Sales were 5.00 times the spend (was 2.50 times).");
  assert.equal(only({ client: shop, ecommerce: { cur, prev, spend: 2000, previousSpend: 2000 } }), "**Online store:** 10 purchases (+100.0%) worth ₹10,000 (+100.0%), ₹1,000 each on average. Sales were 5.00 times the ₹2,000 spent on ads. Google Analytics counts these on the website, so your store's own order list can differ.");
  const both = clientLines(base({ client: shop, meta: { cur, prev, campaigns: [] }, googleAds: { cur, prev, campaigns: [] } }));
  assert.equal(both.filter((l) => /both count the same sale/.test(l)).length, 1); assert.equal(both.length, 3);
});
test("no data, nothing to compare with and zero are three different things", () => {
  assert.equal(only({ meta: { cur: t(), prev: t({ spend: 1000, leads: 12 }), campaigns: [] } }), "**No data available for this week:** Meta Ads.");
  assert.equal(only({ type: "monthly", seo: { cur: t(), prev: t(), topKeywords: [] }, meta: { cur: t(), prev: t(), campaigns: [] } }), "**No data available for this month:** Google search, Meta Ads.");
  const first = only({ type: "monthly", googleAds: { cur: t({ spend: 1000, leads: 4 }), prev: t(), campaigns: [] } });
  assert.equal(first, "**Google Ads:** ₹1,000 spent, 4 enquiries at ₹250 each. There are no figures from the month before to compare with.");
  // Money spent and nobody enquired is a real zero: said plainly, without a cost per enquiry.
  assert.match(only({ meta: { cur: t({ spend: 1000, clicks: 5, impressions: 1000 }), prev: t({ spend: 1000, leads: 3 }), campaigns: [] } }), /no enquiries recorded \(3 the week before\)\. 0\.50% of ad views/);
  assert.match(only({ client: shop, meta: { cur: t({ spend: 1000 }), prev: t({ spend: 900 }), campaigns: [] } }), /no purchases recorded\.$/);
  assert.match(only({ client: shop, ecommerce: { cur: t({ sessions: 40 }), prev: t({ sessions: 30, purchases: 2, purchaseRevenue: 10 }), spend: 0, previousSpend: 0 } }), /no purchases recorded by Google Analytics \(2 the week before\)\.$/);
  assert.match(only({ analytics: { cur: t({ sessions: 5, users: 4 }), prev: t({ sessions: 5, users: 4 }) } }), /no goal completions such as calls, forms or purchases recorded\.$/);
  assert.equal(clientNumbers(base()), "- No figures were recorded for this week.");
});
test("rankings: page one, the moves that are known, and the priority keywords", () => {
  const k = { bands: [{ label: "1–3", keywords: 4, prevKeywords: 2 }, { label: "4–10", keywords: 30, prevKeywords: 28 }, { label: "11–20", keywords: 90, prevKeywords: 80 }], enteredTop10: 6, leftTop10: 2, improved: [{ query: "new one", position: 5, prevPosition: null, change: null }, { query: "red pots", position: 8.3, prevPosition: 12, change: 3.7 }], declined: [] };
  const lines = clientLines(base({ seo: { cur: t({ clicks: 1, impressions: 10, positionSum: 50 }), prev: t({ clicks: 1, impressions: 10, positionSum: 50 }), topKeywords: [], keywords: k, targets: [{ keyword: "blue pots", main: true, position: 3.2, prevPosition: 4.3, change: 1.1 }, { keyword: "not ranking", main: true, position: null, prevPosition: null, change: null }, { keyword: "side", main: false, position: 2, prevPosition: 2, change: 0 }] } }));
  assert.equal(lines[1], '**Google page one:** 34 search terms (30 the week before). 6 moved up to page one and 2 dropped off it. Biggest gains: "red pots" from 12 to 8.3.');
  assert.equal(lines[2], '**Priority keywords:** "blue pots" at position 3.2 (up 1.1).');
  // Nothing to compare with: 34 terms on page one, not "34 moved up to page one".
  const first = clientLines(base({ seo: { cur: t({ clicks: 1, impressions: 10, positionSum: 50 }), prev: t(), topKeywords: [], keywords: { ...k, bands: k.bands.map((b) => ({ ...b, prevKeywords: 0 })), enteredTop10: 34, leftTop10: 0 } } }));
  assert.equal(first[1], "**Google page one:** 34 search terms.");
});
test("SEO work: what was done, no score for a site nobody scanned, no result before it is measured", () => {
  assert.equal(only({ seoWork: { verified: 2, inProgress: 1, items: [{ page: "/", what: "SEO title", before: "", after: "" }], results: none, health } }), "**SEO work:** 2 website fixes went live and were checked on the site (for example: SEO title on the home page), and 1 more is in progress. Site health score: 82 out of 100 (was 70), with 4 issues fixed and 3 still open. What each fix changed is measured 5 weeks later.");
  assert.equal(only({ seoWork: { verified: 0, inProgress: 3, items: [], results: { ...none, pages: 3, improved: 2, worse: 1 }, health: { ...health, scanned: false } } }), "**SEO work:** 3 website fixes are in progress. Of 3 pages fixed earlier, 2 now do better on Google and 1 does worse.");
  assert.match(only({ seoWork: { verified: 0, inProgress: 0, items: [], results: { ...none, pages: 1, unclear: 1 }, health: { ...health, scanned: false } } }), /1 page fixed earlier shows no clear change yet\.$/);
  assert.deepEqual(clientLines(base({ seoWork: { verified: 0, inProgress: 0, items: [], results: none, health: { ...health, scanned: false } } })), [], "nothing done and nothing scanned: the report's cards say so");
  // First scanned in this period: the score before is not a real one, so neither the summary nor the card compares with it.
  const work = { verified: 0, inProgress: 0, items: [], results: none, health: { now: 60, before: 100, fixed: 0, open: 9, scanned: true, scannedBefore: false } };
  assert.equal(only({ seoWork: work }), "**SEO work:** Site health score: 60 out of 100, with 0 issues fixed and 9 still open.");
  const card = (w) => renderReportHtml({ agency: "A", footer: null, data: base({ seoWork: w }), summary: "", clientName: "Acme" });
  assert.match(card(work), /60\/100<\/div><div[^>]*>no earlier score to compare with · 0 issues fixed/); assert.ok(!card(work).includes("from 100"));
  assert.match(card({ ...work, health: { ...work.health, scannedBefore: true } }), /−40<\/span> from 100/);
});
test("the Google profile and enquiries by page", () => {
  const n = (calls) => ({ calls, directions: 1, websiteClicks: 30, views: 400, days: 7 });
  const l = { period: {}, days: 5, wanted: 7, cur: n(12), prev: n(10), newReviews: 1, prevReviews: 2, newAverage: 5, rating: { avg: 4.46, n: 20 }, branches: [] };
  assert.equal(only({ local: l }), "**Google Business Profile:** 12 calls (+20.0%), 1 direction request (no change), 30 website clicks (no change) and 400 profile views (no change). 1 new review (2 the week before), and an overall rating of 4.5 from 20 reviews. Google has published 5 of 7 days so far.");
  assert.match(only({ local: { ...l, days: 7, prev: null, rating: null } }), /400 profile views\. There are no figures from the week before to compare with\. 1 new review \(2 the week before\)\.$/);
  assert.match(only({ local: { ...l, days: 7, newReviews: 0, prevReviews: 0, rating: null } }), /\. No new reviews\.$/);
  assert.match(only({ local: { ...l, days: 7, newReviews: 0 } }), /\. No new reviews \(2 the week before\), and an overall rating of 4\.5/);
  const row = (page, leads) => ({ page, clicks: null, leads, prevLeads: 0, search: 0, won: 0, worked: false });
  assert.equal(only({ pageLeads: { source: "crm", rows: [row("/", 5), row("/pots", 2), row("/new", 0)], more: 0, total: 20, prevTotal: 15, search: 8, noPage: 13, quiet: [] } }), "**Enquiries by page:** 20 this week (15 the week before), 8 of them from search. Top pages: the home page (5), /pots (2).");
  assert.equal(only({ type: "monthly", pageLeads: { source: "ga4", rows: [row("/", 1)], more: 0, total: 1, prevTotal: 0, search: 0, noPage: 0, quiet: [] } }), "**Goal completions by page:** 1 this month. Top pages: the home page (1).");
});

const REASON = "We paused the ads because the owner is short of cash", ALERT = "Meta Ads spend fell 100% on 24 Nov";
const FOR_THE_AI = /NO DATA|EXPLAINED BY|\b([Dd]o not|[Mm]ake no|[Gg]ive no|[Nn]ever|automated check)\b/, JARGON = /\b(CPL|CPA|CTR|ROAS|AOV|GA4|sessions|key events|impressions)\b/;
/** Every part of a report, each empty, without a period before, or full. */
const PARTS = {
  seo: (c, p) => ({ cur: c, prev: p, topKeywords: [] }), analytics: (c, p) => ({ cur: c, prev: p }), meta: (c, p) => ({ cur: c, prev: p, campaigns: [] }), googleAds: (c, p) => ({ cur: c, prev: p, campaigns: [] }), ecommerce: (c, p) => ({ cur: c, prev: p, spend: c.spend, previousSpend: p.spend }),
  local: (c, p) => ({ period: {}, days: 5, wanted: 7, cur: { calls: c.clicks, directions: 0, websiteClicks: 0, views: 0, days: 5 }, prev: p.clicks ? { calls: p.clicks, directions: 0, websiteClicks: 0, views: 0, days: 5 } : null, newReviews: 0, prevReviews: 0, newAverage: null, rating: null, branches: [] }),
  seoWork: (c, p) => ({ verified: c.leads, inProgress: 0, items: [], results: none, health: { ...health, scanned: !!p.leads }, bing: { cur: c, prev: p } }),
};
test("whatever is connected or missing, the client never reads a note to the AI, an alert, the team's reason or jargon", () => {
  const full = t({ clicks: 10, impressions: 100, positionSum: 500, sessions: 50, users: 40, conversions: 3, spend: 900, leads: 4, revenue: 0, purchases: 2, purchaseRevenue: 1500 }), few = t({ ...full, clicks: 40, impressions: 300, sessions: 90, conversions: 9, spend: 1800, leads: 9, purchases: 9, purchaseRevenue: 4000 }), dear = t({ ...full, spend: 9000, leads: 40, clicks: 90, impressions: 900 }), states = [null, [t(), t()], [t(), full], [full, t()], [full, few], [few, full], [dear, few], [few, dear]];
  const keys = Object.keys(PARTS); let checked = 0, seed = 7;
  const pick = () => states[(seed = (seed * 48271) % 2147483647) % states.length];
  for (const type of ["weekly", "monthly"]) for (const businessType of ["lead_gen", "ecommerce"]) for (let i = 0; i < 1500; i++) {
    const d = base({ type, client: { ...shop, businessType }, alerts: [{ message: ALERT, severity: "critical", note: REASON }] });
    for (const k of keys) { const s = pick(); if (s) d[k] = PARTS[k](...s); }
    const many = { ...d, businesses: [{ id: "1", name: "Shop A", website: null, data: d }, { id: "2", name: "Shop B", website: null, data: base({ type, client: d.client, alerts: d.alerts }) }] };
    for (const x of [d, many]) {
      const text = clientFallback(toneSignals(x), x); checked++;
      assert.doesNotMatch(text, FOR_THE_AI); assert.doesNotMatch(text, JARGON); assert.doesNotMatch(text, /NaN|Infinity|undefined|null/); assert.ok(!text.includes(REASON) && !text.includes(ALERT), text);
    }
  }
  assert.equal(checked, 12000);
});
test("several businesses: a short list under each name, and one with nothing recorded says so", () => {
  const d = base({ businesses: [{ id: "1", name: "Shop A", website: null, data: base({ social: { published: 2 } }) }, { id: "2", name: "Shop B", website: null, data: base() }] });
  const text = clientFallback(toneSignals(d), d);
  assert.match(text, /### Performance summary\n\*\*Shop A\*\*\n- \*\*Social media:\*\* 2 posts published\.\n\*\*Shop B\*\*\n- No figures were recorded for this week\.\n/);
  assert.match(summaryHtml(text), /<strong>Shop A<\/strong><\/p>\n<ul[^>]*>\n<li[^>]*><strong>Social media:<\/strong> 2 posts/);
});

test("a report saved with the old notes reads clean; the client's facts stay", () => {
  const old = `### Performance summary
- Organic search: 150 clicks (+50.0%).
- SEO work: 0 website fixes went live and were confirmed on the site this period; 2 more in progress. The website has not been scanned yet, so give no site health score. Click results are measured 28 days after each fix.
- Google Business Profile: 12 calls. Previous period: NO DATA, so make no comparison for calls, directions, clicks or views.
- Meta Ads: NO DATA imported for this period (account not connected, no delivery, or sync pending). Do not describe this as zero performance, a failure, or a new campaign, and do not recommend actions for it.
- Google Ads: current period spend ₹900, 4 leads/conversions, CTR 1.20%. Previous period: NO DATA, so make no comparison and do not call the channel new or newly launched.
- Meta Ads: spend ₹900, purchase ROAS 2.00x (previous 1.00x). Attribution may overlap other platforms; do not add platform purchases together.
- Single-day automated checks flagged (daily figures, not weekly totals, so they may differ from the totals above): ${ALERT} — EXPLAINED BY OUR TEAM: ${REASON} | Clicks fell

### Next week
- We'll keep building.`;
  const clean = `### Performance summary
- Organic search: 150 clicks (+50.0%).
- SEO work: 0 website fixes went live and were confirmed on the site this period; 2 more in progress. Click results are measured 28 days after each fix.
- Google Business Profile: 12 calls. There are no earlier figures to compare with.
- Meta Ads: no data available for this period.
- Google Ads: current period spend ₹900, 4 leads/conversions, CTR 1.20%. There are no earlier figures to compare with.
- Meta Ads: spend ₹900, purchase ROAS 2.00x (previous 1.00x). Meta and Google can both count the same sale.

### Next week
- We'll keep building.`;
  assert.equal(withoutAiNotes(old), clean);
  // Saved from the edit box (Windows line ends), and as one paragraph per business.
  assert.equal(withoutAiNotes(old.replace(/\n/g, "\r\n")).replace(/\r/g, ""), clean);
  assert.equal(withoutAiNotes(`- **Shop A**: Social: 2 posts published. Single-day automated checks flagged (daily figures): ${ALERT} — EXPLAINED BY OUR TEAM: ${REASON}\n- **Shop B**: ok`), "- **Shop A**: Social: 2 posts published.\n- **Shop B**: ok");
  assert.equal(withoutAiNotes(`Spend fell — EXPLAINED BY OUR TEAM: ${REASON}`), "Spend fell");
  const fine = "### Summary\nNo data is available for Google Ads this period. Do not worry: we never stop. We checked it once a day.\n\n### Wins\n- 3 posts — all on time";
  assert.equal(withoutAiNotes(fine), fine, "an ordinary summary is left exactly as it is");
});
