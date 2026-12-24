import "server-only";
import type { Client } from "./db";
import { ApiError } from "./integrations/http";
import { creatorLogin, creatorToken } from "./creator-login";
import { CreatorLoginError } from "./creator-login-rules";
import { metaCreators, type CreatorPage } from "./integrations/meta-creators";
import { ToolError } from "./mcp-tools";
import { DETAIL_PARTS, DISCOVERY_PERMISSION, PROFILE_FIELDS, SEARCH_FIELDS, TEST_DATA_NOTE, creatorError, creatorUsername, insightBreakdowns, insightValues, isTestCreator, mediaOf, profileOf, searchInsights, searchParams, type CreatorSearch, type DetailPart, type RawCreator } from "./creator-search-rules";

/* Creator search for the Claude connector. Read only, and nothing found is stored. */

const invalid = (e: unknown) => e instanceof ApiError && e.code === 100;

export async function explain(e: unknown): Promise<never> {
  if (e instanceof CreatorLoginError) throw new ToolError(e.message);
  if (e instanceof ApiError) {
    const has = e.code === 10 || e.code === 200 ? (await creatorLogin().catch(() => null))?.scopes?.includes(DISCOVERY_PERMISSION) ?? null : null;
    const text = creatorError(e.code, e.subcode, e.message, has);
    if (text) throw new ToolError(text);
  }
  throw e;
}

type TokenFor = (pageId: string) => Promise<string>;
async function brand(c: Client, tokenFor: TokenFor): Promise<(params: Record<string, string>) => Promise<CreatorPage>> {
  const { instagramAccountId: ig, facebookPageId: page } = c;
  if (!ig || !page) throw new ToolError(`${c.name} needs both its Instagram account and its Facebook Page connected (Client setup → Connections).`);
  const token = await tokenFor(page).catch(explain);
  return (params) => metaCreators(ig, token, params);
}

export async function findCreators(c: Client, a: CreatorSearch, tokenFor: TokenFor = creatorToken) {
  const built = searchParams(a);
  if (built.problem !== null) throw new ToolError(built.problem);
  const ask = await brand(c, tokenFor), notes = [...built.notes];
  let res: CreatorPage;
  try { res = await ask({ ...built.params, fields: `${SEARCH_FIELDS},${searchInsights(a.platform)}` }); }
  catch (e) {
    if (!invalid(e)) return explain(e);
    // Meta fails the whole list when one creator lacks a metric; if the filters themselves are wrong this fails too, with the real reason.
    res = await ask({ ...built.params, fields: SEARCH_FIELDS }).catch(explain);
    notes.push("Meta didn't give follower and reel numbers for this list. Use creator_details for one creator.");
  }
  const creators = (res.data ?? []).map((r) => ({ ...profileOf(r), ...insightValues(r.insights) }));
  return { client: c.name, count: creators.length, creators, nextCursor: res.paging?.next ? res.paging.cursors?.after ?? null : null, notes: (res.data ?? []).some(isTestCreator) ? [...notes, TEST_DATA_NOTE] : notes };
}

export async function creatorDetails(c: Client, raw: string, tokenFor: TokenFor = creatorToken) {
  const username = creatorUsername(raw);
  if (!username) throw new ToolError("Give one Instagram username, e.g. “creatorname”.");
  const ask = await brand(c, tokenFor);
  const first = async (fields: string) => (await ask({ username, fields })).data?.[0];
  const profile = await first(PROFILE_FIELDS).catch(explain);
  if (!profile) throw new ToolError(`Meta returned nothing for @${username}.`);

  const keys = Object.keys(DETAIL_PARTS) as DetailPart[];
  const got = await Promise.allSettled(keys.map((k) => first(DETAIL_PARTS[k])));
  const part = (k: DetailPart): RawCreator | undefined => { const r = got[keys.indexOf(k)]; return r.status === "fulfilled" ? r.value : undefined; };
  const posts = (k: DetailPart, f: "recent_media" | "branded_content_media" | "past_partnership_ads_media") => { const p = part(k); return p ? mediaOf(p[f]) : null; };
  const partners = part("partners");
  return {
    client: c.name, ...profileOf(profile), brandFollowsCreator: profile.is_brand_following_creator ?? null, creatorFollowsBrand: profile.is_creator_following_brand ?? null,
    numbers: { ...insightValues(part("followers")?.insights), reelsLast90Days: insightValues(part("reels")?.insights), last14Days: insightValues(part("last14Days")?.insights) },
    engagedAudienceThisMonth: { gender: insightBreakdowns(part("audienceGender")?.insights), age: insightBreakdowns(part("audienceAge")?.insights), countries: insightBreakdowns(part("audienceCountries")?.insights), cities: insightBreakdowns(part("audienceCities")?.insights) },
    brandWorkPastYear: { hasExperience: partners?.has_brand_partnership_experience ?? null, partners: partners?.past_brand_partnership_partners ?? null },
    recentPosts: posts("recentPosts", "recent_media"), brandedPosts: posts("brandedPosts", "branded_content_media"), partnershipAds: posts("partnershipAds", "past_partnership_ads_media"),
    /** Parts Meta refused: unknown, not zero. */
    notAvailable: keys.filter((_, i) => got[i].status === "rejected"),
    notes: isTestCreator(profile) ? [TEST_DATA_NOTE] : [],
  };
}
