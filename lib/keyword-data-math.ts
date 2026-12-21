/** Search volume (Google Ads Keyword Planner) and live Google positions (DataForSEO). Pure: no server imports, so it can be unit-tested. */

export type KeywordDataConfig = {
  /** Google Ads account (not a manager) used for Keyword Planner volumes. Empty = use each client's own Ads account. */
  plannerCustomerId: string;
  /** Google geo target ID; DataForSEO uses the same codes. 2356 = India. */
  locationCode: number;
  /** Two-letter language code, e.g. "en". */
  languageCode: string;
  dataforseoLogin: string;
  dataforseoPassword: string;
  /** DataForSEO is paid: it runs only while this is on. Off by default; saved logins stay so it can be turned back on. */
  dataforseoOn: boolean;
  /** Stop live checks for the rest of the month once DataForSEO spend reaches this (US dollars). */
  monthlyCapUsd: number;
  /** How many Google results to read per keyword (10–100). Deeper costs more. */
  depth: number;
  /** Live checks read the phone results page by default: most searches in India are on phones. */
  device: SerpDevice;
  /** Per-client monthly limit (US dollars) inside the overall one, so one big client can't use it up for everyone. 0 = no separate limit. */
  clientCapUsd: number;
  /** Main keywords are checked daily; the rest every this many days (or sooner when Search Console shows a move). 1 = all daily. */
  otherEveryDays: number;
};
export type SerpDevice = "mobile" | "desktop";

export const KEYWORD_DATA_DEFAULTS: KeywordDataConfig = { plannerCustomerId: "", locationCode: 2356, languageCode: "en", dataforseoLogin: "", dataforseoPassword: "", dataforseoOn: false, monthlyCapUsd: 10, depth: 30, device: "mobile", clientCapUsd: 0, otherEveryDays: 7 };

export const LOCATIONS: { code: number; label: string }[] = [
  { code: 2356, label: "India" }, { code: 2840, label: "United States" }, { code: 2826, label: "United Kingdom" }, { code: 2784, label: "United Arab Emirates" }, { code: 2036, label: "Australia" }, { code: 2124, label: "Canada" },
];
/** Google Ads language constants for the languages DataForSEO and Keyword Planner both support. */
export const LANGUAGES: Record<string, { label: string; googleId: number }> = {
  en: { label: "English", googleId: 1000 }, hi: { label: "Hindi", googleId: 1023 }, mr: { label: "Marathi", googleId: 1101 }, ta: { label: "Tamil", googleId: 1130 },
  te: { label: "Telugu", googleId: 1131 }, bn: { label: "Bengali", googleId: 1056 }, gu: { label: "Gujarati", googleId: 1072 }, kn: { label: "Kannada", googleId: 1086 },
};

const num = (v: unknown, d: number) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
/** Cleans a saved or submitted config: digits-only account ID, known language, cap and depth within limits. */
export function cleanKeywordConfig(raw: Partial<Record<keyof KeywordDataConfig, unknown>>): KeywordDataConfig {
  const d = KEYWORD_DATA_DEFAULTS, lang = String(raw.languageCode ?? d.languageCode).toLowerCase();
  return {
    plannerCustomerId: String(raw.plannerCustomerId ?? "").replace(/\D/g, "").slice(0, 10),
    locationCode: Math.max(1, Math.round(num(raw.locationCode, d.locationCode))),
    languageCode: LANGUAGES[lang] ? lang : d.languageCode,
    dataforseoLogin: String(raw.dataforseoLogin ?? "").trim().slice(0, 200),
    dataforseoPassword: String(raw.dataforseoPassword ?? "").trim().slice(0, 200),
    dataforseoOn: raw.dataforseoOn === true || raw.dataforseoOn === "on" || raw.dataforseoOn === "1",
    monthlyCapUsd: Math.min(1000, Math.max(0, Math.round(num(raw.monthlyCapUsd, d.monthlyCapUsd) * 100) / 100)),
    depth: Math.min(100, Math.max(10, Math.round(num(raw.depth, d.depth) / 10) * 10)),
    device: raw.device === "desktop" ? "desktop" : "mobile",
    clientCapUsd: Math.min(1000, Math.max(0, Math.round(num(raw.clientCapUsd, d.clientCapUsd) * 100) / 100)),
    otherEveryDays: Math.min(30, Math.max(1, Math.round(num(raw.otherEveryDays, d.otherEveryDays)))),
  };
}
/** DataForSEO may be called: a login is saved and it is switched on (a config without the switch, e.g. a bare login, counts as on). */
export const dataforseoReady = (c: Pick<KeywordDataConfig, "dataforseoLogin" | "dataforseoPassword"> & { dataforseoOn?: boolean }) => Boolean(c.dataforseoLogin && c.dataforseoPassword && c.dataforseoOn !== false);
/** A login is saved, whether or not DataForSEO is switched on. */
export const dataforseoSaved = (c: Pick<KeywordDataConfig, "dataforseoLogin" | "dataforseoPassword">) => Boolean(c.dataforseoLogin && c.dataforseoPassword);

// ─── Keyword Planner ────────────────────────────────────
export type PlannerMetrics = { avgMonthlySearches?: string | number; competition?: string; competitionIndex?: string | number; lowTopOfPageBidMicros?: string | number; highTopOfPageBidMicros?: string | number; monthlySearchVolumes?: { year?: string | number; month?: string; monthlySearches?: string | number }[] };
export type PlannerResult = { text?: string; closeVariants?: string[]; keywordMetrics?: PlannerMetrics };
export type Volume = { keyword: string; searches: number | null; competition: "low" | "medium" | "high" | null; competitionIndex: number | null; lowBid: number | null; highBid: number | null; trend: number[] };

const MONTHS = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];
const micros = (v: unknown) => v === undefined || v === null || v === "" ? null : Math.round(Number(v) / 10_000) / 100;
const int = (v: unknown) => v === undefined || v === null || v === "" || !Number.isFinite(Number(v)) ? null : Math.round(Number(v));

/** Keyword Planner historical metrics → one row per requested keyword. Close variants (e.g. plurals) share their group's numbers. */
export function parseVolumes(results: PlannerResult[], requested: string[], norm: (s: string) => string): Volume[] {
  const by = new Map<string, Volume>();
  for (const r of results) {
    const m = r.keywordMetrics ?? {}, comp = String(m.competition ?? "").toLowerCase();
    const trend = [...(m.monthlySearchVolumes ?? [])]
      .map((x) => ({ k: Number(x.year) * 12 + MONTHS.indexOf(String(x.month)), v: int(x.monthlySearches) ?? 0 }))
      .filter((x) => Number.isFinite(x.k)).sort((a, b) => a.k - b.k).slice(-12).map((x) => x.v);
    const row = { searches: int(m.avgMonthlySearches), competition: (["low", "medium", "high"].includes(comp) ? comp : null) as Volume["competition"], competitionIndex: int(m.competitionIndex), lowBid: micros(m.lowTopOfPageBidMicros), highBid: micros(m.highTopOfPageBidMicros), trend };
    for (const t of [r.text, ...(r.closeVariants ?? [])]) if (t) { const k = norm(t); if (!by.has(k)) by.set(k, { keyword: k, ...row }); }
  }
  // Keywords Google returned nothing for are saved as "no data" so they aren't asked for again every day.
  return requested.map((k) => by.get(k) ?? { keyword: k, searches: null, competition: null, competitionIndex: null, lowBid: null, highBid: null, trend: [] });
}

// ─── DataForSEO search volume (fallback when Google refuses Keyword Planner) ───
/** Live Google Ads search volume, per request of up to 1,000 keywords (US dollars). The real charged cost is what gets recorded. */
export const VOLUME_PRICE_PER_REQUEST_USD = 0.075;
/** DataForSEO rejects keywords over 80 characters or 10 words, or with these symbols. */
export const dfsKeywordOk = (k: string) => k.length > 0 && k.length <= 80 && k.split(" ").length <= 10 && !/[,!@%^()={};~`<>?\\|]/.test(k);

export type DfsVolumeResult = { keyword?: string; search_volume?: number | null; competition?: string | null; competition_index?: number | null; low_top_of_page_bid?: number | null; high_top_of_page_bid?: number | null; monthly_searches?: { year?: number; month?: number; search_volume?: number | null }[] | null };
/** DataForSEO search volume results → one row per requested keyword, same shape as Keyword Planner's. */
export function parseDfsVolumes(results: DfsVolumeResult[], requested: string[], norm: (s: string) => string): Volume[] {
  const by = new Map<string, Volume>();
  for (const r of results) {
    if (!r.keyword) continue;
    const comp = String(r.competition ?? "").toLowerCase();
    const trend = [...(r.monthly_searches ?? [])].filter((x) => x.year && x.month).sort((a, b) => a.year! * 12 + a.month! - (b.year! * 12 + b.month!)).slice(-12).map((x) => int(x.search_volume) ?? 0);
    const bid = (v: unknown) => v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100;
    const k = norm(r.keyword);
    if (!by.has(k)) by.set(k, { keyword: k, searches: int(r.search_volume), competition: (["low", "medium", "high"].includes(comp) ? comp : null) as Volume["competition"], competitionIndex: int(r.competition_index), lowBid: bid(r.low_top_of_page_bid), highBid: bid(r.high_top_of_page_bid), trend });
  }
  return requested.map((k) => by.get(k) ?? { keyword: k, searches: null, competition: null, competitionIndex: null, lowBid: null, highBid: null, trend: [] });
}

/** Google refused Keyword Planner itself (access level or account), as opposed to a passing network problem. */
export const plannerRefused = (e: unknown) => /\b(401|403)\b|permission|not allowed|PERMISSION_DENIED|DEVELOPER_TOKEN|access level/i.test(e instanceof Error ? e.message : String(e));

/** Keywords whose volume is missing or older than `days`, most important first, at most `max`. */
export function staleKeywords(wanted: string[], saved: { keyword: string; updatedAt: Date }[], now: Date, days = 28, max = 1000): string[] {
  const at = new Map(saved.map((s) => [s.keyword, s.updatedAt.getTime()]));
  const cutoff = now.getTime() - days * 86_400_000;
  return [...new Set(wanted)].filter((k) => (at.get(k) ?? 0) < cutoff).slice(0, max);
}

/** Short volume label: 0, 40, 1.2K, 33K, 1.5M. */
export function volumeLabel(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${n < 10_000 ? Math.round(n / 100) / 10 : Math.round(n / 1000)}K`;
  return `${Math.round(n / 100_000) / 10}M`;
}

// ─── DataForSEO live positions ──────────────────────────
/** Standard queue price per 10 results (US dollars). The real cost DataForSEO returns is what gets recorded; this only guards the cap. */
export const PRICE_PER_PAGE_USD = 0.0006;
export const estimateCost = (checks: number, depth: number) => Math.round(checks * Math.ceil(depth / 10) * PRICE_PER_PAGE_USD * 10_000) / 10_000;

/** How many keyword checks still fit this month: zero once the cap is reached. */
export function checksAllowed(spentUsd: number, capUsd: number, depth: number, wanted: number): number {
  const perCheck = estimateCost(1, depth);
  if (capUsd <= 0 || perCheck <= 0) return 0;
  return Math.max(0, Math.min(wanted, Math.floor((capUsd - spentUsd) / perCheck + 1e-9)));
}

/** Search Console move (places) that brings a keyword's live check forward. */
export const LIVE_MOVE_TRIGGER = 3;
export type LiveCandidate = { id: string; main: boolean; lastLive: string | null; moved: number | null };
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
/**
 * Which keywords get a live check today: main keywords daily; the rest when never checked, when their last check is
 * `everyDays` old, or when Search Console moved them by LIVE_MOVE_TRIGGER+ places. Main first, then the longest unchecked.
 */
export function dueLiveChecks(kws: LiveCandidate[], today: string, everyDays: number): string[] {
  const due = kws.filter((k) => {
    if (k.lastLive === today) return false;
    if (k.main || everyDays <= 1 || !k.lastLive) return true;
    return daysBetween(k.lastLive, today) >= everyDays || (k.moved != null && Math.abs(k.moved) >= LIVE_MOVE_TRIGGER);
  });
  return due.sort((a, b) => Number(b.main) - Number(a.main) || (a.lastLive ?? "").localeCompare(b.lastLive ?? "")).map((k) => k.id);
}
/** Rough monthly live-check cost: main keywords daily, the rest every `everyDays` days. */
export function monthlyLiveCost(main: number, other: number, everyDays: number, depth: number) {
  return estimateCost(main * 30 + other * Math.ceil(30 / Math.max(1, everyDays)), depth);
}

/** Task tag carries everything needed to store the result later, so nothing has to be kept while DataForSEO works. */
export const serpTag = (keywordId: string, date: string) => `hub:${keywordId}:${date}`;
export function parseSerpTag(tag: unknown): { keywordId: string; date: string } | null {
  const m = /^hub:([0-9a-f-]{36}):(\d{4}-\d{2}-\d{2})$/i.exec(String(tag ?? ""));
  return m ? { keywordId: m[1], date: m[2] } : null;
}

export const hostOf = (u: string | null | undefined) => {
  const s = String(u ?? "").trim();
  if (!s) return "";
  try { return new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
};

export type SerpItem = { type?: string; rank_group?: number; rank_absolute?: number; domain?: string; url?: string };
/** The client's best organic position in a results page, or null when the site isn't in the results read. Subdomains count (blog.site.com). */
export function sitePosition(items: SerpItem[] | null | undefined, website: string | null | undefined): { position: number; url: string } | null {
  const host = hostOf(website);
  if (!host) return null;
  let best: { position: number; url: string } | null = null;
  for (const it of items ?? []) {
    if (it.type !== "organic" || !it.rank_group) continue;
    const d = hostOf(it.domain || it.url);
    if (d !== host && !d.endsWith(`.${host}`)) continue;
    if (!best || it.rank_group < best.position) best = { position: it.rank_group, url: it.url ?? "" };
  }
  return best;
}

/** Map pack place of the client (by website) and whether Google showed an AI Overview, from the same results page. */
export function serpFeatures(items: SerpItem[] | null | undefined, website: string | null | undefined): { localPack: number | null; aiOverview: boolean } {
  const host = hostOf(website);
  let localPack: number | null = null, aiOverview = false;
  for (const it of items ?? []) {
    if (it.type === "ai_overview") aiOverview = true;
    if (it.type !== "local_pack" || !host) continue;
    const d = hostOf(it.domain || it.url);
    if ((d === host || d.endsWith(`.${host}`)) && it.rank_group && (localPack === null || it.rank_group < localPack)) localPack = it.rank_group;
  }
  return { localPack, aiOverview };
}

/**
 * DataForSEO place name, e.g. "Mumbai,Maharashtra,India" (city, state, country). Spaces after commas are dropped.
 * Blank or malformed = null, and the agency's country is used instead.
 */
export function cleanSerpLocation(raw: unknown): string | null {
  const parts = String(raw ?? "").split(",").map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (parts.length < 2 || parts.length > 4 || parts.some((p) => p.length > 60 || !/^[\p{L}\p{M}0-9 .'&()-]+$/u.test(p))) return null;
  return parts.join(",");
}

export type LivePoint = { date: string; position: number | null };
/**
 * A clear live drop: the middle of the last 3 checks vs the middle of 3 checks about a week earlier
 * (one bad day on Google is ignored). Was on page 1–2; lost 5+ places, fell off page 1, or left the results read.
 */
export function liveDrop(points: LivePoint[], depth: number): { previous: number; current: number | null } | null {
  const sorted = [...points].sort((a, b) => b.date.localeCompare(a.date));
  if (sorted.length < 6) return null;
  const pos = (p: LivePoint) => p.position ?? depth + 1;
  const mid = (ps: LivePoint[]) => ps.map(pos).sort((a, b) => a - b)[1];
  const latest = sorted.slice(0, 3);
  const weekAgo = new Date(new Date(`${latest[0].date}T00:00:00Z`).getTime() - 7 * 86_400_000).toISOString().slice(0, 10);
  const before = sorted.filter((p) => p.date <= weekAgo).slice(0, 3);
  if (before.length < 3) return null;
  const now = mid(latest), was = mid(before);
  if (was > 20) return null;
  const big = now - was >= 5 || (was <= 10 && now > 10 && now - was >= 2);
  return big ? { previous: was, current: now > depth ? null : now } : null;
}

/** Dollars: 2 decimals, or 4 below $1 so small spend doesn't read as $0.00. */
export const usd = (n: number) => `$${n >= 1 || n === 0 ? n.toFixed(2) : n.toFixed(4)}`;

export const monthKey = (d: Date) => d.toISOString().slice(0, 7);

export type VolumeState =
  | { kind: "volume"; searches: number }
  | { kind: "no_data"; floor: number | null } // Google Ads was asked and has no figure (too rare)
  | { kind: "not_fetched"; floor: number | null }; // never looked up yet
/**
 * What to show for a keyword's monthly searches. Keyword Planner has no figure for very rare or long phrases;
 * then Search Console impressions over ~a month are a floor: the site alone was shown that many times.
 */
export function volumeState(saved: { searches: number | null } | null | undefined, impressions28d: number | null | undefined): VolumeState {
  const floor = impressions28d && impressions28d > 0 ? Math.round(impressions28d) : null;
  if (saved && saved.searches !== null) return { kind: "volume", searches: saved.searches };
  return saved ? { kind: "no_data", floor } : { kind: "not_fetched", floor };
}
/** Short cell text and a plain-English explanation for a volume state. */
export function volumeCell(s: VolumeState): { text: string; hint: string } {
  if (s.kind === "volume") return { text: volumeLabel(s.searches), hint: "Average monthly Google searches (Google Ads Keyword Planner)." };
  const seen = s.floor ? ` Search Console showed the site ${s.floor} time${s.floor === 1 ? "" : "s"} for it in the last 28 days, so there are at least that many searches.` : "";
  if (s.kind === "no_data") return { text: s.floor ? `≥${volumeLabel(s.floor)}` : "Low", hint: `Google Ads has no figure for this phrase: it is too rare or too specific.${seen || " Usually fewer than 10 searches a month."} Checked again every 4 weeks.` };
  return { text: s.floor ? `≥${volumeLabel(s.floor)}` : "—", hint: `Not looked up yet: it fills in with the next daily sync once a volume source is connected.${seen}` };
}

/** Keywords Google Ads answered with no search figure: DataForSEO (clickstream-backed) often has one. */
export function volumeGaps(rows: Volume[], requested: string[]): string[] {
  const have = new Map(rows.map((r) => [r.keyword, r.searches]));
  return [...new Set(requested)].filter((k) => have.get(k) === null || have.get(k) === undefined);
}

/** Google rows, with DataForSEO filling only the keywords Google had no figure for. */
export function mergeVolumes(google: Volume[], fallback: Volume[]): { rows: Volume[]; filled: string[] } {
  const fb = new Map(fallback.filter((v) => v.searches !== null).map((v) => [v.keyword, v]));
  const filled: string[] = [];
  const rows = google.map((v) => { const f = v.searches === null ? fb.get(v.keyword) : undefined; if (f) filled.push(v.keyword); return f ?? v; });
  const seen = new Set(rows.map((r) => r.keyword));
  for (const [k, f] of fb) if (!seen.has(k)) { rows.push(f); filled.push(k); }
  return { rows, filled };
}

/** Words that show someone ready to buy or enquire (price, supplier, near me…), in English and common Hinglish. */
const BUYER = /\b(buy|price|prices|pricing|cost|rate|rates|cheap|quote|quotation|wholesale|wholesaler|bulk|supplier|suppliers|manufacturer|manufacturers|manufacturing company|exporter|exporters|dealer|dealers|distributor|distributors|vendor|vendors|near me|shop|store|online|order|hire|service|services|company|companies|agency|kit|for sale|kimat|kharido|wala|wale)\b/i;
/** Words that show someone researching, not buying yet. */
const INFO = /\b(what|why|how|is|are|meaning|definition|vs|versus|difference|benefits|advantages|disadvantages|uses|types|examples|guide|tutorial|ideas|history|pdf|wiki)\b/i;
export type KeywordKind = "buyer" | "research" | "mixed";
/** Rough intent from the words alone: buyer terms are worth more than their volume suggests. */
export function keywordKind(keyword: string): KeywordKind {
  const b = BUYER.test(keyword), i = INFO.test(keyword);
  return b && !i ? "buyer" : i && !b ? "research" : "mixed";
}
