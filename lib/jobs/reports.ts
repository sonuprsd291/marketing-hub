import { isEcommerce, leadStats, reportingFor, purchaseStats } from "../client-reporting";
import { sendBlock } from "../report-queue-rules";
import { and, between, desc, eq, ne, sql } from "drizzle-orm";
import { db, clients, reports, keywordStats, socialPosts, alerts, type Client, type Report } from "../db";
import { ga4FinalFrom, today, lastMonth, lastNDays, lagRange, type Range, prettyRange } from "../dates";
import { ga4Totals } from "../integrations/google";
import { emptyTotals, totalsFor, sentFor, derived, type Totals } from "../metrics";
import { metaCampaignInsights } from "../integrations/meta";
import { googleAdsCampaigns } from "./sync";
import { aiComplete, brandContext } from "../ai";
import { agencyName, getSetting, SETTING_KEYS } from "../settings";
import { sendEmail, parseEmails } from "../email";
import { changeLabel, money, num, pct } from "../format";
import { renderReportHtml } from "../report-html";
import { seoWorkFor, type SeoWork } from "../report-seo-work";
import { pageLeadsFor } from "../page-leads";
import { leadWord, pageLeadsLine, type PageLeads } from "../page-leads-rules";
import { reportKeywords } from "../seo-insights";
import { reportTargets } from "../target-keywords";
import type { TargetReportRow } from "../target-keywords-math";
import type { ReportKeywords } from "../seo-insights-math";
import { localReport, reportSearches } from "../local-growth";
import { localLine, type LocalReport } from "../local-report-rules";
import { offers } from "../client-services";
import { workDoneFor, type WorkDone } from "../tasks";
import { allWorkFor } from "../report-work";
import { workSentence, type AllWork } from "../report-work-rules";
import { clientGroupOf, type ClientGroup } from "../client-group-query";
import { alertForReport } from "../alert-notes";
import { friendlyEmailError } from "../email-errors";
import { aiFeatureOn } from "../ai-features";
import { learnedContext } from "../ai-learning";
import { toneSignals, toneBrief, clientFallback, teamFallback, type ToneSignals } from "../report-tone-rules";
import { withoutAiNotes } from "../report-plain-rules";
import { adSpendKnown, blank, goalsKnown, known, NO_PREVIOUS, noData, termsKnown } from "../report-data-rules";
import { positionText } from "../seo-number-rules";

export type ChannelBlock = { cur: Totals; prev: Totals };
export type CampaignLine = { name: string; spend: number; clicks: number; impressions: number; leads: number; revenue: number; purchases?: number; purchaseRevenue?: number };

export type ReportData = {
  type: "weekly" | "monthly";
  client: { name: string; currency: string; website: string | null; businessType?: string };
  period: Range;
  previous: Range;
  seoPeriod: Range;
  seo?: ChannelBlock & { topKeywords: { query: string; clicks: number; impressions: number; position: number }[]; keywords?: ReportKeywords; targets?: TargetReportRow[] };
  /** Google Analytics was still counting the last days of the period when this was made: its figures are final from this day. */
  ga4FinalFrom?: string;
  /** What the agency changed on the website this period and what it achieved (SEO clients only). */
  seoWork?: SeoWork;
  /** Monthly reports: enquiries per landing page, so pages are judged by leads. Counts only, never who enquired. */
  pageLeads?: PageLeads;
  /** Calls, directions and reviews from the linked Google Business Profile. */
  local?: LocalReport;
  analytics?: ChannelBlock;
  ecommerce?: ChannelBlock & {spend: number; previousSpend: number; /** The ad accounts behind the spend. Not in older reports. */ ads?: (ChannelBlock & {name: string})[]};
  meta?: ChannelBlock & { campaigns: CampaignLine[] };
  googleAds?: ChannelBlock & { campaigns: CampaignLine[] };
  social: { published: number; included?: boolean };
  alerts: { message: string; severity: string; note?: string | null }[];
  /** Tasks the team finished for the client this period (older reports; newer ones use `work`). */
  workDone?: WorkDone;
  /** Everything done this period, by hand and through the Hub: a brief at the top and the full log at the end. */
  work?: AllWork;
  /** Clients with several businesses get one report: a section per business. The top-level channel blocks are then empty. */
  businesses?: BusinessReport[];
};
export type BusinessReport = { id: string; name: string; website: string | null; data: ReportData };

/** One report for the whole client: a single business reports as before; several businesses become one section each. */
export async function buildClientReportData(group: ClientGroup, type: "weekly" | "monthly"): Promise<ReportData> {
  if (group.businesses.length < 2) return buildReportData(group.lead, type);
  const parts: BusinessReport[] = [];
  for (const b of group.businesses) parts.push({ id: b.id, name: b.name, website: b.website, data: await buildReportData(b, type) });
  const first = parts[0].data;
  return {
    type,
    client: { name: group.name, currency: group.lead.currency, website: group.lead.website, businessType: group.lead.businessType },
    period: first.period, previous: first.previous, seoPeriod: first.seoPeriod,
    social: { published: parts.reduce((n, p) => n + p.data.social.published, 0), included: parts.some((p) => p.data.social.included) },
    alerts: [],
    businesses: parts,
  };
}

/** Everyone who receives the client's reports: the addresses saved on any of its businesses, each once. */
export function reportRecipients(businesses: { reportEmails: string | null }[]): string[] {
  return [...new Set(businesses.flatMap((b) => parseEmails(b.reportEmails)))];
}

/** The AI's briefing (see kpiLines); a multi-business report lists each business under its name. */
function reportLines(d: ReportData): string[] {
  if (!d.businesses?.length) return kpiLines(d);
  return d.businesses.flatMap((b) => [`${b.name}${b.website ? ` (${b.website})` : ""}:`, ...kpiLines(b.data).map((l) => `  ${l.trim()}`)]);
}

/**
 * Google Analytics for both periods, read now: Google keeps adding visits to a day for up to two days, so the figures saved by the morning
 * sync run behind what the client sees in Analytics. The saved days are used only when Google can't be read.
 */
async function ga4Block(c: Client, current: Range, previous: Range): Promise<ChannelBlock> {
  try {
    const [cur, prev] = await Promise.all([current, previous].map((r) => ga4Totals(c.ga4PropertyId!, r.start, r.end)));
    return { cur: { ...emptyTotals(), ...cur }, prev: { ...emptyTotals(), ...prev } };
  } catch (e) {
    console.error("Google Analytics totals not read, saved days used:", e instanceof Error ? e.message : e);
    const [cur, prev] = await Promise.all([totalsFor(c.id, "ga4", current), totalsFor(c.id, "ga4", previous)]);
    return { cur, prev };
  }
}

export async function buildReportData(c: Client, type: "weekly" | "monthly"): Promise<ReportData> {
  const config = reportingFor(c);
  const show = (section: typeof config.sections[number]) => config.sections.includes(section);
  const { current, previous } = type === "weekly" ? lastNDays(7) : lastMonth();
  const seoCur = type === "weekly" ? lagRange(current) : current;
  const seoPrev = type === "weekly" ? lagRange(previous) : previous;

  const data: ReportData = {
    type,
    client: { name: c.name, currency: c.currency, website: c.website, businessType: c.businessType },
    period: current,
    previous,
    seoPeriod: seoCur,
    social: { published: 0, included: show("social") },
    alerts: [],
  };

  if (c.gscSiteUrl && show("seo")) {
    const [cur, prev, kw] = await Promise.all([
      totalsFor(c.id, "gsc", seoCur),
      totalsFor(c.id, "gsc", seoPrev),
      db.select().from(keywordStats).where(eq(keywordStats.clientId, c.id)).orderBy(desc(keywordStats.clicks)).limit(10),
    ]);
    data.seo = {
      cur,
      prev,
      topKeywords: kw.map((k) => ({ query: k.query, clicks: k.clicks, impressions: k.impressions, position: k.position })),
      // Positions per band and the biggest moves; the report still goes out if Search Console can't be read.
      keywords: await reportKeywords(c, seoCur, seoPrev).catch(() => undefined),
      // The client's target keywords (main first), so the report leads with what we are working to rank.
      targets: await reportTargets(c.id, seoCur, seoPrev).catch(() => undefined),
    };
  }
  if (show("seo") && offers(c, "seo")) data.seoWork = await seoWorkFor(c, current, seoCur, seoPrev).catch(() => undefined);
  // Google publishes profile figures about 3 days late, so a weekly report steps back to full days.
  if (show("seo")) data.local = await localReport(c, type === "weekly" ? lagRange(current, 3) : current, type === "weekly" ? lagRange(previous, 3) : previous).catch((e) => { console.error("Google Business Profile left out of the report:", e instanceof Error ? e.message : e); return undefined; });
  if (type === "monthly" && (show("seo") || show("analytics"))) {
    // The report still goes out if Analytics can't be read.
    data.pageLeads = await pageLeadsFor(c, current, previous).catch((e) => { console.error("Enquiries per page skipped:", e instanceof Error ? e.message : e); return undefined; });
  }
  let read: Promise<ChannelBlock> | undefined;
  const visits = () => (read ??= ga4Block(c, current, previous));
  if (c.ga4PropertyId && (show("analytics") || show("ecommerce")) && today() < ga4FinalFrom(current.end)) data.ga4FinalFrom = ga4FinalFrom(current.end);
  if (c.ga4PropertyId && show("analytics")) {
    data.analytics = await visits();
  } else if (data.pageLeads?.source === "ga4") {
    data.pageLeads.known = known(await visits());
  }
  if (c.metaAdAccountId && show("paid_ads")) {
    let campaigns: CampaignLine[] = [];
    try {
      campaigns = (await metaCampaignInsights(c.metaAdAccountId, current.start, current.end))
        .map(r => ({...r,purchaseRevenue:r.revenue}))
        .sort((a, b) => b.spend - a.spend)
        .slice(0, 8);
    } catch {}
    data.meta = { cur: await totalsFor(c.id, "meta", current), prev: await totalsFor(c.id, "meta", previous), campaigns };
  }
  if (c.googleAdsCustomerId && show("paid_ads")) {
    let campaigns: CampaignLine[] = [];
    try {
      campaigns = (await googleAdsCampaigns(c.googleAdsCustomerId, current.start, current.end))
        .map((r) => ({ ...r, leads: r.conversions }))
        .sort((a, b) => b.spend - a.spend)
        .slice(0, 8);
    } catch {}
    data.googleAds = {
      cur: await totalsFor(c.id, "google_ads", current),
      prev: await totalsFor(c.id, "google_ads", previous),
      campaigns,
    };
  }

  if (show("ecommerce") && c.ga4PropertyId) {
    const sources = [c.metaAdAccountId && "meta", c.googleAdsCustomerId && "google_ads"].filter(Boolean) as ("meta" | "google_ads")[];
    const [{ cur, prev }, ad] = await Promise.all([visits(), sentFor(c,sources,current,previous)]);
    data.ecommerce = {cur, prev, spend:ad.cur.spend, previousSpend:ad.prev.spend, ads:ad.each};
  }
  const start = new Date(current.start + "T00:00:00");
  const end = new Date(current.end + "T23:59:59");
  const posts = await db
    .select({ id: socialPosts.id })
    .from(socialPosts)
    .where(and(eq(socialPosts.clientId, c.id), eq(socialPosts.status, "published"), between(socialPosts.publishedAt, start, end)));
  data.social.published = show("social") ? posts.length : 0;

  data.alerts = (
    await db
      .select({ message: alerts.message, severity: alerts.severity, note: alerts.note })
      .from(alerts)
      .where(and(eq(alerts.clientId, c.id), sql`coalesce(${alerts.lastDay}, ${alerts.day}) >= ${current.start}`))
      .limit(10)
  ).map((a) => a);
  if (!show("alerts")) data.alerts = [];
  data.workDone = await workDoneFor(c.id, current).catch(() => undefined);
  data.work = await allWorkFor(c.id, current).catch(() => undefined);
  return data;
}

/** The AI's briefing: the facts, with notes on how to use them, the Hub's own alerts and the team's reasons. For a prompt only: what a client reads without the AI is in report-plain-rules.ts. */
export function kpiLines(d: ReportData): string[] {
  const m = (v: number) => money(v, d.client.currency);
  /** A rate with nothing to divide by is unavailable, never 0. */
  const rate = (v: number | null, show: (n: number) => string) => v === null ? "unavailable" : show(v);
  const lines: string[] = [];
  /** One channel: its figures, each with the change in brackets, or what is missing. */
  const channel = (label: string, b: ChannelBlock, say: (vs: (k: keyof Totals) => string) => string) => {
    if (blank(b.cur)) { lines.push(noData(label)); return; }
    const compare = !blank(b.prev);
    lines.push(`${label}: ${say((k) => compare ? ` (${changeLabel(b.cur[k], b.prev[k])})` : "")}${compare ? "" : NO_PREVIOUS}`);
  };
  if (d.ecommerce) {
    const e = d.ecommerce, s = purchaseStats(e.cur);
    channel("Ecommerce (GA4)", e, (vs) => `${num(e.cur.purchases)} purchases; purchase revenue ${m(e.cur.purchaseRevenue)}${vs("purchaseRevenue")}; AOV ${s.aov === null ? "unavailable" : m(s.aov)}; tracked ad spend ${adSpendKnown(d).now ? m(e.spend) : "unavailable"}; revenue / tracked ad spend ${e.spend > 0 ? (e.cur.purchaseRevenue/e.spend).toFixed(2)+"x" : "unavailable"}. GA4 is tracked website activity, not store fulfilled orders or profit.`);
  }
  if (d.seo) {
    const { cur, prev } = d.seo, at = (t: Totals) => positionText(derived(t).position, t.impressions).toLowerCase();
    channel("Organic search", d.seo, (vs) => `${num(cur.clicks)} clicks${vs("clicks")}, ${num(cur.impressions)} impressions${vs("impressions")}, avg position ${at(cur)}${blank(prev) ? "" : ` (previously ${at(prev)})`}.`);
  }
  const terms = d.seo && termsKnown(d.seo);
  if (d.seo?.keywords && terms?.now) {
    const k = d.seo.keywords, page1 = k.bands.slice(0, 2), now = page1.reduce((a, b) => a + b.keywords, 0), before = page1.reduce((a, b) => a + b.prevKeywords, 0);
    // Without search data for the period before, every term would look like one that just reached page one.
    if (!terms.before) lines.push(`Keyword positions: ${num(now)} search terms on Google page one.`);
    else lines.push(`Keyword positions: ${num(now)} search terms on Google page one (previously ${num(before)}); ${k.enteredTop10} reached page one, ${k.leftTop10} dropped off.${k.improved.length ? ` Biggest gains: ${k.improved.slice(0, 3).map((m) => `"${m.query}" ${m.prevPosition} → ${m.position}`).join(", ")}.` : ""}${k.declined.length ? ` Biggest drops: ${k.declined.slice(0, 3).map((m) => `"${m.query}" ${m.prevPosition} → ${m.position}`).join(", ")}.` : ""}`);
  }
  const tg = d.seo?.targets?.filter((t) => t.main && t.position != null) ?? [];
  if (tg.length) {
    // Main keywords lead the SEO story: they are what we are working to rank.
    lines.push(`Priority keywords: ${tg.slice(0, 5).map((t) => `"${t.keyword}" position ${t.position!.toFixed(1)}${t.change ? ` (${t.change > 0 ? "up" : "down"} ${Math.abs(t.change).toFixed(1)})` : ""}`).join(", ")}.`);
  }
  if (d.seoWork) {
    const w = d.seoWork;
    lines.push(`SEO work: ${w.verified} website fixes went live and were confirmed on the site this period${w.items.length ? ` (e.g. ${w.items.slice(0, 3).map((i) => `${i.what} on ${i.page}`).join("; ")})` : ""}; ${w.inProgress} more in progress. ${w.health.scanned === false ? "The website has not been scanned yet, so give no site health score." : `Site health score ${w.health.now}/100 (${w.health.scannedBefore === false ? "no earlier score to compare with" : `was ${w.health.before}`}); ${w.health.fixed} issue${w.health.fixed === 1 ? "" : "s"} fixed, ${w.health.open} still open.`}${w.results.pages ? ` Pages fixed at least 28 days ago: ${w.results.clicks >= 0 ? "+" : ""}${w.results.clicks} clicks per 28 days across ${w.results.pages} pages.` : " Click results are measured 28 days after each fix."}`);
    if (w.sop?.done.length) lines.push(`SEO pages finished: ${w.sop.done.map((p) => `${p.page} (${p.keyword})`).join("; ")}. Next: ${w.sop.next.map((p) => p.keyword || p.page).join(", ") || "none planned"}.`);
    if (w.sop?.ai) lines.push(`AI assistants mentioned the business in ${w.sop.ai.present} of ${w.sop.ai.checks} buyer questions tested (${w.sop.ai.share}%).`);
    if (w.bing) { const { cur } = w.bing; channel("Bing", w.bing, (vs) => `${num(cur.clicks)} clicks${vs("clicks")}, ${num(cur.impressions)} impressions.`); }
  }
  if (d.local) lines.push(localLine(d.local));
  const goals = goalsKnown(d);
  if (d.pageLeads && goals.now) lines.push(pageLeadsLine(d.pageLeads, goals.before));
  else if (d.pageLeads && (d.pageLeads.source === "crm" || !d.analytics)) lines.push(noData(`${leadWord(d.pageLeads.source)} by landing page`));
  if (d.analytics) {
    const { cur } = d.analytics;
    channel("Website", d.analytics, (vs) => `${num(cur.sessions)} sessions${vs("sessions")}, ${num(cur.users)} users, ${num(cur.conversions, 1)} key events${vs("conversions")}.`);
  }
  for (const [label, block] of [["Meta Ads", d.meta], ["Google Ads", d.googleAds]] as const) {
    if (!block) continue;
    // A shop's ads are judged by purchases, also without earlier data: "0 leads" would read as ads that brought nothing.
    if (isEcommerce(d.client) && blank(block.prev)) {
      const { spend, purchases, purchaseRevenue } = block.cur, { cpa, roas } = purchaseStats(block.cur);
      channel(label, block, () => `current period spend ${m(spend)}, ${num(purchases, 1)} attributed purchases, purchase value ${m(purchaseRevenue)}, purchase CPA ${cpa === null ? "unavailable" : m(cpa)}, purchase ROAS ${roas === null ? "unavailable" : `${roas.toFixed(2)}x`}. Attribution may overlap other platforms; do not add platform purchases together.`);
      continue;
    }
    if (blank(block.cur) || blank(block.prev)) {
      channel(label, block, () => `current period spend ${m(block.cur.spend)}, ${num(block.cur.leads, 1)} leads/conversions, CTR ${rate(leadStats(block.cur).ctr, pct)}.`);
      continue;
    }
    if (isEcommerce(d.client)) {
      const cur = purchaseStats(block.cur), prev = purchaseStats(block.prev);
      lines.push(`${label}: spend ${m(block.cur.spend)}, ${num(block.cur.purchases,1)} attributed purchases (previous ${num(block.prev.purchases,1)}), purchase value ${m(block.cur.purchaseRevenue)}, purchase CPA ${cur.cpa === null ? "unavailable" : m(cur.cpa)}, purchase ROAS ${cur.roas === null ? "unavailable" : cur.roas.toFixed(2)+"x"} (previous ${prev.roas === null ? "unavailable" : prev.roas.toFixed(2)+"x"}). Attribution may overlap other platforms; do not add platform purchases together.`);
      continue;
    }
    const c = leadStats(block.cur);
    const p = leadStats(block.prev);
    lines.push(
      `${label}: spend ${m(block.cur.spend)} (${changeLabel(block.cur.spend, block.prev.spend)}), ${num(block.cur.leads, 1)} leads/conversions (${changeLabel(block.cur.leads, block.prev.leads)}), CPL ${rate(c.cpl, m)} (previously ${rate(p.cpl, m)}), CTR ${rate(c.ctr, pct)}${block.cur.revenue ? `, ROAS ${rate(c.roas, (v) => `${v.toFixed(2)}x`)}` : ""}.`,
    );
    if (block.campaigns.length) {
      const top = block.campaigns[0];
      lines.push(`  Top ${label} campaign: ${top.name} — ${m(top.spend)} spend, ${num(top.leads, 1)} results.`);
    }
  }
  if (d.social.published) lines.push(`Social: ${d.social.published} posts published.`);
  const work = workSentence(d.work);
  if (work) lines.push(work);
  else if (d.workDone) lines.push(`Agency work completed this period: ${d.workDone.done} tasks (${d.workDone.byService.map((s) => `${s.label} ${s.n}`).join(", ")})${d.workDone.items.length ? `, e.g. ${d.workDone.items.slice(0, 5).map((i) => i.title).join("; ")}` : ""}; ${d.workDone.inProgress} in progress.${d.workDone.ongoing?.length ? ` Ongoing work: ${d.workDone.ongoing.map((o) => `${o.title} (${o.service}) on ${o.days} day${o.days === 1 ? "" : "s"}${o.links.length ? `, ${o.links.length} links` : ""}`).join("; ")}.` : ""}`);
  const dayAlerts = d.alerts.filter((a) => !/\bCTR\b/i.test(a.message));
  if (dayAlerts.length) lines.push(`Single-day automated checks flagged (daily figures, not weekly totals, so they may differ from the totals above): ${dayAlerts.map(alertForReport).join(" | ")}`);
  return lines;
}

/** Client-facing summary: leads with wins, mentions each big drop once as what we're improving, leaves small dips to the numbers table. */
async function writeSummary(c: Client, d: ReportData, t: ToneSignals): Promise<string> {
  if (!(await aiFeatureOn("report_summary"))) return clientFallback(t, d);
  const period = d.type === "weekly" ? "week" : "month";
  const many = d.businesses?.length ? `The client ${d.client.name} owns ${d.businesses.length} businesses (${d.businesses.map((b) => b.name).join(", ")}); the data is listed per business. Name the business each point is about, and cover every business at least once.\n` : "";
  return aiComplete(
    `You are a senior performance-marketing strategist at an agency writing the ${d.type} report for a client.
${many}Write for a busy business owner who is not a marketer: plain English, specific, confident and positive. Lead with progress and wins. Avoid jargon and acronyms (say "cost per enquiry" not CPL, "click rate" not CTR, "return on ad spend" not ROAS) and explain what each number means for their business in one clause. Use ONLY the numbers given, exactly as given; never invent data, never round a drop to look smaller, never call a fall a rise.
Tone plan (follow it exactly):
${toneBrief(t)}
Frame each item under "What we're improving" as: what we noticed, what we are doing about it, the result we expect. No alarm words (worrying, poor, failed, disappointing, decline in performance). Keep each to one bullet.
Rules: a channel marked NO DATA is reported as "no data available this period", never as zero results or poor performance. Never call a channel new, launched or a "start" unless the data says so. Never say we are analysing, reviewing or optimising something unless a listed figure shows it needs it. Take CTR only from the channel totals line, not from single-day checks. Do not recommend actions for channels without data except connecting or verifying tracking. Single-day automated checks are internal: do not list them unless one is in the "mention" list above.
A flagged check marked "EXPLAINED BY OUR TEAM" already has its real reason: state that reason plainly (e.g. "ads were paused on purpose"), do not list it as a problem, and do not suggest checking billing, approvals or tracking for it. Each flagged check belongs only to the business it is listed under; never say "all businesses" unless every business lists it.
Format in Markdown with exactly these sections:
### Summary (2-3 sentences: the progress made, upbeat and true)
### Wins (2-5 bullets)
### What we're improving (one bullet per item in the "mention" list; omit this section only when that list is "none")
### Next ${period} (3-5 concrete action bullets)
No preamble, no sign-off. Under 280 words.`,
    `${brandContext(c)}\nReporting period: ${prettyRange(d.period)} (compared with ${prettyRange(d.previous)})\n\nData:\n${reportLines(d).join("\n")}${await learnedContext(c.id, "report_summary")}`,
    { maxTokens: 900 },
  );
}

/** Team-only brief: the blunt version, never emailed, rendered into the client HTML or returned by MCP. */
async function writeTeamSummary(c: Client, d: ReportData, t: ToneSignals): Promise<string> {
  if (!(await aiFeatureOn("report_team_brief"))) return teamFallback(t);
  return aiComplete(
    `You are the account lead at a marketing agency writing an INTERNAL note for your own team about one client's ${d.type} results. The client never sees this. Be blunt and specific. Use ONLY the numbers given; never invent data.
Format in Markdown with exactly these sections:
### What went wrong (every metric that got worse, biggest first, with the number; "none" if nothing did)
### Likely causes (only causes the data supports; say "unclear from the data" otherwise)
### Wasted spend (ad money that bought little or nothing; "none" if not supported by the data)
### Client risk (low / medium / high, and why in one line)
### Fix before the next report (3-5 concrete actions, most important first)
No preamble. Under 300 words.`,
    `${brandContext(c, { compact: true })}\nReporting period: ${prettyRange(d.period)} (compared with ${prettyRange(d.previous)})\n\nWhat the client report mentions as "what we're improving": ${t.major.map((s) => s.label).join("; ") || "nothing"}\nWhat it leaves out of the text: ${t.minor.map((s) => s.label).join("; ") || "nothing"}\n\nData:\n${reportLines(d).join("\n")}`,
    { maxTokens: 900 },
  );
}

/** For scheduled and "Run now" jobs: makes the report only if this client has none yet for the same period. */
export async function generateReportOnce(clientId: string, type: "weekly" | "monthly"): Promise<Report | null> {
  return generateReport(clientId, type, { once: true });
}

export async function generateReport(clientId: string, type: "weekly" | "monthly"): Promise<Report>;
export async function generateReport(clientId: string, type: "weekly" | "monthly", opts: { once: true }): Promise<Report | null>;
export async function generateReport(clientId: string, type: "weekly" | "monthly", opts: { once?: boolean } = {}): Promise<Report | null> {
  const business = await db.query.clients.findFirst({ where: eq(clients.id, clientId) });
  if (!business) throw new Error("Client not found");
  // A client with several businesses gets one report, stored on its lead business, whichever business was asked for.
  const group = await clientGroupOf(business);
  const c = group.lead;
  const data = await buildClientReportData(group, type);
  if (opts.once) {
    const dup = await db.query.reports.findFirst({ where: and(eq(reports.clientId, c.id), eq(reports.type, type), eq(reports.periodStart, data.period.start), eq(reports.periodEnd, data.period.end), ne(reports.status, "failed")) });
    if (dup) return null;
  }
  const tone = toneSignals(data);
  let summary: string, teamSummary: string;
  try {
    summary = (await writeSummary(c, data, tone)).trim() || clientFallback(tone, data);
  } catch (e) {
    summary = clientFallback(tone, data);
    console.error("AI summary failed", e instanceof Error ? e.message : e);
  }
  try {
    teamSummary = (await writeTeamSummary(c, data, tone)).trim() || teamFallback(tone);
  } catch (e) {
    teamSummary = teamFallback(tone);
    console.error("AI team summary failed", e instanceof Error ? e.message : e);
  }
  const [report] = await db
    .insert(reports)
    .values({ clientId: c.id, type, periodStart: data.period.start, periodEnd: data.period.end, data, summary, teamSummary })
    .returning();
  return report;
}

/** Adds the month's Google searches to a monthly report as it is shown. They are never saved with it. */
async function withSearches(d: ReportData, clientId: string): Promise<ReportData> {
  if (d.type !== "monthly") return d;
  if (d.businesses?.length) return { ...d, businesses: await Promise.all(d.businesses.map(async (b) => ({ ...b, data: await withSearches(b.data, b.id) }))) };
  if (!d.local) return d;
  const searches = await reportSearches(clientId, d.period).catch(() => undefined);
  return searches ? { ...d, local: { ...d.local, searches } } : d;
}

export async function reportHtml(r: Report, c: Client) {
  return renderReportHtml({
    agency: await agencyName(),
    footer: await getSetting(SETTING_KEYS.reportFooter),
    data: await withSearches(r.data as ReportData, r.clientId),
    summary: withoutAiNotes(r.summary ?? ""),
    clientName: (r.data as ReportData).client?.name || c.name,
  });
}

/** Emails a report. Only called for a person who pressed send: `by` is who approved it, and it is saved with the report. */
export async function sendReport(reportId: string, o: { by: string; resend?: boolean }) {
  const r = await db.query.reports.findFirst({ where: eq(reports.id, reportId) });
  if (!r) throw new Error("Report not found");
  const no = sendBlock(r, { by: o.by, resend: !!o.resend });
  if (no) throw new Error(no);
  const c = await db.query.clients.findFirst({ where: eq(clients.id, r.clientId) });
  if (!c) throw new Error("Client not found");
  const d = r.data as ReportData;
  const name = d.client?.name || c.name;
  const to = reportRecipients((await clientGroupOf(c)).businesses);
  if (!to.length) throw new Error(`${name} has no report email addresses`);
  try {
    await sendEmail({
      to,
      subject: `${name} — ${d.type === "weekly" ? "Weekly" : "Monthly"} marketing report (${prettyRange(d.period)})`,
      html: await reportHtml(r, c),
    });
    await db.update(reports).set({ status: "sent", sentAt: new Date(), sentTo: to.join(", "), sentBy: o.by.slice(0, 200), error: null }).where(eq(reports.id, r.id));
  } catch (e) {
    const msg = friendlyEmailError(e instanceof Error ? e.message : String(e));
    await db.update(reports).set({ ...(r.status === "sent" ? {} : { status: "failed" as const }), error: msg }).where(eq(reports.id, r.id));
    throw new Error(msg);
  }
}
