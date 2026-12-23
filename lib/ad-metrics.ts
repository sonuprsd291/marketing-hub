/** Every Meta metric shown per campaign, ad set, ad and creative, in one order, with its standard. Pure. */
/*
 * Standards are fixed values from published 2026 figures, never the client's own average.
 * Rates and ROAS are the same everywhere. Costs differ by market: rupee standards for India, dollar standards for the rest.
 * Rates: hook rate averages 21-25% (Biddyco, Billo), 25%+ strong and under 15% weak; 84.5% of clicks reach the page, 15% of page
 *   views add to cart, 42% of carts start checkout, 47% of checkouts buy (medians, MHI Media, 60 brands); lead forms convert
 *   8.5% of clicks and landing pages 4-8% (WordStream, Unbounce); median ROAS 1.9 (Triple Whale), 2.4-3.2 in India.
 * USD: CPM 14-16, CPC 1.2-1.9, lead 27, purchase 40, add to cart 8 (Triple Whale, WordStream, AdKit).
 * INR: CPM 60-250, CPC 6-22, form lead 40-150, purchase 250-900, add to cart 50-200, ThruPlay 0.4-0.9 (Indian agency reports).
 * Lead quality: no reliable figure is published for the share of Meta leads that qualify, so 20% / 5% are suggestions and costs have none.
 * `suggested` marks values where sources disagree widely or none was found. Review them once a year.
 */
import type { AdMetrics } from "./ad-level-math";

export type MetricGroup = "delivery" | "video" | "landing" | "leads" | "quality" | "sales";
export const GROUP_LABEL: Record<MetricGroup, string> = { delivery: "Delivery and clicks", video: "Video", landing: "Landing page", leads: "Leads", quality: "Lead quality", sales: "Sales" };
export type Tone = "good" | "weak" | null;
type Standard = { good: number; weak: number };
export type Metric = {
  key: string; label: string; group: MetricGroup; fmt: "int" | "money" | "pct" | "x" | "dec" | "sec";
  /** Plain explanation, shown on the column heading. */
  help: string;
  value: (r: AdMetrics) => number | null;
  /** Lower is better. */
  lower?: boolean;
  /** Standards: at or past `good` is good, at or past `weak` is weak. */
  good?: number; weak?: number; suggested?: boolean;
  /** Set by the team instead of the published value. */
  custom?: "agency" | "client";
  /** Standards for amounts, by market. */
  money?: { INR: Standard; USD: Standard };
  /** Enough data to judge. */
  enough?: (r: AdMetrics) => boolean;
};

const div = (a: number, b: number, k = 1) => (b > 0 ? (a / b) * k : null);
/** Lead form, WhatsApp and Instagram ads keep people inside Meta: the few outbound clicks they get say nothing about a landing page. */
export const sendsToSite = (r: AdMetrics) => r.outbound > 0 && r.outbound >= r.clicks * 0.5;
const site = (r: AdMetrics, v: number | null) => (sendsToSite(r) ? v : null);
/** Website visits counted without a click (view-through) can push the rate slightly over 100. */
const lpvRate = (r: AdMetrics) => { const v = site(r, div(r.lpv, r.outbound, 100)); return v === null ? null : Math.min(v, 100); };
const seen = (r: AdMetrics) => r.impressions >= 1000;
const clicked = (r: AdMetrics) => r.clicks >= 30;
const landed = (r: AdMetrics) => r.lpv >= 50;
/** Without matched CRM leads there is nothing to say about quality: never "0 qualified". */
const crm = (r: AdMetrics, v: number | null) => (r.crmLeads > 0 ? v : null);

export const METRICS: Metric[] = [
  { key: "spend", label: "Spend", group: "delivery", fmt: "money", help: "Amount spent.", value: (r) => r.spend },
  { key: "reach", label: "Reach", group: "delivery", fmt: "int", help: "People who saw the ad at least once.", value: (r) => r.reach },
  { key: "frequency", label: "Frequency", group: "delivery", fmt: "dec", help: "Times each person saw it, on average, in the chosen period.", value: (r) => (r.reach === null ? null : div(r.impressions, r.reach)), lower: true, good: 2.5, weak: 4, suggested: true, enough: seen },
  { key: "impressions", label: "Impressions", group: "delivery", fmt: "int", help: "Times the ad was shown.", value: (r) => r.impressions },
  { key: "cpm", label: "CPM", group: "delivery", fmt: "money", help: "Cost per 1,000 impressions.", value: (r) => div(r.spend, r.impressions, 1000), lower: true, money: { INR: { good: 150, weak: 250 }, USD: { good: 12, weak: 20 } }, enough: seen },
  { key: "clicks", label: "Link clicks", group: "delivery", fmt: "int", help: "Clicks on the ad's link or button. Works for website, lead form and WhatsApp ads, so CPC and CTR use it.", value: (r) => r.clicks },
  { key: "cpc", label: "CPC", group: "delivery", fmt: "money", help: "Cost per link click.", value: (r) => div(r.spend, r.clicks), lower: true, money: { INR: { good: 10, weak: 22 }, USD: { good: 1.2, weak: 2 } }, enough: clicked },
  { key: "ctr", label: "CTR", group: "delivery", fmt: "pct", help: "Link clicks ÷ impressions.", value: (r) => div(r.clicks, r.impressions, 100), good: 1.5, weak: 0.8, enough: seen },
  { key: "outbound", label: "Outbound clicks", group: "delivery", fmt: "int", help: "Clicks that left Meta for the website.", value: (r) => r.outbound },
  { key: "outboundCtr", label: "Outbound CTR", group: "delivery", fmt: "pct", help: "Outbound clicks ÷ impressions. Only for ads that send people to the website.", value: (r) => site(r, div(r.outbound, r.impressions, 100)), good: 1.5, weak: 1, enough: seen },

  { key: "hook", label: "Hook rate", group: "video", fmt: "pct", help: "3-second plays ÷ impressions of video ads. Shows if the opening stops people.", value: (r) => (r.videoPlays ? div(r.videoPlays, r.videoImpressions, 100) : null), good: 25, weak: 15, enough: (r) => r.videoImpressions >= 1000 },
  { key: "hold", label: "Hold rate", group: "video", fmt: "pct", help: "ThruPlays (watched 15 seconds or to the end) ÷ 3-second plays. Shows if the rest keeps people.", value: (r) => (r.videoImpressions ? div(r.thruplays, r.videoPlays, 100) : null), good: 25, weak: 15, suggested: true, enough: (r) => r.videoPlays >= 200 },
  { key: "thruplays", label: "ThruPlays", group: "video", fmt: "int", help: "Watched 15 seconds or to the end.", value: (r) => (r.videoImpressions ? r.thruplays : null) },
  { key: "costThruplay", label: "Cost / ThruPlay", group: "video", fmt: "money", help: "Spend ÷ ThruPlays. Only for rows where every ad is a video.", value: (r) => (r.videoImpressions && r.videoImpressions >= r.impressions * 0.98 ? div(r.spend, r.thruplays) : null), lower: true, money: { INR: { good: 0.9, weak: 1.5 }, USD: { good: 0.05, weak: 0.15 } }, suggested: true, enough: (r) => r.thruplays >= 30 },
  { key: "avgWatch", label: "Avg watch", group: "video", fmt: "sec", help: "Average seconds watched per play.", value: (r) => (r.videoImpressions && r.watchSeconds ? div(r.watchSeconds, r.videoPlays) : null), good: 10, weak: 5, suggested: true, enough: (r) => r.videoPlays >= 200 },
  { key: "p50", label: "Watched half", group: "video", fmt: "pct", help: "Plays that reached 50% ÷ 3-second plays.", value: (r) => (r.videoImpressions ? div(r.p50, r.videoPlays, 100) : null), good: 35, weak: 20, suggested: true, enough: (r) => r.videoPlays >= 200 },
  { key: "p100", label: "Watched all", group: "video", fmt: "pct", help: "Plays that reached the end ÷ 3-second plays. Shorter videos score higher.", value: (r) => (r.videoImpressions ? div(r.p100, r.videoPlays, 100) : null), good: 15, weak: 7, suggested: true, enough: (r) => r.videoPlays >= 200 },

  { key: "lpv", label: "Landing page views", group: "landing", fmt: "int", help: "Times the website page finished loading after the ad.", value: (r) => r.lpv },
  { key: "lpvRate", label: "Click to page view", group: "landing", fmt: "pct", help: "Landing page views ÷ outbound clicks. Low means a slow page or accidental clicks. Blank for ads that stay inside Meta.", value: lpvRate, good: 80, weak: 70, enough: (r) => r.outbound >= 30 },
  { key: "costLpv", label: "Cost / page view", group: "landing", fmt: "money", help: "Spend ÷ landing page views.", value: (r) => site(r, div(r.spend, r.lpv)), lower: true, money: { INR: { good: 12, weak: 30 }, USD: { good: 1.5, weak: 3 } }, suggested: true, enough: landed },

  { key: "leads", label: "Leads", group: "leads", fmt: "int", help: "All leads Meta counts: instant forms plus website form submits.", value: (r) => r.leads },
  { key: "cpl", label: "Cost / lead", group: "leads", fmt: "money", help: "Spend ÷ leads.", value: (r) => div(r.spend, r.leads), lower: true, money: { INR: { good: 150, weak: 500 }, USD: { good: 20, weak: 40 } }, enough: (r) => r.leads >= 5 },
  { key: "formLeads", label: "Instant form submits", group: "leads", fmt: "int", help: "Lead forms submitted inside Facebook or Instagram.", value: (r) => r.formLeads },
  { key: "formRate", label: "Form conversion", group: "leads", fmt: "pct", help: "Instant form submits ÷ link clicks.", value: (r) => (r.formLeads ? div(r.formLeads, r.clicks, 100) : null), good: 10, weak: 6, enough: clicked },
  { key: "siteLeads", label: "Website form submits", group: "leads", fmt: "int", help: "Lead events recorded by the pixel on the website.", value: (r) => r.siteLeads },
  { key: "leadLpRate", label: "Landing page conversion", group: "leads", fmt: "pct", help: "Website form submits ÷ landing page views. Blank for instant form ads.", value: (r) => site(r, div(r.siteLeads, r.lpv, 100)), good: 5, weak: 2, enough: (r) => landed(r) && r.siteLeads > 0 },

  { key: "crmLeads", label: "CRM leads", group: "quality", fmt: "int", help: "Leads from these ads that are in the client's CRM, by the day they came in.", value: (r) => crm(r, r.crmLeads) },
  { key: "crmMatch", label: "Reached the CRM", group: "quality", fmt: "pct", help: "CRM leads ÷ leads Meta counts. The CRM can hold fewer when the same person sends a form twice. Very low means leads are not reaching the CRM.", value: (r) => crm(r, div(r.crmLeads, r.leads, 100)) },
  { key: "qualified", label: "Qualified", group: "quality", fmt: "int", help: "CRM leads in a stage the CRM calls qualified, or won. Recent leads may still qualify.", value: (r) => crm(r, r.qualified) },
  { key: "qualRate", label: "Qualified rate", group: "quality", fmt: "pct", help: "Qualified leads ÷ CRM leads.", value: (r) => crm(r, div(r.qualified, r.crmLeads, 100)), good: 20, weak: 5, suggested: true, enough: (r) => r.crmLeads >= 20 },
  { key: "costQualified", label: "Cost / qualified", group: "quality", fmt: "money", help: "Spend ÷ qualified leads.", value: (r) => crm(r, div(r.spend, r.qualified)), lower: true, enough: (r) => r.qualified >= 3 },
  { key: "won", label: "Won", group: "quality", fmt: "int", help: "CRM leads that became customers.", value: (r) => crm(r, r.won) },
  { key: "costWon", label: "Cost / won", group: "quality", fmt: "money", help: "Spend ÷ won leads.", value: (r) => crm(r, div(r.spend, r.won)), lower: true, enough: (r) => r.won >= 3 },
  { key: "wonValue", label: "Won value", group: "quality", fmt: "money", help: "Invoiced amount of won leads, or the deal value when there is no invoice.", value: (r) => crm(r, r.wonValue) },
  { key: "crmReturn", label: "Return", group: "quality", fmt: "x", help: "Won value ÷ spend.", value: (r) => crm(r, div(r.wonValue, r.spend)), enough: (r) => r.won >= 3 },

  { key: "carts", label: "Add to cart", group: "sales", fmt: "int", help: "Times a product was added to the cart.", value: (r) => r.carts },
  { key: "cartValue", label: "Cart value", group: "sales", fmt: "money", help: "Value of products added to the cart.", value: (r) => r.cartValue },
  { key: "cartRate", label: "Add to cart rate", group: "sales", fmt: "pct", help: "Adds to cart ÷ landing page views.", value: (r) => site(r, div(r.carts, r.lpv, 100)), good: 15, weak: 8, enough: landed },
  { key: "costCart", label: "Cost / add to cart", group: "sales", fmt: "money", help: "Spend ÷ adds to cart.", value: (r) => div(r.spend, r.carts), lower: true, money: { INR: { good: 100, weak: 200 }, USD: { good: 8, weak: 20 } }, enough: (r) => r.carts >= 10 },
  { key: "checkouts", label: "Checkouts started", group: "sales", fmt: "int", help: "Times checkout was started.", value: (r) => r.checkouts },
  { key: "checkoutValue", label: "Checkout value", group: "sales", fmt: "money", help: "Value of checkouts started.", value: (r) => r.checkoutValue },
  { key: "checkoutRate", label: "Cart to checkout", group: "sales", fmt: "pct", help: "Checkouts started ÷ adds to cart.", value: (r) => div(r.checkouts, r.carts, 100), good: 40, weak: 25, enough: (r) => r.carts >= 20 },
  { key: "purchases", label: "Purchases", group: "sales", fmt: "int", help: "Purchases Meta credits to the ads.", value: (r) => r.purchases },
  { key: "revenue", label: "Purchase value", group: "sales", fmt: "money", help: "Value of those purchases.", value: (r) => r.revenue },
  { key: "buyRate", label: "Checkout to purchase", group: "sales", fmt: "pct", help: "Purchases ÷ checkouts started.", value: (r) => div(r.purchases, r.checkouts, 100), good: 45, weak: 25, enough: (r) => r.checkouts >= 20 },
  { key: "cartBuyRate", label: "Cart to purchase", group: "sales", fmt: "pct", help: "Purchases ÷ adds to cart.", value: (r) => div(r.purchases, r.carts, 100), good: 20, weak: 10, enough: (r) => r.carts >= 20 },
  { key: "saleLpRate", label: "Landing page conversion", group: "sales", fmt: "pct", help: "Purchases ÷ landing page views.", value: (r) => site(r, div(r.purchases, r.lpv, 100)), good: 3, weak: 1.5, enough: (r) => r.lpv >= 100 },
  { key: "cpa", label: "Cost / purchase", group: "sales", fmt: "money", help: "Spend ÷ purchases.", value: (r) => div(r.spend, r.purchases), lower: true, money: { INR: { good: 400, weak: 900 }, USD: { good: 40, weak: 70 } }, enough: (r) => r.purchases >= 5 },
  { key: "roas", label: "ROAS", group: "sales", fmt: "x", help: "Purchase value ÷ spend. The level that makes a profit depends on the client's margin.", value: (r) => (r.purchases || r.carts ? div(r.revenue, r.spend) : null), good: 2.5, weak: 1.5, enough: (r) => r.purchases >= 5 },
  { key: "aov", label: "Avg order", group: "sales", fmt: "money", help: "Purchase value ÷ purchases.", value: (r) => div(r.revenue, r.purchases) },
];
export const metric = (key: string) => METRICS.find((m) => m.key === key)!;

/** Rough value of one US dollar. Only used to carry the dollar standards into another currency. */
const PER_USD: Record<string, number> = { USD: 1, GBP: 0.75, EUR: 0.87, AUD: 1.5, CAD: 1.4, SGD: 1.3, NZD: 1.7, AED: 3.67, SAR: 3.75, QAR: 3.64 };
export type Standards = Record<string, Standard>;
const cents = (n: number) => Math.round(n * 100) / 100;
/** Metrics with the standards for a client's currency: the client's own values first, then the agency's, then the published ones. A currency without published costs gets none, never a wrong one. */
export function metricsFor(currency = "INR", agency: Standards = {}, client: Standards = {}): Metric[] {
  const cur = currency.toUpperCase(), rate = PER_USD[cur];
  return METRICS.map((m) => {
    const own = client[m.key] ?? agency[m.key];
    if (own) return { ...m, ...own, suggested: false, custom: client[m.key] ? "client" : "agency" };
    if (!m.money) return m;
    if (cur === "INR") return { ...m, ...m.money.INR };
    if (!rate) return m;
    return { ...m, good: cents(m.money.USD.good * rate), weak: cents(m.money.USD.weak * rate), suggested: m.suggested || cur !== "USD" };
  });
}
/** Metrics that can have a standard: rates and costs, not plain counts and totals. */
export const canHaveStandard = (m: Metric) => m.good !== undefined || !!m.money || ["aov", "costQualified", "costWon", "crmReturn"].includes(m.key);

/** Reads saved standards, dropping anything unknown or impossible. */
export function parseStandards(raw: string | null | undefined): Standards {
  let v: unknown; try { v = JSON.parse(raw ?? "{}"); } catch { return {}; }
  const out: Standards = {};
  for (const m of METRICS) {
    const x = (v as Record<string, Standard> | null)?.[m.key];
    if (x && canHaveStandard(m) && !standardProblem(m, x.good, x.weak)) out[m.key] = { good: x.good, weak: x.weak };
  }
  return out;
}
function standardProblem(m: Metric, good: number, weak: number): string | null {
  if (![good, weak].every((n) => typeof n === "number" && Number.isFinite(n) && n > 0 && n < 1e9)) return `${GROUP_LABEL[m.group]}, ${m.label}: enter two numbers above 0, or leave both empty.`;
  if (m.lower ? good >= weak : good <= weak) return `${GROUP_LABEL[m.group]}, ${m.label}: the good value must be ${m.lower ? "lower" : "higher"} than the weak value.`;
  return null;
}
/** Turns the form into standards. Values equal to `base` are left out, so later changes to the base still reach them. */
export function readStandards(get: (name: string) => string, base: Metric[]): { standards: Standards; problem: string | null } {
  const standards: Standards = {};
  for (const m of base.filter(canHaveStandard)) {
    const g = get(`good_${m.key}`).trim(), w = get(`weak_${m.key}`).trim();
    if (!g && !w) continue;
    const good = g ? Number(g) : NaN, weak = w ? Number(w) : NaN, problem = standardProblem(m, good, weak);
    if (problem) return { standards: {}, problem };
    if (good !== m.good || weak !== m.weak) standards[m.key] = { good, weak };
  }
  return { standards, problem: null };
}

/** Good, weak or neither against the fixed standard. Null when there is too little data or no standard. */
export function toneOf(m: Metric, r: AdMetrics): Tone {
  const v = m.value(r);
  if (v === null || m.good === undefined || m.weak === undefined || (m.enough && !m.enough(r))) return null;
  if (m.lower) return v <= m.good ? "good" : v >= m.weak ? "weak" : null;
  return v >= m.good ? "good" : v < m.weak ? "weak" : null;
}

/** Which groups to show: the client's own goal always, the other only when it has data; video only when there are videos. */
export function groupsFor(rows: AdMetrics[], ecommerce: boolean): MetricGroup[] {
  const any = (f: (r: AdMetrics) => number) => rows.some((r) => f(r) > 0);
  return (["delivery", "video", "landing", "leads", "quality", "sales"] as const).filter((g) =>
    g === "video" ? any((r) => r.videoImpressions) : g === "leads" ? !ecommerce || any((r) => r.leads) : g === "quality" ? any((r) => r.crmLeads) : g === "sales" ? ecommerce || any((r) => r.purchases + r.carts) : true);
}

export type TabKey = "summary" | MetricGroup;
/** One table column: a main number, with related numbers in small print under it. */
export type Column = { key: string; under?: string[] };
const DETAIL: Record<MetricGroup, Column[]> = {
  delivery: [{ key: "reach" }, { key: "frequency" }, { key: "impressions" }, { key: "cpm" }, { key: "clicks" }, { key: "cpc" }, { key: "ctr" }, { key: "outbound", under: ["outboundCtr"] }],
  video: [{ key: "hook" }, { key: "hold" }, { key: "thruplays", under: ["costThruplay"] }, { key: "avgWatch" }, { key: "p50" }, { key: "p100" }],
  landing: [{ key: "outbound" }, { key: "lpv", under: ["lpvRate"] }, { key: "costLpv" }],
  leads: [{ key: "leads" }, { key: "cpl" }, { key: "formLeads", under: ["formRate"] }, { key: "siteLeads", under: ["leadLpRate"] }],
  quality: [{ key: "leads" }, { key: "crmLeads", under: ["crmMatch"] }, { key: "qualified", under: ["qualRate"] }, { key: "costQualified" }, { key: "won" }, { key: "costWon" }, { key: "wonValue", under: ["crmReturn"] }],
  sales: [{ key: "carts", under: ["cartValue", "cartRate"] }, { key: "checkouts", under: ["checkoutValue", "checkoutRate"] }, { key: "purchases", under: ["revenue", "buyRate"] }, { key: "cartBuyRate" }, { key: "saleLpRate" }, { key: "costCart" }, { key: "cpa" }, { key: "roas" }, { key: "aov" }],
};
/** Columns for a tab. Spend always comes first; the summary holds only what decides whether to keep, fix or stop something. */
export function columnsFor(tab: TabKey, ecommerce: boolean, groups: MetricGroup[]): Column[] {
  const rest = tab !== "summary" ? DETAIL[tab] : [
    ...(ecommerce ? ["purchases", "cpa", "roas"] : ["leads", "cpl", ...(groups.includes("quality") ? ["qualified", "costQualified"] : [])]), "ctr", "cpc", ...(ecommerce || groups.includes("quality") ? [] : ["cpm"]), ...(groups.includes("video") ? ["hook"] : []), ...(ecommerce ? ["cartRate"] : []),
  ].map((key) => ({ key, ...(key === "qualified" ? { under: ["qualRate"] } : {}) }));
  return [{ key: "spend" }, ...rest];
}

/** Sorted copy, best (or biggest) first. Rows without a value go last. */
export function sortByMetric<T extends AdMetrics>(rows: T[], key: string): T[] {
  const m = metric(key);
  return [...rows].sort((a, b) => {
    const x = m.value(a), y = m.value(b);
    if (x === null || y === null) return x === y ? b.spend - a.spend : x === null ? 1 : -1;
    return (m.lower ? x - y : y - x) || b.spend - a.spend;
  });
}
