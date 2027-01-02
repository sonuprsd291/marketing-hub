import "server-only";
import { adviceOf } from "../advice";
import { changeHits } from "../advice-rules";
import { recordFeedback } from "../ai-learning";
import { outcomeOf } from "../ai-learning-rules";
import { fetchSitemapUrls, sitemapList } from "../sitemap";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, clients, seoChanges, contentIdeas, seoIssues, siteConnections, seoWorkflow, seoPages, type Client, type SeoChange, type ChangeField, type ChangeRoute } from "../db";
import { pluginVersion, updateUrl } from "../wp-plugin";
import { submitUrlsToBing, submitSitemapToGoogle } from "../tech-fix";
import { getSetting, setSetting } from "../settings";
import { safeFetch } from "../safe-fetch";
import { isGoneStatus } from "../tech-rules";
import { getConnection, shopifyFor, wordpressFor, publicView, refreshWpPlugin, refreshShopifyScopes } from "../site-connections";
import { scopeForChange, hasScope } from "../shopify-scopes";
import { cleanValue, changeKey, pickRoute, rerouteFromGithub, ROUTE_LABEL, type RouteContext, FIELDS, isSiteFilePath } from "./fields";
import { blockedPage, extractField, isLive, imageKey, norm, movedTo, movedMessage, movedRefusal, MOVED_PREFIX } from "./verify";
import { askedLately, canCompare, changedMessage, editedMessage, editedSince, laterChanges, laterMessage, newerText, shows, siteAnswer, toLookAt } from "./live-rules";
import { readTarball, locate, applyEdit, type Edit } from "./code-edit";
import { parsePlan, pluginPayload, rebasePlan, type PageStructure } from "./blocks";
import { getRepo, repoClient } from "./repos";
import { indexNowBody, indexNowResult, isIndexNowKey } from "../seo-sop-site";
import { hubBlock, hubsOwn, keepLabels } from "../schema-plan";
import { freezeReason, recordRelease, riskFor, undoRelease } from "../seo-safe";

const OPEN: SeoChange["status"][] = ["draft", "approved", "queued", "manual", "failed"];
const UA = { "user-agent": "DBS-MarketingHub-Verify/1.0 (+https://marketingwithdbs.com)" };
const errText = (e: unknown) => siteAnswer(e instanceof Error ? e.message : String(e)).slice(0, 500);

/** The live page's HTML and, when the address redirects to another page, where it ends up. */
async function fetchPage(url: string, bust = false) {
  const u = new URL(url);
  if (bust) u.searchParams.set("dbs_verify", String(Date.now()));
  const res = await safeFetch(u, { headers: UA, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(isGoneStatus(res.status) ? "This page is no longer on the website (it answers “not found”)." : `The page could not be opened: the website answered ${res.status}.`);
  return { html: (await res.text()).slice(0, 3_000_000), moved: movedTo(url, res.url) };
}

const movedCache = new Map<string, { at: number; to: Promise<string | null> }>();
/** Where an address redirects to, or null when it doesn't or the site can't be asked. Kept for a minute, as one page often gets several drafts at once. */
function movedNow(url: string, fresh = false) {
  const hit = movedCache.get(url);
  if (hit && !fresh && Date.now() - hit.at < 60_000) return hit.to;
  if (movedCache.size > 500) movedCache.clear();
  const to = safeFetch(url, { headers: UA, signal: AbortSignal.timeout(15000) }).then(async (res) => { await res.body?.cancel().catch(() => {}); return res.ok ? movedTo(url, res.url) : null; }).catch(() => null);
  movedCache.set(url, { at: Date.now(), to });
  return to;
}
/** Redirects and site files are about an address itself; every other change needs a page people can see. */
const needsPage = (field: ChangeField) => field !== "redirect" && field !== "site_file";

const ctxCache = new Map<string, { at: number; ctx: RouteContext }>();
export async function routeContext(c: Client): Promise<RouteContext> {
  const hit = ctxCache.get(c.id);
  if (hit && Date.now() - hit.at < 60_000) return hit.ctx;
  const ctx = await loadRouteContext(c);
  ctxCache.set(c.id, { at: Date.now(), ctx });
  return ctx;
}
async function loadRouteContext(c: Client): Promise<RouteContext> {
  const [shop, wp, repo] = await Promise.all([getConnection(c.id, "shopify"), getConnection(c.id, "wordpress"), getRepo(c.id)]);
  let plugin = wp ? publicView(wp).data.dbsPlugin ?? null : null;
  if (wp && !plugin) plugin = await refreshWpPlugin(wp).catch(() => null);
  return { websiteType: c.websiteType ?? null, shopify: Boolean(shop), wordpressPlugin: Boolean(plugin), github: Boolean(repo && repo.status === "ok"), wordpressParts: c.websiteType === "hybrid" ? await expandParts([...(await wordpressParts(c.id, wp?.siteUrl, c.website)), ...(await wordpressSitemaps(c.sitemapUrl))], c.website) : [] };
}

/** Hybrid sites: which addresses WordPress serves. Saved per client; defaults to the WordPress site address if it has a path or its own host, else /blog/. */
export async function wordpressParts(clientId: string, wpSite?: string | null, website?: string | null): Promise<string[]> {
  const saved = await getSetting(`wp_parts:${clientId}`).catch(() => null);
  if (saved?.trim()) return saved.split(/\n+/).map((x) => x.trim()).filter(Boolean);
  if (wpSite) {
    try {
      const u = new URL(wpSite), host = (h: string) => h.replace(/^www\./, "").toLowerCase();
      const own = website ? host(new URL(website).host) !== host(u.host) : false;
      if (own || u.pathname.replace(/\/+$/, "")) return [wpSite]; // blog.example.com or example.com/blog
    } catch { /* fall through */ }
  }
  return ["/blog/"];
}
/**
 * Hybrid sites whose WordPress posts sit at the site root (/post-name/) can't be described by a folder.
 * A WordPress sitemap in the list (e.g. https://site.com/post-sitemap.xml) is read and every address in it
 * counts as WordPress, so new posts are covered automatically.
 */
const wpSitemapCache = new Map<string, { at: number; wp: boolean }>();
/** Sitemaps from the client's settings that WordPress generated (Rank Math, Yoast, All in One SEO or core). */
async function wordpressSitemaps(raw: string | null) {
  const out: string[] = [];
  for (const url of sitemapList(raw)) {
    const hit = wpSitemapCache.get(url);
    let wp = hit && Date.now() - hit.at < 6 * 3600_000 ? hit.wp : null;
    if (wp === null) {
      wp = await safeFetch(url, { headers: UA, signal: AbortSignal.timeout(15000) }).then(async (r) => r.ok && /rank ?math|yoast|all in one seo|aioseo|wp-sitemap|wordpress|\/wp-content\//i.test((await r.text()).slice(0, 400_000))).catch(() => false);
      wpSitemapCache.set(url, { at: Date.now(), wp });
    }
    if (wp) out.push(url);
  }
  return out;
}

async function expandParts(parts: string[], website: string | null) {
  const out: string[] = [];
  for (const p of parts) {
    if (!/\.xml(\?|$)/i.test(p)) { out.push(p); continue; }
    const urls = await fetchSitemapUrls(website ?? p, p).catch(() => [] as string[]);
    out.push(...urls.map((u) => `=${u}`));
  }
  return out;
}

export async function saveWordpressParts(clientId: string, raw: string) {
  const list = raw.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean).slice(0, 300);
  await setSetting(`wp_parts:${clientId}`, list.join("\n"));
  ctxCache.delete(clientId);
  return list;
}

/* ─── Proposing ──────────────────────────────────────────────────── */

export type Proposal = { clientId: string; url: string; field: ChangeField; after: string; target?: Record<string, string>; reason?: string; source?: string; sourceId?: string; before?: string; knownBefore?: string; /** A person saw what the redirect loses and wants it anyway. */ acceptRisk?: boolean };

/** A redirect from a page that still works and still earns searches is refused unless a person accepted the loss. Pages that are gone (404/410) or already redirect have nothing left to protect. */
async function redirectGuard(clientId: string, from: string, to: string) {
  const res = await safeFetch(from, { headers: UA, redirect: "manual", signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (res && (isGoneStatus(res.status) || (res.status >= 300 && res.status < 400))) return null;
  const risk = await riskFor(clientId, from);
  return risk.level === "none" ? null : { risk, advice: `${risk.text} Keep the page and link it to ${new URL(to, from).pathname} instead.` };
}

/** The Hub's own structured data for a page, waiting or live. The website keeps one block per page, so the next one has to hold it too. A page can still show an older copy of itself. */
export async function hubSchema(clientId: string, url: string): Promise<string | null> {
  const key = changeKey(url, "schema"), rows = await db.select().from(seoChanges).where(and(eq(seoChanges.clientId, clientId), eq(seoChanges.field, "schema"))).orderBy(desc(seoChanges.createdAt));
  return hubsOwn(rows.filter((r) => changeKey(r.url, r.field, r.target) === key));
}

/** Saves a proposed change as a draft (nothing touches the website). Repeated proposals for the same spot update the open draft. */
export async function proposeChange(p: Proposal) {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, p.clientId) });
  if (!c) throw new Error("Client not found.");
  const url = new URL(p.url).toString(), target = p.target ?? {};
  if (p.field === "alt" && !target.src) throw new Error("Alt text needs the image address.");
  if (p.field === "redirect") target.from = target.from ?? url;
  if (p.field === "site_file" && !isSiteFilePath(target.path ?? "")) throw new Error("Only /llms.txt or an IndexNow key file can be published.");
  let after = cleanValue(p.field, p.after);
  let before = p.before;
  let moved: string | null = null;
  if (before === undefined && p.field !== "redirect" && p.field !== "content") {
    const page = await fetchPage(url).catch(() => null);
    // Labels of the theme and other plugins stay on the page: only the Hub's own block is replaced.
    if (page) { before = p.field === "schema" ? hubBlock(page.html) : extractField(page.html, p.field, target) ?? ""; moved = page.moved; }
    if (p.field === "schema") {
      if (page && isLive(page.html, "schema", after)) throw new Error("The page already has exactly this structured data.");
      after = cleanValue("schema", keepLabels(after, (await hubSchema(c.id, url)) ?? before ?? ""));
    }
  } else if (needsPage(p.field)) moved = await movedNow(url);
  if (moved && needsPage(p.field)) throw new Error(`Not saved. ${movedRefusal(url, moved)}`);
  // Page unreachable right now: use the value from the last page check, so the preview and undo are not blank.
  before = before ?? p.knownBefore ?? "";
  if (p.field !== "schema" && p.field !== "content" && before && norm(before) === norm(after)) throw new Error(`The page already shows this ${FIELDS[p.field].label.toLowerCase()}.`);
  // Short text the Hub wrote itself is not saved when it breaks the client's rules. A person's own text is saved and marked for whoever approves it.
  if ((p.source ?? "manual") !== "manual" && !["content", "site_file"].includes(p.field)) {
    const hits = changeHits(await adviceOf(c.id), { field: p.field, before, after });
    if (hits.length) throw new Error(`Not saved: it breaks this client's rules. ${hits[0].text}`);
  }
  const wait = await freezeReason(c.id, url, p.field, before, p.source);
  if (wait) throw new Error(wait);
  const guard = p.field === "redirect" && after ? await redirectGuard(c.id, target.from ?? url, after) : null;
  if (guard && !p.acceptRisk) throw new Error(`Not saved. ${guard.advice}`);
  const reason = [p.reason, guard && `Accepted loss: ${guard.risk.text}`].filter(Boolean).join("\n\n");
  const route = pickRoute(await routeContext(c), p.field, before, after, p.field === "redirect" ? target.from ?? url : url, target.src ?? "");
  const key = changeKey(url, p.field, target);
  const open = (await db.select().from(seoChanges).where(and(eq(seoChanges.clientId, c.id), eq(seoChanges.field, p.field), inArray(seoChanges.status, ["draft", "failed", "manual"])))).find((r) => changeKey(r.url, r.field, r.target) === key);
  const values = { url, field: p.field, target, before, after, reason: reason.slice(0, 4000), source: p.source ?? "manual", sourceId: p.sourceId ?? null, route, status: "draft" as const, error: null, applied: guard ? { riskAccepted: true } : {} };
  // Written anew: how long it waits counts from now.
  if (open) { const [row] = await db.update(seoChanges).set({ ...values, createdAt: new Date() }).where(eq(seoChanges.id, open.id)).returning(); return row; }
  const [row] = await db.insert(seoChanges).values({ clientId: c.id, ...values }).returning();
  return row;
}

/* ─── Approving and going live ───────────────────────────────────── */

async function load(id: string) {
  const ch = await db.query.seoChanges.findFirst({ where: eq(seoChanges.id, id) });
  if (!ch) throw new Error("Change not found.");
  const c = await db.query.clients.findFirst({ where: eq(clients.id, ch.clientId) });
  if (!c) throw new Error("Client not found.");
  return { ch, c };
}
const save = (id: string, set: Partial<typeof seoChanges.$inferInsert>) => db.update(seoChanges).set(set).where(eq(seoChanges.id, id)).returning().then((r) => r[0]);

/**
 * Checked again before going live: the draft may be older than the freeze, a redirect on the page or the page's rankings.
 * Returns the text that is on the page today, or null when it can't be read or compared.
 */
async function stillSafe(ch: SeoChange, after: string): Promise<string | null> {
  const wait = await freezeReason(ch.clientId, ch.url, ch.field, ch.before, ch.source);
  if (wait) throw new Error(wait);
  const page = canCompare(ch.field) ? await fetchPage(ch.url, true).catch(() => null) : null;
  const moved = page ? page.moved : needsPage(ch.field) ? await movedNow(ch.url, true) : null;
  if (moved) throw new Error(`Not approved. ${movedRefusal(ch.url, moved)}`);
  if (page) return blockedPage(page.html) ? null : extractField(page.html, ch.field, ch.target);
  if (ch.field !== "redirect" || !after || ch.applied.riskAccepted) return null;
  const guard = await redirectGuard(ch.clientId, ch.target.from ?? ch.url, after);
  if (guard) throw new Error(`Not approved. ${guard.advice}`);
  return null;
}

/** The page says something else than when the draft was written. Nothing went out: a person looks at today's text first. */
export class PageChanged extends Error {}
/** The name the autopilot approves under. */
export const AUTOPILOT = "Autopilot";
/** Puts today's text on the draft. The first click stops and shows it; the next one within the hour goes through, but never the autopilot's. */
function withLiveText(ch: SeoChange, applied: SeoChange["applied"], live: string | null, after: string, by: string, button?: string) {
  // What a person has to look at stays theirs, also when the autopilot comes by again.
  const auto = by === AUTOPILOT, newer = newerText(ch.field, live, ch.before, after) ?? (auto && ch.applied.pageChangedAt ? ch.before : null);
  if (newer === null) return { before: ch.before, stop: null };
  if (!auto && askedLately(ch.applied.pageChangedAt)) return { before: newer, stop: null };
  applied.pageChangedAt = new Date().toISOString();
  return { before: newer, stop: new PageChanged(changedMessage(ch.field, newer, ch.before, button)) };
}

/** A draft is checked against the client's rules as they are today, not as they were when it was written. */
async function stillAllowed(ch: SeoChange, after: string, accept = false) {
  if (accept || ch.applied.rulesAccepted) return;
  const hits = changeHits(await adviceOf(ch.clientId), { field: ch.field, before: ch.before, after });
  if (hits.length) throw new Error(`Not approved: this breaks the client's rules. ${hits.slice(0, 2).map((h) => h.text).join(" ")} Change the wording, or tick “Approve anyway” on its card in Approvals.`);
}

/** Approves a draft (optionally edited) and sends it to the website by the best available route. */
export async function approveChange(id: string, by: string, editedAfter?: string, acceptRules = false) {
  const { ch, c } = await load(id);
  if (!["draft", "failed", "manual"].includes(ch.status)) throw new Error("This change is not waiting for approval.");
  const { typed: _typed, ...applied } = ch.applied as SeoChange["applied"] & { typed?: string };
  let after = ch.after, before = ch.before;
  if (editedAfter?.trim()) {
    // Typed text is never lost: what can't be used as it stands waits in the box, with the reason above it.
    try { after = cleanValue(ch.field, editedAfter); } catch (e) { await save(id, { applied: { ...applied, typed: editedAfter.slice(0, 2 * FIELDS[ch.field].max) } }); throw e; }
  }
  // The text as it was suggested, so the Hub still learns from what a person changed.
  const first = typeof applied.suggested === "string" ? applied.suggested : ch.after;
  try {
    const now = withLiveText(ch, applied, await stillSafe(ch, after), after, by);
    before = now.before;
    await stillAllowed({ ...ch, before }, after, acceptRules);
    if (now.stop) throw now.stop;
  } catch (e) {
    if (after !== ch.after || before !== ch.before || applied.pageChangedAt !== ch.applied.pageChangedAt || "typed" in ch.applied) await save(id, { after, before, applied: after === first ? applied : { ...applied, suggested: first } });
    throw e;
  }
  delete applied.pageChangedAt; delete applied.suggested;
  const route = pickRoute(await routeContext(c), ch.field, before, after, ch.field === "redirect" ? ch.target.from ?? ch.url : ch.url, ch.target.src ?? "");
  const row = await save(id, { after, before, route, status: "approved", approvedAt: new Date(), approvedBy: by, error: null, applied: { ...applied, ...(acceptRules ? { rulesAccepted: true } : {}) } });
  if (ch.source !== "manual") await recordFeedback({ clientId: ch.clientId, feature: "website_copy", outcome: outcomeOf(first, after), aiText: `${ch.field}: ${first}`, finalText: `${ch.field}: ${after}` });
  return goLive(row, c);
}

/** Approved, but held until someone presses Go live (the autopilot's "auto-approve" setting). Nothing touches the website. */
export async function holdChange(id: string, by: string) {
  const { ch, c } = await load(id);
  if (ch.status !== "draft") throw new Error("This change is not waiting for approval.");
  await stillSafe(ch, ch.after);
  await stillAllowed(ch, ch.after);
  const route = pickRoute(await routeContext(c), ch.field, ch.before, ch.after, ch.field === "redirect" ? ch.target.from ?? ch.url : ch.url, ch.target.src ?? "");
  return save(id, { route, status: "approved", approvedAt: new Date(), approvedBy: by, error: null, applied: { ...ch.applied, held: true } });
}

/** Sends a held (approved) change to the website. */
export async function releaseChange(id: string, by: string) {
  const { ch, c } = await load(id);
  if (ch.status !== "approved" || !ch.applied.held) throw new Error("This change is not waiting to go live.");
  const applied = { ...ch.applied }, now = withLiveText(ch, applied, await stillSafe(ch, ch.after), ch.after, by, "press Go live");
  await stillAllowed({ ...ch, before: now.before }, ch.after);
  if (now.stop) { await save(id, { before: now.before, applied }); throw now.stop; }
  delete applied.held; delete applied.pageChangedAt;
  const row = await save(id, { before: now.before, applied, approvedBy: ch.approvedBy ? `${ch.approvedBy}, released by ${by}` : by });
  return goLive(row, c);
}

/** A redirect goes live only while the old address is really gone (404/410), never for a page that is just down. */
async function needGoneSource(url: string) {
  const res = await safeFetch(url, { headers: UA, redirect: "manual", signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (!res || !isGoneStatus(res.status)) throw new ManualReason(res ? `The old address now returns HTTP ${res.status}, not 404, so the redirect was not added. If the page should still go, add the redirect by hand.` : "The old address could not be checked (the site did not answer), so the redirect was not added. Try again when the site is up.");
}

async function goLive(ch: SeoChange, c: Client): Promise<SeoChange> {
  if (ch.route === "manual" || !ch.route) return save(ch.id, { status: "manual", error: null });
  if (ch.route === "github") {
    const row = await save(ch.id, { status: "queued" });
    const repo = await getRepo(c.id);
    if (repo?.batching === "each") { await flushRepo(c.id).catch(() => {}); return (await load(ch.id)).ch; }
    return row;
  }
  try {
    if (ch.field === "redirect" && ch.after) await needGoneSource(ch.target.from ?? ch.url);
    const applied = ch.route === "wordpress" ? await applyWordpress(c, ch, ch.after) : await applyShopify(c, ch, ch.after);
    const row = await save(ch.id, { status: "live", applied: { ...ch.applied, ...applied, at: new Date().toISOString() }, appliedAt: new Date(), error: null });
    await recordRelease(row).catch(() => {});
    return (await verifyChange(row).catch(() => row)) ?? row;
  } catch (e) {
    if (e instanceof ManualReason) return save(ch.id, { status: "manual", route: "manual", error: e.message });
    return save(ch.id, { status: "failed", error: errText(e) });
  }
}

export async function rejectChange(id: string, by = "") {
  const { ch } = await load(id);
  if (!["draft", "failed", "manual"].includes(ch.status) && !(ch.status === "approved" && ch.applied.held)) throw new Error("Only waiting changes can be rejected.");
  const row = await save(id, { status: "rejected", applied: { ...ch.applied, rejectedBy: by, rejectedAt: new Date().toISOString() } });
  if (ch.source !== "manual") await recordFeedback({ clientId: ch.clientId, feature: "website_copy", outcome: "rejected", aiText: `${ch.field}: ${ch.after}` });
  await syncIssuesFor(id).catch(() => null);
  return row;
}

/**
 * Keeps Technical SEO issues in step with the changes proposed for them. When every change sent for an issue
 * is rejected, the issue is open again (so it can be re-sent or handled another way) instead of staying
 * "in Approvals" for good. Reopening a change puts the issue back to waiting.
 */
async function syncIssuesFor(changeId: string) {
  const issues = await db.select().from(seoIssues).where(sql`${seoIssues.fix}->'proposed'->'changeIds' ? ${changeId}`);
  for (const issue of issues) {
    const ids = ((issue.fix as { proposed?: { changeIds?: string[] } }).proposed?.changeIds ?? []).filter((x) => /^[0-9a-f-]{36}$/i.test(x));
    const rows = ids.length ? await db.select({ status: seoChanges.status }).from(seoChanges).where(inArray(seoChanges.id, ids)) : [];
    const allRejected = rows.length > 0 && rows.every((r) => r.status === "rejected");
    if (allRejected && issue.status === "awaiting_approval") await db.update(seoIssues).set({ status: "open", fix: { ...issue.fix, rejectedAt: new Date().toISOString() } }).where(eq(seoIssues.id, issue.id));
    if (!allRejected && issue.status === "open") await db.update(seoIssues).set({ status: "awaiting_approval" }).where(eq(seoIssues.id, issue.id));
  }
}

/** Puts a change that was rejected or rolled back in Approvals again. Nothing changes on the website. */
export async function reopenChange(id: string) {
  const { ch } = await load(id), undone = ch.status === "rolled_back";
  if (ch.status !== "rejected" && !undone) throw new Error("Only a rejected or rolled back change can go back to Approvals.");
  if (undone && ch.applied.revertPrUrl) throw new Error("Its undo is a pull request of its own. Merge or close that one on GitHub first.");
  const key = changeKey(ch.url, ch.field, ch.target), open = await db.select().from(seoChanges).where(and(eq(seoChanges.clientId, ch.clientId), eq(seoChanges.field, ch.field), inArray(seoChanges.status, OPEN)));
  if (open.some((r) => changeKey(r.url, r.field, r.target) === key)) throw new Error("A newer change for this is already waiting.");
  // A change that was live starts again: its dates, results and undo data belong to the first time.
  const { rejectedBy: _by, rejectedAt: _at, held: _held, ...rest } = ch.applied, before = undone && ch.field !== "content" && typeof ch.applied.before === "string" ? ch.applied.before : ch.before;
  const row = await save(id, { status: "draft", before, applied: undone ? {} : rest, error: null, createdAt: new Date(), approvedAt: null, approvedBy: null, appliedAt: null, verifiedAt: null, rolledBackAt: null });
  await syncIssuesFor(id).catch(() => null);
  return row;
}

/* ─── WordPress (DBS SEO Connector plugin) ───────────────────────── */

export const olderThan = (v: string, min: string) => {
  const a = v.split(".").map((x) => Number(x) || 0), b = min.split(".").map((x) => Number(x) || 0);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  return false;
};

async function needPlugin(conn: NonNullable<Awaited<ReturnType<typeof getConnection>>>, need: string) {
  let v = publicView(conn).data.dbsPlugin?.version ?? "0";
  if (olderThan(v, need)) v = (await refreshWpPlugin(conn).catch(() => null))?.version ?? v;
  if (olderThan(v, need)) throw new Error(`Update the DBS SEO Connector plugin on this site to version ${need} or newer (download it from Clients > Edit), then approve again.`);
}

/** The page's type, builder and editable text blocks, or a plain reason why they can't be read. */
export async function wpPageStructure(c: Client, url: string): Promise<{ structure: PageStructure } | { reason: string }> {
  const conn = await getConnection(c.id, "wordpress");
  if (!conn) return { reason: "WordPress is not connected for this client." };
  try { await needPlugin(conn, "1.3.0"); } catch { return { reason: "Update the DBS SEO Connector plugin to 1.3 (Clients > Edit) so refreshes can edit the page text in place." }; }
  try { return { structure: await wordpressFor(conn).dbsStructure(url) }; }
  catch (e) { return { reason: `The page structure could not be read: ${errText(e)}` }; }
}

async function applyWordpress(c: Client, ch: SeoChange, value: string) {
  const conn = await getConnection(c.id, "wordpress");
  if (!conn) throw new Error("WordPress is not connected for this client.");
  // H1 changes on Elementor pages need plugin 1.2+ (older versions would edit the hidden post title); text-block refreshes need 1.3.
  const plan = ch.field === "content" ? parsePlan(value) : null;
  if (ch.field === "content" && !plan) throw new Error("This draft replaces the whole page, which would drop its images, buttons and layout. Run the content refresh again so it edits the text blocks only.");
  const need = ch.field === "site_file" ? "1.7.0" : ch.field === "h1" ? "1.2.0" : plan ? "1.3.0" : null;
  if (need) await needPlugin(conn, need);
  const wp = wordpressFor(conn);
  // The page may have been saved since the draft was written (an editor, a plugin, another change going live).
  // Carry the draft over when the blocks it edits are untouched; otherwise say which parts changed.
  let rebased = plan;
  if (plan) {
    const r = rebasePlan(plan, await wp.dbsStructure(ch.url));
    if ("reason" in r) throw new Error(r.reason);
    rebased = r.plan;
  }
  const out = rebased
    ? await wp.dbsApply({ url: ch.url, field: "content_blocks", value: pluginPayload(rebased), target: {} })
    : await wp.dbsApply({ url: ch.url, field: ch.field, value, target: ch.target });
  return { provider: "wordpress", before: out.before, object: out.object, engine: out.engine };
}

/* ─── Shopify ────────────────────────────────────────────────────── */

/** A change that can't go live automatically for a setup reason: it becomes a manual task with this explanation. */
class ManualReason extends Error {}

async function applyShopify(c: Client, ch: SeoChange, value: string) {
  const conn = await getConnection(c.id, "shopify");
  if (!conn) throw new Error("Shopify is not connected for this client.");
  const shop = shopifyFor(conn);
  // Check the token's Admin API scopes first, so a missing permission is explained instead of failing mid-way.
  let granted = publicView(conn).data.scopes ?? null;
  const need = async (kind: string) => {
    const scope = scopeForChange(ch.field, kind);
    if (!scope) return;
    if (!granted || !hasScope(granted, scope)) granted = await refreshShopifyScopes(conn).catch(() => granted);
    if (granted && !hasScope(granted, scope)) throw new ManualReason(`The Shopify app is missing the ${scope} permission, so this can't go live automatically. Add it in Shopify (Settings → Apps → Develop apps → your app → Configuration → Admin API scopes), reinstall the app, then click Check permissions on the client's Edit page. Or make this change by hand.`);
  };
  if (ch.field === "redirect") await need("");
  if (ch.field === "redirect") {
    const from = new URL(ch.target.from ?? ch.url).pathname;
    const existing = await shop.findRedirect(from);
    if (existing) await shop.deleteRedirect(existing.id);
    const redirectId = value ? await shop.createRedirect(from, new URL(value).pathname + new URL(value).search) : null;
    return { provider: "shopify", before: existing?.target ?? "", redirectId };
  }
  const path = new URL(ch.url).pathname;
  const target = await shop.findSeoTarget(path);
  if (!target) throw new Error(`No Shopify product, collection, page or blog article matches ${path}.`);
  await need(target.kind);
  if (ch.field === "content") {
    const before = await shop.getBody(target.id);
    await shop.setBody(target.id, target.kind, value);
    return { provider: "shopify", before, targetId: target.id, kind: target.kind };
  }
  if (ch.field === "alt") {
    if (target.kind !== "products") throw new Error("Shopify alt text can be set automatically on product images only. Other images live in the page content.");
    const media = (await shop.productImages(target.id)).find((m) => imageKey(m.url) === imageKey(ch.target.src ?? ""));
    if (!media) throw new Error("That image is not one of this product's images.");
    await shop.setMediaAlt(media.id, value);
    return { provider: "shopify", before: media.alt, mediaId: media.id, targetId: target.id };
  }
  const cur = await shop.getSeo(target.id);
  const next = ch.field === "title" ? { ...cur, title: value } : { ...cur, description: value };
  await shop.setSeo(target.id, next);
  return { provider: "shopify", before: ch.field === "title" ? cur.title : cur.description, targetId: target.id, kind: target.kind };
}

/* ─── GitHub (batched pull requests) ─────────────────────────────── */

const isoWeek = (d = new Date()) => {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear(), w = Math.ceil(((t.getTime() - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7);
  return `${y}-w${String(w).padStart(2, "0")}`;
};

function prBody(c: Client, rows: SeoChange[]) {
  const lines = rows.map((r) => `| ${FIELDS[r.field].label} | ${new URL(r.url).pathname} | ${(r.before || "—").replace(/\|/g, "\\|").slice(0, 80)} | ${r.after.replace(/\|/g, "\\|").slice(0, 80)} | \`${String((r.applied.edit as Edit | undefined)?.path ?? "")}\` |`);
  return [
    `On-page SEO fixes for **${c.name}**, approved in DBS Marketing Hub.`,
    "",
    "| Field | Page | Before | After | File |", "|---|---|---|---|---|", ...lines,
    "",
    "Each change replaces one exact piece of text. Merge to put the fixes live; Marketing Hub checks the live pages afterwards and marks them verified.",
  ].join("\n");
}

/** Puts every queued change for a client into its pull request (one per week, or one per change). */
export async function flushRepo(clientId: string) {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, clientId) });
  const repo = await getRepo(clientId);
  if (!c || !repo) return 0;
  const queued = (await db.select().from(seoChanges).where(and(eq(seoChanges.clientId, clientId), eq(seoChanges.status, "queued")))).filter((r) => !r.applied.pr).slice(0, 30);
  if (!queued.length) return 0;
  const gh = repoClient(repo);
  const groups = repo.batching === "each" ? queued.map((q) => ({ branch: `dbs-seo/change-${q.id.slice(0, 8)}`, rows: [q] })) : [{ branch: `dbs-seo/week-${isoWeek()}`, rows: queued }];
  let sent = 0;
  for (const g of groups) {
    let branch = g.branch, pr = await gh.findOpenPr(branch).catch(() => null);
    if (!pr && await gh.branchExists(branch)) branch = `${branch}-${Date.now().toString(36)}`;
    const exists = pr ? true : await gh.branchExists(branch);
    const files = readTarball(await gh.tarball(exists ? branch : repo.branch));
    const touched = new Map<string, string>(), ok: { row: SeoChange; edit: Edit }[] = [];
    for (const row of g.rows) {
      const found = locate(files, row.field, row.url, row.before, row.after, row.target);
      if (!found.ok) { await save(row.id, { status: "manual", error: `Not changed in code: ${found.reason}` }); continue; }
      try {
        const text = touched.get(found.edit.path) ?? files.get(found.edit.path)!;
        touched.set(found.edit.path, applyEdit(text, found.edit));
        files.set(found.edit.path, touched.get(found.edit.path)!);
        ok.push({ row, edit: found.edit });
      } catch (e) { await save(row.id, { status: "manual", error: errText(e) }); }
    }
    if (!ok.length) continue;
    if (!exists) await gh.createBranch(branch, await gh.branchSha(repo.branch));
    for (const [path, text] of touched) {
      const cur = await gh.getFile(path, branch);
      await gh.putFile(path, branch, text, cur.sha, `SEO: update ${path} (DBS Marketing Hub)`);
    }
    for (const { row, edit } of ok) await save(row.id, { applied: { provider: "github", branch, edit, at: new Date().toISOString() } });
    if (!pr) pr = await gh.openPr({ title: repo.batching === "each" ? `SEO: ${FIELDS[ok[0].row.field].label} on ${new URL(ok[0].row.url).pathname}` : `SEO fixes for ${c.name} (${isoWeek()})`, head: branch, base: repo.branch, body: prBody(c, ok.map((o) => o.row)) });
    const inPr = await db.select().from(seoChanges).where(and(eq(seoChanges.clientId, clientId), sql`${seoChanges.applied}->>'branch' = ${branch}`));
    for (const r of inPr) if (!r.applied.pr) await save(r.id, { applied: { ...r.applied, pr: pr.number, prUrl: pr.html_url } });
    await gh.updatePr(pr.number, prBody(c, (await db.select().from(seoChanges).where(and(eq(seoChanges.clientId, clientId), sql`${seoChanges.applied}->>'branch' = ${branch}`))).filter((r) => r.status === "queued"))).catch(() => {});
    sent += ok.length;
  }
  return sent;
}

/** Moves queued GitHub changes on when their pull request is merged or closed. */
async function pollPullRequests() {
  const rows = (await db.select().from(seoChanges).where(eq(seoChanges.status, "queued"))).filter((r) => r.applied.pr);
  const byPr = new Map<string, SeoChange[]>();
  for (const r of rows) { const k = `${r.clientId}#${r.applied.pr}`; byPr.set(k, [...(byPr.get(k) ?? []), r]); }
  for (const [, list] of byPr) {
    const repo = await getRepo(list[0].clientId);
    if (!repo) continue;
    const pr = await repoClient(repo).getPr(Number(list[0].applied.pr)).catch(() => null);
    if (!pr) continue;
    for (const r of list) {
      if (pr.merged) await recordRelease(await save(r.id, { status: "live", appliedAt: pr.merged_at ? new Date(pr.merged_at) : new Date() })).catch(() => {});
      else if (pr.state === "closed") await save(r.id, { status: "failed", error: "The pull request was closed without merging." });
    }
  }
}

/* ─── Verifying ──────────────────────────────────────────────────── */

/** Checks the live page. Verified when the website shows the approved value. */
export async function verifyChange(ch: SeoChange) {
  let ok = false;
  if (ch.field === "redirect") {
    const res = await safeFetch(ch.target.from ?? ch.url, { headers: UA, redirect: "manual", signal: AbortSignal.timeout(15000) }).catch(() => null);
    const loc = res?.headers.get("location");
    ok = Boolean(res && res.status >= 300 && res.status < 400 && loc && new URL(loc, ch.url).toString().replace(/\/+$/, "") === ch.after.replace(/\/+$/, ""));
  } else {
    const page = await fetchPage(ch.url, true);
    // Sends visitors elsewhere, so the change can never show here: say so instead of waiting for a cache.
    if (page.moved && needsPage(ch.field)) { const error = movedMessage(page.moved); return ch.error === error ? ch : save(ch.id, { error }); }
    ok = isLive(page.html, ch.field, ch.after, ch.target);
    if (!ok && ch.error?.startsWith(MOVED_PREFIX)) return save(ch.id, { error: null }); // the redirect is gone: back to normal checking
  }
  if (!ok) return ch;
  let row = await save(ch.id, { status: "verified", verifiedAt: new Date(), error: null });
  await recordRelease(row).catch(() => {}); // changes made by hand are first seen here
  await markSourceDone(row).catch(() => {});
  row = await notifySearchEngines(row).catch(() => row);
  return row;
}

/**
 * Tells search engines a fixed page changed: Bing re-crawls the URL (Bing Webmaster URL submission), and the
 * sitemap is resubmitted to Google Search Console (at most every 6 hours per site). Google has no API to request
 * indexing of a normal page, so History also links to Search Console's URL inspection for a manual request.
 */
export async function notifySearchEngines(ch: SeoChange, force = false): Promise<SeoChange> {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, ch.clientId) });
  if (!c) return ch;
  const url = ch.field === "redirect" ? ch.target.from ?? ch.url : ch.url;
  const out: Record<string, string> = { at: new Date().toISOString() };
  try { await submitUrlsToBing(c, [url]); out.bing = "Sent to Bing for re-crawl"; } catch (e) { out.bing = `Bing: ${errText(e)}`; }
  const key = `gsc_sitemap_ping:${c.id}`, last = Number(await getSetting(key).catch(() => null)) || 0;
  if (!force && Date.now() - last < 6 * 3600_000) out.google = "Google sitemap already resubmitted in the last 6 hours";
  else {
    try { await submitSitemapToGoogle(c); await setSetting(key, String(Date.now())); out.google = "Sitemap resubmitted to Google"; }
    catch (e) { out.google = `Google: ${errText(e)}`; }
  }
  // IndexNow (free; Bing, Yandex and others) once the client's key file is set up in SEO steps → Indexing.
  const wf = await db.query.seoWorkflow.findFirst({ where: eq(seoWorkflow.clientId, c.id) }).catch(() => null);
  if (wf?.indexnowKey && isIndexNowKey(wf.indexnowKey) && !url.endsWith(`/${wf.indexnowKey}.txt`)) {
    try {
      const body = indexNowBody(new URL(url).origin, wf.indexnowKey, [url]);
      const r = indexNowResult((await fetch("https://api.indexnow.org/indexnow", { method: "POST", headers: { "content-type": "application/json; charset=utf-8" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) })).status);
      out.indexnow = r.text;
      if (r.ok && ch.source === "sop" && ch.sourceId) {
        const p = await db.query.seoPages.findFirst({ where: eq(seoPages.id, ch.sourceId) });
        if (p) await db.update(seoPages).set({ indexing: { ...(p.indexing as Record<string, string>), indexnowAt: out.at, indexnow: r.text } }).where(eq(seoPages.id, p.id));
      }
    } catch (e) { out.indexnow = `IndexNow: ${errText(e)}`; }
  }
  return save(ch.id, { applied: { ...ch.applied, indexing: out } });
}

/** Closes the item that produced a verified change, so it isn't suggested again and its results get measured. */
async function markSourceDone(ch: SeoChange) {
  if (!ch.sourceId) return;
  const now = new Date().toISOString();
  if (ch.source === "ctr" || ch.source === "refresh") {
    const idea = await db.query.contentIdeas.findFirst({ where: eq(contentIdeas.id, ch.sourceId) });
    if (idea && idea.status !== "done") await db.update(contentIdeas).set({ status: "done", data: { ...idea.data, appliedAt: idea.data.appliedAt ?? now, doneAt: idea.data.doneAt ?? now, liveVia: "onpage" } }).where(eq(contentIdeas.id, idea.id));
  } else if (ch.source === "technical") {
    await db.update(seoIssues).set({ status: "fixed", resolvedAt: new Date() }).where(eq(seoIssues.id, ch.sourceId));
  } else if (ch.source === "sop") {
    // SEO steps: the page is live; step 10 (indexing) starts from here.
    const p = await db.query.seoPages.findFirst({ where: eq(seoPages.id, ch.sourceId) });
    if (p && !["live", "indexed"].includes(p.status)) await db.update(seoPages).set({ status: "live", indexing: { ...(p.indexing as Record<string, string>), publishedAt: (p.indexing as Record<string, string>).publishedAt ?? now }, updatedAt: new Date() }).where(eq(seoPages.id, p.id));
  }
}

/* ─── Rolling back ───────────────────────────────────────────────── */

/** Something newer is live in the same spot, so this one is not what the page shows. */
export class NewerLive extends Error {}

export async function rollbackChange(id: string, by = "") {
  const { ch, c } = await load(id);
  if (!["live", "verified", "queued"].includes(ch.status)) throw new Error("Only changes that went live (or are in a pull request) can be rolled back.");
  if (ch.route === "manual" || !ch.route) throw new Error("This one was made by hand, so it has to be undone on the website by hand.");
  const before = String(ch.applied.before ?? ch.before ?? "");
  let applied = ch.applied;
  if (ch.status !== "queued") {
    // Undoing an older change while a newer one is live would take the page back two versions.
    const later = laterChanges(await db.select().from(seoChanges).where(and(eq(seoChanges.clientId, ch.clientId), eq(seoChanges.field, ch.field), inArray(seoChanges.status, ["live", "verified"])))).get(ch.id);
    if (later) throw new NewerLive(laterMessage(later));
    const edited = editedSince(ch.field, await shownNow(ch), ch.after, before);
    if (edited !== null && !askedLately(ch.applied.undoAskedAt)) {
      await save(id, { applied: { ...ch.applied, undoAskedAt: new Date().toISOString() } });
      throw new Error(editedMessage(ch.field, edited, before));
    }
  }
  if (ch.route === "wordpress") {
    const conn = await getConnection(c.id, "wordpress");
    if (!conn) throw new Error("WordPress is not connected for this client.");
    if (ch.field === "h1" && !before) throw new Error("The previous heading was not recorded, so it can't be restored automatically.");
    // Elementor H1 changes record which widget and tag they changed, so rollback restores exactly that.
    const obj = ch.applied.object as { elementor?: { element?: string; tag?: string; raw?: string }; restore?: { kind?: string; hash?: string } } | undefined;
    const el = obj?.elementor;
    if (ch.field === "content" && parsePlan(ch.after)) {
      // Text-block refresh: put back the exact earlier content. The plugin refuses if the page was edited since.
      if (!obj?.restore || typeof ch.applied.before !== "string") throw new Error("The earlier page content was not recorded. Restore it from the WordPress revisions.");
      await wordpressFor(conn).dbsApply({ url: ch.url, field: "content_blocks", value: JSON.stringify({ restore: ch.applied.before, kind: obj.restore.kind ?? "post_content", hash: obj.restore.hash ?? "" }), target: {} });
    } else await wordpressFor(conn).dbsApply({ url: ch.url, field: ch.field, value: before, target: { ...ch.target, ...(ch.field === "content" ? { rollback: "1" } : {}), ...(el?.element ? { element: el.element, tag: el.tag ?? "h2", raw: el.raw ?? "" } : {}) } });
  } else if (ch.route === "shopify") {
    const conn = await getConnection(c.id, "shopify");
    if (!conn) throw new Error("Shopify is not connected for this client.");
    const shop = shopifyFor(conn);
    if (ch.field === "redirect") {
      if (ch.applied.redirectId) await shop.deleteRedirect(String(ch.applied.redirectId));
      if (before) await shop.createRedirect(new URL(ch.target.from ?? ch.url).pathname, new URL(before, ch.url).pathname);
    } else if (ch.field === "content") await shop.setBody(String(ch.applied.targetId), String(ch.applied.kind), before);
    else if (ch.field === "alt") await shop.setMediaAlt(String(ch.applied.mediaId), before);
    else {
      const cur = await shop.getSeo(String(ch.applied.targetId));
      await shop.setSeo(String(ch.applied.targetId), ch.field === "title" ? { ...cur, title: before } : { ...cur, description: before });
    }
  } else if (ch.route === "github") {
    const repo = await getRepo(c.id);
    const edit = ch.applied.edit as Edit | undefined;
    if (!repo || !edit) throw new Error("This change has no recorded code edit to undo.");
    const gh = repoClient(repo), reverse: Edit = { path: edit.path, before: edit.after, after: edit.before };
    if (ch.status === "queued") {
      const branch = String(ch.applied.branch), f = await gh.getFile(edit.path, branch);
      await gh.putFile(edit.path, branch, applyEdit(f.text, reverse), f.sha, `SEO: undo change in ${edit.path}`);
    } else {
      const branch = `dbs-seo/revert-${ch.id.slice(0, 8)}-${Date.now().toString(36)}`;
      await gh.createBranch(branch, await gh.branchSha(repo.branch));
      const f = await gh.getFile(edit.path, branch);
      await gh.putFile(edit.path, branch, applyEdit(f.text, reverse), f.sha, `SEO: roll back ${FIELDS[ch.field].label} on ${new URL(ch.url).pathname}`);
      const pr = await gh.openPr({ title: `Roll back SEO change: ${FIELDS[ch.field].label} on ${new URL(ch.url).pathname}`, head: branch, base: repo.branch, body: `Restores the previous ${FIELDS[ch.field].label.toLowerCase()} (rolled back in DBS Marketing Hub).` });
      applied = { ...applied, revertPr: pr.number, revertPrUrl: pr.html_url };
    }
  }
  await undoRelease(ch).catch(() => {});
  // Undone is only said of the live page when the live page says so.
  const now = ch.route === "github" ? null : await shownNow(ch);
  return save(ch.id, { status: "rolled_back", rolledBackAt: new Date(), applied: { ...applied, undoneBy: by, ...(now === null ? {} : { undoSeen: before ? shows(ch.field, now, before) : !shows(ch.field, now, ch.after) }) } });
}
/** What the live page says today in the spot of a change. Null when it can't be read, or when this kind can't be compared. */
async function shownNow(ch: SeoChange): Promise<string | null> {
  if (!canCompare(ch.field)) return null;
  const page = await fetchPage(ch.url, true).catch(() => null);
  return page && !page.moved && !blockedPage(page.html) ? extractField(page.html, ch.field, ch.target) : null;
}

/* ─── Background work (runs with the editorial job every 15 minutes) ─ */

/**
 * Keeps the DBS SEO Connector current on every connected WordPress site. Sites on 1.4+ update themselves through
 * WordPress twice a day; this asks them to update right away (at most once a day per site).
 */
export async function nudgePluginUpdates(force = false) {
  const latest = await pluginVersion(), url = updateUrl(), out: string[] = [];
  if (!url) return out;
  const conns = await db.select().from(siteConnections).where(eq(siteConnections.provider, "wordpress"));
  for (const conn of conns) {
    let p = publicView(conn).data.dbsPlugin;
    if (p && Date.parse(p.checkedAt) < Date.now() - 6 * 3600_000) p = (await refreshWpPlugin(conn).catch(() => p)) ?? p; // pick up finished updates
    if (!p || !p.updates || !olderThan(p.version, latest) || olderThan(p.version, "1.4.0")) continue; // only copies with the signing key
    const key = `wp_plugin_nudge:${conn.id}`;
    if (!force && Number(await getSetting(key)) > Date.now() - 86400000) continue;
    await setSetting(key, String(Date.now()));
    try { const r = await wordpressFor(conn).dbsUpdate(); out.push(r.blocked ? `${conn.siteUrl}: automatic updates are turned off on this site` : `${conn.siteUrl}: updating ${r.version} → ${r.latest}`); }
    catch (e) { out.push(`${conn.siteUrl}: ${errText(e)}`); }
  }
  return out;
}

/**
 * Changes waiting for a GitHub pull request that now belong to WordPress (e.g. a hybrid site's posts were
 * recognised from its WordPress sitemap after approval) go live through the plugin instead.
 * Only changes not yet in an open pull request are moved.
 */
export async function rerouteQueued() {
  const rows = (await db.select().from(seoChanges).where(and(inArray(seoChanges.status, ["queued", "manual"]), eq(seoChanges.route, "github")))).filter((r) => !r.applied.prUrl && !r.applied.pr && (r.status === "queued" || (r.error ?? "").startsWith("Not changed in code")));
  let moved = 0;
  for (const ch of rows) {
    const c = await db.query.clients.findFirst({ where: eq(clients.id, ch.clientId) });
    if (!c) continue;
    const route = rerouteFromGithub(await routeContext(c), { status: ch.status, field: ch.field, before: ch.before, after: ch.after, url: ch.field === "redirect" ? ch.target.from ?? ch.url : ch.url, src: ch.target.src ?? "" });
    if (!route) continue;
    // Already approved by a person; only the way it reaches the site changes.
    const row = await save(ch.id, { route, status: "approved", error: null });
    await goLive(row, c).catch(() => null);
    moved++;
  }
  return moved;
}

/** Issues left "in Approvals" by changes rejected before syncIssuesFor existed. */
async function repairStuckIssues() {
  const stuck = await db.select({ fix: seoIssues.fix }).from(seoIssues).where(eq(seoIssues.status, "awaiting_approval"));
  const ids = [...new Set(stuck.flatMap((i) => (i.fix as { proposed?: { changeIds?: string[] } }).proposed?.changeIds ?? []))].filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  if (!ids.length) return;
  const rejected = await db.select({ id: seoChanges.id }).from(seoChanges).where(and(inArray(seoChanges.id, ids), eq(seoChanges.status, "rejected")));
  for (const r of rejected) await syncIssuesFor(r.id);
}

export async function runOnpageJobs() {
  const notes: string[] = [];
  await repairStuckIssues().catch(() => null);
  const moved = await rerouteQueued().catch(() => 0);
  if (moved) notes.push(`${moved} change${moved === 1 ? "" : "s"} moved from GitHub to the WordPress plugin`);
  notes.push(...(await nudgePluginUpdates().catch(() => [])));
  const repos = await db.selectDistinct({ clientId: seoChanges.clientId }).from(seoChanges).where(eq(seoChanges.status, "queued"));
  for (const r of repos) { try { const n = await flushRepo(r.clientId); if (n) notes.push(`${n} change${n === 1 ? "" : "s"} added to a pull request`); } catch (e) { notes.push(`GitHub: ${errText(e)}`); } }
  try { await pollPullRequests(); } catch (e) { notes.push(`GitHub status: ${errText(e)}`); }
  const toCheck = toLookAt(await db.select().from(seoChanges).where(inArray(seoChanges.status, ["live", "manual"])));
  let verified = 0;
  // Verified changes are sent to Bing and Google by verifyChange itself.
  for (const ch of toCheck) if ((await verifyChange(ch).catch(() => ch)).status === "verified") verified++;
  if (verified) notes.push(`${verified} change${verified === 1 ? "" : "s"} verified live`);
  // Live for a day but still not visible: usually a page builder, theme or cache overrides the field.
  const dayAgo = new Date(Date.now() - 86400000);
  await db.update(seoChanges).set({ error: "Sent to the website, but the live page still doesn't show it after 24 hours. A page builder, the theme or a cache may be overriding this field; check the page, then use Check now." })
    .where(and(eq(seoChanges.status, "live"), isNull(seoChanges.error), sql`${seoChanges.appliedAt} < ${dayAgo}`));
  return notes;
}

/* ─── Reading ────────────────────────────────────────────────────── */

/** Forget cached routing for a client (after its website type, sitemaps or WordPress parts change). */
export function forgetRouteCache(clientId: string, sitemaps: string[] = []) {
  ctxCache.delete(clientId);
  for (const u of sitemaps) wpSitemapCache.delete(u);
}

/**
 * Re-picks the route of changes still waiting for approval, so the label shows how they will go live now.
 * Routes are first chosen when a change is drafted; a sitemap or WordPress part added later (hybrid sites)
 * moves posts from GitHub to the WordPress plugin. Changed routes are saved; approval re-picks anyway.
 */
export async function refreshRoutes(rows: SeoChange[]): Promise<SeoChange[]> {
  const ids = [...new Set(rows.filter((r) => r.status === "draft" || r.status === "failed").map((r) => r.clientId))];
  if (!ids.length) return rows;
  const list = await db.select().from(clients).where(inArray(clients.id, ids));
  const ctx = new Map(await Promise.all(list.map(async (c) => [c.id, await routeContext(c).catch(() => null)] as const)));
  const out: SeoChange[] = [];
  for (const r of rows) {
    const x = (r.status === "draft" || r.status === "failed") ? ctx.get(r.clientId) : null;
    const route = x ? pickRoute(x, r.field, r.before, r.after, r.field === "redirect" ? r.target.from ?? r.url : r.url, r.target.src ?? "") : r.route;
    if (route === r.route) { out.push(r); continue; }
    await db.update(seoChanges).set({ route }).where(eq(seoChanges.id, r.id));
    out.push({ ...r, route });
  }
  return out;
}

export async function listChanges(clientId: string | null, statuses?: SeoChange["status"][], limit = 200) {
  const where = [clientId ? eq(seoChanges.clientId, clientId) : undefined, statuses ? inArray(seoChanges.status, statuses) : undefined].filter(Boolean);
  return db.select().from(seoChanges).where(where.length ? and(...where) : undefined).orderBy(desc(seoChanges.createdAt)).limit(limit);
}
export const countDrafts = async () => (await db.select({ n: sql<number>`count(*)::int` }).from(seoChanges).where(eq(seoChanges.status, "draft")))[0]?.n ?? 0;
export { ROUTE_LABEL, OPEN as OPEN_STATUSES };
export type { ChangeRoute };


