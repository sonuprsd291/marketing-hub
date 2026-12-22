import "server-only";
import { metaLevelInsights, metaObjects } from "./integrations/meta";
import { memoAssets } from "./asset-memo";
import { creativeInfo, rankingOf, withVideoImpressions, type AdLevelRow, type AdMetrics, type LevelRow } from "./ad-level-math";
import type { Client } from "./db";
import type { Range } from "./dates";

const CREATIVE = "id,image_url,image_hash,video_id,object_type,effective_object_story_id,object_story_spec";
type AdObject = { effective_status?: string; creative?: Parameters<typeof creativeInfo>[1] };
/** Status and pictures are looked up for the biggest spenders only, to keep the page quick on large accounts. */
const DETAIL_LIMIT = 200;
export type AdLevelData = { account: AdMetrics | null; campaigns: LevelRow[]; adsets: LevelRow[]; ads: AdLevelRow[]; warning: string | null; error: string | null };
const none = (error: string | null): AdLevelData => ({ account: null, campaigns: [], adsets: [], ads: [], warning: null, error });

/** Meta campaigns, ad sets and ads for exact dates, read live (kept 5 minutes). Read-only. */
export async function metaAdLevel(client: Client, range: Range): Promise<AdLevelData> {
  if (!client.metaAdAccountId) return none(null);
  const id = client.metaAdAccountId;
  try {
    return await memoAssets(`meta-ad-level:${id}:${range.start}:${range.end}`, async () => {
      const [account, campaigns, sets, rawAds] = await Promise.all((["account", "campaign", "adset", "ad"] as const).map((level) => metaLevelInsights(id, level, range.start, range.end)));
      const top = (rows: { id: string; spend: number }[]) => [...rows].sort((a, b) => b.spend - a.spend).slice(0, DETAIL_LIMIT).map((r) => r.id);
      const status = (rows: typeof sets) => metaObjects<{ effective_status?: string }>(top(rows), "effective_status").catch(() => null);
      const [campInfo, setInfo, adInfo] = await Promise.all([
        status(campaigns), status(sets),
        metaObjects<AdObject>(top(rawAds), `effective_status,creative.thumbnail_width(400).thumbnail_height(400){${CREATIVE},thumbnail_url}`)
          .catch(() => metaObjects<AdObject>(top(rawAds), `effective_status,creative{${CREATIVE},thumbnail_url}`)).catch(() => null),
      ]);
      const row = ({ rankings, ...r }: (typeof sets)[number], info: Record<string, { effective_status?: string }> | null): LevelRow => { void rankings; return { ...r, status: info?.[r.id]?.effective_status ?? null }; };
      const plain = rawAds.map((r) => ({ ...row(r, adInfo), ...creativeInfo(r.id, adInfo?.[r.id]?.creative), quality: rankingOf(r.rankings.quality), engagement: rankingOf(r.rankings.engagement), conversion: rankingOf(r.rankings.conversion) }));
      return {
        account: account[0] ? withVideoImpressions([row(account[0], null)], plain, () => true)[0] : null,
        campaigns: withVideoImpressions(campaigns.map((r) => row(r, campInfo)), plain, (c, a) => a.campaignId === c.id),
        adsets: withVideoImpressions(sets.map((r) => row(r, setInfo)), plain, (s, a) => a.adsetId === s.id),
        ads: withVideoImpressions(plain, plain, (x, a) => a.id === x.id),
        warning: campInfo && setInfo && adInfo ? null : "Meta did not return every status or picture. The numbers are complete.",
        error: null,
      };
    });
  } catch {
    return none("Campaign and ad details are unavailable for this period. Check the Meta connection or try again.");
  }
}
