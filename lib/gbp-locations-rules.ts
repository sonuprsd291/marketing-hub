/*
 * One client, several Google Business Profile locations (branches).
 * The main location stays in the link's plain fields (location, title, address, review link), so everything that
 * reads one location keeps working. When there is more than one, `locations` holds them all as JSON, main first.
 * Pure: no server imports, so scripts/test-gbp-locations.mjs can load it.
 */

import { daysAgo, indiaDay, prettyDate, type Range } from "./dates";
import { unreadDays } from "./read-days-rules";

export type GbpPlace = {
  /** accounts/{a}/locations/{l} */
  location: string; title: string; address: string;
  placeId?: string; mapsUri?: string; newReviewUri?: string;
  /** Google's lifetime figures from the last sync */
  rating?: string; reviewCount?: string;
  /** Why this branch didn't load last time */
  error?: string;
};
type Config = Record<string, string>;

const KEYS = ["location", "title", "address", "placeId", "mapsUri", "newReviewUri", "rating", "reviewCount", "error"] as const;
export const LOCATION_NAME = /^accounts\/[^/]+\/locations\/[^/]+$/;
export const MAX_LOCATIONS = 50;

/** The bare location id, used to key the daily numbers. */
export const locationId = (name: string) => name.split("/locations/")[1]?.split("/")[0] ?? "";
/** The location a review belongs to: accounts/…/locations/…/reviews/… → accounts/…/locations/… */
export const reviewLocation = (reviewName: string) => reviewName.split("/reviews/")[0];

function clean(v: unknown): GbpPlace | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>, out: Config = {};
  for (const k of KEYS) if (typeof o[k] === "string" && o[k]) out[k] = o[k] as string;
  return LOCATION_NAME.test(out.location ?? "") ? { ...out, location: out.location, title: out.title ?? out.location, address: out.address ?? "" } : null;
}

/** Every linked location, main first. Empty when nothing is linked. */
export function placesOf(config: Config | null | undefined): GbpPlace[] {
  if (!config?.location) return [];
  let all: GbpPlace[] = [];
  try { const v: unknown = JSON.parse(config.locations ?? "[]"); if (Array.isArray(v)) all = v.map(clean).filter((p) => p !== null); } catch {}
  const main = all.find((p) => p.location === config.location) ?? clean(config);
  if (!main) return [];
  const seen = new Set<string>();
  return [main, ...all].filter((p) => !seen.has(p.location) && seen.add(p.location));
}

/** The link's config for these locations; the first is the main one. */
export function configOf(places: GbpPlace[]): Config {
  const [main] = places;
  if (!main) throw new Error("Tick at least one location.");
  const plain = Object.fromEntries(KEYS.filter((k) => main[k]).map((k) => [k, main[k]!]));
  return places.length > 1 ? { ...plain, locations: JSON.stringify(places) } : plain;
}

/** Apply a new selection: the current main stays main while it is still picked, and known figures are kept. */
export function pickPlaces(current: GbpPlace[], picked: GbpPlace[]): GbpPlace[] {
  const old = new Map(current.map((p) => [p.location, p]));
  const next = picked.map((p) => ({ ...old.get(p.location), ...p }));
  const main = next.find((p) => p.location === current[0]?.location);
  return main ? [main, ...next.filter((p) => p !== main)] : next;
}

/** Put one linked location first. */
export function withMain(places: GbpPlace[], location: string): GbpPlace[] {
  const main = places.find((p) => p.location === location);
  if (!main) throw new Error("That location isn't linked to this client.");
  return [main, ...places.filter((p) => p !== main)];
}

/** Short place name: the city, widened to the left until no two branches share it ("Dadar, Mumbai", "Thane West, Mumbai"). */
export function placeNames(places: Pick<GbpPlace, "location" | "address">[]): Map<string, string> {
  const parts = places.map((p) => { const a = p.address.split(",").map((x) => x.trim()).filter(Boolean); return a.length > 1 ? a.slice(0, -1) : a; });
  const take = (a: string[], n: number) => a.slice(-n).join(", ");
  const out = new Map<string, string>();
  places.forEach((p, i) => {
    let n = 1;
    while (n < parts[i].length && parts.some((q, j) => j !== i && take(q, n) === take(parts[i], n))) n++;
    out.set(p.location, take(parts[i], n));
  });
  return out;
}

/** "NSS Laptop Service Center · Dadar, Mumbai" for each location; just the title when there is one location or no address. */
export function placeLabels(places: GbpPlace[]): Map<string, string> {
  const names = placeNames(places);
  return new Map(places.map((p) => { const n = names.get(p.location); return [p.location, places.length > 1 && n ? `${p.title} · ${n}` : p.title]; }));
}

type ReviewLink = { config: Config; lastSyncAt: Date | null; lastError: string | null };
/** "No reviews" is a result only once every location was read, which the daily sync does. Before that it is unknown, not 0, and this says why. Null once they were read. */
export function reviewsUnread(link: ReviewLink): string | null {
  const places = placesOf(link.config), unread = places.filter((p) => !p.reviewCount && (p.error || !link.lastSyncAt));
  if (places.length && !unread.length) return null;
  return unread.length < places.length ? `Reviews could not be read for ${unread.length} of ${places.length} branches` : unread.some((p) => p.error) || link.lastError ? "Reviews could not be read" : "Reviews have not been read yet";
}
/** The day of the last full sync, when some of these days (yesterday, if not given) came after it. Null when the sync is up to date. */
export function reviewsBehind(link: Pick<ReviewLink, "lastSyncAt">, r: Range = { start: daysAgo(1), end: daysAgo(1) }): string | null {
  const to = link.lastSyncAt && indiaDay(link.lastSyncAt);
  return to && unreadDays(r, { from: null, to }).late ? to : null;
}
/** Why newer reviews can be missing from a list or a count: the last full sync is too old, or a branch did not load. Null when they are all here. */
export function reviewsLate(link: ReviewLink): string | null {
  const day = reviewsBehind(link), places = placesOf(link.config), failed = places.filter((p) => p.error).length;
  return day ? `Last full sync: ${prettyDate(day)}. Newer reviews can be missing` : failed && places.length > 1 ? `${failed} of ${places.length} branches did not load fully. Newer reviews can be missing` : null;
}

/** The same for the days of a client report, in words the client can read. Null when every location was read to the end of them. */
export function reviewsMissing(link: ReviewLink, r: Range): string | null {
  const day = reviewsBehind(link, r), places = placesOf(link.config), failed = places.filter((p) => p.error).length;
  return reviewsUnread(link) ?? (day ? `Reviews after ${prettyDate(day)} can be missing` : failed && places.length > 1 ? `Newer reviews can be missing for ${failed} of ${places.length} branches` : null);
}

/** Google's lifetime rating over all locations, weighted by how many reviews each has. */
export function lifetimeRating(places: Pick<GbpPlace, "rating" | "reviewCount">[]): { avg: number; n: number } | null {
  let n = 0, sum = 0;
  for (const p of places) { const c = Number(p.reviewCount), r = Number(p.rating); if (c > 0 && r > 0) { n += c; sum += c * r; } }
  return n ? { avg: sum / n, n } : null;
}
