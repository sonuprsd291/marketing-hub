/** Pure helpers for the Search Console sync (no server imports). */
type GscRow = { keys: string[]; clicks: number; impressions: number; ctr: number; position: number };

/** The API returns at most 25,000 rows a call; more come by paging with startRow. */
export const GSC_PAGE_SIZE = 25000;
/** Rows kept per client in the 28-day snapshot. Well above what small and mid-size sites have. */
export const QUERY_CAP = 5000, PAGE_CAP = 2000;
/** Search Console keeps 16 months; the Hub archives each finished month before it expires. */
export const GSC_KEEP_MONTHS = 16, ARCHIVE_PER_RUN = 2;

/** Fetch every row up to `cap`, page by page, stopping when Google returns a short page. */
export async function pageThrough(fetch: (startRow: number, rowLimit: number) => Promise<GscRow[]>, cap: number, pageSize = GSC_PAGE_SIZE) {
  const out: GscRow[] = [];
  while (out.length < cap) {
    const limit = Math.min(pageSize, cap - out.length);
    const rows = await fetch(out.length, limit);
    out.push(...rows);
    if (rows.length < limit) break;
  }
  return out;
}

/** An address without its #section: Google lists "/page#part" beside "/page", but it is one page. */
export const noSection = (url: string) => url.replace(/#.*$/, "");
/** Rows that differ only by a #section become one: clicks and impressions add up, the position is weighted by impressions. `at` = where the page sits in the row's keys. */
export function foldSections<T extends GscRow>(rows: T[], at: number): T[] {
  if (!rows.some((r) => r.keys[at]?.includes("#"))) return rows;
  const by = new Map<string, T>();
  for (const r of rows) {
    const keys = r.keys.map((k, i) => (i === at ? noSection(k) : k)), id = keys.join("\u0000"), had = by.get(id);
    if (!had) { by.set(id, { ...r, keys }); continue; }
    const clicks = had.clicks + r.clicks, impressions = had.impressions + r.impressions;
    by.set(id, { ...had, clicks, impressions, ctr: impressions ? clicks / impressions : 0, position: impressions ? (had.position * had.impressions + r.position * r.impressions) / impressions : Math.min(had.position, r.position) });
  }
  return [...by.values()].sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions);
}

const ym = (y: number, m: number) => { const d = new Date(Date.UTC(y, m, 1)); return d.toISOString().slice(0, 7); };
/** First and last day of a "YYYY-MM" month. */
export function monthRange(month: string) {
  const [y, m] = month.split("-").map(Number);
  return { start: `${month}-01`, end: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) };
}
/**
 * Finished months still held by Search Console that are not archived yet, oldest first (those expire soonest).
 * A month counts as finished once its last day is 3+ days old (Search Console's lag). The month at the 16-month edge is partial, so it is skipped.
 */
export function monthsToArchive(today: string, archived: Set<string>, max = ARCHIVE_PER_RUN) {
  const t = new Date(`${today}T00:00:00Z`);
  const y = t.getUTCFullYear(), m = t.getUTCMonth();
  const months: string[] = [];
  for (let back = GSC_KEEP_MONTHS - 1; back >= 1; back--) {
    const month = ym(y, m - back);
    const lastDay = new Date(`${monthRange(month).end}T00:00:00Z`);
    if (t.getTime() - lastDay.getTime() < 3 * 86400000) continue;
    if (!archived.has(month)) months.push(month);
  }
  return months.slice(0, max);
}

/**
 * Share of the site's clicks and impressions missing from the query list: searches Google hides for privacy,
 * plus anything below the row cap. Percent, 0–100.
 */
export function hiddenShare(site: { clicks: number; impressions: number }, rows: { clicks: number; impressions: number }[]) {
  const sum = (k: "clicks" | "impressions") => rows.reduce((a, r) => a + r[k], 0);
  const share = (total: number, seen: number) => (total > 0 ? Math.max(0, Math.min(100, Math.round((1 - seen / total) * 100))) : 0);
  return { clicks: share(site.clicks, sum("clicks")), impressions: share(site.impressions, sum("impressions")) };
}
