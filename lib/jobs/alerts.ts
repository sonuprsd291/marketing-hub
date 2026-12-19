import { ALERT_RULES, spendStoppedYesterday, MIN_STOP_SPEND_PER_DAY } from "../opportunity-rules";
import { isEcommerce, reportingFor } from "../client-reporting";
import { and, eq, lt, sql } from "drizzle-orm";
import { db, alerts, type Client } from "../db";
import { daysAgo, lagRange, lastNDays } from "../dates";
import { gscQuery } from "../integrations/google";
import { organicDrop, shiftDays, weeksEnding, ORGANIC_DROP, type WeekTotals } from "../organic-drop-rules";
import { searchUpdates } from "../search-updates";
import { safeFetch } from "../safe-fetch";
import { robotsOutage } from "../tech-rules";
import { getLink } from "../client-integrations";
import { gbpReviewFlow } from "../gbp";
import { totalsFor, derived, type Totals } from "../metrics";
import { money, pct, safeDiv } from "../format";
import { siteHealthAlerts } from "../seo-health";

type NewAlert = { type: string; severity: "info" | "warning" | "critical"; message: string };

const perDay = (t: Totals, days: number) => {
  const out = { ...t };
  for (const k of Object.keys(out) as (keyof Totals)[]) out[k] = out[k] / days;
  return out;
};

/** Evaluate yesterday's performance against thresholds and the prior 7-day baseline. */
export async function evaluateAlerts(c: Client): Promise<NewAlert[]> {
  const th = c.thresholds ?? {};
  if (!reportingFor(c).sections.includes("alerts")) return [];
  const ecommerce = isEcommerce(c);
  const resultLabel = ecommerce ? "purchases" : "leads";
  const y = { start: daysAgo(1), end: daysAgo(1) };
  const base = { start: daysAgo(8), end: daysAgo(2) };
  const out: NewAlert[] = [];
  const m = (v: number) => money(v, c.currency);

  let totalSpend = 0;

  if (c.metaAdAccountId) {
    const dayBefore = { start: daysAgo(2), end: daysAgo(2) };
    const [yt, bt, y2t] = await Promise.all([totalsFor(c.id, "meta", y), totalsFor(c.id, "meta", base), totalsFor(c.id, "meta", dayBefore)]);
    if (ecommerce) { yt.leads = yt.purchases; bt.leads = bt.purchases; y2t.leads = y2t.purchases; }
    const y2d = derived(y2t);
    const avg = perDay(bt, 7);
    totalSpend += yt.spend;
    const yd = derived(yt);
    const bd = derived(bt);

    if (avg.spend >= MIN_STOP_SPEND_PER_DAY && spendStoppedYesterday(avg.spend, yt.spend, y2t.spend)) {
      out.push({ type: "meta_stopped", severity: "critical", message: `Meta Ads stopped spending yesterday (7-day avg ${m(avg.spend)}/day). Check billing, approvals or paused campaigns.` });
    }
    const zeroLeadLimit = th.zeroLeadSpend ?? ALERT_RULES.zeroResultSpend;
    if (yt.spend >= zeroLeadLimit && yt.leads === 0 && bt.leads > 0) {
      out.push({ type: "meta_zero_leads", severity: "critical", message: `Meta spent ${m(yt.spend)} yesterday with zero ${resultLabel} (usually ${(avg.leads).toFixed(1)}/day).` });
    }
    if (yt.leads > 0) {
      if (th.cplMax && yd.cpl > th.cplMax) {
        out.push({ type: "meta_cpl_high", severity: "critical", message: `Meta ${ecommerce ? "purchase CPA" : "CPL"} was ${m(yd.cpl)} yesterday — above your ${m(th.cplMax)} limit.` });
      } else if (bd.cpl > 0 && yd.cpl > bd.cpl * ALERT_RULES.costRatio && yt.spend >= zeroLeadLimit * ALERT_RULES.costSpikeSpendRatio && y2t.leads > 0 && y2d.cpl > bd.cpl * ALERT_RULES.costRatio) {
        out.push({ type: "meta_cpl_spike", severity: "warning", message: `Meta ${ecommerce ? "purchase CPA" : "CPL"} jumped to ${m(yd.cpl)} (7-day avg ${m(bd.cpl)}).` });
      }
    }
    const ctrMin = th.ctrMin ?? ALERT_RULES.metaCtrMin;
    if (yt.impressions >= ALERT_RULES.minMetaImpressions && yd.ctr < ctrMin * 0.9 && y2t.impressions >= ALERT_RULES.minMetaImpressions && y2d.ctr < ctrMin * 0.9) {
      out.push({ type: "meta_low_ctr", severity: "warning", message: `Meta link CTR was ${pct(yd.ctr)} yesterday (target ≥ ${pct(ctrMin)}). Creatives may be fatiguing.` });
    }
  }

  if (c.googleAdsCustomerId) {
    const [yt, bt, y2t] = await Promise.all([totalsFor(c.id, "google_ads", y), totalsFor(c.id, "google_ads", base), totalsFor(c.id, "google_ads", { start: daysAgo(2), end: daysAgo(2) })]);
    if (ecommerce) { yt.leads = yt.purchases; bt.leads = bt.purchases; }
    const avg = perDay(bt, 7);
    totalSpend += yt.spend;
    if (avg.spend >= MIN_STOP_SPEND_PER_DAY && spendStoppedYesterday(avg.spend, yt.spend, y2t.spend)) {
      out.push({ type: "gads_stopped", severity: "critical", message: `Google Ads stopped spending yesterday (7-day avg ${m(avg.spend)}/day).` });
    }
    const cpc = safeDiv(yt.spend, yt.clicks);
    const avgCpc = safeDiv(bt.spend, bt.clicks);
    if (yt.clicks >= ALERT_RULES.minGoogleClicks && avgCpc > 0 && cpc > avgCpc * ALERT_RULES.costRatio) {
      out.push({ type: "gads_cpc_spike", severity: "warning", message: `Google Ads CPC rose to ${m(cpc)} (7-day avg ${m(avgCpc)}). Check auction competition and bids.` });
    }
    if (avg.spend > 0 && yt.spend > avg.spend * ALERT_RULES.googleSpendRatio) {
      out.push({ type: "gads_cost_spike", severity: "warning", message: `Google Ads spent ${m(yt.spend)} yesterday vs ${m(avg.spend)}/day average.` });
    }
    if (yt.spend >= (th.zeroLeadSpend ?? ALERT_RULES.zeroResultSpend) && yt.leads === 0 && bt.leads > 0) {
      out.push({ type: "gads_zero_conv", severity: "critical", message: `Google Ads spent ${m(yt.spend)} yesterday with zero ${ecommerce ? "purchases" : "conversions"}.` });
    }
  }

  if (th.dailySpendMax && totalSpend > th.dailySpendMax) {
    out.push({ type: "budget_overspend", severity: "warning", message: `Total ad spend yesterday was ${m(totalSpend)} — above the ${m(th.dailySpendMax)} daily cap.` });
  }

  if (th.monthlyBudget && (c.metaAdAccountId || c.googleAdsCustomerId)) {
    const yesterday = daysAgo(1);
    const elapsed = Number(yesterday.slice(8, 10));
    const monthDays = new Date(Number(yesterday.slice(0, 4)), Number(yesterday.slice(5, 7)), 0).getDate();
    if (elapsed >= 5) {
      const sources = [c.metaAdAccountId && "meta", c.googleAdsCustomerId && "google_ads"].filter(Boolean) as ("meta" | "google_ads")[];
      const mtd = (await totalsFor(c.id, sources, { start: `${yesterday.slice(0, 8)}01`, end: yesterday })).spend;
      const projected = (mtd / elapsed) * monthDays;
      if (projected > th.monthlyBudget * 1.1) {
        out.push({ type: "budget_pacing_over", severity: "warning", message: `Ad spend is on track for ${m(projected)} this month against a ${m(th.monthlyBudget)} budget (${m(mtd)} spent in ${elapsed} days).` });
      } else if (elapsed >= 10 && projected < th.monthlyBudget * 0.6) {
        out.push({ type: "budget_pacing_under", severity: "info", message: `Ad spend is on track for only ${m(projected)} of the ${m(th.monthlyBudget)} monthly budget (${m(mtd)} spent in ${elapsed} days). Check for stalled campaigns.` });
      }
    }
  }

  if (c.website) {
    const robots = await robotsAlert(c.website).catch(() => null);
    if (robots) out.push(robots);
  }
  if (c.gscSiteUrl) {
    const drop = await organicDropAlert(c).catch(() => null);
    if (drop) out.push({ type: "seo_clicks_drop", severity: drop.severity, message: drop.message });
  }
  out.push(...await siteHealthAlerts(c).catch(() => []));
  if ((await getLink(c.id, "gbp").catch(() => null))?.config.location) {
    const flow = await gbpReviewFlow(c.id).catch(() => null);
    if (flow?.status === "stalled") out.push({ type: "gbp_reviews_stalled", severity: "warning", message: `Google reviews: ${flow.message}` });
  }
  return out;
}

/** robots.txt answering 5xx/429 (or not at all) twice: Google stops crawling the whole site until it recovers. */
async function robotsAlert(website: string): Promise<NewAlert | null> {
  const url = `${new URL(website).origin}/robots.txt`;
  const status = () => safeFetch(url, { headers: { "user-agent": "MarketingHubAudit/1.0 (+technical SEO check)" }, signal: AbortSignal.timeout(10000) }).then((r) => { r.body?.cancel().catch(() => {}); return r.status; }).catch(() => 0);
  const first = await status();
  if (!robotsOutage(first)) return null;
  await new Promise((r) => setTimeout(r, 5000));
  const second = await status();
  if (!robotsOutage(second)) return null;
  // Whole site down is a different problem (and a different fix): only alert when the home page answers.
  const home = await safeFetch(`${new URL(website).origin}/`, { signal: AbortSignal.timeout(15000) }).then((r) => { r.body?.cancel().catch(() => {}); return r.status; }).catch(() => 0);
  const site = new URL(website).host.replace(/^www\./, "");
  if (!home || home >= 500) return { type: "site_down", severity: "critical", message: `${site} is not answering (${home ? `HTTP ${home}` : "no response"}), and neither is its robots.txt. Google stops crawling while this lasts. Check the hosting.` };
  return { type: "robots_server_error", severity: "critical", message: `${site}/robots.txt returns ${second ? `HTTP ${second}` : "no response"} (checked twice). While it does, Google stops crawling the whole site. Ask the developer or host to make it return 200 (or 404 if there is none).` };
}

/**
 * This week's organic clicks vs a usual week (average of the 4 weeks before, same weekdays). Only when that is a real
 * drop does it look further: the same weeks last year (52 weeks back, from Search Console) and Google updates in the window.
 */
async function organicDropAlert(c: Client) {
  const week = lagRange(lastNDays(7).current);
  const ranges = Array.from({ length: ORGANIC_DROP.baselineWeeks + 1 }, (_, i) => ({ start: shiftDays(week.start, -7 * i), end: shiftDays(week.end, -7 * i) }));
  const [current, ...baseline] = await Promise.all(ranges.map((r) => totalsFor(c.id, "gsc", r)));
  const first = organicDrop({ week, current, baseline, updates: [] });
  if (!first) return null;
  let yearAgo: { current: WeekTotals; baseline: WeekTotals[] } | null = null;
  try {
    const end = shiftDays(week.end, -364), start = shiftDays(end, -(7 * (ORGANIC_DROP.baselineWeeks + 1) - 1));
    const rows = (await gscQuery(c.gscSiteUrl!, { startDate: start, endDate: end, dimensions: ["date"], rowLimit: 100 })).map((r) => ({ date: r.keys[0], clicks: r.clicks, impressions: r.impressions }));
    const [cur, ...base] = weeksEnding(rows, end, ORGANIC_DROP.baselineWeeks + 1);
    yearAgo = { current: cur, baseline: base };
  } catch { yearAgo = null; }
  return organicDrop({ week, current, baseline, yearAgo, updates: await searchUpdates() });
}

/** Store new alerts (deduplicated per client/type/day). Returns only newly created ones. */
export async function runAlerts(c: Client) {
  // Older open alerts already repeated by a newer one of the same kind (from before alerts replaced each other).
  await db.execute(sql`update alerts a set resolved = true where a.client_id = ${c.id} and a.resolved = false and exists (select 1 from alerts b where b.client_id = a.client_id and b.type = a.type and b.resolved = false and b.day > a.day)`);
  const found = await evaluateAlerts(c);
  if (!found.length) return [];
  const day = daysAgo(1);
  const created = await db
    .insert(alerts)
    .values(found.map((a) => ({ ...a, clientId: c.id, day })))
    .onConflictDoNothing()
    .returning();
  // A new alert replaces older open ones of the same kind for this client, so the list shows each problem once.
  for (const a of created) await db.update(alerts).set({ resolved: true }).where(and(eq(alerts.clientId, c.id), eq(alerts.type, a.type), eq(alerts.resolved, false), lt(alerts.day, a.day)));
  return created;
}
