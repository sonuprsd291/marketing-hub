/** Competitors on screen: the keyword to look at first, and the line on each closed box. Pure: no server imports, so scripts/test-competitors-view.mjs can load it. */
import { genericCtr } from "./ctr-benchmark";
import { num, pct, plural } from "./format";
import type { Competitor, GapRow } from "./seo-insights-math";

/** What the leader's place would bring more than the client's own, by monthly searches. Searches that aren't known count as none. */
const worth = (g: GapRow) => (g.searches ?? 0) * (genericCtr(g.leaderPosition) - (g.clientPosition ? genericCtr(g.clientPosition) : 0));
/** Keywords where someone is ahead, the ones worth most clicks first. What the client excluded goes last: nobody has to catch up there. */
export const byWorth = (gap: GapRow[], rule: (keyword: string) => string | null = () => null): GapRow[] => [...gap].sort((a, b) => Number(!!rule(a.keyword)) - Number(!!rule(b.keyword)) || worth(b) - worth(a) || (a.clientPosition ?? 99) - (b.clientPosition ?? 99) || a.keyword.localeCompare(b.keyword));
export const gapTitle = (g: GapRow) => `“${g.keyword}”: ${g.leader} is at ${g.leaderPosition}, you ${g.clientPosition ? `are at ${g.clientPosition}` : "don't show"}`;
export const gapHint = (rows: GapRow[]) => `${num(rows.length)} ${plural(rows.length, "keyword")}${rows[0] ? ` · first: “${rows[0].keyword}”` : ""}`;
/** Who takes most of the clicks besides the client, and what the client gets. */
export function shareHint(all: Competitor[], mine: Competitor | null): string {
  const first = all.find((x) => !x.isClient);
  return [first && `most: ${first.domain} ${pct(first.share, 1)}`, `you: ${pct(mine?.share ?? 0, 1)}`].filter(Boolean).join(" · ");
}
