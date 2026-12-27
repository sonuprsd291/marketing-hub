import "server-only";
import { gget } from "./google";
import { MAX_KEYWORDS, type RawKeyword, type factsOf } from "../gbp-check-rules";
import type { ProfileRaw } from "../gbp-profile-rules";

/*
 * Google Business Profile, through the agency's Google sign-in (scope business.manage).
 * Google switches these APIs on per Cloud project only after an access request is approved; until then calls fail with a quota error.
 */

export type GbpLocation = { id: string; account: string; name: string; title: string; address: string; placeId: string | null; mapsUri: string | null; newReviewUri: string | null; websiteUri: string | null };

type LocationMeta = { placeId?: string; mapsUri?: string; newReviewUri?: string };

/** Place ID, Maps link and Google's own "write a review" link for one location (locationId is the bare id). */
export async function gbpLocationMeta(locationId: string) {
  const r = await gget<{ metadata?: LocationMeta }>("google-business", `https://mybusinessbusinessinformation.googleapis.com/v1/locations/${encodeURIComponent(locationId)}?readMask=metadata`);
  return { placeId: r.metadata?.placeId ?? null, mapsUri: r.metadata?.mapsUri ?? null, newReviewUri: r.metadata?.newReviewUri ?? null };
}

const DETAILS = "title,storefrontAddress,phoneNumbers,categories,websiteUri,regularHours,serviceArea,openInfo,metadata,profile,serviceItems";
/** The profile's public details, for the profile check. */
export async function gbpLocationDetails(locationId: string) {
  return gget<Parameters<typeof factsOf>[0]>("google-business", `https://mybusinessbusinessinformation.googleapis.com/v1/locations/${encodeURIComponent(locationId)}?readMask=${DETAILS}`);
}

/** The parts of the profile the Hub can edit, as Google has them now. */
export async function gbpEditable(locationId: string) {
  return gget<ProfileRaw>("google-business", `https://mybusinessbusinessinformation.googleapis.com/v1/locations/${encodeURIComponent(locationId)}?readMask=title,storefrontAddress,phoneNumbers,categories,websiteUri,regularHours,specialHours,profile,serviceItems,metadata`);
}
/** Replaces one part of the profile. With `check`, Google only says whether it would accept it and nothing changes. */
export async function gbpUpdate(locationId: string, p: { mask: string; body: Record<string, unknown> }, check = false) {
  return gget<ProfileRaw>("google-business", `https://mybusinessbusinessinformation.googleapis.com/v1/locations/${encodeURIComponent(locationId)}?${new URLSearchParams({ updateMask: p.mask, ...(check ? { validateOnly: "true" } : {}) })}`, { method: "PATCH", json: p.body });
}

/** Searches that showed the profile in one month (YYYY-MM), as Google lists them: the most used first, up to `max`. */
export async function gbpMonthlyKeywords(locationId: string, month: string, max = MAX_KEYWORDS) {
  const [y, m] = month.split("-").map(Number), out: RawKeyword[] = [];
  let page = "";
  do {
    const qs = new URLSearchParams({ "monthlyRange.start_month.year": String(y), "monthlyRange.start_month.month": String(m), "monthlyRange.end_month.year": String(y), "monthlyRange.end_month.month": String(m), pageSize: "100", ...(page ? { pageToken: page } : {}) });
    const r = await gget<{ searchKeywordsCounts?: RawKeyword[]; nextPageToken?: string }>("google-business", `https://businessprofileperformance.googleapis.com/v1/locations/${encodeURIComponent(locationId)}/searchkeywords/impressions/monthly?${qs}`);
    out.push(...(r.searchKeywordsCounts ?? []));
    page = r.nextPageToken ?? "";
  } while (page && out.length < max);
  return out;
}

type Address = { addressLines?: string[]; locality?: string; administrativeArea?: string; postalCode?: string };
const addr = (a?: Address) => [...(a?.addressLines ?? []), a?.locality, a?.administrativeArea].filter(Boolean).join(", ");

/** Every location the Google login can manage. `name` is accounts/{a}/locations/{l} (what the reviews API wants). */
export async function gbpListLocations(): Promise<GbpLocation[]> {
  const accounts: { name: string; accountName?: string }[] = [];
  let token = "";
  do {
    const r = await gget<{ accounts?: { name: string; accountName?: string }[]; nextPageToken?: string }>("google-business", `https://mybusinessaccountmanagement.googleapis.com/v1/accounts?pageSize=20${token ? `&pageToken=${encodeURIComponent(token)}` : ""}`);
    accounts.push(...(r.accounts ?? []));
    token = r.nextPageToken ?? "";
  } while (token);
  const out: GbpLocation[] = [];
  for (const a of accounts) {
    let page = "";
    do {
      const qs = new URLSearchParams({ readMask: "name,title,storefrontAddress,metadata,websiteUri", pageSize: "100", ...(page ? { pageToken: page } : {}) });
      const r = await gget<{ locations?: { name: string; title?: string; storefrontAddress?: Address; metadata?: LocationMeta; websiteUri?: string }[]; nextPageToken?: string }>(
        "google-business", `https://mybusinessbusinessinformation.googleapis.com/v1/${a.name}/locations?${qs}`);
      for (const l of r.locations ?? []) {
        const id = l.name.replace(/^locations\//, "");
        out.push({ id, account: a.name, name: `${a.name}/locations/${id}`, title: l.title ?? id, address: addr(l.storefrontAddress), placeId: l.metadata?.placeId ?? null, mapsUri: l.metadata?.mapsUri ?? null, newReviewUri: l.metadata?.newReviewUri ?? null, websiteUri: l.websiteUri ?? null });
      }
      page = r.nextPageToken ?? "";
    } while (page);
  }
  return out;
}

const STARS: Record<string, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };
export type GbpApiReview = { name: string; reviewId: string; reviewer?: { displayName?: string; isAnonymous?: boolean }; starRating?: string; comment?: string; createTime: string; updateTime?: string; reviewReply?: { comment?: string; updateTime?: string } };

/** Latest reviews (newest first), up to `max`. `location` is accounts/{a}/locations/{l}. */
export async function gbpReviews(location: string, max = 200) {
  const out: GbpApiReview[] = [];
  let page = "";
  let average: number | null = null, total: number | null = null;
  do {
    const qs = new URLSearchParams({ pageSize: "50", orderBy: "updateTime desc", ...(page ? { pageToken: page } : {}) });
    const r = await gget<{ reviews?: GbpApiReview[]; averageRating?: number; totalReviewCount?: number; nextPageToken?: string }>("google-business", `https://mybusiness.googleapis.com/v4/${location}/reviews?${qs}`);
    out.push(...(r.reviews ?? []));
    average = r.averageRating ?? average; total = r.totalReviewCount ?? total;
    page = r.nextPageToken ?? "";
  } while (page && out.length < max);
  return { reviews: out.map((r) => ({ ...r, rating: STARS[r.starRating ?? ""] ?? 0 })), average, total };
}

/** Posts (or replaces) the public reply to a review. */
export async function gbpReply(reviewName: string, comment: string) {
  return gget<{ comment?: string; updateTime?: string }>("google-business", `https://mybusiness.googleapis.com/v4/${reviewName}/reply`, { method: "PUT", json: { comment } });
}

const METRICS = ["BUSINESS_IMPRESSIONS_DESKTOP_MAPS", "BUSINESS_IMPRESSIONS_DESKTOP_SEARCH", "BUSINESS_IMPRESSIONS_MOBILE_MAPS", "BUSINESS_IMPRESSIONS_MOBILE_SEARCH",
  "CALL_CLICKS", "WEBSITE_CLICKS", "BUSINESS_DIRECTION_REQUESTS", "BUSINESS_BOOKINGS"] as const;
type DatedValue = { date: { year: number; month: number; day: number }; value?: string };

/** Daily views and actions for a location (locationId is the number after locations/). */
export async function gbpDailyMetrics(locationId: string, start: string, end: string) {
  const [sy, sm, sd] = start.split("-").map(Number), [ey, em, ed] = end.split("-").map(Number);
  const qs = new URLSearchParams();
  for (const m of METRICS) qs.append("dailyMetrics", m);
  Object.entries({ "dailyRange.start_date.year": sy, "dailyRange.start_date.month": sm, "dailyRange.start_date.day": sd, "dailyRange.end_date.year": ey, "dailyRange.end_date.month": em, "dailyRange.end_date.day": ed })
    .forEach(([k, v]) => qs.set(k, String(v)));
  const r = await gget<{ multiDailyMetricTimeSeries?: { dailyMetricTimeSeries?: { dailyMetric: string; timeSeries?: { datedValues?: DatedValue[] } }[] }[] }>(
    "google-business", `https://businessprofileperformance.googleapis.com/v1/locations/${locationId}:fetchMultiDailyMetricsTimeSeries?${qs}`);
  const days = new Map<string, Record<string, number>>();
  for (const group of r.multiDailyMetricTimeSeries ?? []) for (const s of group.dailyMetricTimeSeries ?? []) for (const v of s.timeSeries?.datedValues ?? []) {
    const key = `${v.date.year}-${String(v.date.month).padStart(2, "0")}-${String(v.date.day).padStart(2, "0")}`;
    const row = days.get(key) ?? {};
    row[s.dailyMetric] = (row[s.dailyMetric] ?? 0) + (Number(v.value) || 0);
    days.set(key, row);
  }
  return [...days.entries()].map(([d, m]) => {
    const searchViews = (m.BUSINESS_IMPRESSIONS_DESKTOP_SEARCH ?? 0) + (m.BUSINESS_IMPRESSIONS_MOBILE_SEARCH ?? 0);
    const mapsViews = (m.BUSINESS_IMPRESSIONS_DESKTOP_MAPS ?? 0) + (m.BUSINESS_IMPRESSIONS_MOBILE_MAPS ?? 0);
    return { date: d, views: searchViews + mapsViews, searchViews, mapsViews, calls: m.CALL_CLICKS ?? 0, websiteClicks: m.WEBSITE_CLICKS ?? 0, directions: m.BUSINESS_DIRECTION_REQUESTS ?? 0, bookings: m.BUSINESS_BOOKINGS ?? 0 };
  });
}
