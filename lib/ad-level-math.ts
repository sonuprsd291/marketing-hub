/** Meta results by ad set, ad and creative. Pure: no server imports, so it can be unit-tested. */
import { MIN_QUALIFIED } from "./lead-quality-math";

export type AdMetrics = {
  spend: number; impressions: number;
  /** People reached. Cannot be added up across ads, so null for creatives. */
  reach: number | null;
  /** Link clicks. */
  clicks: number; outbound: number; lpv: number;
  /** videoPlays = 3 seconds or more. videoImpressions = impressions of video ads only. */
  videoPlays: number; videoImpressions: number; thruplays: number; p50: number; p100: number; watchSeconds: number;
  leads: number; formLeads: number; siteLeads: number;
  carts: number; cartValue: number; checkouts: number; checkoutValue: number; purchases: number; revenue: number;
  /** From the CRM, not Meta: leads this row brought, by the day they came in. All 0 without a CRM. */
  crmLeads: number; qualified: number; won: number; wonValue: number;
};
const SUMS = ["spend", "impressions", "clicks", "outbound", "lpv", "videoPlays", "videoImpressions", "thruplays", "p50", "p100", "watchSeconds", "leads", "formLeads", "siteLeads", "carts", "cartValue", "checkouts", "checkoutValue", "purchases", "revenue", "crmLeads", "qualified", "won", "wonValue"] as const;
export type LevelRow = AdMetrics & { id: string; name: string; status: string | null; campaignId: string; campaign: string; adsetId: string; adset: string };
/** Meta's own comparison with ads competing for the same audience. */
export type Ranking = "above" | "average" | "below" | null;
export type AdLevelRow = LevelRow & { creativeKey: string; thumbnail: string | null; format: "Image" | "Video" | "Carousel" | null; quality: Ranking; engagement: Ranking; conversion: Ranking };
export type Verdict = "best" | "costly" | "no_results" | "early" | "average";
export const VERDICT_LABEL: Record<Verdict, string> = { best: "Best value", costly: "Costly", no_results: "No results", early: "Too early", average: "Average" };

export const AD_RULES = { minResults: 5, best: 0.8, costly: 1.5, noResults: 2 } as const;

export const resultsOf = (r: Pick<AdMetrics, "leads" | "purchases">, ecommerce: boolean) => (ecommerce ? r.purchases : r.leads);
export const costPer = (r: AdMetrics, ecommerce: boolean) => { const n = resultsOf(r, ecommerce); return n ? r.spend / n : null; };
export const rankingOf = (v?: string): Ranking => (!v || v === "UNKNOWN" ? null : v.startsWith("ABOVE") ? "above" : v.startsWith("BELOW") ? "below" : v === "AVERAGE" ? "average" : null);

/** A few stray plays on an image ad don't make it a video. */
export const isVideo = (r: Pick<AdMetrics, "videoPlays" | "impressions">) => r.videoPlays > 0 && r.videoPlays >= r.impressions * 0.02;
/** Fills videoImpressions from the ads below each row, so image ads don't drag down the hook rate of a mixed campaign. */
export function withVideoImpressions<T extends AdMetrics>(rows: T[], ads: LevelRow[], owns: (row: T, ad: LevelRow) => boolean): T[] {
  return rows.map((r) => ({ ...r, videoImpressions: Math.min(r.impressions, ads.reduce((n, a) => n + (isVideo(a) && owns(r, a) ? a.impressions : 0), 0)) }));
}

/**
 * Judges each row against its own campaign's cost per result, because campaigns have different goals.
 * With enough qualified leads in the CRM, a lead campaign is judged by cost per qualified lead, so cheap leads that never qualify don't win.
 * No verdict when the campaign has too few results to compare with, or the row is the only one in it.
 */
export function judgeRows(rows: LevelRow[], ecommerce: boolean): Map<string, Verdict | null> {
  const groups = new Map<string, LevelRow[]>();
  for (const r of rows) groups.set(r.campaignId, [...(groups.get(r.campaignId) ?? []), r]);
  const out = new Map<string, Verdict | null>();
  for (const list of groups.values()) {
    const sum = (f: (r: LevelRow) => number) => list.reduce((n, r) => n + f(r), 0), byQuality = !ecommerce && sum((r) => r.qualified) >= MIN_QUALIFIED && sum((r) => r.crmLeads) >= sum((r) => r.leads) / 2;
    const count = (r: LevelRow) => (byQuality ? r.qualified : resultsOf(r, ecommerce)), spend = sum((r) => r.spend), results = sum(count);
    const usual = results ? spend / results : 0;
    for (const r of list) {
      if (list.length < 2 || results < AD_RULES.minResults) { out.set(r.id, null); continue; }
      const n = count(r);
      if (byQuality && !n && r.leads > 0 && r.crmLeads < 20) { out.set(r.id, r.crmLeads ? "early" : null); continue; } // New leads need time to qualify; unmatched ones say nothing.
      if (!n) { out.set(r.id, r.spend >= usual * AD_RULES.noResults ? "no_results" : "early"); continue; }
      if (n < AD_RULES.minResults && r.spend < usual * AD_RULES.minResults) { out.set(r.id, "early"); continue; }
      const ratio = r.spend / n / usual;
      out.set(r.id, ratio >= AD_RULES.costly ? "costly" : ratio <= AD_RULES.best && n >= AD_RULES.minResults ? "best" : "average");
    }
  }
  return out;
}

/** Rows too small to judge, to fold away. None when they are all there is, or when together they are a real part of the spend. */
export function smallRows<T extends LevelRow>(rows: T[], verdicts: Map<string, Verdict | null>): T[] {
  const small = rows.filter((r) => verdicts.get(r.id) === "early" || r.spend === 0), sum = (l: T[]) => l.reduce((n, r) => n + r.spend, 0);
  return small.length > 1 && small.length < rows.length && sum(small) <= sum(rows) * 0.1 ? small : [];
}

export type CreativeRow = AdMetrics & { key: string; name: string; thumbnail: string | null; format: AdLevelRow["format"]; ads: number };
/** The same image, video or post used in several ads counts as one creative. */
export function byCreative(rows: AdLevelRow[]): CreativeRow[] {
  const out = new Map<string, CreativeRow>();
  for (const r of [...rows].sort((a, b) => b.spend - a.spend)) {
    let g = out.get(r.creativeKey);
    if (!g) { g = { key: r.creativeKey, name: r.name, thumbnail: r.thumbnail, format: r.format, ads: 0, reach: null, ...Object.fromEntries(SUMS.map((k) => [k, 0])) } as CreativeRow; out.set(r.creativeKey, g); }
    g.ads++; g.thumbnail ??= r.thumbnail; g.format ??= r.format;
    for (const k of SUMS) g[k] += r[k];
  }
  return [...out.values()].sort((a, b) => b.spend - a.spend);
}

type RawCreative = { id?: string; thumbnail_url?: string; image_url?: string; image_hash?: string; video_id?: string; object_type?: string; effective_object_story_id?: string; object_story_spec?: { link_data?: { child_attachments?: unknown[] } } };
const https = (u?: string) => (u && /^https:\/\//.test(u) ? u : null);
/** What an ad shows: a key shared by ads with the same media, a picture and the format. */
export function creativeInfo(adId: string, c?: RawCreative): { creativeKey: string; thumbnail: string | null; format: AdLevelRow["format"] } {
  const cards = (c?.object_story_spec?.link_data?.child_attachments?.length ?? 0) > 1;
  const key = cards ? c?.effective_object_story_id ?? c?.id : c?.video_id ?? c?.image_hash ?? c?.effective_object_story_id ?? c?.id;
  return {
    creativeKey: key ?? `ad:${adId}`,
    thumbnail: https(c?.image_url) ?? https(c?.thumbnail_url),
    format: cards ? "Carousel" : c?.video_id || c?.object_type === "VIDEO" ? "Video" : c?.image_hash || c?.image_url || c?.object_type === "PHOTO" ? "Image" : null,
  };
}
