import "server-only";
import { and, eq, inArray, isNull, notInArray, or, sql } from "drizzle-orm";
import { movedOrGone } from "./crawl-math";
import { siteRates } from "./ctr-benchmark";
import { db, contentIdeas, indexStatus, keywordStats, keywordVolumes, pageStats } from "./db";
import { ideaProblems } from "./advice";
import { normPage } from "./idea-dedupe";
import { backToReview, canGoBack, ARCHIVE_DAYS, DRAFT_KINDS, DRAFT_TYPES, staleReason, tidyPlan, type ImpactFacts, type PageState, type SavedIdea, type StaleWhy } from "./idea-queue-rules";

const field = (k: string) => sql`${contentIdeas.data}->>${sql.raw(`'${k}'`)}`;
/** The database form of isIdea: ideas only, not finished drafts or tool output. */
export const ideaOnly = () => and(notInArray(contentIdeas.type, DRAFT_TYPES), or(isNull(field("kind")), notInArray(field("kind"), DRAFT_KINDS)), sql`coalesce(${field("automation")}, '') <> 'true'`, sql`coalesce(${field("article")}, '') = ''`, isNull(field("postId")));

/** An idea without the long saved AI evidence, so whole lists stay quick to load. */
export const lightIdea = {
  id: contentIdeas.id, clientId: contentIdeas.clientId, type: contentIdeas.type, title: contentIdeas.title, brief: contentIdeas.brief, keywords: contentIdeas.keywords,
  data: sql<Record<string, unknown>>`${contentIdeas.data} - 'analysis' - 'evidence'`, status: contentIdeas.status, createdAt: contentIdeas.createdAt, lastOpenedAt: contentIdeas.lastOpenedAt,
};

/** Search Console and Keyword Planner numbers the ideas are ranked by, per client. */
export async function impactFacts(ideas: Pick<SavedIdea, "clientId" | "keywords">[]): Promise<(clientId: string) => ImpactFacts> {
  const ids = [...new Set(ideas.map((i) => i.clientId))], words = [...new Set(ideas.flatMap((i) => i.keywords.map((k) => k.toLowerCase().trim())))].filter(Boolean);
  const out = new Map<string, ImpactFacts>(ids.map((id) => [id, { pages: new Map(), searches: new Map() }]));
  if (!ids.length) return () => ({ pages: new Map(), searches: new Map() });
  const [pages, seen, volumes] = await Promise.all([
    db.select().from(pageStats).where(inArray(pageStats.clientId, ids)),
    words.length ? db.select().from(keywordStats).where(and(inArray(keywordStats.clientId, ids), inArray(sql`lower(${keywordStats.query})`, words))) : [],
    words.length ? db.select({ clientId: keywordVolumes.clientId, keyword: keywordVolumes.keyword, searches: keywordVolumes.searches }).from(keywordVolumes).where(and(inArray(keywordVolumes.clientId, ids), inArray(sql`lower(${keywordVolumes.keyword})`, words))) : [],
  ]);
  for (const id of ids) out.get(id)!.rates = siteRates(pages.filter((p) => p.clientId === id));
  for (const p of pages) { const m = out.get(p.clientId)!.pages, k = normPage(p.page), had = m.get(k); if (!had || had.impressions < p.impressions) m.set(k, p); }
  for (const v of volumes) out.get(v.clientId)!.searches.set(v.keyword.toLowerCase(), { monthly: v.searches, impressions: 0 });
  for (const s of seen) { const m = out.get(s.clientId)!.searches, k = s.query.toLowerCase(); m.set(k, { monthly: m.get(k)?.monthly ?? null, impressions: s.impressions }); }
  return (id) => out.get(id) ?? { pages: new Map(), searches: new Map() };
}

/** The age part of staleReason for counts in the database. Pages that forward or are gone are archived by the daily tidy. */
export const recentIdea = () => sql`(${contentIdeas.type} = 'local_page' or greatest(${contentIdeas.createdAt}, coalesce((${field("restoredAt")})::timestamptz, ${contentIdeas.createdAt})) > now() - ${`${ARCHIVE_DAYS} days`}::interval)`;

/** Pages of these clients that are gone or forward to another page, from the Hub's own page check. A page it never read says nothing. */
export async function pageStates(ids: string[]): Promise<(clientId: string, page: string) => PageState | null> {
  if (!ids.length) return () => null;
  const rows = await db.select({ clientId: indexStatus.clientId, url: indexStatus.url, crawl: indexStatus.crawl }).from(indexStatus).where(and(inArray(indexStatus.clientId, [...new Set(ids)]), sql`((${indexStatus.crawl}->>'status')::int in (404, 410) or jsonb_array_length(coalesce(${indexStatus.crawl}->'hops', '[]'::jsonb)) > 0)`));
  const by = new Map(rows.flatMap((r) => { const s = movedOrGone(r.url, r.crawl); return s ? [[`${r.clientId}|${normPage(r.url)}`, s] as const] : []; }));
  return (id, page) => by.get(`${id}|${normPage(page)}`) ?? null;
}
/** Undecided ideas that should not be shown any more, and why. */
export async function staleIdeas(ideas: (Pick<SavedIdea, "id" | "clientId" | "type" | "data" | "createdAt"> & { lastOpenedAt?: Date; status?: string })[], now = new Date()): Promise<Map<string, StaleWhy>> {
  const state = await pageStates(ideas.map((i) => i.clientId));
  return new Map(ideas.flatMap((i) => { const why = (i.status ?? "new") === "new" ? staleReason(i, now, (p) => state(i.clientId, p)) : null; return why ? [[i.id, why] as const] : []; }));
}

/** Daily: merges duplicate ideas, archives the old ones, those whose page is gone and approved ones nobody started, and moves approved ones that break the client's rules today back to review. Nothing is deleted; every one can be restored. */
export async function tidyIdeas(now = new Date(), only?: string[]): Promise<{ merged: number; archived: number; back: number; errors: string[] }> {
  const out = { merged: 0, archived: 0, back: 0, errors: [] as string[] };
  const ids = (await db.selectDistinct({ id: contentIdeas.clientId }).from(contentIdeas).where(and(inArray(contentIdeas.status, ["new", "approved"]), ideaOnly(), only ? inArray(contentIdeas.clientId, only) : undefined))).map((r) => r.id);
  for (const id of ids) {
    try {
      const rows = await db.select(lightIdea).from(contentIdeas).where(and(eq(contentIdeas.clientId, id), inArray(contentIdeas.status, ["new", "approved"]), ideaOnly()));
      const [facts, broken, state] = await Promise.all([impactFacts(rows), ideaProblems(rows), pageStates([id])]);
      const plan = tidyPlan(rows, facts(id), now, new Set(broken.keys()), (p) => state(id, p)), byId = new Map(rows.map((r) => [r.id, r])), at = now.toISOString();
      await db.transaction(async (tx) => {
        const put = (patch: Record<string, unknown>) => sql`${contentIdeas.data} || ${JSON.stringify(patch)}::jsonb`;
        const old = new Set(plan.archive.map((x) => x.id));
        for (const i of rows.filter((x) => broken.has(x.id) && !old.has(x.id) && canGoBack(x))) {
          const [moved] = await tx.update(contentIdeas).set({ status: "new", data: put(backToReview(broken.get(i.id)!.map((h) => h.text).join(" "), now)) }).where(and(eq(contentIdeas.id, i.id), eq(contentIdeas.status, "approved"))).returning({ id: contentIdeas.id });
          if (moved) out.back++;
        }
        const joined = new Map<string, SavedIdea[]>();
        for (const m of plan.merge) {
          const into = byId.get(m.into)!;
          const [done] = await tx.update(contentIdeas).set({ status: "merged", data: put({ putAwayAt: at, mergedInto: m.into, mergedTitle: into.title }) }).where(and(eq(contentIdeas.id, m.id), eq(contentIdeas.status, "new"))).returning({ id: contentIdeas.id });
          if (done) { out.merged++; joined.set(m.into, [...(joined.get(m.into) ?? []), byId.get(m.id)!]); }
        }
        for (const [into, list] of joined) {
          const keep = byId.get(into)!, had = Array.isArray(keep.data.alsoCovers) ? keep.data.alsoCovers.map(String) : [];
          await tx.update(contentIdeas).set({ data: put({ alsoCovers: [...new Set([...had, ...list.map((x) => x.title)])].slice(0, 20) }), lastOpenedAt: new Date(Math.max(keep.lastOpenedAt.getTime(), ...list.map((x) => x.lastOpenedAt.getTime()))) }).where(eq(contentIdeas.id, into));
        }
        // Checked again in the update: an idea restored a moment ago stays.
        for (const why of new Set(plan.archive.map((x) => x.why))) out.archived += (await tx.update(contentIdeas).set({ status: "archived", data: put({ putAwayAt: at, putAwayWhy: why }) }).where(and(inArray(contentIdeas.id, plan.archive.filter((x) => x.why === why).map((x) => x.id)), why === "idle" ? inArray(contentIdeas.status, ["approved", "new"]) : eq(contentIdeas.status, "new"), sql`(${field("restoredAt")} is not distinct from ${contentIdeas.data}->'backToReview'->>'at' or coalesce((${field("restoredAt")})::timestamptz, 'epoch') < ${new Date(now.getTime() - (ARCHIVE_DAYS - 1) * 86400000)})`)).returning({ id: contentIdeas.id })).length;
      });
    } catch (e) { out.errors.push(`${id}: ${e instanceof Error ? e.message : e}`); }
  }
  return out;
}
