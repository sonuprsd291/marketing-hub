import "server-only";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { db, clients, offpageLinks, rankKeywords, seoPages, serpResults, taskLogs, tasks, workLogs, type Client, type OffpageLink, type Task } from "./db";
import { aiJson, brandContext } from "./ai";
import { offers } from "./client-services";
import { safeFetch } from "./safe-fetch";
import { competitorBrands } from "./seo-profile-rules";
import { OPEN_STATUSES, MAX_ENTRY_LINKS, isRepeating, nextTurn, repeatEnded, type TaskLink } from "./task-rules";
import { taskToday } from "./tasks";
import {
  BLOCKED_FOR_ALL, KEEP_READY, chooseLink, findSites, isBacklink, isLost, isOffpageText, perDay, readLink, readLiveUrl, settleCheck, siteName, siteOf, typeFor, withLink,
  type LinkCheck, type OffpageDraft, type PastSite, type SiteType, type SkipReason, type TargetPage,
} from "./offpage-rules";

/* Off-page links: a ready list of sites per client, the text for each, and a weekly check that built links are still there.
   The Hub never submits anything: a person posts the text and pastes the address. */

const OFFPAGE_TYPE = "Backlinks / off-page";
const clean = (url: string) => { try { const u = new URL(url.trim()); u.hash = ""; return u.href.length <= 1000 ? u.href : null; } catch { return null; } };
const homeOf = (c: Pick<Client, "website">) => `https://${new URL(/^https?:\/\//i.test(c.website!) ? c.website! : `https://${c.website}`).host}/`;
const sameText = (a: string | null, b: string | null) => !!a?.trim() && a.trim().toLowerCase() === b?.trim().toLowerCase();

// ─── Filling the list ───
/** Backlinks the team logged earlier, on off-page tasks and in the Work log. They show which sites work and what the client already has. */
async function readLogged(c: Client): Promise<void> {
  const own = siteOf(c.website);
  const [logged, done, worklog] = await Promise.all([
    db.select({ links: taskLogs.links, day: taskLogs.day, userId: taskLogs.userId, title: tasks.title, type: tasks.type, note: taskLogs.note }).from(taskLogs).innerJoin(tasks, eq(taskLogs.taskId, tasks.id))
      .where(and(eq(tasks.clientId, c.id), eq(taskLogs.kind, "work"), sql`jsonb_array_length(${taskLogs.links}) > 0`)),
    db.select({ links: tasks.links, day: tasks.workDate, userId: tasks.assigneeId, title: tasks.title, type: tasks.type }).from(tasks).where(and(eq(tasks.clientId, c.id), eq(tasks.status, "done"), sql`jsonb_array_length(${tasks.links}) > 0`)),
    db.select({ link: workLogs.link, day: workLogs.day, userId: workLogs.userId, title: tasks.title, type: tasks.type, note: workLogs.note }).from(workLogs).leftJoin(tasks, eq(workLogs.taskId, tasks.id)).where(and(eq(workLogs.clientId, c.id), isNotNull(workLogs.link))),
  ]);
  const rows = new Map<string, typeof offpageLinks.$inferInsert>();
  for (const e of [...logged, ...done.map((d) => ({ ...d, note: null })), ...worklog.map((w) => ({ ...w, links: [{ url: w.link!, label: null }] }))]) {
    if (e.type !== OFFPAGE_TYPE && !isOffpageText(e.title, e.type, e.note)) continue;
    for (const l of e.links) {
      const url = clean(l.url);
      if (!url || !isBacklink(url, own) || rows.has(url)) continue;
      const domain = siteName(url);
      rows.set(url, { clientId: c.id, domain, type: typeFor(domain, e.title, e.note), status: "built", source: "logged", liveUrl: url, builtOn: e.day, builtBy: e.userId });
    }
  }
  const list = [...rows.values()];
  for (let i = 0; i < list.length; i += 200) await db.insert(offpageLinks).values(list.slice(i, i + 200)).onConflictDoNothing();
}

async function targetPages(c: Client): Promise<TargetPage[]> {
  const own = siteOf(c.website);
  const [pages, kws] = await Promise.all([
    db.select({ url: seoPages.url, keyword: seoPages.primaryKeyword, priority: seoPages.priority }).from(seoPages).where(and(eq(seoPages.clientId, c.id), isNotNull(seoPages.url), isNotNull(seoPages.primaryKeyword), ne(seoPages.action, "merge"))),
    db.select({ url: rankKeywords.targetUrl, keyword: rankKeywords.keyword, main: rankKeywords.main }).from(rankKeywords).where(and(eq(rankKeywords.clientId, c.id), isNotNull(rankKeywords.targetUrl))).orderBy(desc(rankKeywords.main)),
  ]);
  const out = new Map<string, TargetPage>();
  const add = (url: string, keyword: string | null, priority: number) => { const u = clean(url); if (u && siteOf(u) === own && !out.has(u)) out.set(u, { url: u, keyword, priority }); };
  for (const p of pages) add(p.url!, p.keyword, /high/i.test(p.priority ?? "") ? 3 : /low/i.test(p.priority ?? "") ? 1 : 2);
  for (const k of kws) add(k.url!, k.keyword, k.main ? 3 : 1);
  return [...out.values()];
}

/** Tops the client's list up to KEEP_READY jobs. Reads only the Hub's own data, so it costs nothing. Returns how many were added. */
export async function fillJobs(c: Client): Promise<number> {
  if (!siteOf(c.website)) throw new Error("Add the client's website in Client setup first.");
  await readLogged(c);
  const mine = await db.select().from(offpageLinks).where(eq(offpageLinks.clientId, c.id));
  const room = KEEP_READY - mine.filter((m) => m.status === "todo").length;
  if (room <= 0) return 0;
  const since = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
  const [serp, past, blocked, pages] = await Promise.all([
    db.selectDistinctOn([serpResults.keywordId, serpResults.domain], { domain: serpResults.domain, position: serpResults.position, url: serpResults.url, keyword: rankKeywords.keyword }).from(serpResults)
      .innerJoin(rankKeywords, eq(serpResults.keywordId, rankKeywords.id)).where(and(eq(rankKeywords.clientId, c.id), gte(serpResults.date, since))).orderBy(serpResults.keywordId, serpResults.domain, desc(serpResults.date)),
    db.selectDistinct({ domain: offpageLinks.domain, type: offpageLinks.type, clientId: offpageLinks.clientId, industry: clients.industry }).from(offpageLinks).innerJoin(clients, eq(offpageLinks.clientId, clients.id))
      .where(and(ne(offpageLinks.clientId, c.id), eq(offpageLinks.status, "built"), inArray(offpageLinks.state, ["live", "other_page"]))),
    db.selectDistinct({ domain: offpageLinks.domain }).from(offpageLinks).where(and(eq(offpageLinks.status, "skipped"), inArray(offpageLinks.skipReason, BLOCKED_FOR_ALL))),
    targetPages(c),
  ]);
  const bySite = Map.groupBy(past, (p) => p.domain);
  const sites: PastSite[] = [...bySite].map(([domain, rows]) => ({ domain, type: rows.find((r) => r.type !== "guest")?.type ?? "guest", clients: new Set(rows.map((r) => r.clientId)).size, sameIndustry: rows.some((r) => sameText(r.industry, c.industry)) }));
  const found = findSites({ own: siteOf(c.website), rivals: competitorBrands(c.businessProfile), serp, past: sites, have: mine.map((m) => ({ domain: m.domain, status: m.status, day: m.builtOn })), blocked: blocked.map((b) => b.domain), india: c.currency === "INR", today: taskToday() }).slice(0, room);
  const links = mine.filter((m) => m.status !== "skipped").map((m) => ({ targetUrl: m.targetUrl, anchorKind: m.anchorKind }));
  const rows = found.map((f) => {
    const link = chooseLink({ type: f.type, brand: c.name, home: homeOf(c), pages, links });
    links.push(link);
    return { clientId: c.id, domain: f.domain, type: f.type, foundUrl: f.foundUrl, why: f.why, keyword: f.keyword ?? pages.find((p) => p.url === link.targetUrl)?.keyword ?? null, score: f.score, ...link };
  });
  if (!rows.length) return 0;
  return (await db.insert(offpageLinks).values(rows).onConflictDoNothing().returning({ id: offpageLinks.id })).length;
}

/** Daily: every SEO client with a website. One client's failure does not stop the rest. */
export async function fillAll(list: Client[]): Promise<string[]> {
  const errors: string[] = [];
  for (const c of list) if (offers(c, "seo") && siteOf(c.website)) await fillJobs(c).catch((e) => errors.push(`${c.name}/off-page list: ${e instanceof Error ? e.message.slice(0, 200) : "failed"}`));
  return errors;
}

// ─── Reading ───
/** The client's repeating off-page task, if there is one: it sets the daily target and keeps the log. The person's own task comes first. */
async function offpageTask(clientId: string, userId: string | null): Promise<Task | null> {
  const today = taskToday();
  const rows = await db.select().from(tasks).where(and(eq(tasks.clientId, clientId), ne(tasks.recurrence, "none"), inArray(tasks.status, OPEN_STATUSES))).orderBy(asc(tasks.createdAt));
  const fits = rows.filter((t) => (t.type === OFFPAGE_TYPE || isOffpageText(t.title, t.type)) && !repeatEnded(t, today) && !(t.startDate && t.startDate > today));
  return fits.find((t) => t.assigneeId === userId) ?? fits[0] ?? null;
}
export async function offpageList(c: Client, userId: string) {
  const [rows, task] = await Promise.all([db.select().from(offpageLinks).where(eq(offpageLinks.clientId, c.id)).orderBy(desc(offpageLinks.score), asc(offpageLinks.createdAt), asc(offpageLinks.domain)), offpageTask(c.id, userId)]);
  const today = taskToday(), built = rows.filter((r) => r.status === "built").sort((a, b) => (b.builtOn ?? "").localeCompare(a.builtOn ?? ""));
  return { jobs: rows.filter((r) => r.status === "todo"), built, skipped: rows.filter((r) => r.status === "skipped" && r.source !== "logged"), task, target: perDay(task), builtToday: built.filter((r) => r.builtOn === today && r.source !== "logged").length };
}
/** Per client: jobs ready, built this month, links not found. For the page without a client chosen. */
export async function offpageCounts() {
  const month = `${taskToday().slice(0, 7)}-01`;
  return db.select({ id: clients.id, name: clients.name, ready: sql<number>`count(*) filter (where ${offpageLinks.status} = 'todo')::int`, built: sql<number>`count(*) filter (where ${offpageLinks.status} = 'built' and ${offpageLinks.builtOn} >= ${month})::int`, lost: sql<number>`count(*) filter (where ${offpageLinks.status} = 'built' and ${offpageLinks.state} in ('missing','gone'))::int` })
    .from(offpageLinks).innerJoin(clients, eq(offpageLinks.clientId, clients.id)).where(eq(clients.active, true)).groupBy(clients.id).orderBy(asc(clients.name));
}

async function rowOf(c: Client, id: string): Promise<OffpageLink> {
  const r = await db.query.offpageLinks.findFirst({ where: and(eq(offpageLinks.id, id), eq(offpageLinks.clientId, c.id)) });
  if (!r) throw new Error("This site is no longer on the list. Reload the page.");
  return r;
}

// ─── The text ───
const SYSTEM = `You are an off-page SEO writer for a marketing agency. You write text a person will post on another website for the client.
Rules:
- Use only facts given about the client. Never invent prices, numbers, certificates, awards, years, clients or addresses. If a needed fact is missing, write [VERIFY: what is needed].
- Plain, specific English a buyer understands. No hype, no keyword stuffing.
- The text must be new, not a copy of the client's website.
- Never name a competitor.`;
/** Writes the listing text, article or message for one job. Nothing is sent: a person copies it. */
export async function writeDraft(c: Client, id: string): Promise<void> {
  const r = await rowOf(c, id);
  if (r.status !== "todo") throw new Error("This link is already built or skipped.");
  const ask = r.type === "directory"
    ? `Write a business listing for ${r.domain}. JSON: {"title": business name plus what it does (max 70 characters), "short": one-line summary (max 150 characters), "body": the full description, 90 to 130 words, then a blank line and a "- " list of up to 8 products or services from the profile}. No links in the text.`
    : `Write an article for ${r.domain}${r.type === "guest" ? ", offered as a guest article" : ""}. Topic: something useful to the client's buyers around “${r.keyword ?? c.industry ?? c.name}”. It informs first and is not an advert. 500 to 700 words, with ## headings and short paragraphs separated by blank lines. Link exactly once, in a natural sentence, written as [${r.anchor}](${r.targetUrl}). No other links.
JSON: {"title": article title (max 70 characters), "short": one-sentence summary, "body": the article without its title${r.type === "guest" ? `, "message": a polite message of 60 to 100 words to the site's editor for their contact page: why the article helps their readers, the title, and an offer to change it. No payment offer, no names of people` : ""}}`;
  const out = await aiJson<Partial<Record<"title" | "short" | "body" | "message", unknown>>>(SYSTEM, `${brandContext(c)}\n\n${ask}`, 3000, { timeoutMs: 120000 });
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const title = text(out.title, 200), body = text(out.body, 12000);
  if (!title || body.length < 80) throw new Error("The AI's answer was incomplete. Try again.");
  const draft: OffpageDraft = { title, body: r.type === "directory" || !r.anchor || !r.targetUrl ? body : withLink(body, r.anchor, r.targetUrl), at: new Date().toISOString(), ...(text(out.short, 400) ? { short: text(out.short, 400) } : {}), ...(text(out.message, 2000) ? { message: text(out.message, 2000) } : {}) };
  await db.update(offpageLinks).set({ draft, updatedAt: new Date() }).where(and(eq(offpageLinks.id, r.id), eq(offpageLinks.status, "todo")));
}
/** Text for several jobs, three at a time. Jobs that fail are counted, the rest are kept. */
export async function writeDrafts(c: Client, ids: string[]): Promise<{ written: number; errors: string[] }> {
  const errors: string[] = []; let written = 0;
  for (let i = 0; i < ids.length; i += 3) await Promise.all(ids.slice(i, i + 3).map((id) => writeDraft(c, id).then(() => { written++; }, (e) => { errors.push(e instanceof Error ? e.message : "failed"); })));
  return { written, errors: [...new Set(errors)] };
}

// ─── Built, skipped, added ───
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** Adds the link to today's entry on the repeating task, and moves a daily task on once its target is met. */
async function logOnTask(tx: Tx, task: Task, userId: string, link: TaskLink, today: string): Promise<boolean> {
  const [t] = await tx.select().from(tasks).where(eq(tasks.id, task.id)).for("update");
  if (!t || !isRepeating(t) || !(OPEN_STATUSES as string[]).includes(t.status)) return false;
  const [entry] = await tx.select().from(taskLogs).where(and(eq(taskLogs.taskId, t.id), eq(taskLogs.kind, "work"), eq(taskLogs.day, today))).orderBy(desc(taskLogs.createdAt)).limit(1);
  const links = [...(entry?.links ?? []), link], n = (entry?.doneCount ?? entry?.links.length ?? 0) + 1, goal = t.target ?? perDay(t), outcome = n >= goal ? "done" : "partial";
  if (links.length > MAX_ENTRY_LINKS) return false;
  if (entry) await tx.update(taskLogs).set({ links, doneCount: n, target: goal, outcome, reason: null }).where(eq(taskLogs.id, entry.id));
  else await tx.insert(taskLogs).values({ taskId: t.id, userId, kind: "work", day: today, links, doneCount: n, target: goal, outcome });
  if (t.recurrence === "daily" && outcome === "done" && (!t.dueDate || t.dueDate <= today)) {
    const { due, finished } = nextTurn(t, today);
    await tx.update(tasks).set(finished ? { status: "done", completedAt: new Date(), workDate: t.endDate ?? today, updatedAt: new Date() } : { status: "todo", dueDate: due, updatedAt: new Date() }).where(eq(tasks.id, t.id));
    await tx.insert(taskLogs).values({ taskId: t.id, userId, kind: "status", note: finished ? "Done; last turn, repeating work finished" : `Done for ${today}; next ${due}` });
  } else if (t.status === "todo") await tx.update(tasks).set({ status: "in_progress", updatedAt: new Date() }).where(eq(tasks.id, t.id));
  return true;
}
const notTwice = (e: unknown): never => { if (/offpage_live_url/.test(`${e instanceof Error ? `${e.message} ${(e.cause as Error | undefined)?.message ?? ""}` : e}`)) throw new Error("This link is already on the client's list."); throw e; };

/** Saves the live link, logs it on the repeating task, then reads the page once. */
export async function markBuilt(c: Client, id: string, liveUrl: string, userId: string): Promise<{ state: LinkCheck["state"]; logged: string | null }> {
  const r = await rowOf(c, id), url = readLiveUrl(liveUrl, siteOf(c.website), r.domain), task = await offpageTask(c.id, userId), today = taskToday();
  const logged = await db.transaction(async (tx) => {
    const [ok] = await tx.update(offpageLinks).set({ status: "built", liveUrl: url, builtOn: today, builtBy: userId, state: null, misses: 0, checkedAt: null, updatedAt: new Date() }).where(and(eq(offpageLinks.id, r.id), eq(offpageLinks.status, "todo"))).returning({ id: offpageLinks.id });
    if (!ok) throw new Error("Someone already finished or skipped this site. Reload the page.");
    if (!task || !(await logOnTask(tx, task, userId, { url, label: r.domain }, today))) return null;
    await tx.update(offpageLinks).set({ taskId: task.id }).where(eq(offpageLinks.id, r.id));
    return task.title;
  }).catch(notTwice);
  return { state: await checkLink(r.id), logged };
}
/** A link built without a job on the list. */
export async function addBuilt(c: Client, liveUrl: string, targetUrl: string, anchor: string, userId: string) {
  const own = siteOf(c.website), url = readLiveUrl(liveUrl, own, null), target = targetUrl ? clean(targetUrl) : homeOf(c);
  if (!target || siteOf(target) !== own) throw new Error("The linked page must be on the client's website.");
  if (await db.query.offpageLinks.findFirst({ where: and(eq(offpageLinks.clientId, c.id), eq(offpageLinks.liveUrl, url)) })) throw new Error("This link is already on the client's list.");
  const domain = siteName(url), open = await db.query.offpageLinks.findFirst({ where: and(eq(offpageLinks.clientId, c.id), eq(offpageLinks.domain, domain), eq(offpageLinks.status, "todo")) });
  const set = { targetUrl: target, anchor: anchor.slice(0, 200) || null, anchorKind: null };
  // The site was waiting on the list: that job is now done.
  const id = open ? open.id : (await db.insert(offpageLinks).values({ clientId: c.id, domain, type: typeFor(domain), source: "added", why: "Added by the team.", ...set }).returning({ id: offpageLinks.id }))[0].id;
  if (open) await db.update(offpageLinks).set(set).where(eq(offpageLinks.id, open.id));
  return markBuilt(c, id, url, userId);
}
/** A site a person wants on the list. It goes to the top. */
export async function addSite(c: Client, site: string, type: SiteType) {
  const own = siteOf(c.website), domain = siteName(site);
  if (!own) throw new Error("Add the client's website in Client setup first.");
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) throw new Error("Type the site's address, like example.com");
  if (!isBacklink(`https://${domain}`, own)) throw new Error("That site can't hold a link for this client.");
  const [pages, mine] = await Promise.all([targetPages(c), db.select({ targetUrl: offpageLinks.targetUrl, anchorKind: offpageLinks.anchorKind }).from(offpageLinks).where(and(eq(offpageLinks.clientId, c.id), ne(offpageLinks.status, "skipped")))]);
  const [r] = await db.insert(offpageLinks).values({ clientId: c.id, domain, type, source: "added", why: "Added by the team.", score: 1000, foundUrl: /^https?:\/\//i.test(site) ? clean(site) : null, ...chooseLink({ type, brand: c.name, home: homeOf(c), pages, links: mine }) }).onConflictDoNothing().returning({ id: offpageLinks.id });
  if (!r) throw new Error(`${domain} is already on the list.`);
  return domain;
}
export async function skipSite(c: Client, id: string, reason: SkipReason) {
  const r = await rowOf(c, id);
  await db.update(offpageLinks).set({ status: "skipped", skipReason: reason, updatedAt: new Date() }).where(and(eq(offpageLinks.id, r.id), eq(offpageLinks.status, "todo")));
  // Blocked for everyone: it leaves the other clients' lists too.
  if (BLOCKED_FOR_ALL.includes(reason)) await db.delete(offpageLinks).where(and(eq(offpageLinks.domain, r.domain), eq(offpageLinks.status, "todo"), eq(offpageLinks.source, "found")));
  return r.domain;
}
/** Puts a skipped site, or a link saved by mistake, back on the list. The link also leaves the task's entry. */
export async function putBack(c: Client, id: string) {
  const r = await rowOf(c, id);
  if (r.status === "todo") return r.domain;
  await db.transaction(async (tx) => {
    if (r.status === "built" && r.taskId && r.liveUrl) {
      const [entry] = await tx.select().from(taskLogs).where(and(eq(taskLogs.taskId, r.taskId), eq(taskLogs.kind, "work"), sql`${taskLogs.links} @> ${JSON.stringify([{ url: r.liveUrl }])}::jsonb`)).limit(1).for("update");
      if (entry) {
        const links = entry.links.filter((l) => l.url !== r.liveUrl), n = Math.max(0, (entry.doneCount ?? entry.links.length) - 1);
        if (!links.length && !n && !entry.note) await tx.delete(taskLogs).where(eq(taskLogs.id, entry.id));
        else await tx.update(taskLogs).set({ links, doneCount: n, outcome: entry.target && n < entry.target ? "partial" : entry.outcome }).where(eq(taskLogs.id, entry.id));
      }
    }
    // A link read from old logs stays known, or the next run would read it again.
    if (r.source === "logged") { await tx.update(offpageLinks).set({ status: "skipped", skipReason: "not_fit", updatedAt: new Date() }).where(eq(offpageLinks.id, r.id)); return; }
    const [other] = await tx.select({ id: offpageLinks.id }).from(offpageLinks).where(and(eq(offpageLinks.clientId, c.id), eq(offpageLinks.domain, r.domain), eq(offpageLinks.status, "todo"))).limit(1);
    if (other) await tx.delete(offpageLinks).where(eq(offpageLinks.id, r.id));
    else await tx.update(offpageLinks).set({ status: "todo", skipReason: null, liveUrl: null, builtOn: null, builtBy: null, taskId: null, state: null, nofollow: false, noindex: false, misses: 0, checkedAt: null, updatedAt: new Date() }).where(eq(offpageLinks.id, r.id));
  });
  return r.domain;
}

// ─── Checking links ───
const MAX_BYTES = 2_000_000;
/** The start of a page as text. Other sites can send anything, so it stops at 2 MB. */
async function readStart(res: Response): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader(), parts: Uint8Array[] = []; let size = 0;
  while (size < MAX_BYTES) { const { done, value } = await reader.read(); if (done) break; parts.push(value); size += value.byteLength; }
  await reader.cancel().catch(() => {});
  return Buffer.concat(parts).toString("utf8");
}
/** Reads the page once and saves what it says. Never throws: a page that can't be read is "could not check". */
export async function checkLink(id: string, fetcher: typeof safeFetch = safeFetch): Promise<LinkCheck["state"]> {
  const [r] = await db.select({ l: offpageLinks, website: clients.website }).from(offpageLinks).innerJoin(clients, eq(offpageLinks.clientId, clients.id)).where(eq(offpageLinks.id, id));
  if (!r?.l.liveUrl) return "unknown";
  let now: LinkCheck = { state: "unknown", nofollow: r.l.nofollow, noindex: r.l.noindex };
  try {
    const res = await fetcher(r.l.liveUrl, { signal: AbortSignal.timeout(15000), headers: { "user-agent": "Mozilla/5.0 (compatible; MarketingHub/1.0)", accept: "text/html,*/*;q=0.5" } });
    now = readLink({ status: res.status, html: await readStart(res), robots: res.headers.get("x-robots-tag"), pageUrl: res.url || r.l.liveUrl, site: siteOf(r.website), target: r.l.targetUrl });
  } catch { /* stays unknown */ }
  const next = settleCheck({ state: r.l.state, misses: r.l.misses }, now.state);
  await db.update(offpageLinks).set({ ...next, ...(now.state === "unknown" ? {} : { nofollow: now.nofollow, noindex: now.noindex }), checkedAt: new Date() }).where(and(eq(offpageLinks.id, id), eq(offpageLinks.liveUrl, r.l.liveUrl)));
  return next.state;
}
/** A small batch every 15 minutes: links never checked, then those not read for a week, and a first miss again after a day. */
export async function checkDueLinks(limit = 16): Promise<{ checked: number; lost: number }> {
  const ago = (days: number) => new Date(Date.now() - days * 86400000);
  const due = await db.select({ id: offpageLinks.id, state: offpageLinks.state }).from(offpageLinks).innerJoin(clients, eq(offpageLinks.clientId, clients.id))
    .where(and(eq(offpageLinks.status, "built"), eq(clients.active, true), isNotNull(clients.website), or(isNull(offpageLinks.checkedAt), lt(offpageLinks.checkedAt, ago(7)), and(eq(offpageLinks.misses, 1), lt(offpageLinks.checkedAt, ago(1))))))
    .orderBy(sql`${offpageLinks.checkedAt} asc nulls first`).limit(limit);
  let lost = 0;
  for (let i = 0; i < due.length; i += 4) await Promise.all(due.slice(i, i + 4).map(async (d) => { if (isLost(await checkLink(d.id)) && !isLost(d.state)) lost++; }));
  return { checked: due.length, lost };
}
