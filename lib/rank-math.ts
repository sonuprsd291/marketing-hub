/** Rank tracking maths. Pure: no server imports, so it can be unit-tested. */

export type GscRow = { keys: string[]; clicks: number; impressions: number; position: number };
export type DayRank = { date: string; query: string; position: number; clicks: number; impressions: number; page: string | null };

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
 * Rows with dimensions [date, query, page] → one rank per keyword per day.
 * Position is the impression-weighted average over the pages Google showed; the page is the one shown most.
 */
export function dailyRanks(rows: GscRow[]): DayRank[] {
  const m = new Map<string, { date: string; query: string; clicks: number; impressions: number; posSum: number; weight: number; pages: Map<string, number> }>();
  for (const r of rows) {
    const [date, query, page] = r.keys;
    const key = `${date}|${query}`;
    const x = m.get(key) ?? { date, query, clicks: 0, impressions: 0, posSum: 0, weight: 0, pages: new Map<string, number>() };
    x.clicks += r.clicks; x.impressions += r.impressions; x.posSum += r.position * Math.max(r.impressions, 1); x.weight += Math.max(r.impressions, 1);
    if (page) x.pages.set(page, (x.pages.get(page) ?? 0) + r.impressions);
    m.set(key, x);
  }
  return [...m.values()].map((x) => {
    const page = [...x.pages].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    return { date: x.date, query: x.query, clicks: x.clicks, impressions: x.impressions, position: Math.round((x.posSum / x.weight) * 10) / 10, page };
  });
}

export type RankPoint = { date: string; position: number; clicks: number; impressions: number; page: string | null };
export type RankSummary = { current: number | null; previous: number | null; change: number | null; best: number | null; clicks: number; impressions: number; page: string | null; points: RankPoint[] };

/** Average position over the last `window` days with data vs the window before it. Positive change = moved up. */
export function summarise(points: RankPoint[], today: string, window = 7): RankSummary {
  const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date));
  const day = (d: string, n: number) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() - n); return t.toISOString().slice(0, 10); };
  const inRange = (from: string, to: string) => sorted.filter((p) => p.date > from && p.date <= to);
  const avg = (ps: RankPoint[]) => { const imp = ps.reduce((a, p) => a + Math.max(p.impressions, 1), 0); return ps.length ? Math.round((ps.reduce((a, p) => a + p.position * Math.max(p.impressions, 1), 0) / imp) * 10) / 10 : null; };
  const cur = inRange(day(today, window), today), prev = inRange(day(today, window * 2), day(today, window));
  const current = avg(cur), previous = avg(prev);
  return {
    current, previous,
    change: current !== null && previous !== null ? Math.round((previous - current) * 10) / 10 : null,
    best: sorted.length ? Math.min(...sorted.map((p) => p.position)) : null,
    clicks: cur.reduce((a, p) => a + p.clicks, 0), impressions: cur.reduce((a, p) => a + p.impressions, 0),
    page: [...cur].reverse().find((p) => p.page)?.page ?? sorted.at(-1)?.page ?? null,
    points: sorted,
  };
}

export type Bucket = "top3" | "top10" | "striking" | "deep" | "none";
export const BUCKET_LABEL: Record<Bucket, string> = { top3: "Top 3", top10: "4–10", striking: "11–20 (easy wins)", deep: "21+", none: "Not ranking" };
export const bucketOf = (p: number | null): Bucket => p === null ? "none" : p <= 3 ? "top3" : p <= 10 ? "top10" : p <= 20 ? "striking" : "deep";

/** A drop worth an alert: was on page 1–2, lost at least 5 places (or fell off page 1). */
export const isBigDrop = (s: Pick<RankSummary, "current" | "previous">) =>
  s.current !== null && s.previous !== null && s.previous <= 20 && (s.current - s.previous >= 5 || (s.previous <= 10 && s.current > 10 && s.current - s.previous >= 2));

/** Small inline chart path (lower position = higher on the chart). */
export function sparkPath(points: RankPoint[], w = 90, h = 24): string {
  if (points.length < 2) return "";
  const ps = points.map((p) => p.position), max = Math.max(...ps), min = Math.min(...ps), span = Math.max(max - min, 1);
  return points.map((p, i) => `${i ? "L" : "M"}${((i / (points.length - 1)) * w).toFixed(1)},${(((p.position - min) / span) * (h - 2) + 1).toFixed(1)}`).join(" ");
}
