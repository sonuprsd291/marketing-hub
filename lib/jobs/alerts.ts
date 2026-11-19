import { ALERT_RULES } from "../opportunity-rules";
import { isEcommerce, reportingFor } from "../client-reporting";
import { db, alerts, type Client } from "../db";
import { daysAgo, lagRange, lastNDays } from "../dates";
import { totalsFor, derived, type Totals } from "../metrics";
import { money, pct, safeDiv } from "../format";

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
    const [yt, bt] = await Promise.all([totalsFor(c.id, "meta", y), totalsFor(c.id, "meta", base)]);
    if (ecommerce) { yt.leads = yt.purchases; bt.leads = bt.purchases; }
    const avg = perDay(bt, 7);
    totalSpend += yt.spend;
    const yd = derived(yt);
    const bd = derived(bt);

    if (avg.spend > 0 && yt.spend === 0) {
      out.push({ type: "meta_stopped", severity: "critical", message: `Meta Ads stopped spending yesterday (7-day avg ${m(avg.spend)}/day). Check billing, approvals or paused campaigns.` });
    }
    const zeroLeadLimit = th.zeroLeadSpend ?? ALERT_RULES.zeroResultSpend;
    if (yt.spend >= zeroLeadLimit && yt.leads === 0 && bt.leads > 0) {
      out.push({ type: "meta_zero_leads", severity: "critical", message: `Meta spent ${m(yt.spend)} yesterday with zero ${resultLabel} (usually ${(avg.leads).toFixed(1)}/day).` });
    }
    if (yt.leads > 0) {
      if (th.cplMax && yd.cpl > th.cplMax) {
        out.push({ type: "meta_cpl_high", severity: "critical", message: `Meta ${ecommerce ? "purchase CPA" : "CPL"} was ${m(yd.cpl)} yesterday — above your ${m(th.cplMax)} limit.` });
      } else if (bd.cpl > 0 && yd.cpl > bd.cpl * ALERT_RULES.costRatio && yt.spend >= zeroLeadLimit * ALERT_RULES.costSpikeSpendRatio) {
        out.push({ type: "meta_cpl_spike", severity: "warning", message: `Meta ${ecommerce ? "purchase CPA" : "CPL"} jumped to ${m(yd.cpl)} (7-day avg ${m(bd.cpl)}).` });
      }
    }
    const ctrMin = th.ctrMin ?? ALERT_RULES.metaCtrMin;
    if (yt.impressions >= ALERT_RULES.minMetaImpressions && yd.ctr < ctrMin * 0.9) {
      out.push({ type: "meta_low_ctr", severity: "warning", message: `Meta link CTR was ${pct(yd.ctr)} yesterday (target ≥ ${pct(ctrMin)}). Creatives may be fatiguing.` });
    }
  }

  if (c.googleAdsCustomerId) {
    const [yt, bt] = await Promise.all([totalsFor(c.id, "google_ads", y), totalsFor(c.id, "google_ads", base)]);
    if (ecommerce) { yt.leads = yt.purchases; bt.leads = bt.purchases; }
    const avg = perDay(bt, 7);
    totalSpend += yt.spend;
    if (avg.spend > 0 && yt.spend === 0) {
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

  if (c.gscSiteUrl) {
    const { current, previous } = lastNDays(7);
    const [ct, pt] = await Promise.all([totalsFor(c.id, "gsc", lagRange(current)), totalsFor(c.id, "gsc", lagRange(previous))]);
    if (pt.clicks >= ALERT_RULES.minPreviousOrganicClicks && ct.clicks < pt.clicks * ALERT_RULES.organicRetainedRatio) {
      out.push({ type: "seo_clicks_drop", severity: "warning", message: `Organic clicks fell ${(100 - (ct.clicks / pt.clicks) * 100).toFixed(0)}% week-on-week (${ct.clicks} vs ${pt.clicks}).` });
    }
  }
  return out;
}

/** Store new alerts (deduplicated per client/type/day). Returns only newly created ones. */
export async function runAlerts(c: Client) {
  const found = await evaluateAlerts(c);
  if (!found.length) return [];
  const day = daysAgo(1);
  return db
    .insert(alerts)
    .values(found.map((a) => ({ ...a, clientId: c.id, day })))
    .onConflictDoNothing()
    .returning();
}
