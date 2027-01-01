/**
 * Seeds are only what the Hub asks Google Keyword Planner about; they are never keywords in the sheet. Keyword
 * Planner's answers are. Pure (no server imports) so scripts/test-seo-seeds.mjs can import it.
 */
import { withAreas } from "./area-rules";
import { SEED_GROUPS, isList, isRealKeyword, normKw, seedKeywords, splitLines, type Seed, type ServiceInput } from "./seo-sop-keywords";

/** Keyword Planner takes at most 20 seeds in one request. */
export const SEEDS_PER_REQUEST = 20;
/** Requests per run: Google allows about one a second, and the page has to answer. */
export const MAX_SEED_REQUESTS = 40;
export const MAX_OWN_SEEDS = 40;

/** One service's seeds, all of them: the groups take turns, so the first request holds a mix and the rest follow. */
export function requestSeeds(seeds: Seed[]): string[] {
  const groups = SEED_GROUPS.map((g) => seeds.filter((s) => s.group === g).map((s) => s.keyword)), out: string[] = [];
  for (let i = 0; groups.some((g) => i < g.length); i++) for (const g of groups) if (i < g.length) out.push(g[i]);
  return out;
}

/** Seeds typed by the team, one per line. Lists and lines that are only a size are handed back, never cut up. */
export function ownSeeds(raw: string | null | undefined): { seeds: string[]; skipped: string[] } {
  const lines = splitLines(raw, 200), good = (l: string) => !isList(l) && isRealKeyword(l) && normKw(l).length <= 80 && normKw(l).split(" ").length <= 10;
  const all = [...new Set(lines.filter(good).map(normKw))];
  return { seeds: all.slice(0, MAX_OWN_SEEDS), skipped: [...lines.filter((l) => !good(l)), ...all.slice(MAX_OWN_SEEDS)] };
}

export type SeedBatch = { label: string; serviceId: string | null; seeds: string[] };
/** The requests of one run: the team's own seeds first, then every service, then the rest of long services (many areas). `left` names services that didn't fit completely. */
export function seedBatches(services: (ServiceInput & { id: string })[], own: string[], off: string[] = []): { batches: SeedBatch[]; left: string[] } {
  const no = new Set(off); own = own.filter((s) => !no.has(s));
  const all: SeedBatch[] = [];
  for (let i = 0; i < own.length; i += SEEDS_PER_REQUEST) all.push({ label: "Your own seeds", serviceId: null, seeds: own.slice(i, i + SEEDS_PER_REQUEST) });
  const lists = withAreas(services).map((s) => ({ s, seeds: requestSeeds(seedKeywords(s)).filter((x) => !no.has(x)) }));
  for (let i = 0; lists.some((l) => i < l.seeds.length); i += SEEDS_PER_REQUEST) for (const { s, seeds } of lists) if (i < seeds.length) all.push({ label: s.name, serviceId: s.id, seeds: seeds.slice(i, i + SEEDS_PER_REQUEST) });
  return { batches: all.slice(0, MAX_SEED_REQUESTS), left: [...new Set(all.slice(MAX_SEED_REQUESTS).map((b) => b.label))] };
}

/** An old seed row nobody searches for and nobody decided on: safe to take out of the sheet. */
export const leftoverSeed = (k: { sources: string[]; verdict: string; note: string | null; serpShows: string | null; pageId: string | null; searches: number | null; impressions: number }, autoNote: string) =>
  k.sources.length > 0 && k.sources.every((s) => s === "seed") && !k.pageId && !k.serpShows && !k.searches && !k.impressions && (k.verdict === "pending" ? !k.note : k.verdict === "exclude" && k.note === autoNote);

/** A short, mixed sample of the seeds: every service takes a turn, so a wrong service shows at once. */
export function sampleSeeds(batches: SeedBatch[], max = 10): { seed: string; label: string }[] {
  const by = new Map<string, string[]>(), out: { seed: string; label: string }[] = [], seen = new Set<string>();
  for (const b of batches) by.set(b.label, [...(by.get(b.label) ?? []), ...b.seeds]);
  for (let i = 0; out.length < max && [...by.values()].some((l) => i < l.length); i++) for (const [label, l] of by) if (l[i] && !seen.has(l[i]) && out.length < max) { seen.add(l[i]); out.push({ seed: l[i], label }); }
  return out;
}
