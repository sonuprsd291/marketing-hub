import { ALERT_RULES, spendStoppedYesterday, MIN_STOP_SPEND_PER_DAY } from "../opportunity-rules";
import { isEcommerce, reportingFor } from "../client-reporting";
import { and, eq, gt, sql } from "drizzle-orm";
import { db, metricsDaily, type Client } from "../db";
import { daysAgo, lagRange, lastNDays } from "../dates";
import { gscQuery } from "../integrations/google";
import { organicDrop, shiftDays, weeksEnding, ORGANIC_DROP, type WeekTotals } from "../organic-drop-rules";
import { searchUpdates } from "../search-updates";
import { safeFetch } from "../safe-fetch";
import { robotsOutage } from "../tech-rules";
import { getLink } from "../client-integrations";
import { gbpReviewFlow } from "../gbp";
import { reviewsBehind } from "../gbp-locations-rules";
import { adLoss, lossAlert, worstCampaign, LOSS_DAYS, LOSS_MIN_SPEND } from "../ad-loss-rules";
import { offers as buys } from "../client-services";
import { campaignStats } from "../db";
import { outsideEdits } from "../gbp-check";
import { totalsFor, derived, type Totals } from "../metrics";
import { money, pct, safeDiv } from "../format";
import { siteHealthAlerts } from "../seo-health";
import { sourceEntries } from "../source-state";
import { niceDate, sourceAlert } from "../source-state-rules";
import { offers } from "../client-services";
import { metaAwarenessDaily } from "../integrations/meta";
import { DAY_FIGURE_DAYS, oldDayFigure, adsQuiet, emptyChecked, stoppedNow, untestable, withoutAwareness, type AlertRow, type Checked } from "../alert-recheck-rules";
import { latestAlerts, saveCheck } from "../alert-store";

type NewAlert = { type: string; severity: "info" | "warning" | "critical"; message: string; evidence?: { items?: string[]; usual?: number } };

const QUIET = "No ads ran in the last 8 days, so this daily figure no longer applies.";
const perDay = (t: Totals, days: number) => {
  const out = { ...t };
  for (const k of Object.keys(out) as (keyof Totals)[]) out[k] = out[k] / days;
  return out;
};

/** Evaluate yesterday's performance against thresholds and the prior 7-day baseline. */
export const evaluateAlerts = async (c: Client): Promise<NewAlert[]> => (await checkAlerts(c)).found as NewAlert[];

/**
 * The daily check: what is wrong now, and which open problems are confirmed gone. `read` = the sources whose data was
 * read without an error today; a problem is never called gone on data that could not be read.
 */
export async function checkAlerts(c: Client, rows: Map<string, AlertRow> = new Map(), read: Set<string> = new Set()): Promise<Checked> {
  const th = c.thresholds ?? {}, res = emptyChecked();
  if (!reportingFor(c).sections.includes("alerts")) return res;
  const isOpen = (type: string) => rows.has(type) && !rows.get(type)!.resolved;
  const gone = (type: string, ok: boolean, why: string) => { if (ok) res.gone.set(type, why); };
  // What was normal when the alert opened: the running average soon includes the bad days.
  const usual = (type: string, now: number) => (isOpen(type) ? rows.get(type)!.evidence?.usual : undefined) ?? now;
  const ecommerce = isEcommerce(c);
  const resultLabel = ecommerce ? "purchases" : "leads";
  const y = { start: daysAgo(1), end: daysAgo(1) };
  const base = { start: daysAgo(8), end: daysAgo(2) };
  const out = res.found as NewAlert[];
  const m = (v: number) => money(v, c.currency);

  let totalSpend = 0;
  // An ad account can stay linked for a client who doesn't buy ads from the agency: nobody runs it, so nothing there is an alert.
  const metaOn = !!c.metaAdAccountId && offers(c, "meta_ads"), gadsOn = !!c.googleAdsCustomerId && offers(c, "google_ads");
  const stopped = async (type: "meta_stopped" | "gads_stopped", source: "meta" | "google_ads", label: string, average: number, spentYesterday: number) => {
    if (!isOpen(type) || !read.has(source) || spentYesterday > 0 || out.some((f) => f.type === type)) return;
    const [last] = await db.select({ day: sql<string | null>`max(${metricsDaily.date})::text` }).from(metricsDaily).where(and(eq(metricsDaily.clientId, c.id), eq(metricsDaily.source, source), gt(metricsDaily.spend, 0)));
    const now = stoppedNow(rows.get(type)!, { label, lastSpend: last?.day ?? null, average, minimum: MIN_STOP_SPEND_PER_DAY, today: daysAgo(0), date: niceDate });
    if ("gone" in now) res.gone.set(type, now.gone); else { res.still.add(type); res.items.set(type, { items: [], ours: [], ...now }); }
  };

  if (metaOn) {
    const dayBefore = { start: daysAgo(2), end: daysAgo(2) };
    const [yAll, bAll, y2All] = await Promise.all([totalsFor(c.id, "meta", y), totalsFor(c.id, "meta", base), totalsFor(c.id, "meta", dayBefore)]);
    // Views-only campaigns bring no clicks or leads by design; counted in, they look like tired ads and dear leads.
    const views = read.has("meta") && yAll.impressions + bAll.impressions > 0 ? await metaAwarenessDaily(c.metaAdAccountId!, base.start, y.end).catch(() => []) : [];
    const yt = withoutAwareness(yAll, views, y), bt = withoutAwareness(bAll, views, base), y2t = withoutAwareness(y2All, views, dayBefore);
    if (ecommerce) { yt.leads = yt.purchases; bt.leads = bt.purchases; y2t.leads = y2t.purchases; }
    const y2d = derived(y2t);
    const avg = perDay(bt, 7);
    totalSpend += yAll.spend;
    const spendAvg = bAll.spend / 7;
    const yd = derived(yt);
    const bd = derived(bt);

    if (spendAvg >= MIN_STOP_SPEND_PER_DAY && spendStoppedYesterday(spendAvg, yAll.spend, y2All.spend)) {
      out.push({ type: "meta_stopped", severity: "critical", message: `Meta Ads stopped spending yesterday (7-day avg ${m(spendAvg)}/day). Check billing, approvals or paused campaigns.` });
    }
    const metaRead = read.has("meta"), cost = ecommerce ? "Purchase cost" : "Cost per lead";
    gone("meta_stopped", metaRead && yAll.spend > 0, "Meta Ads is spending again.");
    await stopped("meta_stopped", "meta", "Meta Ads", spendAvg, yAll.spend);
    if (views.length && !(yt.impressions + bt.impressions > 0)) gone("meta_low_ctr", metaRead, "Only awareness campaigns are running, and those are not judged on clicks.");
    gone("meta_zero_leads", metaRead && yt.leads > 0, `Meta brought ${resultLabel} again.`);
    gone("meta_cpl_high", metaRead && (!th.cplMax || (yt.leads > 0 && yd.cpl <= th.cplMax)), th.cplMax ? `${cost} is back under your limit.` : "The cost limit was removed.");
    gone("meta_cpl_spike", metaRead && yt.leads > 0 && bd.cpl > 0 && yd.cpl <= usual("meta_cpl_spike", bd.cpl) * ALERT_RULES.costRatio, `${cost} is back to normal.`);
    gone("meta_low_ctr", metaRead && yt.impressions >= ALERT_RULES.minMetaImpressions && yd.ctr >= (th.ctrMin ?? ALERT_RULES.metaCtrMin) * 0.9, "Link CTR is back on target.");
    for (const t of adsQuiet(rows.keys(), "meta_", { read: metaRead, spend: yAll.spend + bAll.spend, impressions: yAll.impressions + bAll.impressions })) gone(t, true, QUIET);
    const zeroLeadLimit = th.zeroLeadSpend ?? ALERT_RULES.zeroResultSpend;
    if (yt.spend >= zeroLeadLimit && yt.leads === 0 && bt.leads > 0) {
      out.push({ type: "meta_zero_leads", severity: "critical", message: `Meta spent ${m(yt.spend)} yesterday with zero ${resultLabel} (usually ${(avg.leads).toFixed(1)}/day).` });
    }
    if (yt.leads > 0) {
      if (th.cplMax && yd.cpl > th.cplMax) {
        out.push({ type: "meta_cpl_high", severity: "critical", message: `Meta ${ecommerce ? "purchase CPA" : "CPL"} was ${m(yd.cpl)} yesterday — above your ${m(th.cplMax)} limit.` });
      } else if (bd.cpl > 0 && yd.cpl > bd.cpl * ALERT_RULES.costRatio && yt.spend >= zeroLeadLimit * ALERT_RULES.costSpikeSpendRatio && y2t.leads > 0 && y2d.cpl > bd.cpl * ALERT_RULES.costRatio) {
        out.push({ type: "meta_cpl_spike", severity: "warning", message: `Meta ${ecommerce ? "purchase CPA" : "CPL"} jumped to ${m(yd.cpl)} (7-day avg ${m(bd.cpl)}).`, evidence: { usual: bd.cpl } });
      }
    }
    const ctrMin = th.ctrMin ?? ALERT_RULES.metaCtrMin;
    if (yt.impressions >= ALERT_RULES.minMetaImpressions && yd.ctr < ctrMin * 0.9 && y2t.impressions >= ALERT_RULES.minMetaImpressions && y2d.ctr < ctrMin * 0.9) {
      out.push({ type: "meta_low_ctr", severity: "warning", message: `Meta link CTR was ${pct(yd.ctr)} yesterday (target ≥ ${pct(ctrMin)}). Creatives may be fatiguing.` });
    }
  }

  if (gadsOn) {
    const [yt, bt, y2t] = await Promise.all([totalsFor(c.id, "google_ads", y), totalsFor(c.id, "google_ads", base), totalsFor(c.id, "google_ads", { start: daysAgo(2), end: daysAgo(2) })]);
    if (ecommerce) { yt.leads = yt.purchases; bt.leads = bt.purchases; }
    const avg = perDay(bt, 7);
    totalSpend += yt.spend;
    if (avg.spend >= MIN_STOP_SPEND_PER_DAY && spendStoppedYesterday(avg.spend, yt.spend, y2t.spend)) {
      out.push({ type: "gads_stopped", severity: "critical", message: `Google Ads stopped spending yesterday (7-day avg ${m(avg.spend)}/day).` });
    }
    const cpc = safeDiv(yt.spend, yt.clicks);
    const avgCpc = safeDiv(bt.spend, bt.clicks);
    const adsRead = read.has("google_ads");
    gone("gads_stopped", adsRead && yt.spend > 0, "Google Ads is spending again.");
    await stopped("gads_stopped", "google_ads", "Google Ads", avg.spend, yt.spend);
    gone("gads_cpc_spike", adsRead && yt.clicks >= ALERT_RULES.minGoogleClicks && cpc <= usual("gads_cpc_spike", avgCpc) * ALERT_RULES.costRatio, "Cost per click is back to normal.");
    gone("gads_cost_spike", adsRead && yt.spend > 0 && yt.spend <= usual("gads_cost_spike", avg.spend) * ALERT_RULES.googleSpendRatio, "Daily spend is back to normal.");
    gone("gads_zero_conv", adsRead && yt.leads > 0, `Google Ads brought ${ecommerce ? "purchases" : "conversions"} again.`);
    for (const t of adsQuiet(rows.keys(), "gads_", { read: adsRead, spend: yt.spend + bt.spend, impressions: yt.impressions + bt.impressions })) gone(t, true, QUIET);
    if (yt.clicks >= ALERT_RULES.minGoogleClicks && avgCpc > 0 && cpc > avgCpc * ALERT_RULES.costRatio) {
      out.push({ type: "gads_cpc_spike", severity: "warning", message: `Google Ads CPC rose to ${m(cpc)} (7-day avg ${m(avgCpc)}). Check auction competition and bids.`, evidence: { usual: avgCpc } });
    }
    if (avg.spend > 0 && yt.spend > avg.spend * ALERT_RULES.googleSpendRatio) {
      out.push({ type: "gads_cost_spike", severity: "warning", message: `Google Ads spent ${m(yt.spend)} yesterday vs ${m(avg.spend)}/day average.`, evidence: { usual: avg.spend } });
    }
    if (yt.spend >= (th.zeroLeadSpend ?? ALERT_RULES.zeroResultSpend) && yt.leads === 0 && bt.leads > 0) {
      out.push({ type: "gads_zero_conv", severity: "critical", message: `Google Ads spent ${m(yt.spend)} yesterday with zero ${ecommerce ? "purchases" : "conversions"}.` });
    }
  }

  const spendRead = (metaOn || gadsOn) && (!metaOn || read.has("meta")) && (!gadsOn || read.has("google_ads"));
  gone("budget_overspend", !th.dailySpendMax || (spendRead && totalSpend <= th.dailySpendMax), th.dailySpendMax ? "Spend is back under the daily cap." : "The daily cap was removed.");
  if (!th.monthlyBudget) for (const t of ["budget_pacing_over", "budget_pacing_under"]) gone(t, true, "The monthly budget was removed.");
  if (th.dailySpendMax && totalSpend > th.dailySpendMax) {
    out.push({ type: "budget_overspend", severity: "warning", message: `Total ad spend yesterday was ${m(totalSpend)} — above the ${m(th.dailySpendMax)} daily cap.` });
  }

  if (th.monthlyBudget && (metaOn || gadsOn)) {
    const yesterday = daysAgo(1);
    const elapsed = Number(yesterday.slice(8, 10));
    const monthDays = new Date(Number(yesterday.slice(0, 4)), Number(yesterday.slice(5, 7)), 0).getDate();
    if (elapsed >= 5) {
      const sources = [metaOn && "meta", gadsOn && "google_ads"].filter(Boolean) as ("meta" | "google_ads")[];
      const mtd = (await totalsFor(c.id, sources, { start: `${yesterday.slice(0, 8)}01`, end: yesterday })).spend;
      const projected = (mtd / elapsed) * monthDays;
      gone("budget_pacing_over", spendRead && projected <= th.monthlyBudget * 1.1, "Spend is back within the monthly budget.");
      gone("budget_pacing_under", spendRead && elapsed >= 10 && projected >= th.monthlyBudget * 0.6, "Spend is back on track for the monthly budget.");
      if (projected > th.monthlyBudget * 1.1) {
        out.push({ type: "budget_pacing_over", severity: "warning", message: `Ad spend is on track for ${m(projected)} this month against a ${m(th.monthlyBudget)} budget (${m(mtd)} spent in ${elapsed} days).` });
      } else if (elapsed >= 10 && projected < th.monthlyBudget * 0.6) {
        out.push({ type: "budget_pacing_under", severity: "info", message: `Ad spend is on track for only ${m(projected)} of the ${m(th.monthlyBudget)} monthly budget (${m(mtd)} spent in ${elapsed} days). Check for stalled campaigns.` });
      }
    }
  }

  if (ecommerce) for (const [source, linked, tool, type] of [["meta", c.metaAdAccountId, "meta_ads", "meta_losing_money"], ["google_ads", c.googleAdsCustomerId, "google_ads", "gads_losing_money"]] as const) {
    if (!linked || !buys(c, tool)) continue;
    const [t, week] = await Promise.all([totalsFor(c.id, source, { start: daysAgo(LOSS_DAYS), end: daysAgo(1) }), totalsFor(c.id, source, { start: daysAgo(7), end: daysAgo(1) })]);
    const verdict = adLoss(t, (th.zeroLeadSpend ?? ALERT_RULES.zeroResultSpend) * LOSS_MIN_SPEND);
    // Nothing spent this week: the money is no longer being lost.
    if (verdict === "loss" && week.spend > 0) {
      const list = await db.select().from(campaignStats).where(sql`${campaignStats.clientId} = ${c.id} and ${campaignStats.platform} = ${source}`);
      out.push(lossAlert(source, t, worstCampaign(list.filter((x) => x.status === "ACTIVE" || x.status === "ENABLED")), m));
    } else gone(type, read.has(source) && (verdict === "ok" || week.spend === 0), verdict === "ok" ? "The ads sell for more than they cost again." : "These ads are no longer spending.");
  }

  if (c.website) {
    const site = await robotsAlert(c.website).catch(() => null);
    if (site?.alert) out.push(site.alert);
    if (site) { gone("site_down", site.up, "The website is answering again."); gone("robots_server_error", site.robotsOk, "robots.txt is answering again."); }
  }
  if (c.gscSiteUrl) {
    const seen = await organicDropAlert(c).catch(() => null), drop = seen?.drop;
    if (drop) out.push({ type: "seo_clicks_drop", severity: drop.severity, message: drop.message, evidence: { usual: seen!.usual } });
    else if (seen) gone("seo_clicks_drop", read.has("gsc") && seen.current > 0 && usual("seo_clicks_drop", seen.usual) > 0 && seen.current >= usual("seo_clicks_drop", seen.usual) * ORGANIC_DROP.retainedRatio, "Organic clicks are back to a usual week.");
  }
  // A connected source that has gone quiet: the other numbers can't be trusted past that day.
  const sources = await sourceEntries([c.id]).catch(() => null);
  if (sources) { const quiet = sourceAlert(sources.filter((s) => (s.source !== "meta" || metaOn) && (s.source !== "google_ads" || gadsOn))); if (quiet) out.push(quiet); else gone("source_no_data", true, "Every source this client's services need is sending data."); }
  out.push(...await siteHealthAlerts(c, { rows, read, res }).catch(() => []));
  const profile = await getLink(c.id, "gbp").catch(() => undefined), gbp = profile === undefined ? null : Boolean(profile?.config.location);
  if (gbp) {
    const edits = await outsideEdits(c.id).catch(() => null);
    if (edits?.length) out.push({ type: "gbp_profile_changed", severity: "warning", message: `The Google profile changed outside the Hub: ${edits.map((e) => `${e.label ? `${e.label}: ` : ""}${e.changes.map((x) => x.what.toLowerCase()).join(", ")}`).join("; ")}. Check that it is right in Local → Profile.` });
    else gone("gbp_profile_changed", !!edits, "Someone checked the change, or it was put back.");
    // Counted to the last full sync, as on Get more reviews: days nobody read are not days without a review.
    const flow = await gbpReviewFlow(c.id, reviewsBehind(profile!) ? profile!.lastSyncAt! : undefined).catch(() => null);
    if (flow?.status === "stalled") out.push({ type: "gbp_reviews_stalled", severity: "warning", message: `Google reviews: ${flow.message}` });
    if (flow?.status === "slowing") out.push({ type: "gbp_reviews_slowing", severity: "info", message: `Google reviews are slowing: ${flow.message}` });
    else gone("gbp_reviews_slowing", !!flow && flow.status !== "none" && read.has("google_business"), flow?.status === "stalled" ? "Reviews have now stopped; there is a newer alert for that." : "Google reviews are back to a usual pace.");
    if (flow?.status !== "stalled") gone("gbp_reviews_stalled", !!flow && flow.status !== "none" && read.has("google_business"), "New Google reviews are coming in again.");
  }
  // An alert whose source was disconnected would stay open for ever.
  const ads = metaOn || gadsOn, connected = { meta: metaOn, google_ads: gadsOn, ads, gsc: !!c.gscSiteUrl, website: !!c.website, ga4: !!c.ga4PropertyId, gbp: gbp ?? true };
  for (const t of rows.keys()) {
    const why = untestable(t, connected), notBought = /^meta_/.test(t) ? !!c.metaAdAccountId && !metaOn : /^gads_/.test(t) ? !!c.googleAdsCustomerId && !gadsOn : /^budget_/.test(t) && !!(c.metaAdAccountId || c.googleAdsCustomerId) && !ads;
    if (why) res.gone.set(t, notBought ? "These ads are not one of this client's services, so the Hub doesn't watch them. It was not confirmed as fixed." : why);
  }
  for (const [t, row] of rows) if (oldDayFigure(t, row, daysAgo(0)) && read.has(t.startsWith("meta_") ? "meta" : "google_ads") && !res.still.has(t)) res.gone.set(t, `It was about one day and has not been seen again for over ${DAY_FIGURE_DAYS} days.`);
  // A problem seen today is never also gone.
  for (const f of res.found) res.gone.delete(f.type);
  return res;
}

/** robots.txt answering 5xx/429 (or not at all) twice: Google stops crawling the whole site until it recovers. */
async function robotsAlert(website: string): Promise<{ alert: NewAlert | null; up: boolean; robotsOk: boolean }> {
  const url = `${new URL(website).origin}/robots.txt`;
  const status = () => safeFetch(url, { headers: { "user-agent": "MarketingHubAudit/1.0 (+technical SEO check)" }, signal: AbortSignal.timeout(10000) }).then((r) => { r.body?.cancel().catch(() => {}); return r.status; }).catch(() => 0);
  const first = await status();
  if (!robotsOutage(first)) return { alert: null, up: true, robotsOk: true };
  await new Promise((r) => setTimeout(r, 5000));
  const second = await status();
  if (!robotsOutage(second)) return { alert: null, up: true, robotsOk: true };
  // Whole site down is a different problem (and a different fix): only alert when the home page answers.
  const home = await safeFetch(`${new URL(website).origin}/`, { signal: AbortSignal.timeout(15000) }).then((r) => { r.body?.cancel().catch(() => {}); return r.status; }).catch(() => 0);
  const site = new URL(website).host.replace(/^www\./, "");
  if (!home || home >= 500) return { up: false, robotsOk: false, alert: { type: "site_down", severity: "critical", message: `${site} is not answering (${home ? `HTTP ${home}` : "no response"}), and neither is its robots.txt. Google stops crawling while this lasts. Check the hosting.` } };
  return { up: true, robotsOk: false, alert: { type: "robots_server_error", severity: "critical", message: `${site}/robots.txt returns ${second ? `HTTP ${second}` : "no response"} (checked twice). While it does, Google stops crawling the whole site. Ask the developer or host to make it return 200 (or 404 if there is none).` } };
}

/**
 * This week's organic clicks vs a usual week (average of the 4 weeks before, same weekdays). Only when that is a real
 * drop does it look further: the same weeks last year (52 weeks back, from Search Console) and Google updates in the window.
 */
async function organicDropAlert(c: Client) {
  const week = lagRange(lastNDays(7).current);
  const ranges = Array.from({ length: ORGANIC_DROP.baselineWeeks + 1 }, (_, i) => ({ start: shiftDays(week.start, -7 * i), end: shiftDays(week.end, -7 * i) }));
  const [current, ...baseline] = await Promise.all(ranges.map((r) => totalsFor(c.id, "gsc", r)));
  const first = organicDrop({ week, current, baseline, updates: [] }), usual = baseline.reduce((n, w) => n + w.clicks, 0) / baseline.length;
  if (!first) return { drop: null, current: current.clicks, usual };
  let yearAgo: { current: WeekTotals; baseline: WeekTotals[] } | null = null;
  try {
    const end = shiftDays(week.end, -364), start = shiftDays(end, -(7 * (ORGANIC_DROP.baselineWeeks + 1) - 1));
    const rows = (await gscQuery(c.gscSiteUrl!, { startDate: start, endDate: end, dimensions: ["date"], rowLimit: 100 })).map((r) => ({ date: r.keys[0], clicks: r.clicks, impressions: r.impressions }));
    const [cur, ...base] = weeksEnding(rows, end, ORGANIC_DROP.baselineWeeks + 1);
    yearAgo = { current: cur, baseline: base };
  } catch { yearAgo = null; }
  return { drop: organicDrop({ week, current, baseline, yearAgo, updates: await searchUpdates(), today: daysAgo(0) }), current: current.clicks, usual };
}

/** Tests a client's alerts: opens new ones, closes those confirmed gone, reopens those that came back. `read` = sources synced without an error. Returns the ones to email. */
export async function runAlerts(c: Client, read: Set<string> = new Set()) {
  // Older open alerts already repeated by a newer one of the same kind (from before alerts replaced each other).
  await db.execute(sql`update alerts a set resolved = true, closed_how = 'replaced', closed_at = now() where a.client_id = ${c.id} and a.resolved = false and exists (select 1 from alerts b where b.client_id = a.client_id and b.type = a.type and b.resolved = false and b.day > a.day)`);
  // Website logins (lib/site-health.ts) and rankings (lib/rank-tracker.ts, right after the positions are read) are tested on their own.
  const rows = await latestAlerts(c.id); for (const t of rows.keys()) if (t.startsWith("site_login:") || t.startsWith("site_key_age:")) rows.delete(t);
  if (c.gscSiteUrl) rows.delete("rank_drop");
  return (await saveCheck(c.id, daysAgo(1), rows, await checkAlerts(c, rows, read))).map((x) => x.alert);
}
