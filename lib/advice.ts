import "server-only";
import { eq, inArray } from "drizzle-orm";
import { db, clients, seoKeywords, seoPages, seoServices } from "./db";
import { adviceFor, changeHits, ideaSuggestion, type Advice, type AdviceHit, type IdeaLike } from "./advice-rules";

/** The check for several clients, from what is saved now. Nothing is stored on a draft, so a changed rule counts for old drafts at once. */
export async function loadAdvice(ids: string[]): Promise<Map<string, Advice>> {
  const list = [...new Set(ids)];
  if (!list.length) return new Map();
  const [cs, services, kws] = await Promise.all([
    db.select({ id: clients.id, name: clients.name, website: clients.website, profile: clients.businessProfile, rules: clients.keywordRules }).from(clients).where(inArray(clients.id, list)),
    db.select({ clientId: seoServices.clientId, name: seoServices.name }).from(seoServices).where(inArray(seoServices.clientId, list)),
    db.select({ clientId: seoKeywords.clientId, keyword: seoKeywords.keyword, verdict: seoKeywords.verdict, reason: seoKeywords.excludeReason, page: seoPages.url }).from(seoKeywords).leftJoin(seoPages, eq(seoPages.id, seoKeywords.pageId)).where(inArray(seoKeywords.clientId, list)),
  ]);
  const by = new Map<string, typeof kws>();
  for (const k of kws) by.set(k.clientId, [...(by.get(k.clientId) ?? []), k]);
  return new Map(cs.map((c) => [c.id, adviceFor({ name: c.name, website: c.website, profile: c.profile, rules: c.rules, services: services.filter((s) => s.clientId === c.id).map((s) => s.name), keywords: by.get(c.id) ?? [] })]));
}
export const adviceOf = async (clientId: string) => (await loadAdvice([clientId])).get(clientId)!;

/** Each idea with the first rule of this client it breaks, or null. */
export async function checkedIdeas<T extends IdeaLike>(clientId: string, rows: T[]): Promise<{ row: T; why: string | null }[]> {
  if (!rows.length) return [];
  const a = await adviceOf(clientId);
  return rows.map((row) => ({ row, why: a.check(ideaSuggestion(row))[0]?.text ?? null }));
}
/** Ideas this client's own rules allow. */
export const allowedIdeas = async <T extends IdeaLike>(clientId: string, rows: T[]): Promise<T[]> => (await checkedIdeas(clientId, rows)).filter((x) => !x.why).map((x) => x.row);

/** A written article against the client's rules. An article is always a page of its own. */
export const articleSuggestion = (e: { title: string; article?: string | null; brief?: string | null; keywords: string[]; data: Record<string, unknown> }) => ({
  title: [e.title, e.data.seoTitle, e.data.metaDescription].filter((x) => typeof x === "string").join("\n"), text: e.article?.trim() ? e.article : e.brief, keywords: e.keywords, newPage: true,
});
type ArticleRow = Parameters<typeof articleSuggestion>[0] & { id: string; clientId: string };
export async function articleProblems(rows: ArticleRow[]): Promise<Map<string, AdviceHit[]>> {
  const all = await loadAdvice(rows.map((r) => r.clientId));
  return new Map(rows.map((r) => [r.id, (all.get(r.clientId)?.check(articleSuggestion(r)) ?? []).filter((h) => !accepted(r.data).has(hitKey(h)))] as const).filter(([, h]) => h.length));
}

/** A rule a person looked at and accepted for one idea. Only that one: a rule added later is raised again. */
export const hitKey = (h: AdviceHit) => `${h.kind}:${h.what}`;
const accepted = (d: IdeaLike["data"]) => new Set(Array.isArray(d?.rulesAccepted) ? d.rulesAccepted.map(String) : []);
/** For an idea about to be approved: what it breaks stops it, unless the person ticked “Approve anyway”. Gives what to save with it. */
export async function acceptIdea(idea: IdeaLike & { id: string; clientId: string }, accept: boolean): Promise<Record<string, unknown>> {
  const hits = (await ideaProblems([idea])).get(idea.id) ?? [];
  if (hits.length && !accept) throw new Error(`Not approved: this breaks the client's rules. ${hits[0].text} Dismiss it, or tick “Approve anyway”.`);
  return hits.length ? { rulesAccepted: [...accepted(idea.data), ...hits.map(hitKey)] } : {};
}
/** What each saved idea or website draft breaks today, by id. Only those with something to say are in the map. */
export async function ideaProblems(rows: (IdeaLike & { id: string; clientId: string })[]): Promise<Map<string, AdviceHit[]>> {
  const all = await loadAdvice(rows.map((r) => r.clientId));
  return new Map(rows.map((r) => [r.id, (all.get(r.clientId)?.check(ideaSuggestion(r)) ?? []).filter((h) => !accepted(r.data).has(hitKey(h)))] as const).filter(([, h]) => h.length));
}
export async function changeProblems(rows: { id: string; clientId: string; field: string; before: string; after: string; url?: string }[]): Promise<Map<string, AdviceHit[]>> {
  const all = await loadAdvice(rows.map((r) => r.clientId));
  return new Map(rows.map((r) => [r.id, all.has(r.clientId) ? changeHits(all.get(r.clientId)!, r) : []] as const).filter(([, h]) => h.length));
}
