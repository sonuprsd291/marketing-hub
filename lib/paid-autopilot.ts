import "server-only";
import { and, eq, gte, lte, sql, inArray } from "drizzle-orm";
import { db, clients, metricsDaily, contentIdeas, keywordStats, type Client } from "./db";
import { getSetting, setSetting } from "./settings";
import { aiFeatureOn } from "./ai-features";
import { offers } from "./client-services";
import { metaAdInsights } from "./integrations/meta";
import { googleAdsSearch } from "./integrations/google";
import { weeklyChannelIdeas } from "./channel-plans";
import { localDay, monday } from "./editorial-policy";
import { AUTOPILOT_TZ, autopilotReady } from "./seo-autopilot-policy";
import { proposeAdChange, advanceAdChange, getPaidLimits, liveBudgets } from "./ad-actions";
import { pacingFactor, weeklyCap } from "./paid-limits";
import { pacing, weekChecks, tiredAds, searchTermFindings, bridge, type Finding, type TermRow } from "./paid-math";

/** Weekly paid checks per client. Recommend-only: findings land in Ad ideas; nothing changes in the ad accounts. */
export type PaidAutopilot = { on: boolean; budget: boolean; performance: boolean; tiredAds: boolean; searchTerms: boolean; ideas: boolean; seoBridge: boolean };
export const PAID_OFF: PaidAutopilot = { on: false, budget: true, performance: true, tiredAds: true, searchTerms: true, ideas: true, seoBridge: true };
const key = (id: string) => `paid_autopilot:${id}`;
const doneKey = (id: string, week: string) => `paid_autopilot_done:${id}:${week}`;

export async function getPaidAutopilot(clientId: string): Promise<PaidAutopilot> {
  try { return { ...PAID_OFF, ...JSON.parse((await getSetting(key(clientId))) ?? "{}") }; } catch { return PAID_OFF; }
}
export const savePaidAutopilot = (clientId: string, v: PaidAutopilot) => setSetting(key(clientId), JSON.stringify(v));

const shift = (day: string, n: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
async function totals(clientId: string, source: string, from: string, to: string) {
  const [r] = await db.select({ spend: sql<number>`coalesce(sum(${metricsDaily.spend}),0)::float`, leads: sql<number>`coalesce(sum(${metricsDaily.leads}+${metricsDaily.conversions}),0)::float`, clicks: sql<number>`coalesce(sum(${metricsDaily.clicks}),0)::int`, impressions: sql<number>`coalesce(sum(${metricsDaily.impressions}),0)::int` })
    .from(metricsDaily).where(and(eq(metricsDaily.clientId, clientId), eq(metricsDaily.source, source), gte(metricsDaily.date, from), lte(metricsDaily.date, to)));
  return r ?? { spend: 0, leads: 0, clicks: 0, impressions: 0 };
}

/** All checks for one client (also used by "Run now"). Returns how many new findings were saved. */
export async function runPaidChecks(c: Client, week: string) {
  const cfg = await getPaidAutopilot(c.id);
  const today = localDay(new Date(), AUTOPILOT_TZ), end = shift(today, -1), cur = c.currency || "INR";
  const findings: Finding[] = [];
  const platforms = [c.metaAdAccountId && offers(c, "meta_ads") ? ["meta", "Meta Ads"] : null, c.googleAdsCustomerId && offers(c, "google_ads") ? ["google_ads", "Google Ads"] : null].filter(Boolean) as [string, string][];
  if (cfg.budget && c.thresholds?.monthlyBudget) {
    const monthStart = `${today.slice(0, 8)}01`;
    let spent = 0;
    for (const [src] of platforms) spent += (await totals(c.id, src, monthStart, end)).spend;
    const d = new Date(`${today}T00:00:00Z`), days = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    const f = pacing(spent, c.thresholds.monthlyBudget, Number(today.slice(8, 10)) - 1, days, cur);
    if (f) findings.push(f);
  }
  if (cfg.performance) for (const [src, label] of platforms) findings.push(...weekChecks(label, await totals(c.id, src, shift(end, -6), end), await totals(c.id, src, shift(end, -13), shift(end, -7)), cur));
  if (cfg.tiredAds && c.metaAdAccountId && offers(c, "meta_ads")) {
    const [now, before] = await Promise.all([metaAdInsights(c.metaAdAccountId, shift(end, -6), end), metaAdInsights(c.metaAdAccountId, shift(end, -13), shift(end, -7))]).catch(() => [[], []]);
    findings.push(...tiredAds(now.map((a) => ({ ...a, clicks: a.clicks })), before));
  }
  let terms: TermRow[] = [];
  if ((cfg.searchTerms || cfg.seoBridge) && c.googleAdsCustomerId && offers(c, "google_ads")) {
    const rows = await googleAdsSearch(c.googleAdsCustomerId, "SELECT search_term_view.search_term, search_term_view.status, campaign.name, campaign.resource_name, ad_group.resource_name, metrics.clicks, metrics.cost_micros, metrics.conversions FROM search_term_view WHERE segments.date DURING LAST_30_DAYS AND metrics.clicks > 0").catch(() => []);
    terms = (rows as unknown as { searchTermView?: { searchTerm?: string; status?: string }; campaign?: { name?: string; resourceName?: string }; adGroup?: { resourceName?: string }; metrics?: { clicks?: string; costMicros?: string; conversions?: number } }[]).map((r) => ({ term: r.searchTermView?.searchTerm ?? "", status: r.searchTermView?.status ?? "NONE", campaign: r.campaign?.name ?? "", campaignRn: r.campaign?.resourceName, adGroupRn: r.adGroup?.resourceName, clicks: Number(r.metrics?.clicks ?? 0), cost: Number(r.metrics?.costMicros ?? 0) / 1e6, conversions: Number(r.metrics?.conversions ?? 0) })).filter((t) => t.term);
    if (cfg.searchTerms) findings.push(...searchTermFindings(terms, cur));
  }
  if (cfg.seoBridge && terms.length) {
    const organic = await db.select({ query: keywordStats.query, position: keywordStats.position, clicks: keywordStats.clicks }).from(keywordStats).where(eq(keywordStats.clientId, c.id));
    findings.push(...bridge(terms, organic, cur));
  }
  // Skip anything already waiting from the last 3 weeks with the same title.
  const recent = new Set((await db.select({ title: contentIdeas.title }).from(contentIdeas).where(and(eq(contentIdeas.clientId, c.id), inArray(contentIdeas.status, ["new", "accepted"]), gte(contentIdeas.createdAt, new Date(Date.now() - 21 * 864e5))))).map((r) => r.title));
  const fresh = findings.filter((f) => !recent.has(f.title));
  if (fresh.length) await db.insert(contentIdeas).values(fresh.map((f) => {
    const seo = f.type === "seo_topic";
    return { clientId: c.id, type: "channel_opportunity", title: f.title, brief: f.brief, keywords: f.data?.keyword ? [String(f.data.keyword)] : [], status: "new" as const,
      data: { channel: seo ? "seo" : "paid", kind: "opportunity", source: "autopilot", autopilotWeek: week, finding: { type: f.type, severity: f.severity }, ...(seo ? { tool: "article" } : {}), ...(f.data ?? {}) } };
  }));
  const drafts = await draftAdChanges(c, findings, terms).catch(() => 0);
  let ideas = 0;
  if (cfg.ideas && (await aiFeatureOn("paid_ideas"))) ideas = await weeklyChannelIdeas(c, "paid", week).catch(() => 0);
  return fresh.length + ideas + drafts;
}

/** Monday from 9:00 India time: each client with the paid autopilot on, up to 3 per worker run. */
export async function runPaidAutopilot(now = new Date()) {
  const day = localDay(now, AUTOPILOT_TZ), week = monday(day);
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: AUTOPILOT_TZ, hour: "2-digit", hourCycle: "h23" }).format(now));
  if (!autopilotReady(day, week, hour)) return { generated: 0, errors: [] as string[] };
  const list = await db.select().from(clients).where(eq(clients.active, true));
  const todo: Client[] = [];
  for (const c of list) if ((offers(c, "meta_ads") || offers(c, "google_ads")) && (await getPaidAutopilot(c.id)).on && !(await getSetting(doneKey(c.id, week)))) todo.push(c);
  const out = await Promise.all(todo.slice(0, 3).map(async (c) => {
    try { const n = await runPaidChecks(c, week); await setSetting(doneKey(c.id, week), `done: ${n}`); return { n, err: null }; }
    catch (e) { await setSetting(doneKey(c.id, week), `error: ${e instanceof Error ? e.message.slice(0, 150) : "failed"}`); return { n: 0, err: `${c.name}: ${e instanceof Error ? e.message.slice(0, 100) : "failed"}` }; }
  }));
  return { generated: out.reduce((a, b) => a + b.n, 0), errors: out.flatMap((o) => (o.err ? [o.err] : [])) };
}

/** This week's paid findings for one client (Paid overview). */
export async function paidThisWeek(clientId: string) {
  const week = monday(localDay(new Date(), AUTOPILOT_TZ));
  const rows = await db.select().from(contentIdeas).where(and(eq(contentIdeas.clientId, clientId), sql`${contentIdeas.data}->>'autopilotWeek' = ${week}`, sql`${contentIdeas.data}->>'channel' in ('paid','seo')`, sql`(${contentIdeas.data}->>'source' = 'autopilot' or ${contentIdeas.data}->>'channel' = 'paid')`));
  return { week, rows, status: await getSetting(doneKey(clientId, week)) };
}

/** Turns findings into ad changes (drafts, or further per the client's Paid limits switches). Returns how many were created. */
async function draftAdChanges(c: Client, findings: Finding[], terms: TermRow[]) {
  const l = await getPaidLimits(c.id);
  const byTerm = new Map(terms.map((t) => [t.term, t]));
  const made: Awaited<ReturnType<typeof proposeAdChange>>[] = [];
  for (const f of findings) {
    if (f.type === "negatives" || f.type === "keywords") {
      const neg = f.type === "negatives", action = neg ? "add_negatives" as const : "add_keywords" as const;
      const list = ((f.data?.terms as string[]) ?? []).map((t) => byTerm.get(t)).filter((t): t is TermRow => Boolean(t && (neg ? t.campaignRn : t.adGroupRn)))
        .slice(0, weeklyCap(l, action)).map((t) => ({ text: t.term, campaign: t.campaignRn, adGroup: t.adGroupRn, campaignName: t.campaign }));
      if (list.length) made.push(await proposeAdChange({ clientId: c.id, platform: "google_ads", action, title: neg ? `Add ${list.length} negative keyword${list.length === 1 ? "" : "s"} (${l.negativeMatch.toLowerCase()} match)` : `Add ${list.length} keyword${list.length === 1 ? "" : "s"} (${l.keywordMatch.toLowerCase()} match)`, reason: f.brief, target: { terms: list, key: "" } }));
    }
    if (f.type === "fatigue" && f.data?.adId) made.push(await proposeAdChange({ clientId: c.id, platform: "meta", action: "pause_ad", title: `Pause tired ad “${String(f.data.adName ?? f.data.adId)}”`, reason: f.brief, target: { adId: f.data.adId, adsetId: f.data.adsetId, name: f.data.adName, campaign: f.data.campaign, key: String(f.data.adId) } }));
    if (f.type === "pacing" && f.data) {
      const factor = pacingFactor(Number(f.data.projected), Number(f.data.budget), l.budgetMaxPct, l.keepBelowMonthly);
      if (Math.abs(factor - 1) < 0.02) continue;
      for (const p of await liveBudgets(c)) {
        const items = p.items.map((it) => ({ ...it, proposed: Math.round(it.current * factor) }));
        made.push(await proposeAdChange({ clientId: c.id, platform: p.platform, action: "budget_change", title: `${factor < 1 ? "Lower" : "Raise"} ${items.length} daily budget${items.length === 1 ? "" : "s"} by ${Math.round(Math.abs(factor - 1) * 100)}% (${p.platform === "meta" ? "Meta" : "Google Ads"})`, reason: f.brief, target: { items, factor, key: "" } }));
      }
    }
  }
  let n = 0;
  for (const row of made) if (row) { n++; await advanceAdChange(row).catch(() => null); }
  return n;
}
