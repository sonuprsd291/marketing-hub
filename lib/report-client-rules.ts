/**
 * What the client reads when the AI summary is off or fails: short sentences with the report's own facts.
 * The AI gets different lines (kpiLines in lib/jobs/reports.ts). Those carry instructions, so a client never sees them.
 * "No data", "too little data" and 0 are different answers. A channel that isn't connected isn't in the report: it has no line.
 * Pure (server files are type-only imports), so scripts/test-report-client.mjs can import it.
 */
import { isEcommerce, purchaseStats } from "./client-reporting";
import { change, money, num, pct, plural } from "./format";
import type { CampaignLine, ChannelBlock, ReportData } from "./jobs/reports";
import type { LocalReport } from "./local-report-rules";
import type { Totals } from "./metrics";
import { pageLeadsLine } from "./page-leads-rules";
import type { SeoWork } from "./report-seo-work";
import { clientFallback, empty, toneSignals, type Signal } from "./report-tone-rules";
import { workSentence } from "./report-work-rules";
import type { ReportKeywords } from "./seo-insights-math";
import { enoughData } from "./seo-number-rules";
import type { WorkDone } from "./tasks";

const NO_DATA = "no data available for this period.";
const NO_PREVIOUS = " The period before has no data to compare with.";

/** "1 click", "1,240 clicks". */
const some = (n: number, word: string, many?: string, digits = 0) => { const shown = num(n, digits); return `${shown} ${plural(shown === "1" ? 1 : 2, word, many)}`; };
/** "up 12.5%", "down 3.0%", "no change", or "0 before": there is no percentage from 0. */
const moved = (cur: number, prev: number) => { const c = change(cur, prev); return c === null ? "0 before" : Math.abs(c) < 0.05 ? "no change" : `${c > 0 ? "up" : "down"} ${Math.abs(c).toFixed(1)}%`; };
/** The change in brackets, only when there is a period before to compare with. */
const against = (had: boolean) => (cur: number, prev: number) => (had ? ` (${moved(cur, prev)})` : "");

// ─── One channel at a time ──────────────────────────────
function salesLine(e: NonNullable<ReportData["ecommerce"]>, m: (v: number) => string): string {
  if (empty(e.cur)) return `Online sales: ${NO_DATA}`;
  const had = !empty(e.prev), vs = against(had), worth = e.cur.purchaseRevenue, order = purchaseStats(e.cur).aov;
  return `Online sales: ${some(e.cur.purchases, "purchase")}${vs(e.cur.purchases, e.prev.purchases)}${worth > 0 ? ` worth ${m(worth)}${vs(worth, e.prev.purchaseRevenue)}` : ""}${order ? `, ${m(order)} per order on average` : ""}.${worth > 0 && e.spend > 0 ? ` That is ${(worth / e.spend).toFixed(2)} times the ${m(e.spend)} spent on ads.` : ""} These are sales tracked on the website: they can differ from your store's own orders, and they are not profit.${had ? "" : NO_PREVIOUS}`;
}

/** Average Google position; null when the site showed under 10 times, which is too little data to say. */
const position = (t: Totals) => (enoughData(t.impressions) && t.positionSum > 0 ? (t.positionSum / t.impressions).toFixed(1) : null);
function searchLine({ cur, prev }: ChannelBlock): string {
  if (empty(cur)) return `Google search: ${NO_DATA}`;
  const had = !empty(prev), vs = against(had), now = position(cur);
  return `Google search: ${some(cur.clicks, "click")}${vs(cur.clicks, prev.clicks)}, shown ${some(cur.impressions, "time")}${vs(cur.impressions, prev.impressions)}, ${now ? `average position ${now} (${had ? `${position(prev) ?? "too little data"} before; ` : ""}1 is the top)` : "too little data for an average position"}.${had ? "" : NO_PREVIOUS}`;
}
/** Search terms count only with enough data for a position, so a small site gets "too little data" and not a 0. */
function pageOneLine(k: ReportKeywords, seo: ChannelBlock): string | null {
  const sum = (key: "keywords" | "prevKeywords", bands = k.bands) => bands.reduce((n, b) => n + b[key], 0), top = k.bands.slice(0, 2), had = sum("prevKeywords") > 0;
  if (!sum("keywords")) return empty(seo.cur) ? null : "Search terms on page one of Google: too little data for this period.";
  const moves = (title: string, list: ReportKeywords["improved"]) => (list.length ? ` ${title}: ${list.slice(0, 3).map((x) => `"${x.query}" from ${x.prevPosition} to ${x.position}`).join(", ")}.` : "");
  return `Search terms on page one of Google: ${num(sum("keywords", top))}${had ? ` (${num(sum("prevKeywords", top))} before); ${num(k.enteredTop10)} reached it and ${num(k.leftTop10)} dropped off` : empty(seo.prev) ? "" : " (too little data before)"}.${moves("Biggest gains", k.improved)}${moves("Biggest drops", k.declined)}`;
}

function seoWorkLines(w: SeoWork): string[] {
  const r = w.results, h = w.health, lines: string[] = [];
  const fixes = w.verified
    ? `${some(w.verified, "website fix", "website fixes")} went live and ${w.verified === 1 ? "was" : "were"} checked on the site${w.items.length ? ` (e.g. ${w.items.slice(0, 3).map((i) => `${i.what} on ${i.page}`).join("; ")})` : ""}${w.inProgress ? `; ${num(w.inProgress)} more in progress` : ""}.`
    : `no website fixes went live this period${w.inProgress ? `; ${num(w.inProgress)} in progress` : ""}.`;
  const health = h.scanned === false ? " The website has not been scanned yet, so there is no site health score." : ` Site health: ${h.now} out of 100 (${h.before} before); ${some(h.fixed, "issue")} fixed, ${num(h.open)} still open.`;
  // Fixes are compared with the rest of the site; without that comparison there is no click figure, which is not a 0.
  const results = r.pages ? ` Pages fixed earlier, compared with the rest of the site: ${r.improved} up, ${r.worse} down${r.unclear ? `, ${r.unclear} without a clear result` : ""}${r.compared ? ` (${num(Math.abs(r.clicks))} ${r.clicks < 0 ? "fewer" : "more"} clicks in 28 days)` : ""}.` : w.verified ? " Click results are measured 5 weeks after each fix." : "";
  lines.push(`SEO work: ${fixes}${health}${results}`);
  if (w.sop?.done.length) { const next = w.sop.next.map((p) => p.keyword || p.page).join(", "); lines.push(`SEO pages finished: ${w.sop.done.map((p) => `${p.page}${p.keyword ? ` (${p.keyword})` : ""}`).join("; ")}.${next ? ` Next: ${next}.` : ""}`); }
  if (w.sop?.ai) lines.push(`AI assistants such as ChatGPT named your business in ${w.sop.ai.present} of ${w.sop.ai.checks} buyer questions we asked (${w.sop.ai.share}%).`);
  if (w.bing) { const { cur, prev } = w.bing, had = !empty(prev), vs = against(had); lines.push(`Bing search: ${some(cur.clicks, "click")}${vs(cur.clicks, prev.clicks)}, shown ${some(cur.impressions, "time")}${vs(cur.impressions, prev.impressions)}.${had ? "" : NO_PREVIOUS}`); }
  return lines;
}

function profileLine(l: LocalReport): string {
  const part = (k: "calls" | "directions" | "websiteClicks" | "views", word: string, many?: string) => `${some(l.cur[k], word, many)}${l.prev ? ` (${moved(l.cur[k], l.prev[k])})` : ""}`;
  return `Google Business Profile (your listing on Google Search and Maps${l.branches.length > 1 ? `, ${l.branches.length} branches together` : ""}): ${part("calls", "call")}, ${part("directions", "request for directions", "requests for directions")}, ${part("websiteClicks", "website click")}, ${part("views", "profile view")}, ${some(l.newReviews, "new review")} (${num(l.prevReviews)} before).${l.rating ? ` Overall rating: ${l.rating.avg.toFixed(1)} from ${some(l.rating.n, "review")}.` : ""}${l.days < l.wanted ? ` Google has published ${l.days} of ${l.wanted} days so far${l.prev ? ", compared with the same number of days before" : ""}.` : ""}${l.prev ? "" : " Google has no full figures for the period before, so only reviews are compared."}`;
}

function visitsLine({ cur, prev }: ChannelBlock): string {
  if (empty(cur)) return `Website visits: ${NO_DATA}`;
  const had = !empty(prev), vs = against(had);
  return `Website: ${some(cur.sessions, "visit")}${vs(cur.sessions, prev.sessions)} from ${some(cur.users, "visitor")}. Goal completions (calls, forms, purchases and similar): ${num(cur.conversions, 1)}${vs(cur.conversions, prev.conversions)}.${had ? "" : NO_PREVIOUS}`;
}

function adsLines(label: string, b: ChannelBlock & { campaigns: CampaignLine[] }, shop: boolean, m: (v: number) => string): string[] {
  const { cur, prev } = b, top = b.campaigns[0];
  if (empty(cur)) return [`${label}: ${NO_DATA}`];
  const had = !empty(prev), vs = against(had), [one, many] = shop ? ["purchase", "purchases"] : ["enquiry", "enquiries"];
  const got = (t: { leads: number; purchases?: number }) => (shop ? t.purchases ?? 0 : t.leads), worth = (t: Totals) => (shop ? t.purchaseRevenue : t.revenue);
  // Null when there is nothing to work out: without enquiries there is no cost per enquiry, and that is not a cost of 0.
  const cost = (t: Totals) => (got(t) > 0 && t.spend > 0 ? m(t.spend / got(t)) : null), back = (t: Totals) => (worth(t) > 0 && t.spend > 0 ? `${(worth(t) / t.spend).toFixed(2)}x` : null);
  const was = (v: string | null) => (had && v ? ` (${v} before)` : "");
  return [
    `${label}: ${m(cur.spend)} spent${vs(cur.spend, prev.spend)}, ${some(got(cur), one, many, 1)}${vs(got(cur), got(prev))}${shop && worth(cur) > 0 ? ` worth ${m(worth(cur))}` : ""}${cost(cur) ? `, ${cost(cur)} per ${one}${was(cost(prev))}` : ""}${!shop && enoughData(cur.impressions) ? `, click rate ${pct((cur.clicks / cur.impressions) * 100)}` : ""}${back(cur) ? `, return on ad spend ${back(cur)}${was(back(prev))}` : ""}.${had ? "" : NO_PREVIOUS}`,
    ...(top ? [`Top ${label} campaign by spend: ${top.name} (${m(top.spend)} spent, ${some(got(top), one, many, 1)}).`] : []),
  ];
}

/** Tasks, for a period without finished work in the log (mostly: only work still in progress). */
function tasksLine(w: WorkDone): string {
  const done = w.done ? `Work completed this period: ${some(w.done, "task")} (${w.byService.map((s) => `${s.label} ${s.n}`).join(", ")})${w.items.length ? `, e.g. ${w.items.slice(0, 5).map((i) => i.title).join("; ")}` : ""}${w.inProgress ? `; ${num(w.inProgress)} more in progress` : ""}.` : w.inProgress ? `Work in progress: ${some(w.inProgress, "task")}.` : "";
  const ongoing = w.ongoing?.length ? `Ongoing work: ${w.ongoing.map((o) => `${o.title} (${o.service}) on ${some(o.days, "day")}${o.links.length ? `, ${some(o.links.length, "link")}` : ""}`).join("; ")}.` : "";
  return [done, ongoing].filter(Boolean).join(" ");
}

/** The daily checks are internal. Only the reason our team wrote for one is for the client, once, with the channel it is about. */
function teamNotes(alerts: ReportData["alerts"]): string[] {
  const channel = (s: string) => (/^Meta\b/.test(s) ? " on Meta Ads" : /^Google Ads\b/.test(s) ? " on Google Ads" : "");
  return [...new Set(alerts.filter((a) => a.note?.trim() && !/\bCTR\b/i.test(a.message)).map((a) => `Note from our team${channel(a.message)}: ${a.note!.trim()}`))];
}

// ─── The whole report ───────────────────────────────────
/** One business, in the order the AI gets its facts. */
export function clientLines(d: ReportData): string[] {
  const m = (v: number) => money(v, d.client.currency), shop = isEcommerce(d.client), lines: (string | null)[] = [];
  if (d.ecommerce) lines.push(salesLine(d.ecommerce, m));
  if (d.seo) {
    lines.push(searchLine(d.seo));
    if (d.seo.keywords) lines.push(pageOneLine(d.seo.keywords, d.seo));
    const main = d.seo.targets?.filter((t) => t.main && t.position != null) ?? [];
    if (main.length) lines.push(`Priority keywords on Google: ${main.slice(0, 5).map((t) => `"${t.keyword}" at position ${t.position!.toFixed(1)}${t.change ? ` (${t.change > 0 ? "up" : "down"} ${Math.abs(t.change).toFixed(1)} places)` : ""}`).join(", ")}.`);
  }
  if (d.seoWork) lines.push(...seoWorkLines(d.seoWork));
  if (d.local) lines.push(profileLine(d.local));
  if (d.pageLeads) lines.push(pageLeadsLine(d.pageLeads));
  if (d.analytics) lines.push(visitsLine(d.analytics));
  if (d.meta) lines.push(...adsLines("Meta Ads", d.meta, shop, m));
  if (d.googleAds) lines.push(...adsLines("Google Ads", d.googleAds, shop, m));
  if (shop && d.meta?.cur.purchases && d.googleAds?.cur.purchases) lines.push("Meta Ads and Google Ads can both count the same sale, so their purchases may overlap.");
  if (d.social.published) lines.push(`Social media: ${some(d.social.published, "post")} published.`);
  lines.push(workSentence(d.work) ?? (d.workDone ? tasksLine(d.workDone) : null));
  return [...lines, ...teamNotes(d.alerts)].filter((l): l is string => !!l);
}

/** Missing data is not a drop to 0: a channel with nothing this period takes no part in the wins and drops. (Ads already work that way.) */
const known = <B extends ChannelBlock>(b: B | undefined) => (b && !empty(b.cur) ? b : undefined);
const withData = (d: ReportData): ReportData => ({ ...d, seo: known(d.seo), analytics: known(d.analytics), ecommerce: known(d.ecommerce), businesses: d.businesses?.map((b) => ({ ...b, data: withData(b.data) })) });

/** Wins and drops in the words the report's own tables use; the AI brief keeps its names. A business name in front stays as it is. */
const WORDS: [RegExp, string][] = [[/Organic search clicks$/, "Clicks from Google"], [/Organic search impressions$/, "Times shown on Google"], [/Website sessions$/, "Website visits"], [/Website key events$/, "Website goal completions"], [/ leads$/, " enquiries"], [/ cost per lead$/, " cost per enquiry"], [/ leads fell$/, " enquiries fell"]];
const plain = (list: Signal[]) => list.map((s) => ({ ...s, label: WORDS.reduce((label, [name, word]) => label.replace(name, word), s.label) }));

/** The client's summary without AI, for one business or several. */
export function plainSummary(d: ReportData): string {
  const tone = toneSignals(withData(d)), lines = (b: ReportData) => { const l = clientLines(b); return l.length ? l : ["There are no figures to show for this period."]; };
  return clientFallback({ ...tone, wins: plain(tone.wins), major: plain(tone.major) }, d.businesses?.length ? d.businesses.map((b) => ({ name: b.name, lines: lines(b.data) })) : lines(d), d.type === "weekly" ? "week" : "month");
}
