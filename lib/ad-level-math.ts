/** Meta results by ad set, ad and creative. Pure: no server imports, so it can be unit-tested. */

export type AdMetrics = { spend: number; impressions: number; clicks: number; leads: number; purchases: number; revenue: number };
export type LevelRow = AdMetrics & {
  id: string; name: string; status: string | null; campaignId: string; campaign: string; adsetId: string; adset: string;
  frequency: number; videoPlays: number;
};
export type AdLevelRow = LevelRow & { creativeKey: string; thumbnail: string | null; format: "Image" | "Video" | "Carousel" | null };
export type Verdict = "best" | "costly" | "no_results" | "early" | "average";
export const VERDICT_LABEL: Record<Verdict, string> = { best: "Best value", costly: "Costly", no_results: "No results", early: "Too early", average: "Average" };

export const AD_RULES = { minResults: 5, best: 0.8, costly: 1.5, noResults: 2 } as const;

export const resultsOf = (r: Pick<AdMetrics, "leads" | "purchases">, ecommerce: boolean) => (ecommerce ? r.purchases : r.leads);
export const costPer = (r: AdMetrics, ecommerce: boolean) => { const n = resultsOf(r, ecommerce); return n ? r.spend / n : null; };
export const ctrOf = (r: Pick<AdMetrics, "clicks" | "impressions">) => (r.impressions ? (r.clicks / r.impressions) * 100 : 0);
/** Share of views that watched at least 3 seconds of the video. Null for ads without video plays. */
export const hookRate = (r: { videoPlays: number; impressions: number }) => (r.videoPlays && r.impressions ? (r.videoPlays / r.impressions) * 100 : null);

/**
 * Judges each row against its own campaign's cost per result, because campaigns have different goals.
 * No verdict when the campaign has too few results to compare with, or the row is the only one in it.
 */
export function judgeRows(rows: LevelRow[], ecommerce: boolean): Map<string, Verdict | null> {
  const groups = new Map<string, LevelRow[]>();
  for (const r of rows) groups.set(r.campaignId, [...(groups.get(r.campaignId) ?? []), r]);
  const out = new Map<string, Verdict | null>();
  for (const list of groups.values()) {
    const spend = list.reduce((n, r) => n + r.spend, 0), results = list.reduce((n, r) => n + resultsOf(r, ecommerce), 0);
    const usual = results ? spend / results : 0;
    for (const r of list) {
      if (list.length < 2 || results < AD_RULES.minResults) { out.set(r.id, null); continue; }
      const n = resultsOf(r, ecommerce);
      if (!n) { out.set(r.id, r.spend >= usual * AD_RULES.noResults ? "no_results" : "early"); continue; }
      if (n < AD_RULES.minResults && r.spend < usual * AD_RULES.minResults) { out.set(r.id, "early"); continue; }
      const ratio = r.spend / n / usual;
      out.set(r.id, ratio >= AD_RULES.costly ? "costly" : ratio <= AD_RULES.best && n >= AD_RULES.minResults ? "best" : "average");
    }
  }
  return out;
}

export type CreativeRow = AdMetrics & { key: string; name: string; thumbnail: string | null; format: AdLevelRow["format"]; ads: number; videoPlays: number };
/** The same image, video or post used in several ads counts as one creative. */
export function byCreative(rows: AdLevelRow[]): CreativeRow[] {
  const out = new Map<string, CreativeRow>();
  for (const r of [...rows].sort((a, b) => b.spend - a.spend)) {
    const g = out.get(r.creativeKey);
    if (!g) { out.set(r.creativeKey, { key: r.creativeKey, name: r.name, thumbnail: r.thumbnail, format: r.format, ads: 1, spend: r.spend, impressions: r.impressions, clicks: r.clicks, leads: r.leads, purchases: r.purchases, revenue: r.revenue, videoPlays: r.videoPlays }); continue; }
    g.ads++; g.thumbnail ??= r.thumbnail; g.format ??= r.format;
    for (const k of ["spend", "impressions", "clicks", "leads", "purchases", "revenue", "videoPlays"] as const) g[k] += r[k];
  }
  return [...out.values()].sort((a, b) => b.spend - a.spend);
}

export type AdSort = "spend" | "results" | "cost" | "ctr";
/** Sorted copy, best first. Rows without results go last when sorting by cost, biggest spend first. */
export function sortAds<T extends AdMetrics>(rows: T[], by: AdSort, ecommerce: boolean): T[] {
  const cost = (r: T) => costPer(r, ecommerce);
  return [...rows].sort((a, b) => {
    if (by === "results") return resultsOf(b, ecommerce) - resultsOf(a, ecommerce) || b.spend - a.spend;
    if (by === "ctr") return ctrOf(b) - ctrOf(a);
    if (by === "cost") { const x = cost(a), y = cost(b); if (x !== null && y !== null) return x - y; if (x !== null) return -1; if (y !== null) return 1; }
    return b.spend - a.spend;
  });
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
