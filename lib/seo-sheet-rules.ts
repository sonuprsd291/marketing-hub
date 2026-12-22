/** Sorting of the keyword sheet by its column headings. Pure (no server imports) so scripts/test-seo-layout.mjs can import it. */
export const SHEET_SORTS = { volume: "Volume", position: "Position", keyword: "Keyword", verdict: "Verdict", page: "Page", priority: "Priority" } as const;
export type SheetSortKey = keyof typeof SHEET_SORTS;
export type SheetSort = { key: SheetSortKey; dir: "asc" | "desc" };
/** The way round that is useful on the first click: biggest volume, best position, A to Z, still to decide, High first. */
const FIRST: Record<SheetSortKey, SheetSort["dir"]> = { volume: "desc", position: "asc", keyword: "asc", verdict: "asc", page: "asc", priority: "asc" };
export const DEFAULT_SORT: SheetSort = { key: "volume", dir: "desc" };

export function parseSort(v: string | null | undefined): SheetSort {
  const [key, dir] = (v ?? "").split("-");
  if (!Object.hasOwn(SHEET_SORTS, key)) return DEFAULT_SORT;
  return { key: key as SheetSortKey, dir: dir === "asc" || dir === "desc" ? dir : FIRST[key as SheetSortKey] };
}
export const sortParam = (s: SheetSort) => `${s.key}-${s.dir}`;
/** Clicking a heading: sorts by it, or turns the order round when it is already sorted by it. */
export const nextSort = (cur: SheetSort, key: SheetSortKey): SheetSort => (cur.key === key ? { key, dir: cur.dir === "asc" ? "desc" : "asc" } : { key, dir: FIRST[key] });

export type SheetRowData = { keyword: string; searches: number | null; volumeKnown: boolean; impressions: number; position: number | null; verdict: string; priority: string | null; page: string };
const VERDICT_ORDER = ["pending", "keep", "hold", "exclude"], PRIORITY_ORDER = ["high", "medium", "low", "hold"];
const rank = (list: string[], v: string | null) => { const i = list.indexOf(v ?? ""); return i < 0 ? null : i; };
/** Sorted copy. A row with nothing in the column goes last either way round; ties go to the bigger volume, then more impressions. */
export function sortSheet<T extends SheetRowData>(rows: T[], s: SheetSort): T[] {
  const volume = (r: T) => (r.volumeKnown ? r.searches ?? 0 : null);
  const value = (r: T): number | string | null => {
    switch (s.key) {
      case "volume": return volume(r);
      case "position": return r.position || null;
      case "keyword": return r.keyword;
      case "verdict": return rank(VERDICT_ORDER, r.verdict);
      case "priority": return rank(PRIORITY_ORDER, r.priority);
      case "page": return r.page || null;
    }
  };
  const sign = s.dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = value(a), y = value(b);
    if (x === null || y === null) { if (x !== y) return x === null ? 1 : -1; }
    else { const d = typeof x === "string" ? x.localeCompare(String(y)) : x - (y as number); if (d) return sign * d; }
    return (volume(b) ?? -1) - (volume(a) ?? -1) || b.impressions - a.impressions || a.keyword.localeCompare(b.keyword);
  });
}
