/*
 * Google Maps ranking grid: one search checked from 49 spots around a branch, and who shows above it.
 * Pure: no server imports, so scripts/test-map-grid.mjs can load it.
 */

export const GRID = 7;
export const POINTS = GRID * GRID;
/** Searches tracked per branch, and days between automatic checks. */
export const MAX_MAP_KEYWORDS = 10, MAP_EVERY_DAYS = 7;
/** How far the grid reaches from the branch, each way. */
export const REACH_KM = [2, 5, 10, 20] as const;
/** Places read at each spot; below this the branch counts as not found. DataForSEO bills per 100, so this doesn't change the cost. */
export const MAP_DEPTH = 20;
/** DataForSEO's standard-queue price per spot, and for one immediate lookup (US dollars). Guards the limit; the real charge is what gets recorded. */
export const MAP_PRICE_USD = 0.0006, MAP_LIVE_PRICE_USD = 0.002;
export const keywordCost = (keywords: number) => Math.round(keywords * POINTS * MAP_PRICE_USD * 10_000) / 10_000;
/** Weekly checks come to about 4.35 a month. */
export const monthlyMapCost = (keywords: number) => keywordCost(keywords) * 4.35;
/** Whole searches that still fit under the limit. */
export const mapChecksAllowed = (spentUsd: number, capUsd: number, wanted: number) => (capUsd <= 0 ? 0 : Math.max(0, Math.min(wanted, Math.floor((capUsd - spentUsd) / keywordCost(1) + 1e-9))));

export type LatLng = { lat: number; lng: number };
const round = (n: number) => Math.round(n * 1e6) / 1e6;
const valid = (lat: number, lng: number): LatLng | null => (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 85 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0) ? { lat: round(lat), lng: round(lng) } : null);

/** "28.6139, 77.2090" or a full Google Maps link. In a link the pin (!3d…!4d…) beats the middle of the view (@…). */
export function parseCoords(raw: unknown): LatLng | null {
  const s = String(raw ?? "").trim(), n = "(-?\\d{1,3}(?:\\.\\d+)?)";
  const m = new RegExp(`!3d${n}!4d${n}`).exec(s) ?? new RegExp(`@${n},${n}`).exec(s) ?? new RegExp(`^${n}\\s*,\\s*${n}$`).exec(s);
  return m ? valid(Number(m[1]), Number(m[2])) : null;
}

/** The 49 spots, row by row from the north-west corner; the branch is the middle one. */
export function gridPoints(c: LatLng, reachKm: number): LatLng[] {
  const half = (GRID - 1) / 2, step = reachKm / half, perLng = 111.32 * Math.cos((c.lat * Math.PI) / 180);
  return Array.from({ length: POINTS }, (_, i) => ({ lat: round(c.lat + ((half - Math.floor(i / GRID)) * step) / 110.574), lng: round(c.lng + (((i % GRID) - half) * step) / perLng) }));
}
const DIRECTIONS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"] as const;
type Direction = (typeof DIRECTIONS)[number];
function direction(i: number): Direction | null {
  const half = (GRID - 1) / 2, up = half - Math.floor(i / GRID), right = (i % GRID) - half;
  return up || right ? DIRECTIONS[Math.round(((Math.atan2(right, up) * 180) / Math.PI + 360) / 45) % 8] : null;
}
/** "2.4 km north-east" */
export function spotName(i: number, reachKm: number): string {
  const half = (GRID - 1) / 2, d = direction(i);
  if (!d) return "at the branch";
  return `${(Math.hypot(half - Math.floor(i / GRID), (i % GRID) - half) * (reachKm / half)).toFixed(1)} km ${d}`;
}

/** The task tag carries what is needed to store the answer, as live positions do. */
export const mapTag = (scanId: string, point: number) => `hubmap:${scanId}:${point}`;
export function parseMapTag(tag: unknown): { scanId: string; point: number } | null {
  const m = /^hubmap:([0-9a-f-]{36}):(\d{1,2})$/i.exec(String(tag ?? ""));
  return m && Number(m[2]) < POINTS ? { scanId: m[1], point: Number(m[2]) } : null;
}

export type MapItem = { type?: string; rank_group?: number; title?: string; place_id?: string; category?: string | null; rating?: { value?: number | null; votes_count?: number | null } | null; latitude?: number | null; longitude?: number | null };
export type MapPlace = { id: string; name: string; rank: number; rating: number | null; reviews: number | null; category: string | null };
const figure = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** One spot's answer: the branch's place among the unpaid results, and the top three. */
export function readSpot(items: MapItem[] | null | undefined, placeId: string): { rank: number | null; top: MapPlace[] } {
  const places = (items ?? []).filter((i) => i.type === "maps_search" && i.place_id && i.rank_group).sort((a, b) => a.rank_group! - b.rank_group!)
    .map((i) => ({ id: i.place_id!, name: String(i.title ?? "").slice(0, 200), rank: i.rank_group!, rating: figure(i.rating?.value), reviews: figure(i.rating?.votes_count), category: i.category ? String(i.category).slice(0, 100) : null }));
  return { rank: places.find((p) => p.id === placeId)?.rank ?? null, top: places.slice(0, 3) };
}
/** Where a place is, when a results page lists it. */
export function findPlace(items: MapItem[] | null | undefined, placeId: string): LatLng | null {
  const i = (items ?? []).find((x) => x.place_id === placeId);
  return i ? valid(Number(i.latitude ?? NaN), Number(i.longitude ?? NaN)) : null;
}

export type Spot = { point: number; rank: number | null; top: MapPlace[] };
export type Band = "top" | "near" | "low" | "none";
export const bandOf = (rank: number | null): Band => (rank === null ? "none" : rank <= 3 ? "top" : rank <= 10 ? "near" : "low");

/** The scan in numbers, and the side where the branch is weakest (only when one side is clearly worse). */
export function scanSummary(spots: Spot[]) {
  const n = spots.length, top3 = spots.filter((s) => bandOf(s.rank) === "top").length, found = spots.filter((s) => s.rank !== null).length;
  const side = new Map<Direction, number[]>();
  for (const s of spots) { const d = direction(s.point); if (d) side.set(d, [...(side.get(d) ?? []), s.rank ?? MAP_DEPTH + 1]); }
  const avg = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const sides = [...side].map(([d, v]) => ({ d, avg: avg(v) })).sort((a, b) => b.avg - a.avg), all = n ? avg(spots.map((s) => s.rank ?? MAP_DEPTH + 1)) : 0;
  return { n, top3, found, weakest: n === POINTS && sides[0] && sides[0].avg - all >= 3 ? sides[0].d : null };
}

export type Rival = MapPlace & { spots: number };
/** Other businesses in the top three, by how many spots they hold. The client's own branches are not rivals. */
export function rivalsOf(spots: Spot[], own: string[], max = 3): Rival[] {
  const by = new Map<string, Rival>();
  for (const s of spots) for (const p of s.top) {
    if (own.includes(p.id)) continue;
    const r = by.get(p.id);
    if (r) { r.spots++; r.rank = Math.min(r.rank, p.rank); } else by.set(p.id, { ...p, spots: 1 });
  }
  return [...by.values()].sort((a, b) => b.spots - a.spots || a.rank - b.rank || (b.reviews ?? 0) - (a.reviews ?? 0)).slice(0, max);
}

export type Standing = { rating: number | null; reviews: number | null; category: string | null };
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
const middle = (v: number[]) => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** What the leaders have that this branch doesn't. Only clear gaps, and never a promise that closing one lifts the ranking. */
export function gapsOf(you: Standing, rivals: Rival[]): string[] {
  const out: string[] = [], reviews = rivals.map((r) => r.reviews).filter((v) => v !== null), ratings = rivals.map((r) => r.rating).filter((v) => v !== null);
  if (reviews.length && you.reviews !== null) { const m = Math.round(middle(reviews)); if (m >= you.reviews * 1.5 && m - you.reviews >= 10) out.push(`Reviews: they typically have ${m.toLocaleString("en-IN")}, this branch has ${you.reviews.toLocaleString("en-IN")}. Ask every happy customer for one.`); }
  if (ratings.length && you.rating !== null && middle(ratings) - you.rating >= 0.3) out.push(`Rating: they typically have ${middle(ratings).toFixed(1)}★, this branch has ${you.rating.toFixed(1)}★. Reply to low reviews and fix what they mention.`);
  const cats = new Map<string, { name: string; n: number }>();
  for (const r of rivals) if (r.category) { const k = plain(r.category), c = cats.get(k); cats.set(k, { name: c?.name ?? r.category, n: (c?.n ?? 0) + 1 }); }
  const lead = [...cats.values()].sort((a, b) => b.n - a.n)[0];
  if (lead && lead.n >= 2 && you.category && plain(you.category) !== plain(lead.name)) out.push(`Main category: ${lead.n} of ${rivals.length} use “${lead.name}”, this branch uses “${you.category}”. Change it only if theirs describes the business better.`);
  return out;
}

export type ScanMeta = { id: string; date: string; expected: number; got: number; createdAt: Date };
/** Every answer in, or three days on: DataForSEO lists finished checks for three days, so what is missing by then won't come. */
export const settled = (s: ScanMeta, now: Date) => s.got >= s.expected || now.getTime() - s.createdAt.getTime() > 3 * 86400000;
/** The scan to show (the one asked for, else the newest that is finished, else the newest) and the settled one before it. Newest first. */
export function pickScan<T extends ScanMeta>(scans: T[], asked: string | undefined, now: Date): { shown: T | null; before: T | null; running: T | null } {
  const usable = scans.filter((s) => settled(s, now) && s.got > 0), shown = scans.find((s) => s.date === asked) ?? usable[0] ?? scans[0] ?? null;
  return { shown, before: shown ? usable.find((s) => s.date < shown.date) ?? null : null, running: scans.find((s) => !settled(s, now)) ?? null };
}

/** Searches typed one per line (or comma-separated), tidied; ones DataForSEO would refuse are left out. */
export function cleanMapKeywords(raw: string): string[] {
  return [...new Set(raw.split(/[\n,]/).map((k) => k.replace(/\s+/g, " ").trim().toLowerCase()).filter((k) => k.length >= 2 && k.length <= 80 && k.split(" ").length <= 10 && !/[!@%^()={};~`<>?\\|]/.test(k)))];
}
/** The profile's own top searches worth tracking: not tracked yet, and not the business's name. */
export function suggestMapKeywords(searches: string[], tracked: string[], names: string[], max = 6): string[] {
  const squash = (s: string) => plain(s).replace(/ /g, ""), brands = names.map((n) => squash(plain(n).split(" ").slice(0, 2).join(" "))).filter((b) => b.length >= 5);
  return cleanMapKeywords(searches.join("\n")).filter((k) => !tracked.includes(k) && !brands.some((b) => squash(k).includes(b))).slice(0, max);
}
