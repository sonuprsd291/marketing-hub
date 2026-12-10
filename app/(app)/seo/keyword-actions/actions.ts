"use server";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients, contentIdeas, keywordVolumes, keywordResearch } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { cleanGroup, parseKeywords } from "@/lib/rank-math";
import { addKeywords, MAX_KEYWORDS } from "@/lib/rank-tracker";
import { runResearch, suggestSeeds, buildStrategy, getResearch } from "@/lib/keyword-research";
import { researchInput, articleTitle, INTENT_LABEL, PAGE_TYPE_LABEL } from "@/lib/keyword-research-math";
import { freshIdeas } from "@/lib/idea-dedupe";
import { knownIdeas } from "@/lib/idea-memory";

const field = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const text = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.").slice(0, 300);
function done(clientId: string, msg: { ok?: string; error?: string }, extra: Record<string, string> = {}): never {
  const q = new URLSearchParams({ client: clientId, ...extra });
  if (msg.ok) q.set("ok", msg.ok);
  if (msg.error) q.set("error", msg.error);
  revalidatePath("/seo/keywords");
  redirect(`/seo/keywords?${q}`);
}
async function client(fd: FormData) {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(field(fd, "clientId"))) });
  if (!c) throw new Error("Client not found.");
  return c;
}
const goalOf = (fd: FormData) => field(fd, "goal").slice(0, 300) || null;
const researchId = (fd: FormData) => z.uuid().parse(field(fd, "researchId"));

/** Runs a keyword search (Keyword Planner, or DataForSEO within its monthly limit) and saves it. Changes nothing on the site. */
export async function searchKeywords(fd: FormData) {
  const user = await requirePermission("edit_content");
  const c = await client(fd);
  let id = "", msg: { ok?: string; error?: string };
  const keep = { seeds: field(fd, "seeds").slice(0, 1200), url: field(fd, "url").slice(0, 500), goal: field(fd, "goal").slice(0, 300) };
  try {
    const input = researchInput(keep.seeds, keep.url);
    const r = await runResearch(c, input, { goal: goalOf(fd), userId: user.userId, locationCode: Number(field(fd, "locationCode")) || undefined, languageCode: field(fd, "languageCode") || undefined });
    id = r.id;
    msg = r.ideas.length
      ? { ok: `${r.ideas.length} keyword ideas found${r.source.startsWith("dataforseo") ? ` via DataForSEO ($${r.costUsd.toFixed(3)})` : " via Google Keyword Planner"}.` }
      : { error: "Google returned no ideas for that. Try shorter or broader seed keywords." };
  } catch (e) { msg = { error: text(e) }; }
  done(c.id, msg, id ? { r: id } : Object.fromEntries(Object.entries(keep).filter(([, v]) => v)));
}

/** AI reads the business profile and goal and fills the seed box. One AI call; no keyword data is bought. */
export async function aiSeeds(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  const goal = goalOf(fd);
  let msg: { ok?: string; error?: string }, seeds = "";
  try {
    const s = await suggestSeeds(c, goal);
    if (!s.seeds.length) throw new Error("The AI didn't suggest any seeds. Add what the client sells in Client setup → Business profile, then try again.");
    seeds = s.seeds.map((x) => x.keyword).join("\n");
    msg = { ok: `${s.seeds.length} seed keywords suggested from ${c.name}'s profile${goal ? " and your goal" : ""}. ${s.note}${s.missing.length ? ` Filling in ${s.missing.slice(0, 3).join(", ")} would sharpen them.` : ""} Edit them, then search.`.slice(0, 600) };
  } catch (e) { msg = { error: text(e) }; }
  done(c.id, msg, { ...(seeds ? { seeds } : {}), ...(goal ? { goal } : {}), ...(field(fd, "url") ? { url: field(fd, "url") } : {}) });
}

/** AI turns a saved search into an intent-wise plan: clusters → one page each, priorities, quick wins, keywords to skip. */
export async function aiStrategy(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  const id = researchId(fd);
  let msg: { ok?: string; error?: string };
  try {
    const r = await getResearch(c.id, id);
    if (!r) throw new Error("That search is no longer saved. Run it again.");
    const goal = goalOf(fd);
    if (goal !== null && goal !== r.goal) { await db.update(keywordResearch).set({ goal }).where(eq(keywordResearch.id, r.id)); r.goal = goal; }
    const s = await buildStrategy(c, r);
    msg = { ok: `Strategy ready: ${s.clusters.length} topic cluster${s.clusters.length === 1 ? "" : "s"}, ${s.quickWins.length} quick win${s.quickWins.length === 1 ? "" : "s"}${s.skipped.length ? `, ${s.skipped.length} keywords set aside as not a fit` : ""}.` };
  } catch (e) { msg = { error: text(e) }; }
  done(c.id, msg, { r: id, view: "strategy" });
}

/** Saves the research volumes so Rankings shows them at once (no second lookup), then tracks the keywords. */
async function track(c: typeof clients.$inferSelect, rid: string, keywords: string[], group: string | null) {
  const r = await getResearch(c.id, rid);
  const ideas = new Map((r?.ideas ?? []).map((i) => [i.keyword, i]));
  const vols = keywords.flatMap((k) => ideas.has(k) ? [{ clientId: c.id, ...ideas.get(k)!, updatedAt: new Date() }] : []);
  if (vols.length) await db.insert(keywordVolumes).values(vols).onConflictDoUpdate({
    target: [keywordVolumes.clientId, keywordVolumes.keyword],
    set: { searches: sql`excluded.searches`, competition: sql`excluded.competition`, competitionIndex: sql`excluded.competition_index`, lowBid: sql`excluded.low_bid`, highBid: sql`excluded.high_bid`, trend: sql`excluded.trend`, updatedAt: sql`excluded.updated_at` },
  });
  return addKeywords(c, keywords.map((keyword) => ({ keyword, group })));
}

export async function trackResearchKeywords(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  const rid = researchId(fd), view = field(fd, "view");
  let msg: { ok?: string; error?: string };
  try {
    const keywords = parseKeywords(fd.getAll("keyword").map(String).join("\n"), MAX_KEYWORDS);
    if (!keywords.length) throw new Error("Tick at least one keyword.");
    const r = await track(c, rid, keywords, cleanGroup(field(fd, "group")));
    msg = r.added || r.moved ? { ok: `Tracking ${r.added} new keyword${r.added === 1 ? "" : "s"} in Rankings${r.moved ? `, ${r.moved} moved to the group` : ""}.${r.skipped ? ` ${r.skipped} already tracked or over the ${MAX_KEYWORDS} limit.` : ""}` }
      : { error: `Nothing added: already tracked or over the ${MAX_KEYWORDS}-keyword limit.` };
  } catch (e) { msg = { error: text(e) }; }
  done(c.id, msg, { r: rid, ...(view ? { view } : {}) });
}

/** Adds an article idea to the SEO To-do list (status new: nothing is written or published until someone works on it). */
export async function planArticle(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  const rid = researchId(fd), view = field(fd, "view");
  let msg: { ok?: string; error?: string };
  try {
    const r = await getResearch(c.id, rid);
    const ideas = new Map((r?.ideas ?? []).map((i) => [i.keyword, i]));
    const keywords = parseKeywords(fd.getAll("keyword").map(String).join("\n"), 12);
    if (!keywords.length) throw new Error("Tick at least one keyword.");
    const title = field(fd, "title").slice(0, 180) || articleTitle(keywords.map((k) => ({ keyword: k, searches: ideas.get(k)?.searches ?? null })));
    const cluster = field(fd, "cluster").slice(0, 80), intent = field(fd, "intent") as keyof typeof INTENT_LABEL, pageType = field(fd, "pageType") as keyof typeof PAGE_TYPE_LABEL;
    const vol = keywords.map((k) => `${k} (${ideas.get(k)?.searches ?? "?"}/mo)`).join(", ");
    const brief = [
      `Target keywords: ${vol}`,
      cluster && `Topic cluster: ${cluster}`,
      INTENT_LABEL[intent] && `Search intent: ${INTENT_LABEL[intent]}`,
      PAGE_TYPE_LABEL[pageType] && `Page type: ${PAGE_TYPE_LABEL[pageType]}`,
      field(fd, "why") && `Why: ${field(fd, "why").slice(0, 400)}`,
      r?.goal && `Goal: ${r.goal}`,
      "From Keyword research.",
    ].filter(Boolean).join("\n");
    const row = { clientId: c.id, type: "blog", title, brief, keywords, status: "new", data: { channel: "seo", source: "keyword_research", researchId: rid, intent: intent || null, pageType: pageType || null } };
    const fresh = freshIdeas([row], await knownIdeas(c.id));
    if (!fresh.length) throw new Error("That topic is already in the To-do list (or was done or dismissed recently).");
    await db.insert(contentIdeas).values(fresh);
    msg = { ok: `“${title}” added to the SEO To-do list. Open it there to draft the page; nothing goes live without approval.` };
  } catch (e) { msg = { error: text(e) }; }
  done(c.id, msg, { r: rid, ...(view ? { view } : {}) });
}

/** One click per strategy cluster: track its keywords under the cluster name and add its page to the To-do list. */
export async function adoptCluster(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  const rid = researchId(fd), index = Number(field(fd, "index"));
  let msg: { ok?: string; error?: string };
  try {
    const r = await getResearch(c.id, rid);
    const cl = r?.strategy?.clusters[index];
    if (!r || !cl) throw new Error("That plan has changed. Reload the page.");
    const t = await track(c, rid, cl.keywords.slice(0, 20), cleanGroup(cl.name));
    const brief = [cl.why || `Keyword cluster “${cl.name}”`, `Topic cluster: ${cl.name}`, `Search intent: ${INTENT_LABEL[cl.intent]}`, `Page type: ${PAGE_TYPE_LABEL[cl.pageType]}${cl.page ? ` (improve ${cl.page})` : " (new page)"}`, `Priority: ${cl.priority}`, `Target keywords: ${cl.keywords.join(", ")}`, r.goal && `Goal: ${r.goal}`, "From Keyword research strategy."].filter(Boolean).join("\n");
    const title = cl.page ? `Improve ${cl.page.replace(/^https?:\/\/[^/]+/, "") || "/"} for “${cl.keywords[0]}”` : articleTitle(cl.keywords.map((k) => ({ keyword: k, searches: r.ideas.find((i) => i.keyword === k)?.searches ?? null })));
    const row = { clientId: c.id, type: cl.page ? "refresh" : "blog", title, brief, keywords: cl.keywords.slice(0, 12), status: "new", data: { channel: "seo", source: "keyword_research", researchId: rid, intent: cl.intent, pageType: cl.pageType, priority: cl.priority, ...(cl.page ? { page: cl.page, sourceUrl: cl.page } : {}) } };
    const fresh = freshIdeas([row], await knownIdeas(c.id));
    if (fresh.length) await db.insert(contentIdeas).values(fresh);
    msg = { ok: `“${cl.name}”: ${t.added} keyword${t.added === 1 ? "" : "s"} now tracked in Rankings${fresh.length ? ", and the page is on the SEO To-do list" : " (the page was already on the To-do list)"}.` };
  } catch (e) { msg = { error: text(e) }; }
  done(c.id, msg, { r: rid, view: "strategy" });
}

export async function deleteResearch(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  await db.delete(keywordResearch).where(and(eq(keywordResearch.clientId, c.id), eq(keywordResearch.id, researchId(fd))));
  done(c.id, { ok: "Search removed." });
}

