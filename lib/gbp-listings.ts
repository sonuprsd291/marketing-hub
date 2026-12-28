import "server-only";
import type { Client } from "./db";
import { LISTING_SITES, listingResult, type Listing } from "./gbp-items-rules";
import { gbpEditable } from "./integrations/google-business";
import { placeOf, profilePlaces } from "./gbp-profile";
import { cleanWebsite } from "./gbp-profile-rules";
import { safeFetch } from "./safe-fetch";
import { getSetting, setSetting } from "./settings";

/** Where each branch is listed besides Google, and whether those pages show the same phone number. Public business details only. */
type Saved = Record<string, Record<string, Listing>>;
const key = (clientId: string) => `gbp_listings:${clientId}`;
async function read(clientId: string): Promise<Saved> { try { const v = JSON.parse((await getSetting(key(clientId))) ?? "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; } }
export async function listingsOf(clientId: string) {
  const [saved, places] = await Promise.all([read(clientId), profilePlaces(clientId)]);
  return places.map((p) => ({ id: p.id, label: p.short, sites: LISTING_SITES.map((s) => ({ ...s, ...(saved[p.id]?.[s.id] ?? { url: "" }) } as (typeof LISTING_SITES)[number] & Listing)) }));
}
/** Saves the links of one branch and reads each page once to compare the phone number. */
export async function saveListings(c: Client, location: string, rows: { site: string; url: string; skip: boolean }[]) {
  await placeOf(c.id, location);
  const phone = await gbpEditable(location).then((r) => r.phoneNumbers?.primaryPhone ?? "").catch(() => "");
  const checked = await Promise.all(rows.filter((r) => LISTING_SITES.some((s) => s.id === r.site)).map(async (r): Promise<[string, Listing]> => {
    if (!r.url.trim()) return [r.site, { url: "", ...(r.skip ? { skip: true } : {}) }];
    const url = cleanWebsite(r.url);
    let result: Listing["result"] = "unread";
    try { const res = await safeFetch(url, { signal: AbortSignal.timeout(12000), headers: { "user-agent": "MarketingHubAudit/1.0 (+listing check)" } }); if (res.ok) result = listingResult((await res.text()).slice(0, 1_500_000), phone); } catch { /* many listing sites turn apps away */ }
    return [r.site, { url, result, at: new Date().toISOString() }];
  }));
  await setSetting(key(c.id), JSON.stringify({ ...(await read(c.id)), [location]: Object.fromEntries(checked) }));
}
