/*
 * Meta Creator Discovery API: which filters it accepts, how a search is sent and how answers are read.
 * Pure (no server imports). Spec: developers.facebook.com → Instagram API with Facebook Login → Creator marketplace.
 */

export const CREATOR_PLATFORMS = ["instagram", "facebook", "both", "any"] as const;
export const CREATOR_AGES = ["18_to_24", "25_to_34", "35_to_44", "45_to_54", "55_to_64", "65_and_above"] as const;
export const CREATOR_GENDERS = ["male", "female"] as const;
export const CREATOR_INTERESTS = ["ANIMALS_AND_PETS", "BOOKS_AND_LITERATURE", "BUSINESS_FINANCE_AND_ECONOMICS", "EDUCATION_AND_LEARNING", "BEAUTY", "FASHION", "FITNESS_AND_WORKOUTS", "FOOD_AND_DRINK", "GAMES_PUZZLES_AND_PLAY", "HISTORY_AND_PHILOSOPHY", "HOLIDAYS_AND_CELEBRATIONS", "HOME_AND_GARDEN", "MUSIC_AND_AUDIO", "PERFORMING_ARTS", "SCIENCE_AND_TECH", "SPORTS", "TV_AND_MOVIES", "TRAVEL_AND_LEISURE_ACTIVITIES", "VEHICLES_AND_TRANSPORTATION", "VISUAL_ARTS_ARCHITECTURE_AND_CRAFTS"] as const;
export const CREATOR_RECOMMENDATIONS = ["most_relevant_for_me", "high_ad_performance", "most_ads_experience", "similar_brands", "similar_audience", "interested_in_collaboration"] as const;
export const CREATOR_ACTIVITY = ["last_7_days", "last_30_days", "last_90_days"] as const;
export const CREATOR_GROWTH = ["top_10_percent", "top_30_percent", "top_50_percent"] as const;
/** Meta only takes these steps. 0 is a valid minimum, never a maximum. */
export const FOLLOWER_STEPS = [0, 10000, 25000, 50000, 75000, 100000, 250000, 1000000];
export const ENGAGED_STEPS = [0, 2000, 10000, 50000, 100000];

export type CreatorPlatform = (typeof CREATOR_PLATFORMS)[number];
export type CreatorSearch = {
  query?: string; similar_to?: string[]; platform?: CreatorPlatform; recommendation?: string;
  countries?: string[]; states?: string[]; languages?: string[]; interests?: string[]; gender?: string; ages?: string[];
  min_followers?: number; max_followers?: number; min_engaged_accounts?: number; max_engaged_accounts?: number;
  audience_countries?: string[]; audience_states?: string[]; audience_gender?: string; audience_ages?: string[];
  posted_within?: string; follower_growth?: string;
  verified?: boolean; has_portfolio?: boolean; featured_in_paid_ads?: boolean; exclude_messaged?: boolean;
  limit?: number; after?: string;
};

/** "@name", "name" or a profile link → "name"; null when it is not a username. */
export function creatorUsername(raw: string): string | null {
  const s = raw.trim().replace(/^(?:https?:\/\/)?(?:www\.|m\.)?instagram\.com\//i, "").replace(/^@/, "").replace(/[/?#].*$/, "");
  return /^[A-Za-z0-9._]{1,30}$/.test(s) ? s.toLowerCase() : null;
}

/** Widens a range to Meta's nearest steps, so nobody the person asked for is left out. A maximum above the top step means no maximum. */
export function snapRange(min: number | undefined, max: number | undefined, steps: number[]) {
  return {
    min: min === undefined ? undefined : steps.filter((s) => s <= min).at(-1),
    max: max === undefined ? undefined : steps.find((s) => s > 0 && s >= max),
  };
}

type Built = { problem: string } | { problem: null; params: Record<string, string>; notes: string[] };

/** The request for one search, or the reason Meta would refuse it. */
export function searchParams(a: CreatorSearch): Built {
  const p: Record<string, string> = {}, notes: string[] = [];
  const list = (k: string, v: string[] | undefined) => { if (v?.length) p[k] = JSON.stringify(v); };
  const one = (k: string, v: string | number | boolean | undefined) => { if (v !== undefined && v !== "") p[k] = String(v); };
  const codes = (v?: string[]) => v?.map((x) => x.trim().toUpperCase());

  const query = a.query?.trim();
  if (query && a.similar_to?.length) return { problem: "Use either query or similar_to, not both." };
  if ((a.similar_to?.length ?? 0) > 5) return { problem: "similar_to takes up to 5 usernames." };
  if ((a.interests?.length ?? 0) > 5) return { problem: "Choose up to 5 interests." };
  if (a.states?.length && a.countries?.length !== 1) return { problem: "To filter by state, give exactly one country." };
  if (a.audience_states?.length && a.audience_countries?.length !== 1) return { problem: "To filter by audience state, give exactly one audience country." };
  const similar = (a.similar_to ?? []).map(creatorUsername);
  if (similar.includes(null)) return { problem: "similar_to needs Instagram usernames, e.g. “creatorname”." };

  one("query", query); list("similar_to_creators", similar as string[]); one("platform", a.platform); one("recommendation_type", a.recommendation);
  list("creator_countries", codes(a.countries)); list("creator_states", codes(a.states)); list("creator_language", a.languages?.map((x) => x.trim().toLowerCase()));
  list("creator_interests", a.interests); one("creator_gender", a.gender); list("creator_age_bucket", a.ages);
  list("major_audience_countries", codes(a.audience_countries)); list("major_audience_states", codes(a.audience_states)); one("major_audience_gender", a.audience_gender); list("major_audience_age_bucket", a.audience_ages);
  one("creator_latest_post_activity", a.posted_within); one("creator_follower_growth", a.follower_growth);
  one("verified_account", a.verified); one("has_portfolio", a.has_portfolio); one("featured_in_paid_ads", a.featured_in_paid_ads); one("exclude_messaged_creators", a.exclude_messaged);

  for (const [label, min, max, steps, key] of [
    ["followers", a.min_followers, a.max_followers, FOLLOWER_STEPS, "followers"],
    ["engaged accounts", a.min_engaged_accounts, a.max_engaged_accounts, ENGAGED_STEPS, "engaged_accounts"],
  ] as const) {
    if (min !== undefined && max !== undefined && min >= max) return { problem: `The minimum ${label} must be below the maximum.` };
    const r = snapRange(min, max, steps);
    one(`creator_min_${key}`, r.min); one(`creator_max_${key}`, r.max);
    if (r.min !== min || r.max !== max) notes.push(`Meta only filters ${label} in fixed steps, so this search used ${r.min ?? 0} to ${r.max ?? "no maximum"}. Check each creator's own number.`);
  }
  one("limit", a.limit ?? 25); one("after", a.after);
  return { problem: null, params: p, notes };
}

// `email` is left out on purpose: the Hub never handles people's contact details.
const PROFILE = "id,username,page_name,platforms,biography,country,gender,age_bucket,category,is_account_verified,onboarded_status,badges,portfolio_url";
export const SEARCH_FIELDS = PROFILE;
export const PROFILE_FIELDS = `${PROFILE},is_brand_following_creator,is_creator_following_brand`;
export const PARTNER_FIELDS = "has_brand_partnership_experience,past_brand_partnership_partners";
/** Without .platform() Meta answers for Instagram only. */
export const searchInsights = (platform: CreatorPlatform = "instagram") =>
  `insights.metrics(total_followers,reels_interaction_rate,reels_hook_rate)${platform === "instagram" ? "" : platform === "facebook" ? ".platform(facebook)" : ".platform(instagram,facebook)"}`;
const MEDIA = "id,media_type,product_type,caption,creation_time,permalink,tagged_brand";
const MEDIA_INSIGHTS = `${MEDIA},insights.metrics(views,likes,comments,shares)`;
const audience = (b: string) => `insights.metrics(creator_engaged_accounts).period(overall).time_range(this_month).breakdown(${b})`;

/** One request per part: Meta rejects a whole request when one metric is not available for that creator. */
export const DETAIL_PARTS = {
  followers: "insights.metrics(total_followers)",
  reels: "insights.metrics(reels_interaction_rate,reels_hook_rate).period(overall).time_range(last_90_days)",
  last14Days: "insights.metrics(creator_reach,creator_engaged_accounts,total_views,account_interactions).period(overall).time_range(last_14_days)",
  audienceGender: audience("gender"), audienceAge: audience("age"), audienceCountries: audience("top_countries"), audienceCities: audience("top_cities"),
  partners: PARTNER_FIELDS,
  recentPosts: `recent_media{${MEDIA_INSIGHTS}}`,
  brandedPosts: `branded_content_media{${MEDIA_INSIGHTS}}`,
  partnershipAds: `past_partnership_ads_media{${MEDIA}}`,
} as const;
export type DetailPart = keyof typeof DETAIL_PARTS;

type Insight = { name: string; platform?: string; total_value?: { value?: number | null; breakdowns?: unknown } };
type Edge<T> = { data?: T[] } | T[] | undefined;
type Media = { id: string; media_type?: string; product_type?: string; caption?: string; creation_time?: string; permalink?: string; tagged_brand?: unknown; insights?: Edge<Insight> };
export type RawCreator = {
  id: string; messaging_id?: string; username?: string; page_name?: string; platforms?: string[]; biography?: string; country?: string; gender?: string; age_bucket?: string; category?: string;
  is_account_verified?: boolean; onboarded_status?: unknown; badges?: string[]; portfolio_url?: string; insights?: Edge<Insight>;
  is_brand_following_creator?: boolean; is_creator_following_brand?: boolean; has_brand_partnership_experience?: boolean; past_brand_partnership_partners?: unknown;
  recent_media?: Edge<Media>; branded_content_media?: Edge<Media>; past_partnership_ads_media?: Edge<Media>;
};

const rows = <T,>(e: Edge<T>): T[] => (Array.isArray(e) ? e : e?.data ?? []);

/** Bios and captions often carry a phone number or email; those are not passed on. */
export const withoutContacts = (s: string | undefined) =>
  s?.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email hidden]").replace(/\+?\d(?:[\s().-]{0,2}\d){9,14}/g, "[number hidden]") ?? null;

/** Metric name → number. A metric Meta left out is unknown (null), never 0. With several platforms the name carries the platform. */
export function insightValues(e: Edge<Insight>): Record<string, number | null> {
  return Object.fromEntries(rows(e).map((i) => [i.platform ? `${i.name}_${i.platform}` : i.name, i.total_value?.value ?? null]));
}
/** Breakdown answers as Meta sends them: the docs don't fix their inner shape. */
export const insightBreakdowns = (e: Edge<Insight>) => rows(e).map((i) => i.total_value?.breakdowns ?? i.total_value ?? null).filter((x) => x !== null);

export const profileOf = (c: RawCreator) => ({
  username: c.username ?? null, facebookPage: c.page_name ?? null, link: c.username ? `https://www.instagram.com/${c.username}/` : null, platforms: c.platforms ?? null,
  bio: withoutContacts(c.biography), country: c.country ?? null, gender: c.gender ?? null, age: c.age_bucket ?? null, category: c.category ?? null,
  verified: c.is_account_verified ?? null, inCreatorMarketplace: c.onboarded_status ?? null, badges: c.badges ?? [], portfolio: c.portfolio_url ?? null,
});
export const mediaOf = (e: Edge<Media>, max = 12) => rows(e).slice(0, max).map((m) => ({
  type: m.product_type ?? m.media_type ?? null, posted: m.creation_time ?? null, link: m.permalink ?? null, caption: withoutContacts(m.caption)?.slice(0, 200) ?? null,
  brand: m.tagged_brand ?? null, ...insightValues(m.insights),
}));

export const DISCOVERY_PERMISSION = "instagram_creator_marketplace_discovery";
/** Before app review Meta answers with made-up creators ("mocked_username_1", "This is mocked creator data…"). */
export const isTestCreator = (c: Pick<RawCreator, "username" | "biography">) => /^mocked_/i.test(c.username ?? "") || /mocked creator data/i.test(c.biography ?? "");
export const TEST_DATA_NOTE = "These are Meta's made-up test creators, not real people. Real creators show once Meta approves the agency's app for creator search (advanced access).";

/** Plain words for a Meta error; null when it is not one we know. tokenHasPermission: null = could not check. */
export function creatorError(code: number | undefined, subcode: number | undefined, message: string, tokenHasPermission: boolean | null): string | null {
  if (subcode === 3961033) return "No Instagram account has that username. Check the spelling.";
  if (code === 210) return "Meta won't show this creator to this brand right now. That can change later.";
  if (code === 10 || code === 200) return tokenHasPermission === false
    ? `The creator login doesn't have ${DISCOVERY_PERMISSION}. Make a new one and paste it in Settings → Connections → Creator login.`
    : "Meta refused creator search for this brand. Either the app or token lacks a permission it needs, or the brand isn't eligible for Instagram's creator marketplace. Open Creator Marketing Hub as the brand to check and accept its terms.";
  if (code === 190) return "The creator login has expired or was revoked. Paste a new one in Settings → Connections → Creator login.";
  if (code === 4 || code === 17 || code === 32 || code === 613) return "Meta's hourly limit for creator search is used up. Try again in an hour.";
  if (code === 100) return `Meta didn't accept this search: ${message.slice(0, 200)}`;
  return null;
}
