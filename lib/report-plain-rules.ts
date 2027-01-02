/**
 * A report's numbers in the client's own words, for when the AI is off or can't write the summary. Built from the report itself
 * and kept apart from the AI's briefing (kpiLines in jobs/reports.ts): that one also holds instructions, the Hub's own alerts and
 * the team's reasons for them. Pure: no server imports, so scripts/test-report-plain.mjs can load it.
 */
import type { ChannelBlock, ReportData } from "./jobs/reports";
import { isEcommerce, purchaseStats } from "./client-reporting";
import { change, money, num, pct, plural } from "./format";
import { leadWord } from "./page-leads-rules";
import { blank, goalsKnown, termsKnown } from "./report-data-rules";
import { enoughData } from "./seo-number-rules";

export type Period = "week" | "month";
const some = (n: number, word: string, many?: string) => `${num(n, 1)} ${plural(n, word, many)}`;
const place = (page: string) => (page === "/" ? "the home page" : page);

/** " (+12.0%)" against the period before. A number that was 0 before has no percentage, so it says there was none. */
function versus(cur: number, prev: number, period: Period): string {
  if (!prev) return cur ? ` (none the ${period} before)` : "";
  const c = change(cur, prev)!;
  return Math.abs(c) < 0.05 ? " (no change)" : ` (${c > 0 ? "+" : "−"}${Math.abs(c).toFixed(1)}%)`;
}
/** Also under the report's tables, so both say it the same way. `what` names the figures when only some are missing: "sales", "ad". */
export const noNow = (period: Period, what = "") => `No ${what && `${what} `}data available for this ${period}`;
export const noBefore = (period: Period, what = "") => `There are no ${what && `${what} `}figures from the ${period} before to compare with.`;
export const STORE_NOTE = "Google Analytics counts these on the website, so your store's own order list can differ.";
export const SAME_SALE = "Meta and Google can both count the same sale";
export const times = (n: number) => `${n.toFixed(2)} times`;

function seoWork(w: NonNullable<ReportData["seoWork"]>): string {
  const s: string[] = [], are = (n: number) => (n === 1 ? "is" : "are"), do_ = (n: number) => (n === 1 ? "does" : "do");
  if (w.verified) s.push(`${some(w.verified, "website fix", "website fixes")} went live and ${w.verified === 1 ? "was" : "were"} checked on the site${w.items.length ? ` (for example: ${w.items.slice(0, 3).map((i) => `${i.what} on ${place(i.page)}`).join("; ")})` : ""}${w.inProgress ? `, and ${num(w.inProgress)} more ${are(w.inProgress)} in progress` : ""}.`);
  else if (w.inProgress) s.push(`${some(w.inProgress, "website fix", "website fixes")} ${are(w.inProgress)} in progress.`);
  // A site nobody scanned has no score. The report's own card says so.
  if (w.health.scanned !== false) s.push(`Site health score: ${w.health.now} out of 100${w.health.scannedBefore === false ? "" : ` (was ${w.health.before})`}, with ${some(w.health.fixed, "issue")} fixed and ${num(w.health.open)} still open.`);
  const { pages, improved, worse } = w.results;
  if (pages) s.push(improved || worse ? `Of ${some(pages, "page")} fixed earlier, ${num(improved)} now ${do_(improved)} better on Google and ${num(worse)} ${do_(worse)} worse.` : `${some(pages, "page")} fixed earlier ${pages === 1 ? "shows" : "show"} no clear change yet.`);
  else if (w.verified) s.push("What each fix changed is measured 5 weeks later.");
  if (w.sop?.done.length) s.push(`Pages finished: ${w.sop.done.map((p) => `${place(p.page)}${p.keyword ? ` (${p.keyword})` : ""}`).join(", ")}.`);
  if (w.sop?.next.length) s.push(`Planned next: ${w.sop.next.map((p) => p.keyword || place(p.page)).join(", ")}.`);
  if (w.sop?.ai) s.push(`AI assistants such as ChatGPT mentioned you in ${num(w.sop.ai.present)} of ${num(w.sop.ai.checks)} buyer questions we asked (${w.sop.ai.share}%).`);
  return s.join(" ");
}

/** New reviews and the rating. Reviews nobody read are unknown: the line says which, and compares nothing. */
function reviewNumbers(l: NonNullable<ReportData["local"]>, period: Period): string {
  const rated = l.rating ? `overall rating of ${l.rating.avg.toFixed(1)} from ${some(l.rating.n, "review")}` : "", gap = l.reviewsMissing ? `${l.reviewsMissing}.` : "";
  if (l.newReviews === null) return [gap, rated && `The profile has an ${rated}.`].filter(Boolean).join(" ");
  return `${l.newReviews ? some(l.newReviews, "new review") : "No new reviews"}${!gap && (l.newReviews || l.prevReviews) ? ` (${num(l.prevReviews ?? 0)} the ${period} before)` : ""}${rated ? `, and an ${rated}` : ""}.${gap ? ` ${gap}` : ""}`;
}
function localNumbers(l: NonNullable<ReportData["local"]>, period: Period): string {
  const part = (k: "calls" | "directions" | "websiteClicks" | "views", word: string) => `${some(l.cur[k], word)}${l.prev ? versus(l.cur[k], l.prev[k], period) : ""}`;
  return `**Google Business Profile:** ${part("calls", "call")}, ${part("directions", "direction request")}, ${part("websiteClicks", "website click")} and ${part("views", "profile view")}.${l.prev ? "" : ` ${noBefore(period)}`} ${reviewNumbers(l, period)}${l.days < l.wanted ? ` Google has published ${l.days} of ${l.wanted} days so far.` : ""}`;
}

/** The numbers of one business, a line per subject. The work done is not repeated: the report shows it in its own box. */
export function clientLines(d: ReportData): string[] {
  const period: Period = d.type === "weekly" ? "week" : "month", m = (v: number) => money(v, d.client.currency), out: string[] = [], missing: string[] = [];
  const before = (n: number) => `${num(n, 1)} the ${period} before`;
  /** One channel. Nothing recorded is "no data", never zero results, and an empty period before is never compared with. */
  const channel = (label: string, b: ChannelBlock, say: (vs: (cur: number, prev: number) => string) => string) => {
    if (blank(b.cur)) { missing.push(label); return; }
    const compare = !blank(b.prev);
    out.push(`**${label}:** ${say(compare ? (cur, prev) => versus(cur, prev, period) : () => "")}${compare ? "" : ` ${noBefore(period)}`}`);
  };

  if (d.ecommerce) {
    const { cur, prev, spend } = d.ecommerce, { aov } = purchaseStats(cur);
    channel("Online store", d.ecommerce, (vs) => cur.purchases
      ? `${some(cur.purchases, "purchase")}${vs(cur.purchases, prev.purchases)}${cur.purchaseRevenue ? ` worth ${m(cur.purchaseRevenue)}${vs(cur.purchaseRevenue, prev.purchaseRevenue)}, ${m(aov!)} each on average${spend > 0 ? `. Sales were ${times(cur.purchaseRevenue / spend)} the ${m(spend)} spent on ads` : ""}` : ""}. ${STORE_NOTE}`
      : `no purchases recorded by Google Analytics${prev.purchases ? ` (${before(prev.purchases)})` : ""}.`);
  }

  if (d.seo) {
    const { cur, prev, keywords: k, targets } = d.seo, at = (t: typeof cur) => (enoughData(t.impressions) ? (t.positionSum / t.impressions).toFixed(1) : null), terms = termsKnown(d.seo);
    channel("Google search", d.seo, (vs) => `${some(cur.clicks, "click")}${vs(cur.clicks, prev.clicks)}, shown ${some(cur.impressions, "time")}${vs(cur.impressions, prev.impressions)}${at(cur) ? `, average position ${at(cur)}${at(prev) ? ` (was ${at(prev)})` : ""}` : ", too little data for an average position"}.`);
    if (k && terms.now) {
      const page1 = k.bands.slice(0, 2), now = page1.reduce((n, b) => n + b.keywords, 0), was = page1.reduce((n, b) => n + b.prevKeywords, 0);
      const moves = (title: string, list: typeof k.improved) => { const known = list.filter((x) => x.position != null && x.prevPosition != null).slice(0, 3); return known.length ? ` ${title}: ${known.map((x) => `"${x.query}" from ${x.prevPosition} to ${x.position}`).join(", ")}.` : ""; };
      if (now || was) out.push(`**Google page one:** ${some(now, "search term")}${!terms.before ? "." : ` (${before(was)}). ${num(k.enteredTop10)} moved up to page one and ${num(k.leftTop10)} dropped off it.${moves("Biggest gains", k.improved)}${moves("Biggest drops", k.declined)}`}`);
    }
    const main = (targets ?? []).filter((t) => t.main && t.position != null).slice(0, 5);
    if (main.length) out.push(`**Priority keywords:** ${main.map((t) => `"${t.keyword}" at position ${t.position!.toFixed(1)}${t.change ? ` (${t.change > 0 ? "up" : "down"} ${Math.abs(t.change).toFixed(1)})` : ""}`).join(", ")}.`);
  }

  if (d.seoWork) {
    const work = seoWork(d.seoWork), bing = d.seoWork.bing;
    if (work) out.push(`**SEO work:** ${work}`);
    if (bing) channel("Bing search", bing, (vs) => `${some(bing.cur.clicks, "click")}${vs(bing.cur.clicks, bing.prev.clicks)}, shown ${some(bing.cur.impressions, "time")}${vs(bing.cur.impressions, bing.prev.impressions)}.`);
  }
  if (d.local) out.push(localNumbers(d.local, period));

  if (d.pageLeads && goalsKnown(d).now) {
    const p = d.pageLeads, top = p.rows.filter((r) => r.leads > 0).slice(0, 3);
    out.push(`**${leadWord(p.source)} by page:** ${p.total ? num(p.total) : "none"} this ${period}${p.prevTotal && !p.missing ? ` (${before(p.prevTotal)})` : ""}${p.search ? `, ${num(p.search)} of them from search` : ""}.${top.length ? ` Top pages: ${top.map((r) => `${place(r.page)} (${num(r.leads)})`).join(", ")}.` : ""}${p.missing ? ` ${p.missing}.` : ""}`);
  } else if (d.pageLeads && (d.pageLeads.source === "crm" || !d.analytics)) missing.push(`${leadWord(d.pageLeads.source)} by page`); // Without a website section, nothing else says so for Analytics.

  if (d.analytics) {
    const { cur, prev } = d.analytics;
    channel("Website", d.analytics, (vs) => `${some(cur.sessions, "visit")}${vs(cur.sessions, prev.sessions)} from ${some(cur.users, "visitor")}, and ${cur.conversions ? `${some(cur.conversions, "goal completion")} such as calls, forms or purchases${vs(cur.conversions, prev.conversions)}` : `no goal completions such as calls, forms or purchases recorded${prev.conversions ? ` (${before(prev.conversions)})` : ""}`}.`);
  }

  const shop = isEcommerce(d.client);
  for (const [label, b] of [["Meta Ads", d.meta], ["Google Ads", d.googleAds]] as const) {
    if (!b) continue;
    const { cur, prev, campaigns: [top] } = b;
    channel(label, b, (vs) => {
      const spent = `${m(cur.spend)} spent${vs(cur.spend, prev.spend)}`;
      if (shop) {
        const now = purchaseStats(cur), was = purchaseStats(prev);
        if (!cur.purchases) return `${spent}, no purchases recorded${prev.purchases ? ` (${before(prev.purchases)})` : ""}.`;
        return `${spent}, ${some(cur.purchases, "purchase")}${vs(cur.purchases, prev.purchases)}${cur.purchaseRevenue ? ` worth ${m(cur.purchaseRevenue)}` : ""} at ${m(now.cpa!)} each${was.cpa !== null ? ` (was ${m(was.cpa)})` : ""}.${now.roas ? ` Sales were ${times(now.roas)} the spend${was.roas ? ` (was ${times(was.roas)})` : ""}.` : ""}`;
      }
      const results = cur.leads ? `${some(cur.leads, "enquiry", "enquiries")}${vs(cur.leads, prev.leads)} at ${m(cur.spend / cur.leads)} each${prev.leads ? ` (was ${m(prev.spend / prev.leads)})` : ""}` : `no enquiries recorded${prev.leads ? ` (${before(prev.leads)})` : ""}`;
      return `${spent}, ${results}.${cur.impressions ? ` ${pct((cur.clicks / cur.impressions) * 100)} of ad views led to a click.` : ""}${cur.revenue && cur.spend ? ` Sales were ${times(cur.revenue / cur.spend)} the spend.` : ""}${top ? ` Largest campaign: ${top.name} (${m(top.spend)} spent, ${some(top.leads, "result")}).` : ""}`;
    });
  }
  if (shop && d.meta?.cur.purchases && d.googleAds?.cur.purchases) out.push(`${SAME_SALE}, so their purchases overlap.`);
  if (d.social.published) out.push(`**Social media:** ${some(d.social.published, "post")} published.`);
  if (missing.length) out.push(`**${noNow(period)}:** ${missing.join(", ")}.`);
  return out;
}

/** The lines as Markdown: one list, or one per business under its name. */
export function clientNumbers(d: ReportData): string {
  const list = (x: ReportData) => { const lines = clientLines(x); return lines.length ? lines.map((l) => `- ${l}`).join("\n") : `- No figures were recorded for this ${x.type === "weekly" ? "week" : "month"}.`; };
  return d.businesses?.length ? d.businesses.map((b) => `**${b.name}**\n${list(b.data)}`).join("\n") : list(d);
}

/**
 * Until the end of 2026 a summary written without the AI could hold lines from the AI's briefing. Reports saved with them can still be
 * opened and sent, so a summary goes through here wherever it is read. Each note becomes what the client should read; the Hub's own
 * alerts, with the team's reasons, go. The connector's notes (mcp-number-rules.ts) are here too: Claude can write a summary from its figures.
 */
const AI_NOTES: [RegExp, string][] = [
  [/NO DATA imported for this period \([^)\n]*\)\. Do not describe this as[^.\n]*\./g, "no data available for this period."],
  [/ ?Previous period: NO DATA, so make no comparison[^.\n]*\./g, " There are no earlier figures to compare with."],
  [/ ?The website has not been scanned yet, so give no site health score\./g, ""],
  [/Attribution may overlap other platforms; do not add platform purchases together\./g, `${SAME_SALE}.`],
  [/^[ \t]*(?:[-*•][ \t]*)?Single-day automated checks flagged[^\n]*(?:\n|$)/gm, ""],
  [/[ \t]*Single-day automated checks flagged[^\n]*/g, ""],
  [/\s*— EXPLAINED BY OUR TEAM:[^|\n]*/g, ""],
  [/No data for the period before, so nothing is compared: not growth from 0\./g, "There are no earlier figures to compare with."],
  [/No data in this period(?:, so nothing is compared: not a fall to 0| or the one before: unknown, not 0)\./g, "No data available for this period."],
  [/Connected, but not read yet: unknown, not 0\./g, "No data available yet."],
  [/This period has data for \d+ days?, the one before for \d+: missing days can explain part of a change\./g, "Some days have no figures, which can explain part of a change."],
  [/[A-Z][\w’' ]*? are (?:not fully )?read (?:from|up to) [\d-]+(?: to [\d-]+| on)?: (?:other|earlier|later|those) days are missing, not 0\./g, "Some days have no figures, which can explain part of a change."],
  [/ ?The latest sync failed\./g, ""],
  [/(Some days have no figures, which can explain part of a change\.)(?: \1)+/g, "$1"],
  [/(No ads ran in this period), so nothing is compared\./g, "$1."],
  [/(: (?:ad spend is )?unknown, not (?:0|none)|, so profitBeforeAds is given instead of profitAfterAds|, so there is no paidTotal)(?=[.,])/g, ""],
  [/: clicksBefore is not known, which is not 0\./g, "."],
  [/ unknown, not (?:0|none)\./g, " unknown."],
];
export const withoutAiNotes = (summary: string) => AI_NOTES.reduce((text, [note, plain]) => text.replace(note, plain), summary);
