import "server-only";
import { and, eq, inArray, isNull, notInArray, or, sql } from "drizzle-orm";
import { db, contentIdeas, keywordStats, keywordVolumes, pageStats } from "./db";
import { ideaProblems } from "./advice";
import { normPage } from "./idea-dedupe";
import { DRAFT_KINDS, DRAFT_TYPES, tidyPlan, type ImpactFacts, type SavedIdea } from "./idea-queue-rules";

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
  for (const p of pages) { const m = out.get(p.clientId)!.pages, k = normPage(p.page), had = m.get(k); if (!had || had.impressions < p.impressions) m.set(k, p); }
  for (const v of volumes) out.get(v.clientId)!.searches.set(v.keyword.toLowerCase(), { monthly: v.searches, impressions: 0 });
  for (const s of seen) { const m = out.get(s.clientId)!.searches, k = s.query.toLowerCase(); m.set(k, { monthly: m.get(k)?.monthly ?? null, impressions: s.impressions }); }
  return (id) => out.get(id) ?? { pages: new Map(), searches: new Map() };
}

/** Daily: merges duplicate ideas and archives the ones nobody opened for 30 days. Nothing is deleted; every one can be restored. */
export async function tidyIdeas(now = new Date(), only?: string[]): Promise<{ merged: number; archived: number; errors: string[] }> {
  const out = { merged: 0, archived: 0, errors: [] as string[] };
  const ids = (await db.selectDistinct({ id: contentIdeas.clientId }).from(contentIdeas).where(and(eq(contentIdeas.status, "new"), ideaOnly(), only ? inArray(contentIdeas.clientId, only) : undefined))).map((r) => r.id);
  for (const id of ids) {
    try {
      const rows = await db.select(lightIdea).from(contentIdeas).where(and(eq(contentIdeas.clientId, id), inArray(contentIdeas.status, ["new", "approved"]), ideaOnly()));
      const [facts, broken] = await Promise.all([impactFacts(rows), ideaProblems(rows)]);
      const plan = tidyPlan(rows, facts(id), now, new Set(broken.keys())), byId = new Map(rows.map((r) => [r.id, r])), at = now.toISOString();
      await db.transaction(async (tx) => {
        const put = (patch: Record<string, unknown>) => sql`${contentIdeas.data} || ${JSON.stringify(patch)}::jsonb`;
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
        // Checked again in the update: an idea opened a moment ago stays.
        if (plan.archive.length) out.archived += (await tx.update(contentIdeas).set({ status: "archived", data: put({ putAwayAt: at }) }).where(and(inArray(contentIdeas.id, plan.archive), eq(contentIdeas.status, "new"), sql`${contentIdeas.lastOpenedAt} < ${new Date(now.getTime() - 29 * 86400000)}`)).returning({ id: contentIdeas.id })).length;
      });
    } catch (e) { out.errors.push(`${id}: ${e instanceof Error ? e.message : e}`); }
  }
  return out;
}
