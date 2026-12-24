/** Rank tracking maths. Pure: no server imports, so it can be unit-tested. */
import { genericCtr } from "./ctr-benchmark";
import { MIN_IMPRESSIONS, NOT_SHOWING, TOO_LITTLE, enoughData } from "./seo-number-rules";

export type GscRow = { keys: string[]; clicks: number; impressions: number; position: number };
export type DayRank = { date: string; query: string; position: number; clicks: number; impressions: number; page: string | null; mobile?: number | null; desktop?: number | null };

/** Lower-case, single spaces; Search Console reports queries this way. */
export const normKeyword = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Cleans a pasted list (one per line or comma separated), drops duplicates and junk. */
export function parseKeywords(raw: string, max = 200): string[] {
  const out = new Set<string>();
  for (const part of raw.split(/[\n,;]+/)) {
    const k = normKeyword(part);
    if (k.length >= 2 && k.length <= 120) out.add(k);
    if (out.size >= max) break;
  }
  return [...out];
}

/** A group name: single spaces, at most 40 characters; blank = no group. */
export const cleanGroup = (s: unknown): string | null => { const g = String(s ?? "").replace(/\s+/g, " ").trim().slice(0, 40).trim(); return g || null; };

export type GroupedKeyword = { keyword: string; group: string | null };
/**
 * Like parseKeywords, but a line ending in ":" starts a group for the lines below it, e.g.
 * "Group A:\nfirst keyword\nGroup B:\nsecond keyword". Keywords before any heading get `fallback`.
 */
export function parseGroupedKeywords(raw: string, fallback: string | null = null, max = 200): GroupedKeyword[] {
  const out = new Map<string, string | null>();
  let group = cleanGroup(fallback);
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (t.endsWith(":") && !/[,;]/.test(t)) { group = cleanGroup(t.slice(0, -1)) ?? cleanGroup(fallback); continue; }
    for (const k of parseKeywords(t, max)) {
      if (!out.has(k)) out.set(k, group);
      if (out.size >= max) return [...out].map(([keyword, g]) => ({ keyword, group: g }));
    }
  }
  return [...out].map(([keyword, g]) => ({ keyword, group: g }));
}

export type GroupStat = { group: string | null; keywords: number; ranking: number; avgPosition: number | null; top10: number; up: number; down: number; clicks: number };
/** One summary row per group (A–Z, ungrouped last): average position of keywords that rank, top 10 count, movers, clicks. */
/** Sorts group names in the client's saved order; groups not in it follow A–Z; null (ungrouped) is always last. */
export const byGroupOrder = (order?: string[] | null) => {
  const at = new Map((order ?? []).map((g, i) => [g.toLowerCase(), i]));
  return (a: string | null, b: string | null) => a === null ? (b === null ? 0 : 1) : b === null ? -1
    : (at.get(a.toLowerCase()) ?? Infinity) - (at.get(b.toLowerCase()) ?? Infinity) || a.localeCompare(b);
};

/** A saved group order, cleaned: real group names only, each once, at most 200. */
export function cleanGroupOrder(order: unknown): string[] {
  if (!Array.isArray(order)) return [];
  const seen = new Set<string>(), out: string[] = [];
  for (const g of order) { const n = typeof g === "string" ? cleanGroup(g) : null; if (n && !seen.has(n.toLowerCase())) { seen.add(n.toLowerCase()); out.push(n); } }
  return out.slice(0, 200);
}

/** Moves one key up (-1) or down (+1) in a list; unchanged at either end. */
export function moveKey(keys: string[], key: string, delta: number): string[] {
  const i = keys.indexOf(key), j = i + delta;
  if (i < 0 || j < 0 || j >= keys.length) return keys;
  const out = [...keys]; out.splice(i, 1); out.splice(j, 0, key); return out;
}

/** A rename keeps the group's place in the saved order (a merge keeps the target's place). */
export function renameInOrder(order: string[] | null | undefined, from: string, to: string | null): string[] | null {
  if (!order?.length) return order ?? null;
  const merged = to !== null && order.some((g) => g.toLowerCase() === to.toLowerCase() && g.toLowerCase() !== from.toLowerCase());
  return cleanGroupOrder(order.flatMap((g) => g.toLowerCase() !== from.toLowerCase() ? [g] : to === null || merged ? [] : [to]));
}

export function groupStats(rows: { group: string | null; current: number | null; change: number | null; clicks: number }[], order?: string[] | null): GroupStat[] {
  const m = new Map<string | null, typeof rows>();
  for (const r of rows) m.set(r.group, [...(m.get(r.group) ?? []), r]);
  return [...m].map(([group, rs]) => {
    const ranked = rs.filter((r) => r.current !== null);
    return {
      group, keywords: rs.length, ranking: ranked.length,
      avgPosition: ranked.length ? Math.round((ranked.reduce((a, r) => a + r.current!, 0) / ranked.length) * 10) / 10 : null,
      top10: ranked.filter((r) => r.current! <= 10).length,
      up: rs.filter((r) => (r.change ?? 0) >= 1).length, down: rs.filter((r) => (r.change ?? 0) <= -1).length,
      clicks: rs.reduce((a, r) => a + r.clicks, 0),
    };
  }).sort((a, b) => byGroupOrder(order)(a.group, b.group));
}

const re2Escape = (s: string) => s.replace(/[\\^$.|?*+()[\]{}]/g, "\\$&");
/** Exact-match regex filters for Search Console, split so each stays under its 4,096 character limit. */
export function keywordRegexes(keywords: string[], limit = 3800): string[] {
  const out: string[] = [];
  let cur: string[] = [];
  const build = (k: string[]) => `^(${k.map(re2Escape).join("|")})$`;
  for (const k of keywords) {
    if (cur.length && build([...cur, k]).length > limit) { out.push(build(cur)); cur = []; }
    cur.push(k);
  }
  if (cur.length) out.push(build(cur));
  return out;
}

/**
 * One rank per keyword per day.
 * Position comes from `queryRows` ([date, query]): Google's own figure, the site's top result for each search.
 * Averaging page rows instead mixes in second pages far down the results and makes the rank look worse than it is.
 * The page is the one shown most (from `rows`, [date, query, page]); without query rows the best page position is used.
 * `deviceRows` ([date, query, device]) add mobile and desktop positions.
 */
export function dailyRanks(rows: GscRow[], queryRows: GscRow[] = [], deviceRows: GscRow[] = []): DayRank[] {
  const m = new Map<string, { date: string; query: string; clicks: number; impressions: number; best: number; pages: Map<string, number> }>();
  for (const r of rows) {
    const [date, query, page] = r.keys;
    const key = `${date}|${query}`;
    const x = m.get(key) ?? { date, query, clicks: 0, impressions: 0, best: Infinity, pages: new Map<string, number>() };
    x.clicks += r.clicks; x.impressions += r.impressions; x.best = Math.min(x.best, r.position);
    if (page) x.pages.set(page, (x.pages.get(page) ?? 0) + r.impressions);
    m.set(key, x);
  }
  const q = new Map(queryRows.map((r) => [`${r.keys[0]}|${r.keys[1]}`, r]));
  const dev = new Map<string, { mobile: number | null; desktop: number | null }>();
  for (const r of deviceRows) {
    const key = `${r.keys[0]}|${r.keys[1]}`, d = String(r.keys[2] ?? "").toUpperCase();
    const x = dev.get(key) ?? { mobile: null, desktop: null };
    if (d === "MOBILE") x.mobile = Math.round(r.position * 10) / 10;
    if (d === "DESKTOP") x.desktop = Math.round(r.position * 10) / 10;
    dev.set(key, x);
  }
  for (const [key, r] of q) if (!m.has(key)) m.set(key, { date: r.keys[0], query: r.keys[1], clicks: r.clicks, impressions: r.impressions, best: r.position, pages: new Map() });
  return [...m].map(([key, x]) => {
    const page = [...x.pages].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const own = q.get(key);
    return {
      date: x.date, query: x.query, page,
      clicks: own?.clicks ?? x.clicks, impressions: own?.impressions ?? x.impressions,
      position: Math.round((own?.position ?? x.best) * 10) / 10,
      mobile: dev.get(key)?.mobile ?? null, desktop: dev.get(key)?.desktop ?? null,
    };
  });
}

export type RankPoint = { date: string; position: number; clicks: number; impressions: number; page: string | null; mobile?: number | null; desktop?: number | null };
/** ok = a position worth showing; few = it showed, but too rarely to say; none = a whole week of data without showing. */
export type RankState = "ok" | "few" | "none";
export type RankSummary = { state: RankState; /** The figure behind “Too little data”: for a hover only, never a position. */ thin: number | null; current: number | null; previous: number | null; change: number | null; best: number | null; clicks: number; impressions: number; prevImpressions: number; mobile: number | null; desktop: number | null; page: string | null; points: RankPoint[] };

/** The best average position of any seven days in a row with enough impressions: one lucky day is not a best position. */
function bestWeek(sorted: RankPoint[]): number | null {
  let best: number | null = null, a = 0, imp = 0, sum = 0;
  for (let b = 0; b < sorted.length; b++) {
    imp += sorted[b].impressions; sum += sorted[b].position * sorted[b].impressions;
    while (Date.parse(sorted[b].date) - Date.parse(sorted[a].date) > 6 * 86400000) { imp -= sorted[a].impressions; sum -= sorted[a].position * sorted[a].impressions; a++; }
    if (imp >= MIN_IMPRESSIONS && (best === null || sum / imp < best)) best = sum / imp;
  }
  return best === null ? null : Math.round(best * 10) / 10;
}

/**
 * Average position over the last `window` days vs the window before it. Positive change = moved up. A window with
 * under 10 impressions gives no position. `today` is the newest day that is really stored, so a late sync is never “not showing”.
 */
export function summarise(points: RankPoint[], today: string, window = 7): RankSummary {
  const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date));
  const day = (d: string, n: number) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() - n); return t.toISOString().slice(0, 10); };
  const inRange = (from: string, to: string) => sorted.filter((p) => p.date > from && p.date <= to);
  const avg = (ps: RankPoint[]) => { const imp = ps.reduce((a, p) => a + Math.max(p.impressions, 1), 0); return ps.length ? Math.round((ps.reduce((a, p) => a + p.position * Math.max(p.impressions, 1), 0) / imp) * 10) / 10 : null; };
  const plain = (xs: (number | null | undefined)[]) => { const v = xs.filter((x): x is number => typeof x === "number"); return v.length ? Math.round((v.reduce((a, x) => a + x, 0) / v.length) * 10) / 10 : null; };
  const cur = inRange(day(today, window), today), prev = inRange(day(today, window * 2), day(today, window));
  const shown = (ps: RankPoint[]) => ps.reduce((a, p) => a + p.impressions, 0), now = shown(cur);
  const current = enoughData(now) ? avg(cur) : null, previous = enoughData(shown(prev)) ? avg(prev) : null;
  return {
    state: current !== null ? "ok" : now ? "few" : "none", thin: current === null && now ? avg(cur) : null, current, previous,
    change: current !== null && previous !== null ? Math.round((previous - current) * 10) / 10 : null,
    best: bestWeek(sorted),
    clicks: cur.reduce((a, p) => a + p.clicks, 0), impressions: cur.reduce((a, p) => a + p.impressions, 0), prevImpressions: prev.reduce((a, p) => a + p.impressions, 0),
    mobile: current === null ? null : plain(cur.map((p) => p.mobile)), desktop: current === null ? null : plain(cur.map((p) => p.desktop)),
    page: [...cur].reverse().find((p) => p.page)?.page ?? sorted.at(-1)?.page ?? null,
    points: sorted,
  };
}

export type Bucket = "top3" | "top10" | "striking" | "deep" | "few" | "none";
export const BUCKET_LABEL: Record<Bucket, string> = { top3: "Top 3", top10: "4–10", striking: "11–20 (easy wins)", deep: "21+", few: TOO_LITTLE, none: NOT_SHOWING };
export const bucketOf = (p: number | null, state?: RankState): Bucket => p === null ? (state === "few" ? "few" : "none") : p <= 3 ? "top3" : p <= 10 ? "top10" : p <= 20 ? "striking" : "deep";

/** Each 7-day window needs this many impressions before a move counts: below it, positions jump around by chance. */
export const ALERT_MIN_IMPRESSIONS = 20;
/**
 * A drop worth an alert: was on page 1–2 with real impressions in both weeks, and lost at least 5 places (or fell off page 1);
 * or was on page 1 with real impressions and stopped showing at all.
 */
export const isBigDrop = (s: Pick<RankSummary, "current" | "previous"> & Partial<Pick<RankSummary, "impressions" | "prevImpressions">>) => {
  const prevOk = (s.prevImpressions ?? ALERT_MIN_IMPRESSIONS) >= ALERT_MIN_IMPRESSIONS;
  if (s.previous === null || !prevOk) return false;
  if (s.current === null) return s.previous <= 10 && s.prevImpressions !== undefined && !s.impressions; // stopped showing: a whole week without one impression
  if ((s.impressions ?? ALERT_MIN_IMPRESSIONS) < ALERT_MIN_IMPRESSIONS) return false;
  return s.previous <= 20 && (s.current - s.previous >= 5 || (s.previous <= 10 && s.current > 10 && s.current - s.previous >= 2));
};

/** Small inline chart path (lower position = higher on the chart). */
export function sparkPath(points: RankPoint[], w = 90, h = 24): string {
  if (points.length < 2) return "";
  const ps = points.map((p) => p.position), max = Math.max(...ps), min = Math.min(...ps), span = Math.max(max - min, 1);
  return points.map((p, i) => `${i ? "L" : "M"}${((i / (points.length - 1)) * w).toFixed(1)},${(((p.position - min) / span) * (h - 2) + 1).toFixed(1)}`).join(" ");
}

// ─── History and comparison (rank tracker views) ───

/** One day's position from one source. null = checked but not in the results read; a missing day = no data. */
export type DayPos = { date: string; position: number | null; page?: string | null; /** Search Console days only: under 10 is too little data. */ impressions?: number };
const shift = (d: string, n: number) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

/** `days` dates ending at `end`, newest first. */
export const dateList = (end: string, days: number) => Array.from({ length: days }, (_, i) => shift(end, -i));

/** The position on `date`, or the nearest earlier day within `maxBack` days (live checks can skip a day). */
export function positionOn(points: DayPos[], date: string, maxBack = 0): DayPos | undefined {
  for (let i = 0; i <= maxBack; i++) { const d = shift(date, -i); const p = points.find((x) => x.date === d); if (p) return p; }
  return undefined;
}

/**
 * Visibility: the share of the clicks these keywords would get if every one ranked #1, from a typical CTR by position.
 * An estimate for spotting trends across many keywords, not a traffic forecast. Unranked keywords count as 0.
 */
export function visibility(positions: (number | null | undefined)[]) {
  if (!positions.length) return 0;
  const top = genericCtr(1);
  return Math.round((positions.reduce<number>((a, p) => a + (typeof p === "number" && p <= 100 ? genericCtr(p) / top : 0), 0) / positions.length) * 1000) / 10;
}

export type CompareSummary = { avgA: number | null; avgB: number | null; top3A: number; top3B: number; top10A: number; top10B: number; up: number; down: number; same: number; entered: number; left: number; visA: number; visB: number };
/** Two dates side by side (a = earlier, b = later). Up = better position on b. */
export function compareSummary(rows: { a: number | null | undefined; b: number | null | undefined }[]): CompareSummary {
  const ranked = (x: number | null | undefined): x is number => typeof x === "number";
  const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10 : null);
  const as = rows.map((r) => r.a).filter(ranked), bs = rows.map((r) => r.b).filter(ranked);
  let up = 0, down = 0, same = 0, entered = 0, left = 0;
  for (const r of rows) {
    if (ranked(r.a) && ranked(r.b)) { if (r.b < r.a) up++; else if (r.b > r.a) down++; else same++; }
    else if (!ranked(r.a) && ranked(r.b)) entered++;
    else if (ranked(r.a) && !ranked(r.b)) left++;
  }
  return {
    avgA: avg(as), avgB: avg(bs), top3A: as.filter((x) => x <= 3).length, top3B: bs.filter((x) => x <= 3).length,
    top10A: as.filter((x) => x <= 10).length, top10B: bs.filter((x) => x <= 10).length,
    up, down, same, entered, left, visA: visibility(rows.map((r) => r.a)), visB: visibility(rows.map((r) => r.b)),
  };
}

/** Change from a to b in places; positive = moved up. Null when either side has no position. */
export const placesMoved = (a: number | null | undefined, b: number | null | undefined) => (typeof a === "number" && typeof b === "number" ? Math.round((a - b) * 10) / 10 : null);

const pageKey = (u?: string | null) => String(u ?? "").replace(/^https?:\/\/(www\.)?/i, "").replace(/#.*$/, "").replace(/\/+$/, "").toLowerCase();
/** Same page, ignoring the protocol, "www.", a trailing slash and #fragments. */
export const samePage = (a?: string | null, b?: string | null) => pageKey(a) === pageKey(b);

/**
 * Pages that ranked for one keyword, most days first (a day counted once per page, whichever source saw it).
 * Two or more = Google is switching between the site's own pages.
 */
export function pagesSummary(points: { date: string; page?: string | null }[]) {
  const m = new Map<string, { page: string; dates: Set<string>; first: string; last: string }>();
  for (const p of points) {
    if (!p.page) continue;
    const k = pageKey(p.page);
    const x = m.get(k) ?? { page: p.page, dates: new Set<string>(), first: p.date, last: p.date };
    x.dates.add(p.date); if (p.date < x.first) x.first = p.date; if (p.date > x.last) x.last = p.date;
    m.set(k, x);
  }
  return [...m.values()].map(({ dates, ...x }) => ({ ...x, days: dates.size })).sort((a, b) => b.days - a.days || b.last.localeCompare(a.last));
}

export type GroupSection<R> = { key: string; label: string; stats: GroupStat; rows: R[]; open: boolean; dist: Record<Bucket, number>; impressions: number };
/**
 * Tracked keywords as collapsible group sections (A–Z, ungrouped last). Stats cover the whole group; rows are the
 * keywords the current filter shows (groups with none are left out). Open by default: every section when a filter is
 * on or the list is short (≤ 30 keywords); otherwise the sections holding a main keyword, or the first one.
 */
export function groupSections<R extends { group: string | null; current: number | null; state?: RankState; change: number | null; clicks: number; impressions?: number; main: boolean }>(all: R[], shown: R[], filtered: boolean, order?: string[] | null): GroupSection<R>[] {
  const stats = groupStats(all, order);
  const sections = stats.map((s) => {
    const members = all.filter((r) => r.group === s.group);
    const dist = { top3: 0, top10: 0, striking: 0, deep: 0, few: 0, none: 0 } as Record<Bucket, number>;
    for (const r of members) dist[bucketOf(r.current, r.state)]++;
    return { key: s.group ?? "_none", label: s.group ?? "Ungrouped", stats: s, rows: shown.filter((r) => r.group === s.group), open: false, dist, impressions: members.reduce((a, r) => a + (r.impressions ?? 0), 0) };
  }).filter((s) => s.rows.length);
  const openAll = filtered || shown.length <= 30, withMain = sections.filter((s) => s.rows.some((r) => r.main));
  for (const s of sections) s.open = openAll || (withMain.length ? withMain.includes(s) : s === sections[0]);
  return sections;
}

// ─── Target pages ───────────────────────────────────────
export type TargetCheck = { status: "ok" | "wrong_page" | "split" | "no_target"; text: string };
/**
 * Is the right page ranking? wrong_page = Google shows another page than the target; split = two or more of the
 * site's pages share the search (cannibalisation). A wrong page wins over split: it is the one to fix first.
 */
export function targetCheck(target: string | null | undefined, ranking: string | null | undefined, competing = false): TargetCheck {
  if (!target) return competing ? { status: "split", text: "Two or more pages share this search. Pick a target page." } : { status: "no_target", text: "No target page set." };
  if (ranking && !samePage(target, ranking)) return { status: "wrong_page", text: `Google shows ${pageKey(ranking) || ranking} instead of the target ${pageKey(target) || target}.` };
  if (competing) return { status: "split", text: "The target ranks, but other pages share this search." };
  return { status: "ok", text: ranking ? "The target page ranks." : "The target page is set; nothing ranks yet." };
}

/** The group's target page when its keywords share one; "mixed" when they differ; null when none is set. */
export function groupTarget(rows: { target?: string | null }[]): string | "mixed" | null {
  const set = [...new Set(rows.map((r) => r.target ? pageKey(r.target) : "").filter(Boolean))];
  if (!set.length) return null;
  return set.length > 1 ? "mixed" : rows.find((r) => r.target)!.target!;
}

/** For an ungrouped keyword: the group whose keywords rank on (or target) the same page, if exactly one does. */
export function suggestGroup(page: string | null | undefined, rows: { group: string | null; page?: string | null; target?: string | null }[]): string | null {
  if (!page) return null;
  const hits = new Map<string, number>();
  for (const r of rows) if (r.group && (samePage(r.page, page) || samePage(r.target, page))) hits.set(r.group, (hits.get(r.group) ?? 0) + 1);
  const best = [...hits.entries()].sort((a, b) => b[1] - a[1]);
  return best.length && (best.length === 1 || best[0][1] > best[1][1]) ? best[0][0] : null;
}
