"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { type PageList } from "@/lib/page-address";
import { pageList } from "@/lib/page-list";
import { syncSitemapPages } from "@/lib/index-coverage";
import * as sop from "@/lib/seo-sop";
import { isRequestMark, type RequestMark } from "@/lib/index-request-rules";
import { endFreeze as endPageFreeze, logOutsideChange } from "@/lib/seo-safe";
import { settleChanges } from "@/lib/page-changes";
import { SOP_STEPS } from "@/lib/seo-sop-steps";
import { PLACEMENT_LABEL, QUERY_TYPE_LABEL, type Placement } from "@/lib/seo-sop-content";
import { ASSISTANT_LABEL } from "@/lib/seo-sop-site";
import { spamState, SPAM_SAYS } from "@/lib/spam-rules";

const f = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.").slice(0, 400);
const oneOf = <T extends string>(labels: Record<T, string>, v: string): T | null => (v in labels ? (v as T) : null);
const ids = (fd: FormData, k = "ids") => fd.getAll(k).map(String).filter((x) => z.uuid().safeParse(x).success).slice(0, 2000);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;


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
    return f(fd, "on") === "1" ? "Ticked." : "Unticked.";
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
export async function healthCheck(fd: FormData) {
  await run(fd, async (c) => { const r = await sop.healthCheck(c); return `${SPAM_SAYS[spamState(r.spam)]}${r.hiddenLinks ? ` ${plural(r.hiddenLinks, "page")} with hidden links.` : ""}`; });
}
export async function readPage(fd: FormData) {
  await run(fd, async (c) => { const a = await sop.readPage(c, z.uuid().parse(f(fd, "pageId"))); return a.error ? `Could not read the page: ${a.error}` : `Page read (HTTP ${a.http}). Checks updated.`; });
}
export async function readAllPages(fd: FormData) {
  await run(fd, async (c) => {
    const w = await sop.workbook(c.id);
    const todo = w.pages.filter((p) => p.url).sort((a, b) => String((a.audit as sop.PageAudit).readAt ?? "").localeCompare(String((b.audit as sop.PageAudit).readAt ?? ""))).slice(0, 15);
    let ok = 0;
    for (const p of todo) { const a = await sop.readPage(c, p.id); if (!a.error) ok++; }
    return `${plural(ok, "page")} read and checked${todo.length > ok ? `, ${todo.length - ok} could not be read` : ""}.`;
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
  await run(fd, async (c) => `${plural(await sop.collectQueries(c, z.uuid().parse(f(fd, "pageId"))), "question")} added from free sources. Place each one: H2, FAQ, open fact or not relevant.`);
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
export async function addFact(fd: FormData) {
  await run(fd, async (c) => { const p = f(fd, "pageId"); await sop.addFact(c.id, f(fd, "question"), z.uuid().safeParse(p).success ? p : null); return "Open fact added."; });
}
export async function saveFact(fd: FormData) {
  await run(fd, async (c) => {
    const status = f(fd, "status"), src = f(fd, "sourceUrl");
    await sop.setFact(c.id, z.uuid().parse(f(fd, "id")), { status: ["open", "asked", "answered", "dropped"].includes(status) ? status : undefined, answer: fd.has("answer") ? f(fd, "answer") : undefined, sourceUrl: fd.has("sourceUrl") ? (/^https?:\/\//.test(src) ? src.slice(0, 500) : null) : undefined });
    return "Fact saved.";
  });
}
export async function markAllAsked(fd: FormData) {
  await run(fd, async (c) => {
    const w = await sop.workbook(c.id);
    const open = w.facts.filter((x) => x.status === "open");
    for (const x of open) await sop.setFact(c.id, x.id, { status: "asked" });
    return `${plural(open.length, "fact")} marked as asked.`;
  });
}

// ─── Drafts for approval (nothing goes live here) ───────
export async function proposeOnPage(fd: FormData) {
  await run(fd, async (c) => { const made = await sop.proposeOnPage(c, z.uuid().parse(f(fd, "pageId"))); return made.length ? `Drafted: ${made.join(", ")}. They wait for approval in Approvals → Website.` : "The page already matches; nothing drafted."; });
}
export async function proposeSchema(fd: FormData) {
  await run(fd, async (c) => { await sop.proposeSchema(c, z.uuid().parse(f(fd, "pageId"))); return "Schema drafted. Test it in Google's Rich Results Test after approval."; });
}
export async function auditAi(fd: FormData) {
  await run(fd, async (c) => { await sop.auditAiAccess(c); return "AI access checked: robots.txt, home page and /llms.txt."; });
}
export async function proposeLlms(fd: FormData) {
  await run(fd, async (c) => { await sop.proposeLlms(c, f(fd, "body").slice(0, 100000)); return "/llms.txt drafted. It waits for approval; the old file is kept for undo."; });
}
export async function proposeOrganization(fd: FormData) {
  await run(fd, async (c) => { await sop.proposeOrganization(c, f(fd, "sameAs").split(/\s+/)); return "Organization schema drafted for the home page."; });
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
