import "server-only";
import { metaLevelInsights, metaObjects } from "./integrations/meta";
import { memoAssets } from "./asset-memo";
import { creativeInfo, rankingOf, withVideoImpressions, type AdLevelRow, type AdMetrics, type LevelRow } from "./ad-level-math";
import { qualityLeads } from "./lead-quality";
import { addQuality, qualityNote } from "./lead-quality-math";
import type { Client } from "./db";
import type { Range } from "./dates";

const PICTURE = "id,image_url,image_hash,video_id,object_type,thumbnail_url", SIZED = "creative.thumbnail_width(400).thumbnail_height(400)";
/** Best first. Later ones ask for less, for ads whose post or page Meta won't share (often creator ads). */
const AD_FIELDS = [`effective_status,${SIZED}{${PICTURE},effective_object_story_id,object_story_spec}`, `effective_status,${SIZED}{${PICTURE}}`, `effective_status,creative{${PICTURE}}`, "effective_status"];
type AdObject = { effective_status?: string; creative?: Parameters<typeof creativeInfo>[1] };
/** Status and pictures are looked up for the biggest spenders only, to keep the page quick on large accounts. */
const DETAIL_LIMIT = 200;
export type AdLevelData = { account: AdMetrics | null; campaigns: LevelRow[]; adsets: LevelRow[]; ads: AdLevelRow[]; warning: string | null; error: string | null; /** What to know about the CRM numbers. */ qualityNote: string | null };
const none = (error: string | null): AdLevelData => ({ account: null, campaigns: [], adsets: [], ads: [], warning: null, error, qualityNote: null });

/** Meta campaigns, ad sets and ads for exact dates, read live (kept 5 minutes). Read-only. Lead quality comes from the CRM leads the Hub has stored. */
export async function metaAdLevel(client: Client, range: Range): Promise<AdLevelData> {
  if (!client.metaAdAccountId) return none(null);
  const id = client.metaAdAccountId;
  try {
    const [d, leads] = await Promise.all([memoAssets(`meta-ad-level:${id}:${range.start}:${range.end}`, async () => {
      const [account, campaigns, sets, rawAds] = await Promise.all((["account", "campaign", "adset", "ad"] as const).map((level) => metaLevelInsights(id, level, range.start, range.end)));
      const top = (rows: { id: string; spend: number }[]) => [...rows].sort((a, b) => b.spend - a.spend).slice(0, DETAIL_LIMIT).map((r) => r.id);
      const status = (rows: typeof sets) => metaObjects<AdObject>(top(rows), "effective_status");
      const [campInfo, setInfo, adInfo] = await Promise.all([status(campaigns), status(sets), metaObjects<AdObject>(top(rawAds), ...AD_FIELDS)]);
      const hasPicture = (id: string) => !!creativeInfo(id, adInfo.found[id]?.creative).thumbnail;
      const missing = [
        [campaigns, campInfo, "campaign status"], [sets, setInfo, "ad set status"], [rawAds, adInfo, "ad status"],
      ].filter(([rows, info]) => top(rows as typeof sets).some((id) => !(info as typeof adInfo).found[id])).map(([, , label]) => label as string);
      if (adInfo.problem && top(rawAds).some((id) => !hasPicture(id))) missing.push("ad pictures");
      const reason = campInfo.problem ?? setInfo.problem ?? adInfo.problem;
      const row = ({ rankings, ...r }: (typeof sets)[number], info: Record<string, AdObject>): LevelRow => { void rankings; return { ...r, status: info[r.id]?.effective_status ?? null }; };
      const plain = rawAds.map((r) => ({ ...row(r, adInfo.found), ...creativeInfo(r.id, adInfo.found[r.id]?.creative), quality: rankingOf(r.rankings.quality), engagement: rankingOf(r.rankings.engagement), conversion: rankingOf(r.rankings.conversion) }));
      return {
        account: account[0] ? withVideoImpressions([row(account[0], {})], plain, () => true)[0] : null,
        campaigns: withVideoImpressions(campaigns.map((r) => row(r, campInfo.found)), plain, (c, a) => a.campaignId === c.id),
        adsets: withVideoImpressions(sets.map((r) => row(r, setInfo.found)), plain, (s, a) => a.adsetId === s.id),
        ads: withVideoImpressions(plain, plain, (x, a) => a.id === x.id),
        warning: missing.length ? `Some details are missing: ${missing.join(", ")}. The numbers are complete.${reason ? ` Meta’s reason: ${reason}` : ""}` : null,
        error: null, qualityNote: null,
      };
    }), qualityLeads(client, range.start, range.end).catch(() => [])]);
    if (!leads.length) return d;
    const { campaigns, adsets, ads, total, unplaced } = addQuality(d, leads);
    return { ...d, campaigns, adsets, ads, account: d.account && { ...d.account, ...total }, qualityNote: qualityNote(total, unplaced) };
  } catch {
    return none("Campaign and ad details are unavailable for this period. Check the Meta connection or try again.");
  }
}
