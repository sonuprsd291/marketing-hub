/** Paid ads weekly checks. Pure: no server imports, so it can be unit-tested. */
import { enoughData } from "./seo-number-rules";

export type Finding = { type: "pacing" | "cpl" | "no_leads" | "ctr" | "fatigue" | "negatives" | "keywords" | "organic_overlap" | "seo_topic"; severity: "high" | "medium" | "low"; title: string; brief: string; data?: Record<string, unknown> };
type Totals = { spend: number; leads: number; clicks: number; impressions: number };
const money = (n: number, cur: string) => `${cur === "INR" ? "₹" : `${cur} `}${Math.round(n).toLocaleString("en-IN")}`;
const pct = (n: number) => `${Math.round(n * 100)}%`;

/** Monthly budget pacing from spend so far this month. */
export function pacing(spentMtd: number, budget: number, dayOfMonth: number, daysInMonth: number, cur = "INR"): Finding | null {
  if (!budget || budget <= 0 || dayOfMonth < 3) return null;
  const projected = (spentMtd / dayOfMonth) * daysInMonth, ratio = projected / budget;
  if (ratio >= 0.9 && ratio <= 1.1) return null;
  const over = ratio > 1.1;
  return { type: "pacing", severity: ratio > 1.25 || ratio < 0.6 ? "high" : "medium", title: over ? `On track to overspend the monthly budget by ${pct(ratio - 1)}` : `On track to underspend the monthly budget (${pct(ratio)} of plan)`,
    brief: `Spent ${money(spentMtd, cur)} in ${dayOfMonth} days; at this rate the month ends at ${money(projected, cur)} against a budget of ${money(budget, cur)}. ${over ? `Lower daily budgets by about ${pct(1 - budget / projected)} to land on plan.` : `Raise daily budgets on the best campaigns by about ${pct(budget / Math.max(projected, 1) - 1)}, or move the leftover to next month.`}`, data: { spentMtd, projected, budget } };
}

/** This week vs last week for one platform: cost per lead jumps, spend with no leads, falling click-through. */
export function weekChecks(platform: string, cur: Totals, prev: Totals, currency = "INR"): Finding[] {
  const out: Finding[] = [];
  const cpl = (t: Totals) => (t.leads ? t.spend / t.leads : null);
  const c = cpl(cur), p = cpl(prev);
  if (c !== null && p !== null && prev.leads >= 3 && c > p * 1.25) out.push({ type: "cpl", severity: c > p * 1.6 ? "high" : "medium", title: `${platform}: cost per lead up ${pct(c / p - 1)} this week`, brief: `${money(c, currency)} per lead vs ${money(p, currency)} last week (${cur.leads} leads from ${money(cur.spend, currency)}). Check which campaign moved, then pause the weakest ad set or tighten its audience.` });
  if (cur.spend >= 1000 && cur.leads === 0 && prev.leads > 0) out.push({ type: "no_leads", severity: "high", title: `${platform}: ${money(cur.spend, currency)} spent this week with no leads`, brief: `Last week brought ${prev.leads} leads. Check the lead form / landing page and conversion tracking first, then the ads.` });
  const ctr = (t: Totals) => (t.impressions ? t.clicks / t.impressions : null);
  const cc = ctr(cur), pc = ctr(prev);
  if (cc !== null && pc !== null && cur.impressions >= 2000 && cc < pc * 0.75) out.push({ type: "ctr", severity: "medium", title: `${platform}: click-through down ${pct(1 - cc / pc)}`, brief: `CTR ${(cc * 100).toFixed(2)}% vs ${(pc * 100).toFixed(2)}% last week. Usually tired creative or a broader audience; refresh the ad copy and images.` });
  return out;
}

export type AdRow = { id: string; name: string; adsetId?: string; campaign: string; impressions: number; clicks: number; frequency: number; spend: number };
/** Meta ads people have seen too often: frequency 3+ and click-through down 25%+ vs the week before. */
export function tiredAds(cur: AdRow[], prev: AdRow[]): Finding[] {
  const before = new Map(prev.map((a) => [a.id, a]));
  return cur.filter((a) => {
    const b = before.get(a.id);
    if (!b || a.impressions < 1000 || b.impressions < 1000 || a.frequency < 3) return false;
    return a.clicks / a.impressions < (b.clicks / b.impressions) * 0.75;
  }).sort((a, b) => b.spend - a.spend).slice(0, 5).map((a) => {
    const b = before.get(a.id)!;
    return { type: "fatigue" as const, severity: "medium" as const, title: `Tired ad: “${a.name}”`, brief: `Shown ${a.frequency.toFixed(1)} times per person this week; CTR ${(a.clicks / a.impressions * 100).toFixed(2)}% vs ${(b.clicks / b.impressions * 100).toFixed(2)}% last week (campaign “${a.campaign}”). Write fresh copy in Ad copy and swap the creative.`, data: { adId: a.id, adsetId: a.adsetId ?? "", adName: a.name, campaign: a.campaign } };
  });
}

export type TermRow = { term: string; status: string; clicks: number; cost: number; conversions: number; campaign: string; campaignRn?: string; adGroupRn?: string };
/** Google search terms: spend with no conversions → negatives; converting terms not yet keywords → add as keywords. */
export function searchTermFindings(rows: TermRow[], currency = "INR"): Finding[] {
  const out: Finding[] = [];
  const live = rows.filter((r) => r.status !== "EXCLUDED");
  const conv = live.reduce((a, r) => a + r.conversions, 0), cost = live.reduce((a, r) => a + r.cost, 0);
  const cpa = conv ? cost / conv : null;
  const waste = rows.filter((r) => r.conversions === 0 && r.status !== "EXCLUDED" && r.clicks >= 5 && r.cost >= Math.max(300, cpa ? cpa * 1.5 : 0)).sort((a, b) => b.cost - a.cost).slice(0, 15);
  if (waste.length) out.push({ type: "negatives", severity: waste.reduce((a, r) => a + r.cost, 0) > cost * 0.1 ? "high" : "medium", title: `${waste.length} search term${waste.length === 1 ? "" : "s"} to add as negatives (${money(waste.reduce((a, r) => a + r.cost, 0), currency)} spent, no conversions)`, brief: waste.map((r) => `- “${r.term}”: ${money(r.cost, currency)}, ${r.clicks} clicks, 0 conversions (${r.campaign})`).join("\n"), data: { terms: waste.map((r) => r.term) } });
  const win = rows.filter((r) => r.conversions >= 2 && r.status === "NONE").sort((a, b) => b.conversions - a.conversions).slice(0, 10);
  if (win.length) out.push({ type: "keywords", severity: "medium", title: `${win.length} converting search term${win.length === 1 ? "" : "s"} to add as keywords`, brief: win.map((r) => `- “${r.term}”: ${r.conversions} conversions from ${money(r.cost, currency)} (${r.campaign})`).join("\n"), data: { terms: win.map((r) => r.term) } });
  return out;
}

export type OrganicRow = { query: string; position: number; clicks: number; impressions: number };
/**
 * SEO ↔ paid. Paid terms where the site already ranks top 3 organically → test lower bids there.
 * Converting paid terms where the site doesn't rank organically → SEO article topics.
 */
export function bridge(terms: TermRow[], organic: OrganicRow[], currency = "INR"): Finding[] {
  const org = new Map(organic.map((o) => [o.query.toLowerCase().trim(), o]));
  const overlap = terms.filter((t) => { const o = org.get(t.term.toLowerCase()); return o && enoughData(o.impressions) && o.position <= 3 && o.clicks >= 5 && t.cost >= 200; }).sort((a, b) => b.cost - a.cost).slice(0, 8);
  const topics = terms.filter((t) => { const o = org.get(t.term.toLowerCase()); return t.conversions >= 1 && (!o || o.position > 20); }).sort((a, b) => b.conversions - a.conversions).slice(0, 5);
  const out: Finding[] = [];
  if (overlap.length) out.push({ type: "organic_overlap", severity: "low", title: `Already top 3 on Google for ${overlap.length} paid term${overlap.length === 1 ? "" : "s"}: test lower bids`, brief: overlap.map((t) => `- “${t.term}”: organic position ${org.get(t.term.toLowerCase())!.position.toFixed(1)}, paid ${money(t.cost, currency)} this period`).join("\n") });
  for (const t of topics) out.push({ type: "seo_topic", severity: "low", title: `Write about “${t.term}”`, brief: `This search converts in Google Ads (${t.conversions} conversions) but the site has no organic ranking for it. An article or page targeting it could bring the same buyers for free.`, data: { keyword: t.term } });
  return out;
}
