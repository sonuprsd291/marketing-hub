/** A linked account that sent nothing: the AI, the list of drops and the report itself say "no data", never a fall to 0. A real 0 stays a 0. */
import test from "node:test";
import assert from "node:assert/strict";
import { kpiLines } from "../lib/jobs/reports.ts";
import { clientFallback, teamFallback, toneBrief, toneSignals } from "../lib/report-tone-rules.ts";
import { clientLines, withoutAiNotes } from "../lib/report-plain-rules.ts";
import { renderReportHtml } from "../lib/report-html.ts";
import { emptyTotals } from "../lib/metrics.ts";

const t = (o = {}) => ({ ...emptyTotals(), ...o }), none = t();
const base = (o = {}) => ({ type: "monthly", client: { name: "Acme", currency: "INR", website: null, businessType: "lead_gen" }, period: { start: "2026-11-01", end: "2026-11-30" }, previous: { start: "2026-10-01", end: "2026-10-31" }, seoPeriod: { start: "2026-11-01", end: "2026-11-30" }, social: { published: 0 }, alerts: [], ...o });
const shop = { name: "Acme", currency: "INR", website: null, businessType: "ecommerce" };
const search = t({ clicks: 600, impressions: 15000, positionSum: 90000 }), site = t({ sessions: 1800, users: 1500, conversions: 60, purchases: 40, purchaseRevenue: 36000 }), ads = t({ spend: 5000, leads: 20, clicks: 300, impressions: 20000 });
/** The parts of a report that come from Search Console and Analytics, for a month that has data (1) or not (0), and the month before it. */
const parts = (now, before) => ({
  seo: {
    cur: now ? search : none, prev: before ? search : none, topKeywords: [],
    keywords: { bands: [{ label: "1–3", keywords: now ? 1 : 0, prevKeywords: before ? 1 : 0 }, { label: "4–10", keywords: now ? 2 : 0, prevKeywords: before ? 2 : 0 }], enteredTop10: now && !before ? 3 : 0, leftTop10: before && !now ? 3 : 0, improved: now && !before ? [{ query: "red pots", position: 3, prevPosition: null, change: null }] : [], declined: before && !now ? [{ query: "blue pots", position: null, prevPosition: 4, change: null }] : [] },
    targets: [{ keyword: "steel pots", main: true, position: now ? 5.2 : null, prevPosition: before ? 6.1 : null, change: now && before ? 0.9 : null, impressions: now ? 900 : 0, prevImpressions: before ? 900 : 0 }],
  },
  pageLeads: { source: "ga4", rows: [{ page: "/pots", clicks: null, leads: now ? 9 : 0, prevLeads: before ? 8 : 0, search: now ? 5 : 0, won: 0, worked: false }], more: 0, total: now ? 9 : 0, prevTotal: before ? 8 : 0, search: now ? 5 : 0, noPage: 0, quiet: [] },
  analytics: { cur: now ? site : none, prev: before ? site : none },
  ecommerce: { cur: now ? site : none, prev: before ? site : none, spend: 5000, previousSpend: 4000 },
});
const GONE = base(parts(0, 1)), FIRST = base(parts(1, 0)), NEVER = base(parts(0, 0)), FULL = base(parts(1, 1));
const render = (d) => renderReportHtml({ agency: "DBS", footer: null, data: d, summary: "", clientName: "Acme" });
const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
/** The table under a heading: a row per number, as [label, this period, previous, change]. */
const table = (html, title) => {
  const part = html.split("<h2").slice(1).find((s) => s.split("</h2>")[0].includes(title));
  return part && [...part.split("</table>")[0].matchAll(/<tr.*?<\/tr>/gs)].slice(1).map(([row]) => [...row.matchAll(/<td.*?<\/td>/gs)].map(([cell]) => text(cell.replace(/<div.*?<\/div>/gs, ""))));
};
/** The cards at the top, as [label, number, note]. */
const cards = (html) => [...(html.split('class="kpi-cards"')[1]?.split("</table>")[0] ?? "").matchAll(/<td.*?<\/td>/gs)].map(([cell]) => [...cell.matchAll(/<div.*?<\/div>/gs)].map(([line]) => text(line)));

const NO_DATA = (label) => `${label}: NO DATA imported for this period (account not connected, no delivery, or sync pending). Do not describe this as zero performance, a failure, or a new campaign, and do not recommend actions for it.`;
const NO_PREVIOUS = "Previous period: NO DATA, so make no comparison and do not call the channel new or newly launched.";

test("the AI hears NO DATA for search, website and online sales in the words used for ads, and nothing made from the gap", () => {
  const channels = ["Ecommerce (GA4)", "Organic search", "Website", "Meta Ads"].map(NO_DATA);
  // Also not told: "0 search terms on page one, 3 dropped off" and "0 goal completions (previous 8)".
  assert.deepEqual(kpiLines({ ...GONE, meta: { cur: none, prev: ads, campaigns: [] } }), channels);
  assert.deepEqual(kpiLines({ ...NEVER, meta: { cur: none, prev: none, campaigns: [] } }), channels);
});
test("without data for the period before, the AI gets the figures and is told not to compare", () => {
  assert.deepEqual(kpiLines({ ...FIRST, meta: { cur: ads, prev: none, campaigns: [] } }), [
    `Ecommerce (GA4): 40 purchases; purchase revenue ₹36,000; AOV ₹900; tracked ad spend ₹5,000; revenue / tracked ad spend 7.20x. GA4 is tracked website activity, not store fulfilled orders or profit. ${NO_PREVIOUS}`,
    `Organic search: 600 clicks, 15,000 impressions, avg position 6.0. ${NO_PREVIOUS}`,
    "Keyword positions: 3 search terms on Google page one.",
    'Priority keywords: "steel pots" position 5.2.',
    "Goal completions by landing page: /pots 9. Total 9, 5 of them from search.",
    `Website: 1,800 sessions, 1,500 users, 60 key events. ${NO_PREVIOUS}`,
    `Meta Ads: current period spend ₹5,000, 20 leads/conversions, CTR 1.50%. ${NO_PREVIOUS}`,
  ]);
  const bing = { verified: 0, inProgress: 0, items: [], results: { pages: 0 }, health: { scanned: false }, bing: { cur: search, prev: none } };
  assert.equal(kpiLines(base({ seoWork: bing })).at(-1), `Bing: 600 clicks, 15,000 impressions. ${NO_PREVIOUS}`);
});
test("with data in both periods the AI's lines are as they were", () => {
  assert.deepEqual(kpiLines(FULL), [
    "Ecommerce (GA4): 40 purchases; purchase revenue ₹36,000 (+0.0%); AOV ₹900; tracked ad spend ₹5,000; revenue / tracked ad spend 7.20x. GA4 is tracked website activity, not store fulfilled orders or profit.",
    "Organic search: 600 clicks (+0.0%), 15,000 impressions (+0.0%), avg position 6.0 (previously 6.0).",
    "Keyword positions: 3 search terms on Google page one (previously 3); 0 reached page one, 0 dropped off.",
    'Priority keywords: "steel pots" position 5.2 (up 0.9).',
    "Goal completions by landing page: /pots 9 (previous 8). Total 9 (previous 8), 5 of them from search.",
    "Website: 1,800 sessions (+0.0%), 1,500 users, 60 key events (+0.0%).",
  ]);
});
test("no data is never a win, a dip or a drop, for one business or several", () => {
  for (const d of [GONE, FIRST, NEVER]) {
    const s = toneSignals(d);
    assert.deepEqual(s, { wins: [], minor: [], major: [] });
    assert.match(toneBrief(s), /MENTION EACH OF THESE ONCE.*: none\.\nLEAVE THESE OUT.*: none\.$/);
    assert.match(teamFallback(s), /Nothing got worse in the figures we have/);
    assert.doesNotMatch(clientFallback(s, d), /What we're improving|100|dropped off|0 search terms|by page:\*\* none/);
  }
  const fell = base({ ...parts(1, 1), analytics: { cur: t({ sessions: 900, conversions: 20 }), prev: site } });
  assert.deepEqual(toneSignals(base({ businesses: [{ name: "Shop A", data: GONE }, { name: "Shop B", data: fell }] })).major.map((s) => s.label), ["Shop B: Website key events"]);
});
test("the report says there is no data and shows dashes, not a fall to 0", () => {
  const html = render(GONE);
  assert.deepEqual(cards(html), [["Google clicks", "No data", "this period"], ["Website visits", "No data", "this period"]]);
  assert.deepEqual(table(html, "Organic Search"), [["Clicks from Google", "—", "600", "—"], ["Times shown on Google", "—", "15,000", "—"], ["Click-through rate", "—", "4.00%", "—"], ["Average Google position", "—", "6.0", "—"]]);
  assert.deepEqual(table(html, "Website (Google Analytics)"), [["Website visits", "—", "1,800", "—"], ["Visitors", "—", "1,500", "—"], ["Goal completions", "—", "60", "—"]]);
  // What the ads cost is known without Analytics.
  assert.deepEqual(table(html, "Ecommerce"), [["Purchase revenue", "—", "₹36,000", "—"], ["Purchases", "—", "40", "—"], ["Average order value", "—", "₹900", "—"], ["Tracked ad spend", "₹5,000", "₹4,000", "+25.0%"], ["Revenue / tracked ad spend", "—", "9.00x", "—"]]);
  assert.equal(html.match(/No data available this period\./g).length, 3, "one note per table");
  assert.match(text(html), /★ steel pots 6\.1 — —/);
  assert.doesNotMatch(text(html), /100\.0%|Not showing|dropped off|Search terms by Google position|Goal completions by page/);
  assert.deepEqual(cards(render({ ...GONE, client: shop }))[0], ["Purchases", "No data", "this period"]);
});
test("with nothing before, the report shows a dash instead of 0 and \"new\"", () => {
  const html = render(FIRST);
  assert.deepEqual(cards(html), [["Google clicks", "600", "— vs previous"], ["Website visits", "1,800", "— vs previous"]]);
  assert.deepEqual(table(html, "Organic Search"), [["Clicks from Google", "600", "—", "—"], ["Times shown on Google", "15,000", "—", "—"], ["Click-through rate", "4.00%", "—", "—"], ["Average Google position", "6.0", "—", "—"]]);
  assert.equal(html.match(/No data available for the previous period, so there is nothing to compare with\./g).length, 3);
  assert.match(text(html), /★ steel pots — 5\.2 —/); assert.match(text(html), /1–3 1 — — 4–10 2 — —/); assert.match(text(html), /9 goal completions this period, 5 of them from search\. .*\/pots 9 — 5 /);
  assert.doesNotMatch(text(html), /\bnew\b|Not showing|reached page one|Biggest ranking gains|\(0 before\)/);
});
test("no data in either period: no table, only a line at the end, the way it is for ads", () => {
  const html = render({ ...NEVER, meta: { cur: none, prev: none, campaigns: [] } });
  assert.match(text(html), /No data available this period: Ecommerce \(Google Analytics\), Meta Ads \(Facebook &amp; Instagram\), Organic Search \(SEO\), Website \(Google Analytics\)\./);
  assert.deepEqual(cards(html), []); for (const title of ["Ecommerce", "Meta Ads", "Organic Search", "Website"]) assert.equal(table(html, title), undefined, title);
});
test("ads with one empty period follow the same rule, and a sum is only compared like for like", () => {
  const more = t({ ...ads, spend: 6000, leads: 30 }), html = render(base({ meta: { cur: none, prev: ads, campaigns: [] }, googleAds: { cur: more, prev: ads, campaigns: [] } }));
  assert.deepEqual(table(html, "Meta Ads")[0], ["Spend", "—", "₹5,000", "—"]); assert.deepEqual(table(html, "Google Ads")[0], ["Spend", "₹6,000", "₹5,000", "+20.0%"]);
  assert.deepEqual(cards(html), [["Enquiries", "30", "— vs previous"], ["Ad spend", "₹6,000", "— vs previous"]], "without Meta the total would seem to have fallen");
  assert.deepEqual(cards(render(base({ meta: { cur: more, prev: ads, campaigns: [] }, googleAds: { cur: none, prev: none, campaigns: [] } })))[0], ["Enquiries", "30", "+50.0% vs previous"]);
});
test("visits without a purchase are a real 0: the fall is shown, counted and told to the AI", () => {
  const d = base({ client: shop, ecommerce: { cur: t({ sessions: 900, users: 700 }), prev: site, spend: 0, previousSpend: 0 } }), html = render(d);
  assert.deepEqual(cards(html), [["Purchases", "0", "−100.0% vs previous"]]);
  assert.deepEqual(table(html, "Ecommerce").slice(0, 2), [["Purchase revenue", "₹0.00", "₹36,000", "−100.0%"], ["Purchases", "0", "40", "−100.0%"]]);
  // No ad account sent anything, so what was spent is unknown and not ₹0.
  assert.deepEqual(table(html, "Ecommerce")[3], ["Tracked ad spend", "—", "—", "—"]);
  assert.deepEqual(toneSignals(d).major.map((s) => s.label), ["Purchases", "Purchase revenue"]);
  assert.match(kpiLines(d)[0], /^Ecommerce \(GA4\): 0 purchases; purchase revenue ₹0\.00 \(-100\.0%\); AOV unavailable; tracked ad spend unavailable;/);
  // The first purchases ever, in a shop that had visits before: that is new.
  assert.deepEqual(table(render({ ...d, ecommerce: { ...d.ecommerce, cur: site, prev: t({ sessions: 900 }) } }), "Ecommerce")[1], ["Purchases", "40", "0", "new"]);
  // Analytics had visits and no goals: also real, page by page too.
  const quiet = base({ ...parts(0, 1), analytics: { cur: t({ sessions: 900 }), prev: site } });
  assert.match(text(render(quiet)), /0 goal completions this period \(8 before\)/); assert.match(kpiLines(quiet).join("\n"), /Total 0 \(previous 8\)/);
  // The Business Suite counts enquiries itself, whatever Analytics has.
  assert.match(text(render({ ...GONE, pageLeads: { ...GONE.pageLeads, source: "crm" } })), /0 enquiries this period \(8 before\)/);
});
test("a handful of impressions is too little data for a position, which is not the same as none", () => {
  const few = t({ clicks: 1, impressions: 4, positionSum: 9 }), d = base({ seo: { cur: few, prev: search, topKeywords: [] } });
  assert.equal(kpiLines(d)[0], "Organic search: 1 clicks (-99.8%), 4 impressions (-100.0%), avg position too little data (previously 6.0).");
  assert.deepEqual(table(render(d), "Organic Search"), [["Clicks from Google", "1", "600", "−99.8%"], ["Times shown on Google", "4", "15,000", "−100.0%"], ["Click-through rate", "Too little data", "4.00%", "—"], ["Average Google position", "Too little data", "6.0", "—"]]);
  assert.equal(clientLines(d)[0], "**Google search:** 1 click (−99.8%), shown 4 times (−100.0%), too little data for an average position.");
});
test("no new line for the AI can reach a client: what a saved report holds of them is cleaned", () => {
  for (const d of [GONE, FIRST, NEVER]) assert.doesNotMatch(withoutAiNotes(kpiLines(d).map((l) => `- ${l}`).join("\n")), /NO DATA|[Dd]o not|make no/);
});
