import "server-only";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db, contentIdeas, seoChanges, users, type Client, type SeoChange } from "./db";
import { filterLines, historyLines, type HistoryIdea, type Line } from "./change-history-rules";

/** What a line needs of a finished idea. Its texts can be whole articles, so only these are read. */
const IDEA_KEYS = ["page", "sourceUrl", "doneAt", "appliedAt", "outcome", "outcome28", "title", "metaDescription", "selected", "applied"] as const;
const ideaData = sql<HistoryIdea["data"]>`jsonb_strip_nulls(jsonb_build_object(${sql.join(IDEA_KEYS.map((k) => sql`${sql.raw(`'${k}'`)}, ${contentIdeas.data}->${sql.raw(`'${k}'`)}`), sql`, `)}))`;
/** The same for a change: whole pages and code edits stay in the database. */
const applied = sql<SeoChange["applied"]>`(${seoChanges.applied} - 'before' - 'typed' - 'suggested' - 'object' - 'edit') || jsonb_build_object('edit', ${seoChanges.applied}->'edit' is not null)`;
const CHANGE = {
  id: seoChanges.id, clientId: seoChanges.clientId, url: seoChanges.url, field: seoChanges.field, target: seoChanges.target, route: seoChanges.route, source: seoChanges.source, sourceId: seoChanges.sourceId, status: seoChanges.status, applied,
  error: seoChanges.error, approvedBy: seoChanges.approvedBy, createdAt: seoChanges.createdAt, approvedAt: seoChanges.approvedAt, appliedAt: seoChanges.appliedAt, verifiedAt: seoChanges.verifiedAt, rolledBackAt: seoChanges.rolledBackAt,
};

/** Every website change of these clients that got past Approvals, and finished work that was done without one. `drafts`: how many still wait in Approvals, by client. */
export async function changeHistory(list: Pick<Client, "id" | "gscSiteUrl">[]): Promise<{ lines: Line[]; drafts: Map<string, number> }> {
  const ids = list.map((c) => c.id);
  if (!ids.length) return { lines: [], drafts: new Map() };
  const [changes, ideas, waiting] = await Promise.all([
    db.select(CHANGE).from(seoChanges).where(and(inArray(seoChanges.clientId, ids), ne(seoChanges.status, "draft"))),
    db.select({ id: contentIdeas.id, clientId: contentIdeas.clientId, type: contentIdeas.type, title: contentIdeas.title, data: ideaData, createdAt: contentIdeas.createdAt }).from(contentIdeas)
      .where(and(inArray(contentIdeas.clientId, ids), eq(contentIdeas.status, "done"), inArray(contentIdeas.type, ["ctr_fix", "ctr_rewrite", "refresh"]))),
    db.select({ id: seoChanges.clientId, n: sql<number>`count(*)::int` }).from(seoChanges).where(and(inArray(seoChanges.clientId, ids), eq(seoChanges.status, "draft"))).groupBy(seoChanges.clientId),
  ]);
  return { lines: historyLines(changes, ideas, new Set(list.filter((c) => !c.gscSiteUrl).map((c) => c.id))), drafts: new Map(waiting.map((w) => [w.id, w.n])) };
}

/** How many lines "Not live yet" holds for these clients. */
export async function notLiveYet(ids: string[]) {
  const rows = ids.length ? await db.select(CHANGE).from(seoChanges).where(and(inArray(seoChanges.clientId, ids), inArray(seoChanges.status, ["approved", "queued", "manual", "failed", "live"]))) : [];
  return filterLines(historyLines(rows, [], new Set()), "open").length;
}

/** The texts of the changes on screen: what was there, and what came in its place. */
export async function changeTexts(ids: string[]) {
  const rows = ids.length ? await db.select({ id: seoChanges.id, before: seoChanges.before, after: seoChanges.after }).from(seoChanges).where(inArray(seoChanges.id, ids)) : [];
  return new Map(rows.map((r) => [r.id, r]));
}

/** The team by name, found by the address a change was approved under. */
export async function teamNames() {
  const rows = await db.select({ email: users.email, name: users.name }).from(users);
  return new Map(rows.flatMap((u) => (u.name?.trim() ? [[u.email.toLowerCase(), u.name.trim()] as const] : [])));
}
