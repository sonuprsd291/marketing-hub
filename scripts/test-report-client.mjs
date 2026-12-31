import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { clientLines, plainSummary } from "../lib/report-client-rules.ts";
import { summaryHtml } from "../lib/report-html.ts";

/** Wording meant for the AI, including the words the task names. A client must never read any of it. */
const FOR_THE_AI = [/do not/i, /don['’]t/i, /never/i, /make no/i, /give no/i, /NO DATA/, /recommend/i, /EXPLAINED BY/, /automated check/i, /NaN|undefined|null|Infinity/];
const JARGON = /\b(CPL|CPA|CPC|CTR|AOV|ROAS|GA4|KPI|impressions?|sessions?|key events?|conversions?|leads?|organic|attribut\w+)\b/i;
const readable = (md) => { for (const words of FOR_THE_AI) assert.doesNotMatch(md, words); assert.doesNotMatch(md, JARGON); };

const t = (o = {}) => ({ impressions: 0, clicks: 0, positionSum: 0, sessions: 0, users: 0, conversions: 0, spend: 0, leads: 0, revenue: 0, purchases: 0, purchaseRevenue: 0, ...o });
const block = (cur, prev, o = {}) => ({ cur: t(cur), prev: t(prev), ...o });
const period = { start: "2026-11-23", end: "2026-11-29" }, previous = { start: "2026-11-16", end: "2026-11-22" };
const report = (o = {}) => ({ type: "weekly", client: { name: "Acme", currency: "INR", website: null, businessType: "lead_gen" }, period, previous, seoPeriod: period, social: { published: 0 }, alerts: [], ...o });
const work = (o = {}) => ({ verified: 0, inProgress: 0, items: [], results: { pages: 0, compared: 0, clicks: 0, improved: 0, worse: 0, unclear: 0 }, health: { now: 100, before: 100, fixed: 0, open: 0, scanned: false }, ...o });
const seo = (cur, prev, o = {}) => block(cur, prev, { topKeywords: [], ...o });
const ads = (cur, prev, campaigns = []) => block(cur, prev, { campaigns });
const line = (d, start) => clientLines(d).find((l) => l.startsWith(start));

/** Linked accounts with nothing imported, search and visits only this period, and a site that was never scanned. */
const newClient = (o = {}) => report({ seo: seo({ clicks: 84, impressions: 2800, positionSum: 25200 }), analytics: block({ sessions: 420, users: 350, conversions: 14 }), meta: ads(), googleAds: ads(), seoWork: work(), ...o });

test("no ad data, no previous period and a site never scanned: the client reads plain sentences", () => {
  const md = plainSummary(newClient());
  readable(md);
  assert.equal(md, `### Performance summary
- Google search: 84 clicks, shown 2,800 times, average position 9.0 (1 is the top). The period before has no data to compare with.
- SEO work: no website fixes went live this period. The website has not been scanned yet, so there is no site health score.
- Website: 420 visits from 350 visitors. Goal completions (calls, forms, purchases and similar): 14. The period before has no data to compare with.
- Meta Ads: no data available for this period.
- Google Ads: no data available for this period.

### Next week
- We'll report back next week.`);
  const started = plainSummary(newClient({ type: "monthly", googleAds: ads({ spend: 5000, clicks: 70, impressions: 3500, leads: 10 }, {}, [{ name: "Brand", spend: 4000, clicks: 50, impressions: 900, leads: 7, revenue: 0 }]) }));
  readable(started); assert.match(started, /### Next month/);
  assert.match(started, /- Google Ads: ₹5,000 spent, 10 enquiries, ₹500 per enquiry, click rate 2\.00%\. The period before has no data to compare with\.\n- Top Google Ads campaign by spend: Brand \(₹4,000 spent, 7 enquiries\)\./);
});

test("several businesses: each name, then its own plain sentences", () => {
  const shop = newClient({ client: { name: "Shop", currency: "INR", website: null, businessType: "ecommerce" }, ecommerce: block({}, {}, { spend: 0, previousSpend: 0 }) });
  const md = plainSummary(report({ client: { name: "Group", currency: "INR", website: null }, businesses: [{ id: "1", name: "Shop", website: null, data: shop }, { id: "2", name: "Clinic", website: null, data: newClient() }, { id: "3", name: "Office", website: null, data: report() }] }));
  readable(md);
  assert.match(md, /^### Performance summary\n\*\*Shop\*\*\n- Online sales: no data available for this period\.\n- Google search: 84 clicks/);
  assert.match(md, /- Google Ads: no data available for this period\.\n\n\*\*Clinic\*\*\n- Google search: 84 clicks/);
  assert.match(md, /\n\n\*\*Office\*\*\n- There are no figures to show for this period\.\n\n### Next week/);
  assert.match(summaryHtml(md), /<strong>Clinic<\/strong><\/p>\n<ul[^>]*>\n<li[^>]*>Google search/, "a heading and a list, not one long line");
});

test("no data, not connected, too little data and 0 stay different answers", () => {
  // Not connected (or not part of the service): the report has no block, so the text says nothing about it.
  assert.doesNotMatch(plainSummary(report({ googleAds: ads() })), /Meta|Website|Google search|Online sales/);
  assert.equal(line(report({ googleAds: ads() }), "Google Ads"), "Google Ads: no data available for this period.");
  // A real 0: money spent, nobody got in touch. There is no cost per enquiry then, and it isn't ₹0.
  const zero = line(report({ googleAds: ads({ spend: 4200, clicks: 490, impressions: 24500 }, { spend: 2800, clicks: 420, impressions: 21000, leads: 28 }) }), "Google Ads");
  assert.equal(zero, "Google Ads: ₹4,200 spent (up 50.0%), 0 enquiries (down 100.0%), click rate 2.00%.");
  assert.match(line(report({ googleAds: ads({ spend: 4200, leads: 3 }, { spend: 2800 }) }), "Google Ads"), /3 enquiries \(0 before\), ₹1,400 per enquiry\.$/);
  assert.match(line(report({ googleAds: ads({ leads: 2 }, { spend: 2800, leads: 7 }) }), "Google Ads"), /^Google Ads: ₹0\.00 spent \(down 100\.0%\), 2 enquiries \(down 71\.4%\)\.$/);
  // Too little data: shown, but too rarely for a position.
  assert.equal(line(report({ seo: seo({ impressions: 4, positionSum: 40 }, { clicks: 3, impressions: 60, positionSum: 480 }) }), "Google search"), "Google search: 0 clicks (down 100.0%), shown 4 times (down 93.3%), too little data for an average position.");
  assert.match(line(report({ seo: seo({ clicks: 3, impressions: 60, positionSum: 480 }, { clicks: 1, impressions: 4, positionSum: 40 }) }), "Google search"), /average position 8\.0 \(too little data before; 1 is the top\)\.$/);
  const bands = (now, before) => [[now, before], [0, 0]].map(([keywords, prevKeywords], i) => ({ label: String(i), keywords, prevKeywords })), words = (now, before) => ({ bands: bands(now, before), enteredTop10: 1, leftTop10: 0, improved: [], declined: [] });
  const terms = (cur, prev, k) => line(report({ seo: seo(cur, prev, { keywords: k }) }), "Search terms");
  assert.equal(terms({ impressions: 60 }, { impressions: 60 }, words(0, 0)), "Search terms on page one of Google: too little data for this period.");
  assert.equal(terms({ impressions: 60 }, { impressions: 60 }, words(3, 0)), "Search terms on page one of Google: 3 (too little data before).");
  assert.equal(terms({ impressions: 60 }, {}, words(3, 0)), "Search terms on page one of Google: 3.");
  assert.equal(terms({ impressions: 60 }, { impressions: 60 }, words(3, 2)), "Search terms on page one of Google: 3 (2 before); 1 reached it and 0 dropped off.");
  assert.equal(terms({}, { impressions: 60 }, words(0, 2)), undefined, "no data is already said once");
});

test("missing data is never a drop, and a real drop still gets a next step", () => {
  const before = { clicks: 400, impressions: 9000, positionSum: 81000 }, visits = { sessions: 900, users: 700, conversions: 40, purchases: 30, purchaseRevenue: 45000 };
  const gone = plainSummary(report({ seo: seo({}, before), analytics: block({}, visits), ecommerce: block({}, visits, { spend: 0, previousSpend: 0 }) }));
  assert.doesNotMatch(gone, /improving|down|100/); assert.equal(gone.match(/no data available for this period/g).length, 3);
  const both = plainSummary(report({ businesses: [{ id: "1", name: "Leads", website: null, data: report({ seo: seo({}, before) }) }, { id: "2", name: "Shop", website: null, data: report({ seo: seo({ ...before, clicks: 200 }, before) }) }] }));
  assert.match(both, /### What we're improving\n- Shop: Clicks from Google: we're working on this next week and will report the result\.\n\n### Next/);
  const mixed = plainSummary(report({ analytics: block(visits, { ...visits, sessions: 600, conversions: 20 }), googleAds: ads({ spend: 3000, leads: 10 }, { spend: 2000, leads: 20 }) }));
  assert.match(mixed, /^### Wins\n- Website goal completions \+100\.0%\n- Website visits \+50\.0%\n/);
  assert.match(mixed, /- Google Ads enquiries: we're .*\n- Google Ads cost per enquiry: we're .*\n- Google Ads: spend up while enquiries fell: we're /);
  assert.match(mixed, /keep building on what worked above and report back next week/); readable(mixed);
});

test("a shop: sales in plain words, 0 sales is a result, and nothing is added up twice", () => {
  const client = { name: "Shop", currency: "INR", website: null, businessType: "ecommerce" }, sold = { sessions: 700, users: 560, purchases: 14, purchaseRevenue: 21000 };
  const d = report({ client, ecommerce: block(sold, { sessions: 600, purchases: 7, purchaseRevenue: 14000 }, { spend: 5600, previousSpend: 0 }), meta: ads({ spend: 2100, purchases: 7, purchaseRevenue: 6300 }), googleAds: ads({ spend: 3500, purchases: 7, purchaseRevenue: 10500 }, { spend: 3500, purchases: 5, purchaseRevenue: 7000 }) });
  readable(plainSummary(d));
  assert.equal(line(d, "Online sales"), "Online sales: 14 purchases (up 100.0%) worth ₹21,000 (up 50.0%), ₹1,500 per order on average. That is 3.75 times the ₹5,600 spent on ads. These are sales tracked on the website: they can differ from your store's own orders, and they are not profit.");
  assert.equal(line(d, "Meta Ads:"), "Meta Ads: ₹2,100 spent, 7 purchases worth ₹6,300, ₹300 per purchase, return on ad spend 3.00x. The period before has no data to compare with.");
  assert.equal(line(d, "Google Ads:"), "Google Ads: ₹3,500 spent (no change), 7 purchases (up 40.0%) worth ₹10,500, ₹500 per purchase (₹700 before), return on ad spend 3.00x (2.00x before).");
  assert.ok(line(d, "Meta Ads and Google Ads can both count the same sale"));
  const none = clientLines(report({ client, ecommerce: block({ sessions: 700, users: 560 }, {}, { spend: 0, previousSpend: 0 }), meta: ads({ spend: 2100 }) }));
  assert.match(none[0], /^Online sales: 0 purchases\. These are sales/); assert.equal(none[1], "Meta Ads: ₹2,100 spent, 0 purchases. The period before has no data to compare with."); assert.equal(none.length, 2);
});

test("SEO work, AI answers and Bing in plain words", () => {
  const items = [{ page: "/about", what: "SEO title", before: "a", after: "b" }];
  const d = report({ seoWork: work({ verified: 1, inProgress: 2, items, health: { now: 82, before: 70, fixed: 1, open: 3, scanned: true }, bing: block({ clicks: 1, impressions: 40 }), sop: { done: [{ page: "/fees", keyword: "", action: "" }, { page: "/care", keyword: "home care", action: "" }], next: [], ai: { checks: 10, present: 3, share: 30, topSources: [] } } }) });
  assert.deepEqual(clientLines(d), [
    "SEO work: 1 website fix went live and was checked on the site (e.g. SEO title on /about); 2 more in progress. Site health: 82 out of 100 (70 before); 1 issue fixed, 3 still open. Click results are measured 5 weeks after each fix.",
    "SEO pages finished: /fees; /care (home care).",
    "AI assistants such as ChatGPT named your business in 3 of 10 buyer questions we asked (30%).",
    "Bing search: 1 click, shown 40 times. The period before has no data to compare with.",
  ]);
  readable(plainSummary(d));
  const results = (o) => clientLines(report({ seoWork: work({ results: { pages: 3, compared: 3, clicks: 14, improved: 2, worse: 0, unclear: 1, ...o } }) }))[0];
  assert.match(results({}), /Pages fixed earlier, compared with the rest of the site: 2 up, 0 down, 1 without a clear result \(14 more clicks in 28 days\)\.$/);
  assert.match(results({ clicks: -5, unclear: 0 }), /2 up, 0 down \(5 fewer clicks in 28 days\)\.$/);
  assert.match(results({ compared: 0, clicks: 0 }), /1 without a clear result\.$/, "not compared is not 0 clicks");
});

test("the Google profile says what can't be compared, without telling anyone what to do", () => {
  const cur = { views: 900, calls: 1, websiteClicks: 30, directions: 12, days: 5 }, local = { period, days: 5, wanted: 7, cur, prev: null, newReviews: 2, prevReviews: 0, newAverage: 5, rating: { avg: 4.6, n: 120 }, branches: [] };
  assert.equal(clientLines(report({ local }))[0], "Google Business Profile (your listing on Google Search and Maps): 1 call, 12 requests for directions, 30 website clicks, 900 profile views, 2 new reviews (0 before). Overall rating: 4.6 from 120 reviews. Google has published 5 of 7 days so far. Google has no full figures for the period before, so only reviews are compared.");
  const two = clientLines(report({ local: { ...local, prev: { ...cur, calls: 2, views: 0 }, branches: [{}, {}] } }))[0];
  assert.match(two, /Maps, 2 branches together\): 1 call \(down 50\.0%\), 12 requests for directions \(no change\)/); assert.match(two, /900 profile views \(0 before\)/); assert.match(two, /5 of 7 days so far, compared with the same number of days before\.$/);
  readable(plainSummary(report({ local })));
});

test("daily checks stay internal; the reason our team gave is said once per channel", () => {
  const note = "We paused the ads on purpose";
  const alerts = [{ message: "Meta Ads stopped spending yesterday (7-day avg ₹874/day). Check billing.", severity: "critical", note }, { message: "Meta spent ₹300 yesterday with zero leads.", severity: "warning", note }, { message: "Google Ads CPC rose to ₹40.", severity: "warning" }, { message: "Meta link CTR was 0.4% yesterday.", severity: "warning", note: "New pictures are coming" }, { message: "acme.example is not answering.", severity: "critical", note: "Planned move to a new server" }];
  assert.deepEqual(clientLines(report({ alerts })), [`Note from our team on Meta Ads: ${note}`, "Note from our team: Planned move to a new server"]);
});

test("keywords, posts and tasks: counted, and left out when there is nothing to say", () => {
  const targets = [{ keyword: "home care", main: true, position: 4.2, change: 1.2 }, { keyword: "nurse", main: true, position: 8, change: 0 }, { keyword: "clinic", main: true, position: null, change: null }, { keyword: "other", main: false, position: 2, change: 1 }];
  const workDone = { done: 0, byService: [], items: [], ongoing: [], inProgress: 3 };
  const lines = clientLines(report({ seo: seo({ clicks: 9, impressions: 90, positionSum: 900 }, {}, { targets }), social: { published: 1 }, workDone }));
  assert.deepEqual(lines.slice(1), ['Priority keywords on Google: "home care" at position 4.2 (up 1.2 places), "nurse" at position 8.0.', "Social media: 1 post published.", "Work in progress: 3 tasks."]);
  const done = { done: 2, byService: [{ label: "SEO", n: 2 }], items: [{ title: "Pricing page" }], inProgress: 0, ongoing: [{ title: "Link building", service: "SEO", days: 1, links: [{}, {}] }] };
  assert.deepEqual(clientLines(report({ workDone: done })), ["Work completed this period: 2 tasks (SEO 2), e.g. Pricing page. Ongoing work: Link building (SEO) on 1 day, 2 links."]);
  assert.deepEqual(clientLines(report({ workDone: done, work: { total: 1, groups: [], brief: [{ label: "1 task completed", n: 1, examples: ["Pricing page"] }] } })), ["Work done by the agency this period: 1 task completed (e.g. Pricing page)."]);
});

test("the client's sentences need no server: everything they load is a pure file", () => {
  const seen = new Set(), visit = (file) => {
    if (seen.has(file)) return; seen.add(file);
    const code = fs.readFileSync(new URL(`../lib/${file}.ts`, import.meta.url), "utf8");
    assert.doesNotMatch(code, /^import (?!type).*"(server-only|next\/|drizzle-orm|pg|\.\/db|@\/)/m, file);
    for (const [, id] of code.matchAll(/^import (?!type)[^;]*?from "\.\/([^"]+)"/gm)) visit(id);
  };
  visit("report-client-rules"); assert.ok(seen.size > 5, [...seen].join());
});
