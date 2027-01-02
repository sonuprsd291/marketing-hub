"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients, seoPages } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { type PageList } from "@/lib/page-address";
import { pageList } from "@/lib/page-list";
import { syncSitemapPages } from "@/lib/index-coverage";
import * as sop from "@/lib/seo-sop";
import * as questions from "@/lib/client-questions";
import { isUnanswered } from "@/lib/client-question-rules";
import { isRequestMark, type RequestMark } from "@/lib/index-request-rules";
import { endFreeze as endPageFreeze, logOutsideChange } from "@/lib/seo-safe";
import { settleChanges } from "@/lib/page-changes";
import { SOP_STEPS } from "@/lib/seo-sop-steps";
import { PLACEMENT_LABEL, QUERY_TYPE_LABEL, type Placement } from "@/lib/seo-sop-content";
import { ASSISTANT_LABEL } from "@/lib/seo-sop-site";
import { healthCheck as checkHealth, markFine } from "@/lib/hack-check";
import { healthSays, isFineKey } from "@/lib/hack-check-rules";
import { inWords, toDraft } from "@/lib/schema-plan";

const f = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.").slice(0, 400);
const oneOf = <T extends string>(labels: Record<T, string>, v: string): T | null => (v in labels ? (v as T) : null);
const ids = (fd: FormData, k = "ids") => fd.getAll(k).map(String).filter((x) => z.uuid().safeParse(x).success).slice(0, 2000);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** How many drafts one click writes, how many pages are open at the same moment, and how long one click may take. */
const AT_ONCE = 30, SIDE_BY_SIDE = 4, LONGEST = 180_000;
/** Works through a list, a few at a time. One that fails doesn't stop the others; what the time doesn't allow is left for the next click. */
async function fewAtATime<T, R>(list: T[], work: (x: T) => Promise<R>, stop = Date.now() + LONGEST) {
  const out: ({ ok: true; value: R } | { ok: false; error: string })[] = []; let next = 0;
  const worker = async () => { while (next < list.length && Date.now() < stop) { const i = next++; try { out[i] = { ok: true, value: await work(list[i]) }; } catch (e) { out[i] = { ok: false, error: errText(e) }; } } };
  await Promise.all(Array.from({ length: SIDE_BY_SIDE }, worker));
  return out;
}

/** Where to go back to: only an SEO page of the Hub. */
function back(fd: FormData) {
  const b = f(fd, "back");
  return b.startsWith("/seo/") && !b.startsWith("//") ? b : "/seo/steps";
}
function done(fd: FormData, clientId: string, msg: { ok?: string; error?: string }): never {
  const url = new URL(back(fd), "http://x");
  url.searchParams.set("client", clientId);
  url.searchParams.delete("ok"); url.searchParams.delete("error");
  if (msg.ok) url.searchParams.set("ok", msg.ok.slice(0, 600));
  if (msg.error) url.searchParams.set("error", msg.error.slice(0, 600));
  revalidatePath(url.pathname);
  redirect(`${url.pathname}?${url.searchParams}${f(fd, "hash") ? `#${f(fd, "hash").replace(/[^a-z0-9-]/gi, "")}` : ""}`);
}
const pageIds = async (clientId: string) => new Set((await db.select({ id: seoPages.id }).from(seoPages).where(eq(seoPages.clientId, clientId))).map((p) => p.id));
async function clientOf(fd: FormData) {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(f(fd, "clientId"))) });
  if (!c) throw new Error("Client not found.");
  return c;
}
/** Runs one step of work for a client and goes back with a message. Drafting needs edit_content. */
async function run(fd: FormData, work: (c: Awaited<ReturnType<typeof clientOf>>, user: { userId: string; name: string }) => Promise<string>, perm: "edit_content" | "publish_content" | "delete_content" = "edit_content") {
  const user = await requirePermission(perm);
  const c = await clientOf(fd);
  let msg: { ok?: string; error?: string };
  try { msg = { ok: await work(c, user) }; } catch (e) { msg = { error: errText(e) }; }
  done(fd, c.id, msg);
}

// ─── Checklist ticks ────────────────────────────────────
export async function tickItem(fd: FormData) {
  await run(fd, async (c, u) => {
    const key = f(fd, "key"), [step, item] = key.split(".");
    if (!SOP_STEPS.some((s) => s.key === step && s.checklist.some((i) => i.key === item))) throw new Error("Unknown checklist item.");
    await sop.setTick(c.id, key, f(fd, "on") === "1", u.name);
    return f(fd, "on") === "1" ? "Saved as checked." : "Open again.";
  });
}

// ─── Step 3 ─────────────────────────────────────────────
/** Reads the client's sitemap again for the page dropdowns. No redirect, so nothing typed in an open form is lost. */
export async function rereadSitemap(clientId: string): Promise<PageList | { error: string }> {
  await requirePermission("edit_content");
  try {
    const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(clientId)) });
    if (!c) throw new Error("Client not found.");
    if (!(await syncSitemapPages(c))) throw new Error("The sitemap couldn't be read or lists no pages. The last list is kept.");
    return await pageList(c.id);
  } catch (e) { return { error: errText(e) }; }
}
/** Logs page changes made outside the Hub: saves the numbers from before, freezes the pages for four weeks, then compares. */
export async function logOutside(fd: FormData) {
  await run(fd, async (c, u) => {
    const r = await logOutsideChange(c, { urls: f(fd, "urls").split(/\s+/).filter(Boolean), changedOn: f(fd, "changedOn"), reason: f(fd, "reason"), by: u.name });
    return `${plural(r.logged.length, "page")} logged.${r.already.length ? ` ${plural(r.already.length, "page")} already had this or a later change on record.` : ""}`;
  });
}
/** Pages the daily check found changed: our finished work, or something else. */
export async function settlePageChanges(fd: FormData) {
  await run(fd, async (c, u) => {
    const done = f(fd, "as") === "done", n = await settleChanges(c, ids(fd), done, u.name);
    return done ? `${plural(n, "page")} marked as done. The result is compared after four weeks; until then leave ${n === 1 ? "it" : "them"} alone.` : `${plural(n, "page")} saved as ${n === 1 ? "it is" : "they are"} now. No work was logged.`;
  });
}
export async function endFreeze(fd: FormData) {
  await run(fd, async (c, u) => { await endPageFreeze(c.id, z.uuid().parse(f(fd, "id")), u.name); return "Freeze ended. This change won't be compared any more."; });
}
export async function syncRanks(fd: FormData) {
  await run(fd, async (c) => { const r = await sop.syncRankTracking(c); return `Rank tracking matches the Keyword Map: ${plural(r.added, "keyword")} added, ${plural(r.moved, "group")} updated.`; });
}

// ─── Site check, pages, briefs, queries, facts ──────────
export async function healthCheck(fd: FormData) { await run(fd, async (c) => healthSays(await checkHealth(c))); }
/** A page or link the check lists is the client's own: not listed again, unless something else is found there. */
export async function markHealthFine(fd: FormData) {
  await run(fd, async (c, u) => {
    const key = f(fd, "key"), on = f(fd, "on") === "1";
    if (!isFineKey(key)) throw new Error("This one is not on the list any more. Open the page again.");
    await markFine(c.id, key, f(fd, "why"), u.name, on);
    return on ? "Marked as fine. It won't be listed again unless something else is found there." : "It is checked again from now on.";
  });
}
export async function readPage(fd: FormData) {
  await run(fd, async (c) => { const a = await sop.readPage(c, z.uuid().parse(f(fd, "pageId"))); return a.error ? `Could not read the page: ${a.error}` : `Page read (HTTP ${a.http}). Checks updated.`; });
}
/** The pages read longest ago, or never, come first. */
export async function readAllPages(fd: FormData) {
  await run(fd, async (c) => {
    const at = (p: { audit: unknown }) => String((p.audit as sop.PageAudit).readAt ?? ""), all = (await sop.workbook(c.id)).pages.filter((p) => p.url).sort((a, b) => at(a).localeCompare(at(b)));
    const r = await fewAtATime(all, (p) => sop.readPage(c, p.id)), ok = r.filter((x) => x.ok && !x.value.error).length;
    return `${plural(ok, "page")} read and checked${r.length > ok ? `, ${r.length - ok} could not be read` : ""}${all.length > r.length ? `. ${plural(all.length - r.length, "page")} left: press again to go on` : ""}.`;
  });
}
/** A person has read the client profile and says it is right. Needed before briefs are written from it. */
export async function confirmProfile(fd: FormData) {
  await run(fd, async (c, u) => { const r = await sop.confirmProfile(c, u.name, f(fd, "key")); return `Profile confirmed. You can write briefs now.${r.excluded ? ` ${plural(r.excluded, "keyword")} excluded by the profile.` : ""}${r.lifted ? ` ${plural(r.lifted, "keyword")} back in To check: the profile no longer rules them out.` : ""}`; });
}
export async function writeBrief(fd: FormData) {
  await run(fd, async (c) => {
    const urls = f(fd, "competitors").split(/\s+/).filter((u) => /^https?:\/\//.test(u)).slice(0, 3);
    await sop.writeBrief(c, z.uuid().parse(f(fd, "pageId")), urls);
    return "Brief written. Check the missing facts and send them to the client in one message.";
  });
}
export async function collectQueries(fd: FormData) {
  await run(fd, async (c) => `${plural(await sop.collectQueries(c, z.uuid().parse(f(fd, "pageId"))), "question")} added from free sources. Place each one: a section, the FAQ, ask the client, or not relevant.`);
}
export async function addQueries(fd: FormData) {
  await run(fd, async (c) => {
    const src = f(fd, "source");
    const n = await sop.addQueries(c, z.uuid().parse(f(fd, "pageId")), f(fd, "questions").split("\n").map((q) => ({ question: q, source: (["paa", "sales", "forum", "ai", "competitor", "manual"].includes(src) ? src : "manual") as "manual" })));
    return `${plural(n, "question")} added.`;
  });
}
export async function saveQueries(fd: FormData) {
  await run(fd, async (c) => {
    let n = 0;
    for (const id of ids(fd, "row")) {
      const placement = oneOf<Placement>(PLACEMENT_LABEL, f(fd, `pl_${id}`)), type = oneOf(QUERY_TYPE_LABEL, f(fd, `t_${id}`));
      if (`${placement}|${type}` === f(fd, `o_${id}`)) continue;
      await sop.setQuery(c.id, id, { placement: placement ?? undefined, type: type ?? undefined }); n++;
    }
    for (const id of ids(fd, "del")) { await sop.deleteQuery(c.id, id); n++; }
    return n ? `${plural(n, "question")} saved.` : "Nothing changed.";
  });
}
// ─── Client questions ───────────────────────────────────
export async function addQuestion(fd: FormData) {
  await run(fd, async (c) => { const p = f(fd, "pageId"); await questions.addQuestion(c.id, f(fd, "question"), (await pageIds(c.id)).has(p) ? p : null); return "Question added."; });
}
/** Saves every answer and change on the screen in one go; a button on a row can also leave its question out, or ask it after all. */
export async function saveQuestions(fd: FormData) {
  await run(fd, async (c) => {
    const rows = new Map((await questions.clientQuestions(c.id)).map((q) => [q.id, q])), own = await pageIds(c.id), drop = f(fd, "drop"), restore = f(fd, "restore");
    const text = (k: string) => (fd.has(k) ? f(fd, k) : undefined);
    let answers = 0, changed = 0;
    for (const id of new Set([...ids(fd, "row"), drop, restore])) {
      const q = rows.get(id), page = text(`p_${id}`);
      if (!q) continue;
      const r = await questions.saveQuestion(c.id, q, { question: text(`q_${id}`), pageId: page === undefined ? undefined : own.has(page) ? page : null, answer: text(`a_${id}`), sourceUrl: text(`u_${id}`), drop: id === drop, restore: id === restore });
      if (r.answered) answers++; else if (r.changed) changed++;
    }
    const left = (await questions.clientQuestions(c.id)).filter(isUnanswered).length, said = [answers ? `${plural(answers, "answer")} saved.` : "", drop ? "Question left out." : restore ? "The question is back on the list." : changed && !answers ? "Saved." : ""].filter(Boolean);
    return said.length ? [...said, left ? `${plural(left, "question")} still ${left === 1 ? "needs" : "need"} an answer.` : "Nothing is left to ask."].join(" ") : "Nothing changed.";
  });
}
export async function markQuestionsAsked(fd: FormData) {
  await run(fd, async (c) => { const n = await questions.markAsked(c.id); return n ? `${plural(n, "question")} marked as asked today.` : "No question is open."; });
}

// ─── Drafts for approval (nothing goes live here) ───────
export async function proposeOnPage(fd: FormData) {
  await run(fd, async (c) => { const made = await sop.proposeOnPage(c, z.uuid().parse(f(fd, "pageId"))); return made.length ? `Drafted: ${made.join(", ")}. They wait for approval in Approvals → Website.` : "The page already matches; nothing drafted."; });
}
export async function proposeSchema(fd: FormData) {
  await run(fd, async (c) => { const r = await sop.proposeSchema(c, z.uuid().parse(f(fd, "pageId"))); return r ? `Labels for ${inWords(r.adds)} are drafted. They wait for your approval.` : "The page was read again. There is nothing new to draft for it."; });
}
/** One click for every page with missing labels. Each page is read again first; all of it waits for approval. */
export async function proposeAllSchema(fd: FormData) {
  await run(fd, async (c) => {
    const todo = (await sop.pageLabels(c, await sop.workbook(c.id))).filter(toDraft);
    const r = await fewAtATime(todo.slice(0, AT_ONCE), (x) => sop.proposeSchema(c, x.page.id)), made = r.filter((x) => x.ok && x.value).length, none = r.filter((x) => x.ok && !x.value).length, failed = r.flatMap((x) => (x.ok ? [] : [x.error]));
    if (!made && failed.length) throw new Error(failed[0]);
    return `${made ? `Labels drafted for ${plural(made, "page")}. They wait for your approval.` : "Nothing new was drafted."}${none ? ` ${plural(none, "page")} had nothing new to draft.` : ""}${failed.length ? ` ${plural(failed.length, "page")} left out: ${failed[0]}` : ""}${todo.length > r.length ? ` ${plural(todo.length - r.length, "page")} left: press again to go on.` : ""}`;
  });
}
/** Ratings in the labels are no longer listed as wrong: a person says real customers wrote the reviews. */
export async function markReviewsReal(fd: FormData) {
  await run(fd, async (c, u) => { const on = f(fd, "on") === "1"; await sop.saveAudit(c.id, "realReviews", on ? { at: new Date().toISOString(), by: u.name } : null); return on ? "Saved. Ratings are no longer listed as wrong for this client." : "Ratings are checked again."; });
}
export async function auditAi(fd: FormData) {
  await run(fd, async (c) => { await sop.auditAiAccess(c); return "AI access checked: robots.txt, home page and /llms.txt."; });
}
export async function proposeLlms(fd: FormData) {
  await run(fd, async (c) => { await sop.proposeLlms(c, f(fd, "body").slice(0, 100000)); return "/llms.txt drafted. It waits for approval; the old file is kept for undo."; });
}
export async function proposeOrganization(fd: FormData) {
  await run(fd, async (c) => { await sop.proposeOrganization(c, f(fd, "sameAs").split(/\s+/)); return "The label for the business is drafted for the home page. It waits for your approval."; });
}
export async function logAiCheck(fd: FormData) {
  await run(fd, async (c, u) => {
    const a = f(fd, "assistant");
    await sop.logAiCheck(c.id, u.userId, { prompt: f(fd, "prompt"), assistant: a in ASSISTANT_LABEL ? a : "chatgpt", present: f(fd, "present") === "1", said: f(fd, "said"), sources: f(fd, "sources") });
    return "Check logged.";
  });
}

// ─── Step 10 ────────────────────────────────────────────
export async function setupIndexNow(fd: FormData) {
  await run(fd, async (c) => { await sop.setupIndexNow(c); return "IndexNow key made and its key file drafted. Approve it; once it is live, changed pages are sent to Bing and other engines for free."; });
}
/** Submitting tells search engines; it changes nothing on the site, but it is a release step, so it needs publish rights. */
export async function submitIndexNow(fd: FormData) {
  await run(fd, async (c) => {
    const w = await sop.workbook(c.id);
    const sel = new Set(ids(fd));
    const urls = w.pages.filter((p) => p.url && sel.has(p.id)).map((p) => p.url!);
    if (!urls.length) throw new Error("Tick the pages to submit.");
    const r = await sop.submitIndexNow(c, urls);
    if (!r.ok) throw new Error(r.text);
    return `${plural(urls.length, "URL")} submitted to IndexNow: ${r.text}`;
  }, "publish_content");
}
/** The page comes bound to the action: React drops a button's own name and value when formAction is a server action. */
export async function markIndexRequest(pageId: string, mark: RequestMark, fd: FormData) {
  await run(fd, async (c) => {
    if (!isRequestMark(mark)) throw new Error("Unknown choice.");
    await sop.markIndexRequest(c.id, z.uuid().parse(pageId), mark);
    return mark === "accepted" ? "Saved: Google accepted the request." : mark === "quota" ? "Saved. The page is on tomorrow's list." : "Mark undone.";
  });
}
