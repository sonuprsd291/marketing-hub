import "server-only";
import { metaLevelInsights, metaObjects } from "./integrations/meta";
import { memoAssets } from "./asset-memo";
import { creativeInfo, type AdLevelRow, type LevelRow } from "./ad-level-math";
import type { Client } from "./db";
import type { Range } from "./dates";

const CREATIVE = "id,image_url,image_hash,video_id,object_type,effective_object_story_id,object_story_spec";
type AdObject = { effective_status?: string; creative?: Parameters<typeof creativeInfo>[1] };
/** Status and pictures are looked up for the biggest spenders only, to keep the page quick on large accounts. */
const DETAIL_LIMIT = 200;

/** Meta ad sets and ads for exact dates, read live (kept 5 minutes). Read-only. */
export async function metaAdLevel(client: Client, range: Range): Promise<{ adsets: LevelRow[]; ads: AdLevelRow[]; warning: string | null; error: string | null }> {
  if (!client.metaAdAccountId) return { adsets: [], ads: [], warning: null, error: null };
  const account = client.metaAdAccountId;
  try {
    return await memoAssets(`meta-ad-level:${account}:${range.start}:${range.end}`, async () => {
      const [sets, ads] = await Promise.all([metaLevelInsights(account, "adset", range.start, range.end), metaLevelInsights(account, "ad", range.start, range.end)]);
      const top = (rows: { id: string; spend: number }[]) => [...rows].sort((a, b) => b.spend - a.spend).slice(0, DETAIL_LIMIT).map((r) => r.id);
      const [setInfo, adInfo] = await Promise.all([
        metaObjects<{ effective_status?: string }>(top(sets), "effective_status").catch(() => null),
        metaObjects<AdObject>(top(ads), `effective_status,creative.thumbnail_width(400).thumbnail_height(400){${CREATIVE},thumbnail_url}`)
          .catch(() => metaObjects<AdObject>(top(ads), `effective_status,creative{${CREATIVE},thumbnail_url}`)).catch(() => null),
      ]);
      return {
        adsets: sets.map((r) => ({ ...r, status: setInfo?.[r.id]?.effective_status ?? null })),
        ads: ads.map((r) => ({ ...r, status: adInfo?.[r.id]?.effective_status ?? null, ...creativeInfo(r.id, adInfo?.[r.id]?.creative) })),
        warning: setInfo && adInfo ? null : "Meta did not return every status or picture. The numbers are complete.",
        error: null,
      };
    });
  } catch {
    return { adsets: [], ads: [], warning: null, error: "Ad set and ad details are unavailable for this period. Check the Meta connection or try again." };
  }
}
