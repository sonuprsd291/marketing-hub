/** The client report's tables: no earlier data is never shown as 0 or "new", a shop reads plain words, and "Enquiries by page" fits a phone. */
import test from "node:test";
import assert from "node:assert/strict";
import { renderReportHtml } from "../lib/report-html.ts";
import { clientLines, noBefore, SAME_SALE, STORE_NOTE } from "../lib/report-plain-rules.ts";
import { emptyTotals } from "../lib/metrics.ts";

const t = (o = {}) => ({ ...emptyTotals(), ...o });
const data = (o = {}) => ({ type: "monthly", client: { name: "Acme", currency: "INR", website: null, businessType: "lead_gen" }, period: { start: "2026-11-01", end: "2026-11-30" }, previous: { start: "2026-10-01", end: "2026-10-31" }, seoPeriod: { start: "2026-11-01", end: "2026-11-30" }, social: { published: 0 }, alerts: [], ...o });
const html = (o) => renderReportHtml({ agency: "Agency", footer: null, data: data(o), summary: "", clientName: "Acme" });
const text = (s) => s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const times = (s, part) => s.split(part).length - 1;
/** One part of the report, from its heading to the next one. */
const section = (h, title) => { const hit = h.split("<h2 ").find((p) => text(`<h2 ${p}`).startsWith(title)); assert.ok(hit, `no "${title}" in the report`); return `<h2 ${hit}`; };
/** The lines of its tables as plain cells, without the small explanations under a label. */
const rows = (s) => s.split('<tr style="border-top:1px solid #f3f4f6"').slice(1).map((r) => [...r.split(/^><td[^>]*><table/.test(r) ? "</tr></table></td></tr>" : "</tr>")[0].matchAll(/<td[^>]*>((?:(?!<t[dr]|<table).)*?)<\/td>/gs)].map(([, c]) => text(c.replace(/<div.*?<\/div>/gs, ""))));
/** The headline cards: { label: [value, what is said about the change] }. */
const cards = (h) => Object.fromEntries([...(h.match(/<table class="kpi-cards".*?<\/table>/s)?.[0] ?? "").matchAll(/<td[^>]*><div[^>]*>(.*?)<\/div><div[^>]*>(.*?)<\/div><div[^>]*>(.*?)<\/div><\/td>/gs)].map((m) => [text(m[1]), [text(m[2]), text(m[3])]]));

const ads = t({ spend: 5000, clicks: 120, impressions: 9000, leads: 12 }), search = t({ clicks: 150, impressions: 7900, positionSum: 7900 * 12.3 }), site = t({ sessions: 900, users: 700, conversions: 40, revenue: 800 });
const work = (bing) => ({ verified: 0, inProgress: 0, items: [], results: { pages: 0, compared: 0, clicks: 0, improved: 0, worse: 0, unclear: 0 }, health: { now: 80, before: 80, fixed: 0, open: 0, scanned: true, scannedBefore: true }, bing });
const channels = (before) => ({ meta: { cur: ads, prev: before.ads, campaigns: [] }, googleAds: { cur: ads, prev: before.ads, campaigns: [] }, seo: { cur: search, prev: before.search, topKeywords: [] }, analytics: { cur: site, prev: before.site }, seoWork: work({ cur: search, prev: before.search }) });
const NONE = { ads: t(), search: t(), site: t() }, TITLES = ["Meta Ads", "Google Ads", "Organic Search", "Bing search", "Website (Google Analytics)"];

test("nothing recorded for the period before: a dash in every channel, and one note that says why", () => {
  for (const [type, word] of [["monthly", "month"], ["weekly", "week"]]) {
    const h = html({ type, ...channels(NONE) });
    for (const title of TITLES) {
      const s = section(h, title), r = rows(s);
      assert.ok(r.length >= 2, title);
      for (const [label, now, before, change] of r) assert.deepEqual([now === "—", before, change], [false, "—", "—"], `${title}: ${label}`);
      assert.equal(times(s, noBefore(word)), 1, title);
    }
    assert.doesNotMatch(h, />new<|₹0\.00/);
  }
  assert.deepEqual(rows(section(html(channels(NONE)), "Meta Ads"))[0], ["Spend", "₹5,000", "—", "—"], "this period's own number stays");
});

test("a 0 that was measured stays a 0, and says nothing about missing data", () => {
  const h = html(channels({ ads: t({ spend: 4000, clicks: 90, impressions: 8000 }), search: t({ impressions: 40, positionSum: 900 }), site: t({ sessions: 30, users: 20 }) }));
  assert.deepEqual(rows(section(h, "Meta Ads"))[1], ["Enquiries / conversions", "12", "0", "new"]);
  assert.deepEqual(rows(section(h, "Google Ads"))[1], ["Enquiries / conversions", "12", "0", "new"]);
  assert.deepEqual(rows(section(h, "Organic Search"))[0], ["Clicks from Google", "150", "0", "new"]);
  assert.deepEqual(rows(section(h, "Bing search"))[0], ["Clicks from Bing", "150", "0", "new"]);
  assert.deepEqual(rows(section(h, "Website (Google Analytics)"))[2], ["Goal completions", "40", "0", "new"]);
  assert.doesNotMatch(h, /no figures from|no earlier data/);
});

test("one channel without earlier data changes nothing for the others", () => {
  const before = t({ spend: 4000, clicks: 100, impressions: 8000, leads: 10 }), h = html({ meta: { cur: ads, prev: t(), campaigns: [] }, googleAds: { cur: ads, prev: before, campaigns: [] } });
  assert.deepEqual(rows(section(h, "Meta Ads"))[0], ["Spend", "₹5,000", "—", "—"]);
  assert.deepEqual(rows(section(h, "Google Ads"))[0], ["Spend", "₹5,000", "₹4,000", "+25.0%"]);
  assert.equal(times(h, noBefore("month")), 1);
  // Several businesses: each one goes by its own data.
  const both = html({ businesses: [["1", "Shop A", before], ["2", "Shop B", t()]].map(([id, name, prev]) => ({ id, name, website: null, data: data({ googleAds: { cur: ads, prev, campaigns: [] } }) })) }), [a, b] = both.split(">Business</div>").slice(1);
  assert.match(a, /₹4,000/); assert.ok(!a.includes(noBefore("month"))); assert.deepEqual(cards(a)["Ad spend"], ["₹5,000", "+25.0% vs previous"]);
  assert.doesNotMatch(b, /₹0\.00|>new</); assert.equal(times(b, noBefore("month")), 1); assert.deepEqual(cards(b)["Ad spend"], ["₹5,000", "no earlier data"]);
});

test("the headline cards never call a channel new because its earlier data is missing", () => {
  assert.deepEqual(cards(html(channels(NONE))), { Enquiries: ["24", "no earlier data"], "Ad spend": ["₹10,000", "no earlier data"], "Google clicks": ["150", "no earlier data"], "Website visits": ["900", "no earlier data"] });
  const before = t({ spend: 4000, clicks: 100, impressions: 8000, leads: 10 }), block = (prev, cur = ads) => ({ cur, prev, campaigns: [] });
  // Two channels against one is not a comparison: the card names the one that can't be compared.
  assert.deepEqual(cards(html({ meta: block(before), googleAds: block(t()) })), { Enquiries: ["24", "no earlier data for Google Ads"], "Ad spend": ["₹10,000", "no earlier data for Google Ads"] });
  assert.deepEqual(cards(html({ meta: block(t()), googleAds: block(before) })).Enquiries, ["24", "no earlier data for Meta Ads"]);
  // An ad account that never ran is no gap, and a measured 0 is still compared.
  assert.deepEqual(cards(html({ meta: block(before), googleAds: block(t(), t()) }))["Ad spend"], ["₹5,000", "+25.0% vs previous"]);
  assert.deepEqual(cards(html({ meta: block(t({ spend: 4000, clicks: 9 })) })).Enquiries, ["12", "new vs previous"]);
  assert.deepEqual(cards(html({ client: { name: "Shop A", currency: "INR", website: null, businessType: "ecommerce" }, ecommerce: { cur: t({ sessions: 90, purchases: 4, purchaseRevenue: 900 }), prev: t(), spend: 0, previousSpend: 0 } })), { Purchases: ["4", "no earlier data"] });
});

test("nothing in either period is named once at the end, not drawn as a table of zeros", () => {
  const empty = { cur: t(), prev: t() }, all = { client: { name: "Shop A", currency: "INR", website: null, businessType: "ecommerce" }, ecommerce: { ...empty, spend: 0, previousSpend: 0 }, meta: { ...empty, campaigns: [] }, googleAds: { ...empty, campaigns: [] }, analytics: empty };
  const target = { keyword: "main term", main: true, position: null, prevPosition: null, change: null, impressions: 0, prevImpressions: 0 }, bands = [{ label: "1–3", keywords: 0, prevKeywords: 0 }], lists = { bands, enteredTop10: 0, leftTop10: 0, improved: [], declined: [] };
  const h = html({ ...all, seo: { ...empty, topKeywords: [], targets: [target], keywords: lists } });
  assert.match(text(h), /No data available this period: Online store, Meta Ads \(Facebook & Instagram\), Google Ads, Google search, Website \(Google Analytics\)\./);
  assert.deepEqual(rows(h), []); assert.doesNotMatch(h, /<h2 |kpi-cards" /);
  // Search terms that were read still show, with a note where the totals would be.
  const some = html({ seo: { ...empty, topKeywords: [{ query: "first term", clicks: 9, impressions: 200, position: 5.1 }], targets: [target], keywords: lists } });
  assert.deepEqual(rows(section(some, "Organic Search")), [["first term", "9", "200", "5.1"]]);
  assert.match(some, /There are no totals from Google for this month or the one before\./); assert.doesNotMatch(some, /No data available/);
});

test("the lists under Google search follow the same rule", () => {
  const bands = (now, before) => ({ bands: [{ label: "1–3", keywords: now, prevKeywords: before }], enteredTop10: now, leftTop10: 0, improved: [], declined: [] });
  const target = (o) => ({ keyword: "main term", main: true, position: 4.2, prevPosition: null, change: null, impressions: 90, prevImpressions: 0, ...o });
  const seo = (prev, o) => section(html({ seo: { cur: search, prev, topKeywords: [], ...o } }), "Organic Search"), last = (s) => rows(s).at(-1);
  const first = seo(t(), { keywords: bands(4, 0) });
  assert.deepEqual(last(first), ["1–3", "4", "—", "—"]); assert.doesNotMatch(first, /reached page one/, "4 terms on page one are not 4 that moved up");
  assert.deepEqual(last(seo(t(), { targets: [target()] })), ["★ main term", "—", "4.2", "—"]);
  assert.deepEqual(last(seo(t(), { targets: [target({ impressions: undefined, prevImpressions: undefined })] })), ["★ main term", "—", "4.2", "—"], "saved before impressions were kept");
  assert.match(seo(t(), { targets: [target({ position: null })] }), /—<\/td><td align="right" style="font-weight:600;padding-left:6px">Too little data/, "on a phone the dash never touches it");
  // An earlier figure of its own is shown even when the totals are missing.
  assert.deepEqual(last(seo(t(), { keywords: bands(4, 3) })), ["1–3", "4", "3", "+1"]);
  assert.deepEqual(last(seo(t(), { targets: [target({ prevPosition: 6.1, change: 1.9, prevImpressions: 80 })] })), ["★ main term", "6.1", "4.2", "+1.9"]);
  // Google search had data: not showing then is a result.
  const known = t({ clicks: 5, impressions: 300, positionSum: 9000 });
  assert.deepEqual(last(seo(known, { keywords: bands(4, 0) })), ["1–3", "4", "0", "+4"]);
  assert.match(seo(known, { keywords: bands(4, 0) }), /4 search terms reached page one of Google; 0 dropped off it\./);
  assert.deepEqual(last(seo(known, { targets: [target()] })), ["★ main term", "Not showing", "4.2", "—"]);
});

const page = (o = {}) => ({ page: "/services/first", clicks: null, leads: 12, prevLeads: 9, search: 7, won: 0, worked: false, ...o });
const pages = (list, o = {}) => ({ source: "crm", rows: list, more: 0, total: 30, prevTotal: 21, search: 11, noPage: 0, quiet: [], ...o });

test("goals per page have no \"before\" when Google Analytics had none; enquiries from the CRM keep their 0", () => {
  const none = { prevTotal: 0, quiet: [{ page: "/about", clicks: 118 }] }, list = [page({ clicks: 41, prevLeads: 0 })];
  const goals = section(html({ analytics: { cur: site, prev: t() }, pageLeads: pages(list, { ...none, source: "ga4" }) }), "Goal completions by page");
  assert.deepEqual(rows(goals), [["/services/first", "41", "12", "—", "7"]]);
  assert.match(text(goals), /^Goal completions by page 30 goal completions this period, 11 of them from search\./); assert.match(goals, /These brought none in this period, so/); assert.equal(times(goals, noBefore("month")), 1);
  for (const [title, o, prev] of [["Enquiries by page", {}, t()], ["Goal completions by page", { source: "ga4" }, t({ sessions: 5 })]]) {
    const s = section(html({ analytics: { cur: site, prev }, pageLeads: pages(list, { ...none, ...o }) }), title);
    assert.deepEqual(rows(s), [["/services/first", "41", "12", "0", "7"]], title); assert.match(s, /\(0 before\)/); assert.match(s, /in this period or the one before/); assert.ok(!s.includes(noBefore("month")));
  }
});

const shop = { name: "Shop A", currency: "INR", website: null, businessType: "ecommerce" }, sold = t({ sessions: 9400, users: 7300, purchases: 104, purchaseRevenue: 121600 }), soldBefore = t({ sessions: 8800, users: 7000, purchases: 88, purchaseRevenue: 98560 });
const shopAds = t({ spend: 28000, clicks: 2900, impressions: 190000, purchases: 61, purchaseRevenue: 70280 }), shopAdsBefore = t({ spend: 26000, clicks: 2700, impressions: 180000, purchases: 49, purchaseRevenue: 54080 });
const store = (o) => section(html({ client: shop, ...o }), "Online store");

test("online store: sales and ad spend can each have no earlier figures, and only those become a dash", () => {
  const meta = (prev) => ({ cur: t({ ...shopAds, spend: 47500 }), prev, campaigns: [] }), old = t({ ...shopAdsBefore, spend: 44000 });
  const known = store({ ecommerce: { cur: sold, prev: soldBefore, spend: 47500, previousSpend: 44000 }, meta: meta(old) });
  assert.deepEqual(rows(known), [["Sales", "₹1,21,600", "₹98,560", "+23.4%"], ["Purchases", "104", "88", "+18.2%"], ["Average order value", "₹1,169", "₹1,120", "+4.4%"], ["Ad spend", "₹47,500", "₹44,000", "+8.0%"], ["Sales compared with ad spend", "2.56 times", "2.24 times", "—"]]);
  assert.ok(!known.includes("There are no"));
  const noSales = store({ ecommerce: { cur: sold, prev: t(), spend: 47500, previousSpend: 44000 }, meta: meta(old) });
  assert.deepEqual(rows(noSales).map((r) => r[2]), ["—", "—", "—", "₹44,000", "—"]); assert.equal(times(noSales, noBefore("month", "sales")), 1);
  const noAds = store({ ecommerce: { cur: sold, prev: soldBefore, spend: 47500, previousSpend: 0 }, meta: meta(t()) });
  assert.deepEqual(rows(noAds).map((r) => r[2]), ["₹98,560", "88", "₹1,120", "—", "—"]); assert.equal(rows(noAds)[3][3], "—"); assert.equal(times(noAds, noBefore("month", "ad")), 1);
  const nothing = store({ ecommerce: { cur: sold, prev: t(), spend: 47500, previousSpend: 0 }, meta: meta(t()) });
  assert.ok(rows(nothing).every((r) => r[1] !== "—" && r[2] === "—" && r[3] === "—")); assert.equal(times(nothing, noBefore("month")), 1);
  // Ads that ran without spending have a real 0. A shop that has no ads at all gets no lines about them.
  assert.deepEqual(rows(store({ ecommerce: { cur: sold, prev: soldBefore, spend: 47500, previousSpend: 0 }, meta: meta(t({ impressions: 40 })) }))[3], ["Ad spend", "₹47,500", "₹0.00", "new"]);
  assert.deepEqual(rows(store({ ecommerce: { cur: sold, prev: soldBefore, spend: 0, previousSpend: 0 } })).map((r) => r[0]), ["Sales", "Purchases", "Average order value"]);
  // A 0 that was measured: the website had visitors and nobody bought.
  assert.deepEqual(rows(store({ ecommerce: { cur: sold, prev: t({ sessions: 50 }), spend: 0, previousSpend: 0 } }))[1], ["Purchases", "104", "0", "new"]);
});

test("a shop's tables use plain words, the same ones as its summary", () => {
  const block = { cur: shopAds, prev: shopAdsBefore, campaigns: [{ name: "Campaign one", spend: 18000, clicks: 2000, impressions: 90000, leads: 0, revenue: 0, purchases: 40, purchaseRevenue: 50000 }] };
  const full = { client: shop, ecommerce: { cur: sold, prev: soldBefore, spend: 56000, previousSpend: 52000 }, meta: block, googleAds: block, analytics: { cur: sold, prev: soldBefore } }, h = html(full), lines = clientLines(data(full)).join("\n");
  assert.doesNotMatch(text(h), /ROAS|return on ad spend|CPA|GA4|attribut|fulfil|tracked|\d\.\d\dx/i);
  assert.deepEqual(rows(section(h, "Meta Ads")), [["Spend", "₹28,000", "₹26,000", "+7.7%"], ["Purchases", "61", "49", "+24.5%"], ["Sales", "₹70,280", "₹54,080", "+30.0%"], ["Cost per purchase", "₹459", "₹531", "−13.5%"], ["Sales compared with spend", "2.51 times", "2.08 times", "+20.7%"], ["Campaign one", "₹18,000", "2,000", "40", "₹450"]]);
  assert.match(text(h), /Clicks Purchases Cost per purchase Campaign one/);
  assert.match(h, /padding-left:6px">2\.51&nbsp;times<.*?padding-left:6px">2\.08&nbsp;times<.*?padding-left:6px"><span[^>]*>\+20\.7%/s, "on a phone the three never touch");
  assert.match(html({ client: shop, meta: { cur: t({ spend: 1000, purchases: 9, purchaseRevenue: 25600 }), prev: t(), campaigns: [] } }), />25\.60 times</, "a long one can take two lines");
  for (const words of ["Online store", STORE_NOTE, SAME_SALE, "2.17 times", "2.51 times", "2.08 times"]) { assert.ok(text(h).includes(words), `table: ${words}`); assert.ok(lines.includes(words), `summary: ${words}`); }
  // The guide at the end still explains the term where another business' tables can show it.
  const group = (...list) => text(html({ businesses: list.map((d, i) => ({ id: String(i), name: `Business ${i}`, website: null, data: d })) }));
  assert.match(group(data(full), data()), /Return on ad spend is revenue earned/); assert.doesNotMatch(group(data(full), data(full)), /return on ad spend/i);
  // Only what this shop has is explained.
  const note = (o) => text(store({ ecommerce: full.ecommerce, ...o }));
  assert.match(note({ meta: block }), /These are sales, not profit\. Meta and Google can both count the same sale, so don't add their purchases together\./);
  assert.match(note({ googleAds: block }), /not profit\. Google Ads can count the same sale again, so don't add its purchases to these\./);
  assert.match(note({}), /not profit\.(?! (Meta|Google))/);
});

test("\"Enquiries by page\" fits a 390px phone with every column, by width alone", () => {
  const PHONE = 390 - 2 * 12 - 2 * 28, COMPUTER = 640 - 2 * 28;
  const list = [page({ page: "/", clicks: 1204, leads: 38, prevLeads: 29, search: 21, won: 6 }), page({ page: `/${"long_address".repeat(8)}`, clicks: 412, worked: true, won: 1 })];
  for (const [columns, change] of [[["Google clicks", "Enquiries", "Before", "From search", "Won"], {}], [["Google clicks", "Enquiries", "Before", "From search"], { won: 0 }], [["Enquiries", "Before", "From search", "Won"], { clicks: null }]]) {
    const s = section(html({ pageLeads: pages(list.map((r) => ({ ...r, ...change })), { quiet: [{ page: "/about", clicks: 118 }] }) }), "Enquiries by page");
    // Each line is the page and its numbers in two tables: beside each other on a computer, below each other where they don't fit.
    const halves = [...s.matchAll(/<table align="(left|right)" width="100%"[^>]*style="max-width:(\d+)px;[^"]*table-layout:fixed;[^>]*><tr[^>]*>(.*?)<\/tr><\/table>/gs)].map(([, side, max, cells]) => ({ side, max: +max, cells: [...cells.matchAll(/<td[^>]*>(.*?)<\/td>/gs)].map((c) => text(c[1])) }));
    assert.deepEqual(halves.map((x) => x.side), ["left", "right", "left", "right", "left", "right"]);
    assert.deepEqual([halves[0].cells, halves[1].cells], [["Page"], columns]);
    for (let i = 0; i < halves.length; i += 2) {
      assert.ok(halves[i].max + halves[i + 1].max <= COMPUTER, "side by side on a computer"); assert.ok(halves[i + 1].max <= PHONE, "the numbers fit a phone");
      assert.equal(halves[i + 1].cells.length, columns.length); assert.equal(halves[i + 1].max, halves[1].max, "the numbers stay under their headings");
    }
    assert.equal(halves[2].cells[0], "Home page"); assert.equal(halves[3].cells[columns.indexOf("Enquiries")], "38"); assert.match(halves[4].cells[0], /we worked on this$/);
    assert.equal(times(s, "word-break:break-all"), 3, "an address without spaces wraps"); assert.match(s, /word-break:break-word">\/about/);
    assert.doesNotMatch(s, /class=/, "nothing depends on the style sheet: email apps drop its phone rules");
  }
  // Three numbers fit beside the page: one table, as it was.
  const three = section(html({ pageLeads: pages([page()]) }), "Enquiries by page");
  assert.deepEqual(rows(three), [["/services/first", "12", "9", "7"]]); assert.equal(times(three, "<table"), 1);
});
