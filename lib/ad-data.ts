import "server-only";
import type { Client } from "./db";
import { buildReportData, type ReportData, type CampaignLine } from "./jobs/reports";
import { leadStats } from "./client-reporting";
import { money, num, pct } from "./format";

const cpl = (c: CampaignLine) => (c.leads > 0 ? c.spend / c.leads : null);

/** Plain-text facts about a client's real ad performance, for grounding ad copy. `has` is false when nothing usable exists. */
export async function adDataFacts(c: Client, platform: "meta" | "google"): Promise<{ text: string; has: boolean }> {
  let d: ReportData = await buildReportData(c, "monthly");
  const block = (x: ReportData) => (platform === "google" ? x.googleAds : x.meta);
  if (!block(d)?.cur.spend) d = await buildReportData(c, "weekly");
  const b = block(d);
  const lines: string[] = [];
  const m = (v: number) => money(v, c.currency);
  if (b?.cur.spend) {
    const t = leadStats(b.cur), rate = (v: number | null, show: (v: number) => string) => (v === null ? "n/a" : show(v));
    lines.push(`${platform === "google" ? "Google" : "Meta"} Ads, ${d.period.start} to ${d.period.end}: spend ${m(b.cur.spend)}, ${num(b.cur.leads, 1)} leads/conversions, cost per lead ${rate(t.cpl, m)}, click-through rate ${rate(t.ctr, pct)}, cost per click ${rate(t.cpc, m)}.`);
    const ranked = [...b.campaigns].filter((x) => x.spend > 0);
    const best = ranked.filter((x) => cpl(x) !== null).sort((a, z) => cpl(a)! - cpl(z)!)[0];
    const worst = ranked.sort((a, z) => (cpl(z) ?? Infinity) - (cpl(a) ?? Infinity))[0];
    for (const x of b.campaigns.slice(0, 5)) lines.push(`Campaign "${x.name}": spend ${m(x.spend)}, ${x.clicks} clicks, ${num(x.leads, 1)} leads${cpl(x) !== null ? `, cost per lead ${m(cpl(x)!)}` : ""}.`);
    if (best) lines.push(`Best campaign by cost per lead: "${best.name}".`);
    if (worst && worst !== best) lines.push(`Weakest campaign: "${worst.name}"${cpl(worst) === null ? " (spend, no leads)" : ""}.`);
  }
  if (d.seo?.topKeywords.length) lines.push(`Top Google search terms people already use to find the site: ${d.seo.topKeywords.slice(0, 8).map((k) => `"${k.query}" (${k.clicks} clicks)`).join(", ")}.`);
  return { text: lines.join("\n"), has: !!b?.cur.spend || !!d.seo?.topKeywords.length };
}

export const DATA_RULES = `Ground the copy in the performance data: lean into angles, products and search terms that are working, and address weaknesses it shows (for example a high cost per lead or low click rate). Use ONLY facts and numbers given. Never put performance numbers or claims about results in the ad text itself, and never invent offers, prices or guarantees.`;
