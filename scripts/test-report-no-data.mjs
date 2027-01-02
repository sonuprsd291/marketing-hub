/** A linked account that sent nothing: the AI, the list of drops and the report itself say "no data", never a fall to 0. A real 0 stays a 0. (No data for the period before, in the report's tables: test-report-tables.mjs.) */
import test from "node:test";
import assert from "node:assert/strict";
import { kpiLines } from "../lib/jobs/reports.ts";
import { clientFallback, teamFallback, toneBrief, toneSignals } from "../lib/report-tone-rules.ts";
import { clientLines, withoutAiNotes } from "../lib/report-plain-rules.ts";
import { renderReportHtml } from "../lib/report-html.ts";
import { emptyTotals } from "../lib/metrics.ts";
import { reportBlock } from "../lib/report-data-rules.ts";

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
const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
/** The table under a heading: a row per number, as [label, this period, previous, change]. */
const table = (html, title) => {
  const part = html.split("<h2").slice(1).find((s) => s.split("</h2>")[0].includes(title));
  return part && part.split("\n  </table>")[0].split("border-top:1px solid #f3f4f6").slice(1).map((row) => [...row.split("</tr>")[0].matchAll(/<td[^>]*>((?:(?!<td|<table).)*?)<\/td>/gs)].map(([, cell]) => text(cell.replace(/<div.*?<\/div>/gs, ""))));
};
/** The cards at the top, as [label, number, note]. */
const cards = (html) => [...(html.split('class="cards kpi-cards"')[1]?.split("</table>")[0] ?? "").matchAll(/<td.*?<\/td>/gs)].map(([cell]) => [...cell.matchAll(/<div.*?<\/div>/gs)].map(([line]) => text(line)));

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
  assert.equal(html.split("No data available for this month.").length - 1, 2, "one note under each table");
  assert.match(text(html), /★ steel pots 6\.1 — —/);
  assert.doesNotMatch(text(html), /100\.0%|₹0|Not showing|dropped off|Search terms by Google position|Goal completions by page/);
  assert.match(render({ ...GONE, type: "weekly" }), /No data available for this week\./);
  // The same words as the summary written without the AI.
  assert.equal(clientLines(GONE).at(-1), "**No data available for this month:** Online store, Google search, Website.");
});
test("online store: sales and ad spend can each be missing, and only those become a dash", () => {
  const store = (o) => { const html = render({ ...GONE, client: shop, ...o }); return [table(html, "Online store").map((r) => r.slice(1)), text(html.split("Online store")[1]).match(/(?:No |There are no )[^.]*\./g)]; };
  assert.deepEqual(store({}), [[["—", "₹36,000", "—"], ["—", "40", "—"], ["—", "₹900", "—"], ["₹5,000", "₹4,000", "+25.0%"], ["—", "9.00 times", "—"]], ["No sales data available for this month.", "No data available for this month.", "No data available for this month."]]);
  assert.deepEqual(cards(render({ ...GONE, client: shop }))[0], ["Purchases", "No data", "this period"]);
  const spent = (spend, previousSpend, cur = site) => store({ ecommerce: { cur, prev: site, spend, previousSpend } });
  assert.deepEqual(spent(0, 4000)[0].slice(2), [["₹900", "₹900", "+0.0%"], ["—", "₹4,000", "—"], ["—", "9.00 times", "—"]]); assert.equal(spent(0, 4000)[1][0], "No ad data available for this month.");
  assert.deepEqual(spent(0, 4000, none)[0].slice(3), [["—", "₹4,000", "—"], ["—", "9.00 times", "—"]]); assert.equal(spent(0, 4000, none)[1][0], "No data available for this month.");
  assert.deepEqual(spent(5000, 0, none)[1].slice(0, 2), ["No sales data available for this month.", "There are no ad figures from the month before to compare with."]);
});
test("online store: with data from only one of Meta and Google Ads in a period, ad spend has no change and the report names the other", () => {
  const spent = (spend) => t({ ...ads, spend }), one = spent(5000), half = [["₹5,000", "₹8,000", "—"]], sum = (list, when) => list.reduce((n, b) => n + b[when].spend, 0);
  /** What the report says about ad spend, from the accounts in its ads section or, with that section left out, from the ones noted with the sales. */
  const said = (meta, google, noted, type = "monthly") => {
    const list = [{ name: "Meta Ads", ...meta }, google && { name: "Google Ads", ...google }].filter(Boolean), block = (b) => b && { ...b, campaigns: [] };
    const html = render(base({ type, client: shop, ecommerce: { cur: site, prev: site, spend: sum(list, "cur"), previousSpend: sum(list, "prev"), ...(noted && { ads: list }) }, ...(!noted && { meta: block(meta), googleAds: block(google) }) }));
    return [table(html, "Online store").filter(([label]) => label === "Ad spend").map((row) => row.slice(1)), text(html.split("Online store")[1].split("<h2")[0]).match(/(?:No |There are no )[^.]*\./g)];
  };
  const ran = { cur: one, prev: spent(4000) }, stopped = { cur: none, prev: spent(4000) }, started = { cur: one, prev: none }, before = "There are no Google Ads figures from the month before to compare with.";
  for (const noted of [true, false]) {
    assert.deepEqual(said(ran, stopped, noted), [half, ["No Google Ads data available for this month."]]);
    assert.deepEqual(said(ran, started, noted), [[["₹10,000", "₹4,000", "—"]], [before]]);
    assert.deepEqual(said(stopped, started, noted), [[["₹5,000", "₹4,000", "—"]], ["No Meta Ads data available for this month."]], "the one that stopped is named");
    assert.deepEqual(said(ran, ran, noted), [[["₹10,000", "₹8,000", "+25.0%"]], null]);
    assert.deepEqual(said(ran, { cur: none, prev: none }, noted), [[["₹5,000", "₹4,000", "+25.0%"]], null], "an account that never ran is no gap");
    assert.deepEqual(said(ran, undefined, noted), [[["₹5,000", "₹4,000", "+25.0%"]], null], "one account");
    assert.deepEqual(said(stopped, stopped, noted), [[["—", "₹8,000", "—"]], ["No ad data available for this month."]], "both stopped: said once, for ads together");
  }
  assert.deepEqual(said(ran, stopped, true, "weekly")[1], ["No Google Ads data available for this week."]);
});
test("ads with nothing this period follow the same rule, and a sum is only compared like for like", () => {
  const more = t({ ...ads, spend: 6000, leads: 30 }), block = (cur, prev) => ({ cur, prev, campaigns: [] }), html = render(base({ meta: block(none, ads), googleAds: block(more, ads) }));
  assert.deepEqual(table(html, "Meta Ads")[0], ["Spend", "—", "₹5,000", "—"]); assert.deepEqual(table(html, "Google Ads")[0], ["Spend", "₹6,000", "₹5,000", "+20.0%"]);
  assert.deepEqual(cards(html), [["Enquiries", "30", "no data for Meta Ads this period"], ["Ad spend", "₹6,000", "no data for Meta Ads this period"]], "without Meta the total would seem to have fallen");
  assert.deepEqual(cards(render(base({ meta: block(more, ads), googleAds: block(none, ads) })))[0][2], "no data for Google Ads this period");
  assert.deepEqual(cards(render(base({ meta: block(none, ads), googleAds: block(none, none) }))), [["Enquiries", "No data", "this period"], ["Ad spend", "No data", "this period"]]);
  assert.deepEqual(cards(render(base({ meta: block(more, ads), googleAds: block(none, none) })))[0], ["Enquiries", "30", "+50.0% vs previous"], "an ad account that never ran is no gap");
});
test("search terms read from Google on their own count, even when the totals are missing", () => {
  const seo = (now, before, cur, prev) => ({ ...GONE.seo, cur, prev, keywords: { bands: [{ label: "1–3", keywords: now, prevKeywords: before }], enteredTop10: 1, leftTop10: 0, improved: [], declined: [] } });
  const said = (d) => [kpiLines(d).find((l) => /^Keyword/.test(l)), clientLines(d).find((l) => /page one/.test(l)), text(render(d)).match(/1–3 .*? (?=Average|SEO|Plain|\d+ search|$)/)?.[0].trim()];
  assert.deepEqual(said(base({ seo: seo(4, 0, none, search) })), ["Keyword positions: 4 search terms on Google page one (previously 0); 1 reached page one, 0 dropped off.", "**Google page one:** 4 search terms (0 the month before). 1 moved up to page one and 0 dropped off it.", "1–3 4 0 +4"]);
  assert.deepEqual(said(base({ seo: seo(4, 3, search, none) })), ["Keyword positions: 4 search terms on Google page one (previously 3); 1 reached page one, 0 dropped off.", "**Google page one:** 4 search terms (3 the month before). 1 moved up to page one and 0 dropped off it.", "1–3 4 3 +1"]);
  assert.deepEqual(said(base({ seo: seo(0, 3, none, search) })), [undefined, undefined, undefined], "terms that nobody could read have not dropped off");
});
test("visits without a purchase are a real 0: the fall is shown, counted and told to the AI", () => {
  const d = base({ client: shop, ecommerce: { cur: t({ sessions: 900, users: 700 }), prev: site, spend: 0, previousSpend: 0 } }), html = render(d);
  assert.deepEqual(cards(html), [["Purchases", "0", "−100.0% vs previous"]]);
  assert.deepEqual(table(html, "Online store").slice(0, 2), [["Sales", "₹0.00", "₹36,000", "−100.0%"], ["Purchases", "0", "40", "−100.0%"]]);
  assert.deepEqual(toneSignals(d).major.map((s) => s.label), ["Purchases", "Purchase revenue"]);
  assert.match(kpiLines(d)[0], /^Ecommerce \(GA4\): 0 purchases; purchase revenue ₹0\.00 \(-100\.0%\); AOV unavailable; tracked ad spend unavailable;/, "no ad account sent anything, so the spend is unknown");
  // Ads that ran without spending are a real 0 as well.
  assert.match(kpiLines({ ...d, meta: { cur: t({ impressions: 40 }), prev: ads, campaigns: [] } })[0], /tracked ad spend ₹0\.00; revenue \/ tracked ad spend unavailable/);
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
test("Bing that went quiet stays in the report, so that all three can say there is no data", () => {
  assert.deepEqual([reportBlock(none, search), reportBlock(search, none)], [{ cur: none, prev: search }, { cur: search, prev: none }]);
  assert.deepEqual([reportBlock(none, none), reportBlock(null, search), reportBlock(search, null)], [undefined, undefined, undefined], "never had data, or could not be read: left out");
  const d = base({ seoWork: { verified: 0, inProgress: 0, items: [], results: { pages: 0 }, health: { scanned: false }, bing: reportBlock(none, search) } });
  assert.equal(kpiLines(d).at(-1), NO_DATA("Bing")); assert.equal(clientLines(d).at(-1), "**No data available for this month:** Bing search.");
  assert.deepEqual(table(render(d), "Bing search"), [["Clicks from Bing", "—", "600", "—"], ["Times shown on Bing", "—", "15,000", "—"]]); assert.match(text(render(d)), /— 15,000 — No data available for this month\./);
});
test("a shop's first ads are told to the AI by their purchases, not as 0 leads", () => {
  const sold = t({ spend: 5000, clicks: 300, impressions: 20000, purchases: 10, purchaseRevenue: 12000 }), said = (cur, prev, client = shop) => kpiLines(base({ client, googleAds: { cur, prev, campaigns: [] } })), overlap = "Attribution may overlap other platforms; do not add platform purchases together.";
  assert.deepEqual(said(sold, none), [`Google Ads: current period spend ₹5,000, 10 attributed purchases, purchase value ₹12,000, purchase CPA ₹500, purchase ROAS 2.40x. ${overlap} ${NO_PREVIOUS}`]);
  assert.deepEqual(said(t({ ...sold, purchases: 0, purchaseRevenue: 0 }), none), [`Google Ads: current period spend ₹5,000, 0 attributed purchases, purchase value ₹0.00, purchase CPA unavailable, purchase ROAS 0.00x. ${overlap} ${NO_PREVIOUS}`], "ads that sold nothing: a real 0");
  assert.match(said(t({ purchases: 1, purchaseRevenue: 900 }), none)[0], /purchase CPA ₹0\.00, purchase ROAS unavailable\./, "a sale after the ads had stopped");
  assert.deepEqual([said(none, none), said(none, sold)], [[NO_DATA("Google Ads")], [NO_DATA("Google Ads")]]);
  assert.deepEqual(said(sold, sold), [`Google Ads: spend ₹5,000, 10 attributed purchases (previous 10), purchase value ₹12,000, purchase CPA ₹500, purchase ROAS 2.40x (previous 2.40x). ${overlap}`], "with earlier data: as it was");
  assert.match(said(ads, none, base().client)[0], /^Google Ads: current period spend ₹5,000, 20 leads\/conversions/);
});
test("goals by page in a report without a website section: Analytics that sent nothing is no data there too", () => {
  const goals = (total, prevTotal, known) => base({ pageLeads: { source: "ga4", rows: [{ page: "/first", clicks: null, leads: total, prevLeads: prevTotal, search: 0, won: 0, worked: false }], more: 0, total, prevTotal, search: 0, noPage: 0, quiet: [], known } });
  const said = (d) => [kpiLines(d), clientLines(d), text(render(d)).match(/\d+ goal completions this period.*?search\.|No data available this period: .*?\./)?.[0]];
  assert.deepEqual(said(goals(0, 8, { now: false, before: true })), [[NO_DATA("Goal completions by landing page")], ["**No data available for this month:** Goal completions by page."], "No data available this period: Goal completions by page."]);
  assert.deepEqual(said(goals(9, 0, { now: true, before: false })), [["Goal completions by landing page: /first 9. Total 9, 0 of them from search."], ["**Goal completions by page:** 9 this month. Top pages: /first (9)."], "9 goal completions this period, 0 of them from search."]);
  const REAL = [["Goal completions by landing page: none could be tied to a page this period. Total 0 (previous 8), 0 of them from search."], ["**Goal completions by page:** none this month (8 the month before)."], "0 goal completions this period (8 before), 0 of them from search."];
  assert.deepEqual(said(goals(0, 8, { now: true, before: true })), REAL, "Analytics had visits: a real 0"); assert.deepEqual(said(goals(0, 8)), REAL, "a report saved before this was noted stays as it is");
  assert.equal(said(goals(5, 8, { now: false, before: false }))[2], "5 goal completions this period (8 before), 0 of them from search.", "goals that were counted are known, even when the totals are missing");
  // The website section says it itself, and what it says counts.
  const both = { ...goals(0, 8, { now: true, before: true }), analytics: GONE.analytics };
  assert.deepEqual(clientLines(both), ["**No data available for this month:** Website."]); assert.doesNotMatch(kpiLines(both).join() + text(render(both)), /Goal completions by/);
});
test("no new line for the AI can reach a client: what a saved report holds of them is cleaned", () => {
  const quiet = base({ pageLeads: { ...GONE.pageLeads, known: { now: false, before: true } } }), sold = { cur: t({ ...ads, purchases: 9, purchaseRevenue: 900 }), prev: none, campaigns: [] };
  for (const d of [GONE, FIRST, NEVER, quiet, base({ client: shop, meta: sold })]) assert.doesNotMatch(withoutAiNotes(kpiLines(d).map((l) => `- ${l}`).join("\n")), /NO DATA|[Dd]o not|make no/);
});

test("a report made while Google is behind names the days it compares, for the client and for the AI", () => {
  const line = "Google has sent figures up to 28 Nov 2026, so 1 Nov – 28 Nov 2026 is compared with 1 Oct – 28 Oct 2026.", late = { ...FULL, seoDates: { current: { start: "2026-11-01", end: "2026-11-28" }, previous: { start: "2026-10-01", end: "2026-10-28" }, until: "2026-11-28" } };
  const told = (d) => kpiLines(d).find((l) => l.startsWith("Organic search")), shown = (d) => text(render(d));
  assert.ok(shown(late).includes(line)); assert.ok(told(late).endsWith(line));
  for (const d of [FULL, { ...FULL, seoDates: { ...late.seoDates, until: null } }]) { assert.doesNotMatch(shown(d), /has sent figures up to/); assert.doesNotMatch(told(d), /has sent figures up to/); }
});
