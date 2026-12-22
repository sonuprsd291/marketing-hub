import "server-only";
/**
 * The SEO SOP workbook for one client: services → keyword sheet → Keyword Review (pages) → briefs, hidden queries,
 * open facts → page checks → indexing. Free sources only (Keyword Planner or uploaded volumes, Search Console, Google
 * autocomplete, the team's own SERP tags). Nothing here changes a website: changes become drafts for approval.
 */
import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { fitKey } from "./seo-fit-rules";
import { profileFilter, readAvoid, offerMatch, competitorBrands, profileKey, reviewState, type ProfileBlock, type ProfileReview } from "./seo-profile-rules";
import {
  db, serpResults, seoServices, seoKeywords, seoKeywordBackups, seoKeywordRuns, type SeoKeywordRun, seoPages, seoHiddenQueries, seoOpenFacts, aiVisibilityChecks, seoWorkflow, seoChanges,
  keywordResearch, rankKeywords, gscFacts, indexStatus,
  type Client, type SeoKeyword, type SeoPage, type SeoService, type SeoHiddenQuery,
} from "./db";
import { safeFetch } from "./safe-fetch";
import { aiJson, brandContext } from "./ai";
import { aiReady } from "./keyword-research";
import { learnedContext } from "./ai-learning";
import { livePositions, lookupVolumes } from "./keyword-data";
import { addKeywords, setKeywordTarget, removeKeywords } from "./rank-tracker";
import { proposeChange } from "./onpage/changes";
import { daysAgo } from "./dates";
import {
  seedKeywords, areaPhrases, sopIntent, suggestVerdict, clusterKeywords, decideAction, cannibalisation, rankGroupName, workOrderKey, pageTypeFor, splitList, splitLines, factLines, isList, isRealKeyword, emptySeed, normKw, shouldUntrack, groupVariants, SERVICE_KIND_LABEL,
  type SopIntent, type PageType, type PageAction, type Verdict, type ExcludeReason, type Priority, type SerpShows, type SeedGroup, type KeywordSource, type VerdictSuggestion,
} from "./seo-sop-keywords";
import { sopQuestions, autocompletePrompts, parseAutocomplete, isQuestionText, asQuestion, queryType, typeCoverage, pageFacts, onPageChecks, richContentChecks, wordingHits, profileWords, qualityChecklist, answeredOnPage, type QuerySource, type Placement, type Check } from "./seo-sop-content";
import { robotsAccess, serverText, llmsAudit, draftLlmsTxt, schemaAudit, buildSchema, organizationSchema, extractJsonLd, indexNowBody, indexNowResult, isIndexNowKey, aiVisibility, type SchemaFinding } from "./seo-sop-site";
import { leftoverSeed, ownSeeds, seedBatches } from "./seo-seed-rules";
import { MAX_ADD, MAX_SKIPPED, SKIP_LABEL, canAdd, pickKeywords, serviceMatcher, type Skip, type SkipReason } from "./seo-rank-rules";
import { plannerIdeas } from "./keyword-research";
import { stepStates, type SopFacts, type Ticks } from "./seo-sop-steps";
import { pageKind } from "./serp-mix-rules";
import { day, googleCheck, pageOne, showsFromResults, LIVE_RESULT_DAYS, type LiveEvidence } from "./seo-google-check-rules";
import { siteIndex, riskFor, redirectRisks, freezeReason, listReleases } from "./seo-safe";
import { isArticle, matchExistingPage, pageKeyOf, topicKey } from "./seo-safe-rules";

const UA = { "user-agent": "DBS-MarketingHub-SEO/1.0 (+https://marketingwithdbs.com)" };
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);
const now = () => new Date();
const originOf = (c: Pick<Client, "website" | "gscSiteUrl">) => { const raw = c.website || (c.gscSiteUrl?.startsWith("http") ? c.gscSiteUrl : c.gscSiteUrl?.replace(/^sc-domain:/, "https://") ?? ""); try { return new URL(raw).origin; } catch { return null; } };
const pathOf = (u: string) => { try { return new URL(u).pathname.replace(/\/+$/, "") || "/"; } catch { return u; } };
const samePage = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && pathOf(a) === pathOf(b);
const monthStart = (d = new Date()) => `${d.toISOString().slice(0, 7)}-01`;


// ─── Workflow state ─────────────────────────────────────
export async function workflowRow(clientId: string) {
  const row = await db.query.seoWorkflow.findFirst({ where: eq(seoWorkflow.clientId, clientId) });
  if (row) return row;
  const [made] = await db.insert(seoWorkflow).values({ clientId }).onConflictDoNothing().returning();
  return made ?? (await db.query.seoWorkflow.findFirst({ where: eq(seoWorkflow.clientId, clientId) }))!;
}
export async function saveAudit(clientId: string, key: string, value: unknown) {
  await workflowRow(clientId);
  // Merged in the database, so two jobs saving at once keep both results.
  await db.update(seoWorkflow).set({ audits: sql`${seoWorkflow.audits} || ${JSON.stringify({ [key]: value })}::jsonb`, updatedAt: now() }).where(eq(seoWorkflow.clientId, clientId));
}
export async function setTick(clientId: string, key: string, on: boolean, by: string) {
  const w = await workflowRow(clientId);
  const ticks = { ...w.ticks };
  if (on) ticks[key] = { at: now().toISOString(), by: by.slice(0, 60) }; else delete ticks[key];
  await db.update(seoWorkflow).set({ ticks, updatedAt: now() }).where(eq(seoWorkflow.clientId, clientId));
}

// ─── Step 1: services and keywords ──────────────────────
export const listServices = (clientId: string) => db.select().from(seoServices).where(eq(seoServices.clientId, clientId)).orderBy(asc(seoServices.sort), asc(seoServices.createdAt));

/** Anything but the name may be left out: it then stays as it is. An empty text clears it. */
export type ServiceForm = { name: string; kind?: string; segments?: string; problems?: string; alternatives?: string; areas?: string; pillarUrl?: string };
export async function saveService(clientId: string, f: ServiceForm, id?: string | null) {
  const name = f.name.replace(/\s+/g, " ").trim().slice(0, 120);
  if (!name) throw new Error("Give the service a name.");
  if (isList(name)) throw new Error("Give the service one short name buyers would type, without commas. Add sizes and types as separate services only if each has its own page.");
  const values = { name, ...(f.segments !== undefined ? { segments: splitLines(f.segments, 20) } : {}), ...(f.problems !== undefined ? { problems: splitLines(f.problems, 20) } : {}), ...(f.alternatives !== undefined ? { alternatives: splitLines(f.alternatives, 10) } : {}),
    ...(f.areas !== undefined ? { areas: splitList(f.areas, 100) } : {}), ...(f.pillarUrl !== undefined ? { pillarUrl: f.pillarUrl.trim() ? new URL(f.pillarUrl.trim()).toString() : null } : {}), ...(f.kind && f.kind in SERVICE_KIND_LABEL ? { kind: f.kind } : {}) };
  if (id) { await db.update(seoServices).set(values).where(and(eq(seoServices.id, id), eq(seoServices.clientId, clientId))); return id; }
  const n = (await listServices(clientId)).length;
  const [row] = await db.insert(seoServices).values({ clientId, ...values, sort: n }).returning();
  return row.id;
}
export const deleteService = (clientId: string, id: string) => db.delete(seoServices).where(and(eq(seoServices.id, id), eq(seoServices.clientId, clientId)));

/** Services from the business profile's "What you sell" lines, as a starting point (the team edits them). Lines that list several things are left for a person. */
export async function servicesFromProfile(c: Client) {
  const existing = new Set((await listServices(c.id)).map((s) => normKw(s.name)));
  const lines = splitLines(c.businessProfile?.offerings, 12).filter((l) => !isList(l) && isRealKeyword(l) && l.split(" ").length <= 8 && !existing.has(normKw(l)));
  const segments = splitLines(c.businessProfile?.audience, 8).filter((s) => !isList(s) && s.split(" ").length <= 5).join("\n");
  const areas = splitList(c.businessProfile?.markets, 60).filter((s) => s.split(" ").length <= 4).join("\n");
  for (const l of lines) await saveService(c.id, { name: l, segments, problems: "", alternatives: "", areas, pillarUrl: "" });
  return lines.length;
}

type NewKw = { keyword: string; source: KeywordSource; group?: SeedGroup; serviceId?: string | null; searches?: number | null; /** A person chose it: the profile filter leaves it alone. */ allowed?: boolean };
/** Marks an exclusion the Hub made itself, so it can be lifted when the reason goes away. A person's own verdicts never carry it. */
const AUTO = "Auto: ", AUTO_EMPTY = `${AUTO}no search volume and no Search Console impressions.`;
const filterInput = (c: Client, services: Pick<SeoService, "name">[]) => ({ name: c.name, website: c.website, profile: c.businessProfile, services: services.map((s) => s.name) });
const blockOf = (c: Client, services: Pick<SeoService, "name">[]) => profileFilter(filterInput(c, services));
/** What the profile filter works with, shown to the team so an empty or unclear list is noticed. */
export const profileTerms = (c: Client, services: Pick<SeoService, "name">[]) => ({ ...readAvoid(filterInput(c, services)), brands: competitorBrands(c.businessProfile) });
const blocked = (b: ProfileBlock) => ({ verdict: "exclude" as const, excludeReason: b.reason, priority: null, note: AUTO + b.why });
/** The profile's rule for a keyword in the sheet. Ones a person let through, and the client's own service + area phrases, are left alone. */
const ruleFor = (block: ReturnType<typeof profileFilter>) => (k: Pick<SeoKeyword, "keyword" | "allowed" | "sources">) => (k.allowed || k.sources.includes("area") ? null : block(k.keyword));
export type Added = { found: number; added: number; excluded: number; already: number; skipped: Skip[] };
const keywordProblem = (k: string): SkipReason | null => (k.length > 80 || k.split(" ").length > 10 ? "too_long" : k.length < 2 || !isRealKeyword(k) ? "not_search" : null);
/** Adds keywords to the sheet (or adds a source to ones already there). New ones the client profile rules out go straight to Excluded, with the reason. */
export async function upsertKeywords(c: Client, items: NewKw[]): Promise<Added> {
  const brands = [c.name, ...(c.brandSearch?.terms ?? [])];
  const byKw = new Map<string, NewKw & { sources: KeywordSource[] }>(), bad = new Map<string, Skip>();
  for (const i of items) {
    const k = normKw(i.keyword);
    const problem = keywordProblem(k);
    if (problem) { if (i.keyword.trim()) bad.set(k || i.keyword, { keyword: k || i.keyword.trim().slice(0, 200), searches: i.searches ?? null, serviceId: i.serviceId ?? null, reason: problem }); continue; }
    const cur = byKw.get(k);
    byKw.set(k, cur ? { ...cur, sources: [...new Set([...cur.sources, i.source])], group: cur.group ?? i.group, serviceId: cur.serviceId ?? i.serviceId, allowed: cur.allowed || i.allowed } : { ...i, keyword: k, sources: [i.source] });
  }
  if (!byKw.size) return { found: bad.size, added: 0, excluded: 0, already: 0, skipped: [...bad.values()] };
  const list = [...byKw.values()], rule = ruleFor(blockOf(c, await listServices(c.id)));
  const existing = new Map((await db.select().from(seoKeywords).where(and(eq(seoKeywords.clientId, c.id), inArray(seoKeywords.keyword, list.map((l) => l.keyword))))).map((r) => [r.keyword, r]));
  let added = 0, excluded = 0;
  for (const part of chunk(list.filter((l) => !existing.has(l.keyword)), 200)) {
    const rows = await db.insert(seoKeywords).values(part.map((l) => { const b = rule({ keyword: l.keyword, sources: l.sources, allowed: !!l.allowed }); return { clientId: c.id, keyword: l.keyword, sources: l.sources, seedGroup: l.group ?? "other", serviceId: l.serviceId ?? null, allowed: !!l.allowed, intent: sopIntent(l.keyword, brands), searches: l.searches ?? null, volumeKnown: l.searches != null, ...(b ? blocked(b) : {}) }; })).onConflictDoNothing().returning({ verdict: seoKeywords.verdict });
    added += rows.length; excluded += rows.filter((x) => x.verdict === "exclude").length;
  }
  for (const l of list.filter((x) => existing.has(x.keyword))) {
    const e = existing.get(l.keyword)!;
    const sources = [...new Set([...e.sources, ...l.sources])];
    const fresh = l.searches != null && e.searches !== l.searches && (l.source === "research" || !e.volumeKnown);
    const local = l.source === "area" && !e.sources.includes("area"), lift = ((fresh && l.searches! > 0) || l.allowed || local) && e.verdict === "exclude" && (e.note === AUTO_EMPTY || ((l.allowed || local) && e.note?.startsWith(AUTO))) ? { verdict: "pending" as const, excludeReason: null, note: null } : {};
    if (fresh || (l.allowed && !e.allowed) || sources.length !== e.sources.length || (!e.serviceId && l.serviceId) || (e.seedGroup === "other" && l.group && l.group !== "other"))
      await db.update(seoKeywords).set({ sources, ...(l.allowed ? { allowed: true } : {}), ...(fresh ? { searches: l.searches, volumeKnown: true } : {}), ...lift, serviceId: e.serviceId ?? l.serviceId ?? null, seedGroup: e.seedGroup === "other" ? l.group ?? "other" : e.seedGroup, updatedAt: now() }).where(eq(seoKeywords.id, e.id));
  }
  return { found: byKw.size + bad.size, added, excluded, already: byKw.size - added, skipped: [...bad.values()] };
}
/** Typed or profile keywords, one per line. A line that lists several is handed back, never cut up. */
async function addLines(c: Client, raw: string | null | undefined, max: number, source: KeywordSource): Promise<Added> {
  const all = splitLines(raw, 5000), lists = all.filter(isList), lines = all.filter((l) => !isList(l)), row = (keyword: string, reason: SkipReason): Skip => ({ keyword: keyword.slice(0, 200), searches: null, serviceId: null, reason });
  const r = await upsertKeywords(c, lines.slice(0, max).map((k) => ({ keyword: k, source }))), over = lines.slice(max).map((l) => row(l, "over_limit"));
  return { ...r, found: r.found + lists.length + over.length, skipped: [...r.skipped, ...lists.map((l) => row(l, "list")), ...over] };
}

// ─── What each run did ──────────────────────────────────
export type RunReport = Omit<SeoKeywordRun, "clientId" | "skipped" | "at">;
const tally = (rows: Skip[]) => { const out: Partial<Record<SkipReason, number>> = {}; for (const r of rows) out[r.reason] = (out[r.reason] ?? 0) + 1; return out; };
const bySkip = (rows: Skip[]) => [...rows].sort((a, b) => ORDER.indexOf(a.reason) - ORDER.indexOf(b.reason));
const ORDER = Object.keys(SKIP_LABEL) as SkipReason[];
/** Keeps the last run of a source: counts, reasons and the skipped keywords themselves. */
async function saveRun(clientId: string, source: KeywordSource, r: Added, note: string | null = null): Promise<RunReport> {
  const report = { source, found: r.found, added: r.added, excluded: r.excluded, already: r.already, reasons: tally(r.skipped), note };
  const row = { ...report, skipped: bySkip(r.skipped).slice(0, MAX_SKIPPED), at: now() };
  await db.insert(seoKeywordRuns).values({ clientId, ...row }).onConflictDoUpdate({ target: [seoKeywordRuns.clientId, seoKeywordRuns.source], set: row });
  return report;
}
/** The last run of every source, without the skipped keywords. */
export const listRuns = (clientId: string) => db.select({ source: seoKeywordRuns.source, found: seoKeywordRuns.found, added: seoKeywordRuns.added, excluded: seoKeywordRuns.excluded, already: seoKeywordRuns.already, reasons: seoKeywordRuns.reasons, note: seoKeywordRuns.note, at: seoKeywordRuns.at }).from(seoKeywordRuns).where(eq(seoKeywordRuns.clientId, clientId)).orderBy(desc(seoKeywordRuns.found), asc(seoKeywordRuns.source));
/** Skipped keywords of every source's last run (or one source, or one reason), without those added since. */
export async function skippedKeywords(clientId: string, o: { source?: string; reason?: string } = {}) {
  const runs = await db.select().from(seoKeywordRuns).where(and(eq(seoKeywordRuns.clientId, clientId), o.source ? eq(seoKeywordRuns.source, o.source) : undefined));
  const have = new Set((await db.select({ k: seoKeywords.keyword }).from(seoKeywords).where(eq(seoKeywords.clientId, clientId))).map((r) => r.k)), seen = new Set<string>();
  return runs.sort((a, b) => b.found - a.found).flatMap((r) => r.skipped.map((s) => ({ ...s, source: r.source as KeywordSource }))).filter((s) => (!o.reason || s.reason === o.reason) && !have.has(s.keyword) && !seen.has(s.keyword) && !!seen.add(s.keyword));
}
/** Adds skipped keywords a person picked (or all with one reason). The profile filter leaves them alone from then on. */
export async function addSkipped(c: Client, o: { keywords?: string[]; source?: string; reason?: string }) {
  if (!o.keywords && !o.reason) throw new Error("Tick the keywords first, or choose one reason.");
  const want = o.keywords ? new Set(o.keywords) : null, rows = (await skippedKeywords(c.id, o)).filter((s) => canAdd(s.reason) && (!want || want.has(s.keyword)));
  if (!rows.length) throw new Error(want ? "Tick the keywords first. Lines with several keywords have to be typed again, one per line." : "Nothing to add here.");
  return upsertKeywords(c, rows.map((s) => ({ keyword: s.keyword, source: s.source, searches: s.source === "gsc" ? undefined : s.searches ?? undefined, // Search Console rows hold impressions
    serviceId: s.serviceId, allowed: true })));
}
/** The client's main service in each of its areas, with or without searches. */
export async function addAreaKeywords(c: Client) {
  const rows = areaPhrases(await listServices(c.id));
  return rows.length ? saveRun(c.id, "area", await upsertKeywords(c, rows.map((r) => ({ keyword: r.keyword, source: "area", serviceId: r.serviceId, group: "service" })))) : null;
}
/** Ranks what a source found by the client's services, adds the best and reports the rest. */
async function takeFound(c: Client, source: KeywordSource, lists: { serviceId: string | null; ideas: { keyword: string; searches: number | null }[] }[], o: { note?: string | null; low?: SkipReason; min?: number; loose?: number; /** What `searches` holds isn't a search volume. */ noVolume?: boolean; keepOld?: boolean } = {}) {
  const [services, wf] = await Promise.all([listServices(c.id), workflowRow(c.id)]), block = blockOf(c, services);
  const p = pickKeywords(lists, serviceMatcher(services, ownSeedsOf(wf)), { blocked: (k) => block(k)?.why ?? null, low: o.low, min: o.min, loose: o.loose });
  const have = new Set((await db.select({ k: seoKeywords.keyword }).from(seoKeywords).where(eq(seoKeywords.clientId, c.id))).map((r) => r.k));
  // A keyword already in the sheet stays there whatever its rank today; it only gets fresh numbers.
  const there = p.skipped.filter((s) => have.has(s.keyword)), out = p.skipped.filter((s) => !have.has(s.keyword)), take = [...p.picked, ...p.blocked, ...there];
  const r = await upsertKeywords(c, take.map((k) => ({ keyword: k.keyword, source, serviceId: k.serviceId, ...(o.noVolume ? {} : { searches: k.searches }) })));
  const skipped = [...out, ...r.skipped], now = new Set([...take, ...out].map((k) => k.keyword));
  // When some requests failed, what they returned last time is still worth reading.
  const old = o.keepOld ? (await skippedKeywords(c.id, { source })).filter((s) => !now.has(s.keyword)).map((s): Skip => ({ keyword: s.keyword, searches: s.searches, serviceId: s.serviceId, reason: s.reason, ...(s.why ? { why: s.why } : {}) })) : [];
  const report = await saveRun(c.id, source, { ...r, found: r.found + out.length + old.length, skipped: [...skipped, ...old] }, o.note);
  return { ranked: [...p.picked, ...p.blocked, ...p.skipped], report };
}
/**
 * Runs the client profile over keywords nobody has decided yet. Exclusions the Hub made from an older profile are
 * lifted. Keywords a person kept, held, excluded or placed on a page are never touched.
 */
export async function applyProfile(c: Client) {
  const rule = ruleFor(blockOf(c, await listServices(c.id)));
  const rows = await db.select().from(seoKeywords).where(and(eq(seoKeywords.clientId, c.id), inArray(seoKeywords.verdict, ["pending", "exclude"])));
  let excluded = 0, lifted = 0;
  for (const k of rows) {
    const b = rule(k);
    if (k.verdict === "pending" && !k.pageId && b) { await db.update(seoKeywords).set({ ...blocked(b), role: null, updatedAt: now() }).where(eq(seoKeywords.id, k.id)); excluded++; }
    else if (k.verdict === "exclude" && k.note?.startsWith(AUTO) && k.note !== AUTO_EMPTY && !b) { await db.update(seoKeywords).set({ verdict: "pending", excludeReason: null, note: null, updatedAt: now() }).where(eq(seoKeywords.id, k.id)); lifted++; }
  }
  return { excluded, lifted };
}
/** Kept keywords the profile now rules out. Shown to a person, never changed. */
export function profileClashes(c: Client, w: Pick<Workbook, "services" | "keywords">) {
  const rule = ruleFor(blockOf(c, w.services)), key = fitKey(c.businessProfile, w.services);
  return w.keywords.filter((k) => k.verdict === "keep").flatMap((k) => { const b = rule(k), ai = !k.allowed && !k.sources.includes("area") && k.aiCheck?.key === key && k.aiCheck.fit === "no" ? `AI: ${k.aiCheck.why || "doesn't fit the profile"}.` : null; return b || ai ? [{ keyword: k.keyword, why: b?.why ?? ai! }] : []; });
}
function chunk<T>(xs: T[], n: number): T[][] { const out: T[][] = []; for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n)); return out; }

// ─── Step 1.2: seeds → Google Keyword Planner ───────────
type SeedStore = { own?: string[] };
export type PlannerRun = { at: string; seeds: number; found: number; added: number };
export const ownSeedsOf = (wf: { audits: unknown }) => (wf.audits as { seeds?: SeedStore }).seeds?.own ?? [];
export const plannerRunOf = (wf: { audits: unknown }) => (wf.audits as { planner?: PlannerRun }).planner ?? null;
/** The team's own seeds, on top of the ones made from the services. */
export async function saveOwnSeeds(clientId: string, raw: string) {
  const r = ownSeeds(raw);
  await saveAudit(clientId, "seeds", { own: r.seeds });
  return r;
}
/** Asks Keyword Planner about every seed and adds the keywords it finds. The seeds themselves are never added. */
export async function findPlannerKeywords(c: Client, userId: string | null) {
  const [services, wf] = await Promise.all([listServices(c.id), workflowRow(c.id)]);
  const { batches, left } = seedBatches(services, ownSeedsOf(wf));
  if (!batches.length) throw new Error("Add a service or a seed first: Keyword Planner needs something to start from.");
  // First, so the client's own local searches are in the sheet even when Google doesn't answer.
  const areas = await addAreaKeywords(c);
  const { lists, failed, save } = await plannerIdeas(c, batches, userId), seeds = batches.reduce((n, b) => n + b.seeds.length, 0);
  const note = [failed.length ? `No answer for ${failed.length} of ${batches.length} requests.` : "", left.length ? `Not searched, too many seeds for one run: ${left.join(", ")}.` : ""].filter(Boolean).join(" ") || null;
  const { ranked, report } = await takeFound(c, "research", lists, { note, keepOld: failed.length > 0 });
  const idea = new Map(lists.flatMap((l) => l.ideas).map((i) => [normKw(i.keyword), i]));
  await save(ranked.slice(0, MAX_SKIPPED).map((r) => idea.get(r.keyword)!));
  await saveAudit(c.id, "planner", { at: now().toISOString(), seeds, found: report.found, added: report.added } satisfies PlannerRun);
  return { ...report, seeds, failed, left, areas };
}
/** Seed rows from before seeds stopped going into the sheet, that nobody searches for or decided on. */
export const leftoverSeeds = (rows: SeoKeyword[]) => rows.filter((k) => leftoverSeed(k, AUTO_EMPTY));
export async function removeLeftoverSeeds(c: Client) {
  const ids = leftoverSeeds(await db.select().from(seoKeywords).where(eq(seoKeywords.clientId, c.id))).map((k) => k.id);
  for (const part of chunk(ids, 500)) await db.delete(seoKeywords).where(and(eq(seoKeywords.clientId, c.id), inArray(seoKeywords.id, part)));
  return ids.length;
}

/** Step 1.3: expand from free sources. */
export async function importKeywords(c: Client, from: "research" | "gsc" | "rank" | "profile" | "manual" | "area", typed = ""): Promise<RunReport> {
  if (from === "area") { const r = await addAreaKeywords(c); if (!r) throw new Error("Add areas to a service first."); return r; }
  if (from === "manual") return saveRun(c.id, "manual", await addLines(c, typed, 1000, "manual"));
  if (from === "profile") return saveRun(c.id, "profile", await addLines(c, c.businessProfile?.keywords, 1000, "profile"));
  if (from === "rank") return saveRun(c.id, "rank", await upsertKeywords(c, (await db.select({ k: rankKeywords.keyword }).from(rankKeywords).where(eq(rankKeywords.clientId, c.id))).map((r) => ({ keyword: r.k, source: "rank" }))));
  if (from === "research") {
    const runs = await db.select().from(keywordResearch).where(and(eq(keywordResearch.clientId, c.id), eq(keywordResearch.source, "google_ads"))).orderBy(desc(keywordResearch.createdAt)).limit(3);
    if (!runs.length) throw new Error("No saved Keyword Planner research yet. Use “Find keywords in Keyword Planner” first.");
    return (await takeFound(c, "research", runs.map((r) => ({ serviceId: null, ideas: r.ideas })), { note: "From the last saved Keyword Planner searches." })).report;
  }
  // Search Console: the site's real queries with impressions in the last 90 days.
  const rows = await db.select({ q: gscFacts.query, imp: sql<number>`sum(${gscFacts.impressions})::int` }).from(gscFacts)
    .where(and(eq(gscFacts.clientId, c.id), gte(gscFacts.date, daysAgo(90)))).groupBy(gscFacts.query).orderBy(desc(sql`sum(${gscFacts.impressions})`)).limit(20000);
  if (!rows.length) throw new Error("No Search Console data stored for this client yet. Connect Search Console in Client setup; it fills in with the daily sync.");
  // Google already shows the site for these, so a search in other words than the services counts too.
  return (await takeFound(c, "gsc", [{ serviceId: null, ideas: rows.map((r) => ({ keyword: r.q, searches: r.imp })) }], { low: "few_impressions", min: 10, loose: MAX_ADD, noVolume: true })).report;
}

/** Google's suggestions (free) for the most searched keywords in the sheet, not for seeds. Spaced so Google doesn't refuse. */
export async function expandAutocomplete(c: Client) {
  const rows = await db.select({ k: seoKeywords.keyword }).from(seoKeywords).where(and(eq(seoKeywords.clientId, c.id), inArray(seoKeywords.verdict, ["keep", "pending"]), sql`${seoKeywords.sources} <> array['seed']::text[]`))
    .orderBy(sql`('research' = any(${seoKeywords.sources})) desc`, sql`${seoKeywords.searches} desc nulls last`, asc(seoKeywords.keyword)).limit(8);
  const base = rows.map((r) => r.k);
  if (!base.length) throw new Error("Find keywords in Keyword Planner first. Google autocomplete then expands the most searched ones.");
  const found: string[] = [];
  for (const s of base.slice(0, 8)) for (const p of autocompletePrompts(s).slice(0, 4)) { found.push(...(await suggest(p))); await new Promise((r) => setTimeout(r, 150)); }
  return saveRun(c.id, "autocomplete", await upsertKeywords(c, found.map((k) => ({ keyword: k, source: "autocomplete" }))));
}
async function suggest(q: string): Promise<string[]> {
  try {
    const r = await fetch(`https://suggestqueries.google.com/complete/search?${new URLSearchParams({ client: "firefox", hl: "en", gl: "in", q })}`, { headers: UA, signal: AbortSignal.timeout(8000) });
    return r.ok ? parseAutocomplete(await r.json()) : [];
  } catch { return []; }
}

/** Step 1.4: volume (Keyword Planner / uploaded file; never a paid source unless switched on), Search Console impressions, position and top page. */
export async function refreshKeywordData(c: Client) {
  const rows = await db.select().from(seoKeywords).where(eq(seoKeywords.clientId, c.id));
  if (!rows.length) return { updated: 0, dropped: 0, excluded: 0, note: "No keywords yet." };
  // One lookup takes 1,000 keywords; a full sheet needs several.
  const v: Awaited<ReturnType<typeof lookupVolumes>> = { keywords: rows.map((r) => r.keyword), volumes: new Map(), note: null, error: null };
  for (const part of chunk(rows.map((r) => r.keyword), 1000)) { const x = await lookupVolumes(c, part, true); for (const [k, y] of x.volumes) v.volumes.set(k, y); v.note = x.note ?? v.note; v.error = x.error ?? v.error; }
  const gsc = await gscTotals(c.id, rows.map((r) => r.keyword));
  const brands = [c.name, ...(c.brandSearch?.terms ?? [])];
  // Without any Search Console data "no impressions" is unknown, so nothing is dropped.
  const hasGsc = Boolean((await db.select({ d: gscFacts.date }).from(gscFacts).where(and(eq(gscFacts.clientId, c.id), gte(gscFacts.date, daysAgo(90)))).limit(1)).length);
  const key = fitKey(c.businessProfile, await listServices(c.id));
  let updated = 0, dropped = 0;
  for (const r of rows) {
    const vol = v.volumes.get(r.keyword), g = gsc.get(r.keyword);
    const set: Partial<typeof seoKeywords.$inferInsert> = {
      searches: vol ? vol.searches : r.searches, volumeKnown: r.volumeKnown || Boolean(vol),
      difficulty: vol?.competitionIndex ?? r.difficulty, cpc: vol ? vol.highBid ?? vol.lowBid ?? null : r.cpc,
      impressions: g?.impressions ?? 0, clicks: g?.clicks ?? 0, position: g?.position ?? null, gscPage: g?.page ?? null,
      intent: r.verdict === "pending" && !r.serpShows ? (r.aiCheck?.key === key && r.aiCheck.intent) || sopIntent(r.keyword, brands) : r.intent, updatedAt: now(),
    };
    const after = { ...r, searches: set.searches ?? null, volumeKnown: set.volumeKnown!, impressions: set.impressions! };
    if (hasGsc && !r.allowed && emptySeed(after)) { Object.assign(set, { verdict: "exclude", excludeReason: "no_volume", priority: null, note: AUTO_EMPTY }); dropped++; }
    else if (r.verdict === "exclude" && r.note === AUTO_EMPTY && (after.searches || after.impressions)) Object.assign(set, { verdict: "pending", excludeReason: null, note: null });
    await db.update(seoKeywords).set(set).where(eq(seoKeywords.id, r.id));
    updated++;
  }
  const { excluded } = await applyProfile(c);
  return { updated, dropped, excluded, note: v.error ?? v.note ?? null };
}
/** Search Console totals per query (last 90 days) and the page with the most impressions. */
async function gscTotals(clientId: string, keywords: string[]) {
  type Acc = { impressions: number; clicks: number; position: number | null; page: string | null; best: number; posSum: number };
  const out = new Map<string, Acc>();
  for (const part of chunk(keywords, 400)) {
    const rows = await db.select({ q: gscFacts.query, page: gscFacts.page, imp: sql<number>`sum(${gscFacts.impressions})::int`, clicks: sql<number>`sum(${gscFacts.clicks})::int`, pos: sql<number>`sum(${gscFacts.positionSum})::float` })
      .from(gscFacts).where(and(eq(gscFacts.clientId, clientId), gte(gscFacts.date, daysAgo(90)), inArray(gscFacts.query, part))).groupBy(gscFacts.query, gscFacts.page);
    for (const r of rows) {
      const cur = out.get(r.q) ?? { impressions: 0, clicks: 0, position: null, page: null, best: 0, posSum: 0 };
      cur.impressions += r.imp; cur.clicks += r.clicks; cur.posSum += r.pos;
      if (r.page && r.imp > cur.best) { cur.best = r.imp; cur.page = r.page; }
      cur.position = cur.impressions ? Math.round((cur.posSum / cur.impressions) * 10) / 10 : null;
      out.set(r.q, cur);
    }
  }
  return out;
}

// ─── Step 2: verdicts ───────────────────────────────────
export function verdictContext(c: Client, services: SeoService[]) {
  const p = c.businessProfile ?? {}, areas = [...splitList(p.markets, 60), ...services.flatMap((s) => s.areas)];
  return {
    block: blockOf(c, services), fitKey: fitKey(c.businessProfile, services),
    matches: services.length || p.offerings ? offerMatch({ ...filterInput(c, services), areas, segments: services.flatMap((s) => s.segments), alternatives: services.flatMap((s) => s.alternatives) }) : undefined,
    areas,
    proof: [p.compliance, p.keyFacts, p.differentiators].filter(Boolean).join("\n"),
  };
}
export function suggestionFor(k: SeoKeyword, ctx: ReturnType<typeof verdictContext>, live: LiveMap): VerdictSuggestion {
  const l = live.get(k.keyword);
  return suggestVerdict({ keyword: k.keyword, searches: k.searches, volumeKnown: k.volumeKnown, impressions: k.impressions, serpShows: (k.serpShows as SerpShows | null) ?? null, intent: k.intent as SopIntent, priority: k.priority as Priority | null, live: l?.shows && l.showsDate ? { shows: l.shows, date: day(l.showsDate) } : null, pageOne: pageOne(k, l), allowed: k.allowed, local: k.sources.includes("area"), fit: k.aiCheck?.key === ctx.fitKey ? k.aiCheck : null }, ctx);
}
export type LiveMap = Map<string, LiveEvidence>;
/** Live results the Hub already stored for this client's tracked keywords. Reads the database only: no new checks, no cost. */
export async function liveEvidence(clientId: string): Promise<LiveMap> {
  const kws = await db.select({ id: rankKeywords.id, keyword: rankKeywords.keyword }).from(rankKeywords).where(eq(rankKeywords.clientId, clientId)), out: LiveMap = new Map();
  if (!kws.length) return out;
  const ids = kws.map((k) => k.id);
  const [positions, rows] = await Promise.all([livePositions(ids),
    db.select().from(serpResults).where(and(inArray(serpResults.keywordId, ids), gte(serpResults.date, daysAgo(LIVE_RESULT_DAYS)))).orderBy(desc(serpResults.date))]);
  const latest = new Map<string, typeof rows>();
  for (const r of rows) { const l = latest.get(r.keywordId); if (!l) latest.set(r.keywordId, [r]); else if (l[0].date === r.date) l.push(r); }
  for (const k of kws) {
    const res = latest.get(k.id), pos = positions.get(k.id);
    if (res || pos) out.set(normKw(k.keyword), { shows: res ? showsFromResults(res) : null, showsDate: res?.[0].date ?? null, position: pos?.position ?? null, positionDate: pos?.date ?? null });
  }
  return out;
}
/** Does a person still have to look this keyword up on Google? */
export const googleCheckOf = (k: SeoKeyword, ctx: ReturnType<typeof verdictContext>, live: LiveMap) => googleCheck(k, k.verdict === "pending" ? suggestionFor(k, ctx, live) : null, live.get(k.keyword));

export type VerdictPatch = { verdict?: Verdict; reason?: ExcludeReason | null; priority?: Priority | null; serpShows?: SerpShows | null; /** When the results page was read; default now. */ serpSeen?: Date; intent?: SopIntent; note?: string | null };
export async function setKeywords(clientId: string, ids: string[], p: VerdictPatch) {
  if (!ids.length) return 0;
  const set: Partial<typeof seoKeywords.$inferInsert> = { updatedAt: now() };
  if (p.verdict) { set.verdict = p.verdict; if (p.verdict !== "exclude") set.excludeReason = null; if (p.verdict === "exclude") { set.pageId = null; set.role = null; set.priority = null; } }
  if (p.reason !== undefined) set.excludeReason = p.reason;
  if (p.priority !== undefined) set.priority = p.priority;
  if (p.serpShows !== undefined) { set.serpShows = p.serpShows; set.serpCheckedAt = p.serpShows ? p.serpSeen ?? now() : null; }
  if (p.intent) set.intent = p.intent;
  if (p.note !== undefined) set.note = p.note ? p.note.slice(0, 500) : null;
  // A person's verdict replaces the Hub's own exclusion, so its note goes.
  const note = p.verdict && p.note === undefined ? { note: sql<string | null>`case when ${seoKeywords.note} like ${`${AUTO}%`} then null else ${seoKeywords.note} end` } : {};
  if (p.verdict === "exclude" && !p.reason) set.excludeReason = "other";
  // Taking back the Hub's own exclusion lets the keyword through for good, or the next data pull would exclude it again.
  const allowed = !p.verdict ? {} : { allowed: p.verdict === "exclude" ? sql<boolean>`false` : sql<boolean>`${seoKeywords.allowed} or (${seoKeywords.verdict} = 'exclude' and coalesce(${seoKeywords.note}, '') like ${`${AUTO}%`})` };
  const rows = await db.update(seoKeywords).set({ ...set, ...note, ...allowed }).where(and(eq(seoKeywords.clientId, clientId), inArray(seoKeywords.id, ids))).returning({ id: seoKeywords.id });
  return rows.length;
}
/** How many keywords each profile rule keeps out right now. */
export function blockedByRule(c: Client, w: Pick<Workbook, "services" | "keywords">) {
  const block = blockOf(c, w.services), out = new Map<string, number>();
  for (const k of w.keywords) if (k.verdict === "exclude" && k.note?.startsWith(AUTO)) { const b = block(k.keyword); if (b) out.set(b.rule, (out.get(b.rule) ?? 0) + 1); }
  return out;
}
/** True when the Hub excluded it by itself, so "Allow" can take it back. */
export const autoExcluded = (k: Pick<SeoKeyword, "verdict" | "note">) => k.verdict === "exclude" && !!k.note?.startsWith(AUTO);
/** Takes back exclusions the Hub made: the given keywords, or everything one rule blocked. */
export async function allowKeywords(c: Client, o: { ids?: string[]; rule?: string }) {
  const block = blockOf(c, await listServices(c.id)), want = new Set(o.ids ?? []);
  const rows = (await db.select().from(seoKeywords).where(and(eq(seoKeywords.clientId, c.id), eq(seoKeywords.verdict, "exclude")))).filter(autoExcluded).filter((k) => (o.rule ? block(k.keyword)?.rule === o.rule : want.has(k.id)));
  let n = 0;
  for (const part of chunk(rows.map((k) => k.id), 500)) n += await setKeywords(c.id, part, { verdict: "pending", reason: null });
  return n;
}
/** Every ticked keyword with its near-duplicates (same words, verdict and page), as the sheet shows them. */
export async function withVariants(clientId: string, ids: string[]): Promise<Map<string, string[]>> {
  const rows = await db.select().from(seoKeywords).where(eq(seoKeywords.clientId, clientId)), out = new Map<string, string[]>(), want = new Set(ids);
  for (const { head, others } of groupVariants(rows)) { const all = [head.id, ...others.map((o) => o.id)]; for (const id of all) if (want.has(id)) out.set(id, all); }
  return out;
}
/** Applies the Hub's suggestion to keywords still to decide (or the ticked ones). Exclusions keep their reason. */
export async function acceptSuggestions(c: Client, ids?: string[]) {
  const [services, live] = await Promise.all([listServices(c.id), liveEvidence(c.id)]), ctx = verdictContext(c, services);
  const all = await db.select().from(seoKeywords).where(eq(seoKeywords.clientId, c.id)), want = ids?.length ? new Set(ids) : null;
  // Near-duplicates are decided once, on the most searched one.
  const groups = groupVariants(all).filter((g) => want ? [g.head, ...g.others].some((k) => want.has(k.id)) : g.head.verdict === "pending");
  let n = 0;
  for (const { head: k, others } of groups) {
    const s = suggestionFor(k, ctx, live), l = live.get(k.keyword);
    if (s.verdict === "pending") continue;
    // The stored results the suggestion used are kept as the tag, with the day they were read.
    const tag = !k.serpShows && l?.shows && l.showsDate ? { serpShows: l.shows, serpSeen: new Date(`${l.showsDate}T00:00:00Z`) } : {};
    n += await setKeywords(c.id, [k.id, ...others.map((o) => o.id)], { verdict: s.verdict, reason: s.reason, priority: s.priority, note: k.note ?? s.why, ...tag });
  }
  return n;
}
export type ClearScope = "undecided" | "excluded" | "all";
export const CLEAR_LABEL: Record<ClearScope, string> = { undecided: "undecided keywords", excluded: "excluded keywords", all: "every keyword" };
const inScope = (k: Pick<SeoKeyword, "verdict">, s: ClearScope) => s === "all" || k.verdict === (s === "excluded" ? "exclude" : "pending");
export async function clearCount(clientId: string, scope: ClearScope) {
  return (await db.select({ verdict: seoKeywords.verdict }).from(seoKeywords).where(eq(seoKeywords.clientId, clientId))).filter((k) => inScope(k, scope)).length;
}
const KEEP_CLEARS = 3;
/** Empties the sheet (or part of it) and keeps a copy, so the clear can be undone. Pages, rank tracking and the website are untouched. */
export async function clearSheet(clientId: string, scope: ClearScope, by: string) {
  return db.transaction(async (tx) => {
    const rows = (await tx.select().from(seoKeywords).where(eq(seoKeywords.clientId, clientId))).filter((k) => inScope(k, scope));
    if (!rows.length) return 0;
    await tx.insert(seoKeywordBackups).values({ clientId, clearedBy: by.slice(0, 60), rows: rows as unknown as Record<string, unknown>[], count: rows.length });
    for (const part of chunk(rows.map((r) => r.id), 500)) await tx.delete(seoKeywords).where(and(eq(seoKeywords.clientId, clientId), inArray(seoKeywords.id, part)));
    const old = await tx.select({ id: seoKeywordBackups.id }).from(seoKeywordBackups).where(eq(seoKeywordBackups.clientId, clientId)).orderBy(desc(seoKeywordBackups.createdAt)).offset(KEEP_CLEARS);
    if (old.length) await tx.delete(seoKeywordBackups).where(inArray(seoKeywordBackups.id, old.map((o) => o.id)));
    return rows.length;
  });
}
export const lastClear = async (clientId: string) => (await db.select({ id: seoKeywordBackups.id, count: seoKeywordBackups.count, by: seoKeywordBackups.clearedBy, at: seoKeywordBackups.createdAt }).from(seoKeywordBackups).where(eq(seoKeywordBackups.clientId, clientId)).orderBy(desc(seoKeywordBackups.createdAt)).limit(1))[0] ?? null;
/** Puts the last cleared keywords back. Ones added again since then keep their new row. */
export async function undoClear(clientId: string) {
  const last = await lastClear(clientId);
  if (!last) throw new Error("Nothing to put back: no keywords were cleared.");
  return db.transaction(async (tx) => {
    const [b] = await tx.select().from(seoKeywordBackups).where(eq(seoKeywordBackups.id, last.id));
    const has = async (t: typeof seoPages | typeof seoServices) => new Set((await tx.select({ id: t.id }).from(t).where(eq(t.clientId, clientId))).map((r) => r.id));
    const pages = await has(seoPages), services = await has(seoServices), date = (v: unknown) => (v ? new Date(String(v)) : null);
    const rows = b.rows.map((r) => { const k = r as unknown as SeoKeyword, onPage = k.pageId && pages.has(k.pageId); return { ...k, clientId, pageId: onPage ? k.pageId : null, role: onPage ? k.role : null, serviceId: k.serviceId && services.has(k.serviceId) ? k.serviceId : null, serpCheckedAt: date(k.serpCheckedAt), createdAt: date(k.createdAt)!, updatedAt: now() }; });
    let n = 0;
    for (const part of chunk(rows, 200)) n += (await tx.insert(seoKeywords).values(part).onConflictDoNothing().returning({ id: seoKeywords.id })).length;
    await tx.delete(seoKeywordBackups).where(eq(seoKeywordBackups.id, b.id));
    return n;
  });
}
export const deleteKeywords = (clientId: string, ids: string[]) => ids.length ? db.delete(seoKeywords).where(and(eq(seoKeywords.clientId, clientId), inArray(seoKeywords.id, ids))) : Promise.resolve();

/**
 * Step 2.5–2.6: keywords nobody searches leave the rank tracker and the map. Excluded ones need no button: tracking pauses
 * by itself and keeps their history (lib/tracked-keywords.ts).
 */
export async function untrackNoVolume(c: Client) {
  const rows = await db.select().from(seoKeywords).where(eq(seoKeywords.clientId, c.id));
  const drop = rows.filter((k) => k.verdict !== "exclude" && !k.sources.includes("area") && shouldUntrack({ verdict: k.verdict as Verdict, searches: k.searches, volumeKnown: k.volumeKnown, impressions: k.impressions })).map((k) => k.keyword);
  if (!drop.length) return 0;
  const tracked = await db.select({ id: rankKeywords.id }).from(rankKeywords).where(and(eq(rankKeywords.clientId, c.id), inArray(rankKeywords.keyword, drop)));
  await db.update(seoKeywords).set({ pageId: null, role: null }).where(and(eq(seoKeywords.clientId, c.id), inArray(seoKeywords.keyword, drop)));
  await removeKeywords(c.id, tracked.map((t) => t.id));
  return tracked.length;
}

// ─── Step 3: map ────────────────────────────────────────
/**
 * Clusters kept keywords and finds the page the site already has for each: the tracked target page, the page Google
 * shows, the service's own page, then the sitemap (address, title, H1). Only what is left is a gap, one new page per
 * group of near-identical searches. A second page for the same search is only noted: “merge” is a person's decision.
 * Pages the team already edited keep their decisions; new keywords join as supporting.
 */
export async function buildMap(c: Client) {
  const [kws, pages, services] = await Promise.all([
    db.select().from(seoKeywords).where(and(eq(seoKeywords.clientId, c.id), eq(seoKeywords.verdict, "keep"))),
    db.select().from(seoPages).where(eq(seoPages.clientId, c.id)),
    listServices(c.id),
  ]);
  const live = kws.filter((k) => k.priority !== "hold");
  if (!live.length) throw new Error("Keep some keywords first (step 2), then build the map.");
  const site = await siteIndex(c, true);
  if (c.website && !site.pages.length) throw new Error("The Hub could not read any page of this website, so it can't tell new pages from existing ones. Check the sitemap in Indexing, then try again.");
  const svcName = new Map(services.map((s) => [s.id, s.name]));
  const unmapped = live.filter((k) => !k.pageId || !pages.some((p) => p.id === k.pageId));
  const clusters = clusterKeywords(unmapped.map((k) => ({ id: k.id, keyword: k.keyword, searches: k.searches, impressions: k.impressions, intent: k.intent as SopIntent, pages: k.gscPage ? [k.gscPage] : [], cluster: k.cluster })));
  const tracked = await db.select({ keyword: rankKeywords.keyword, target: rankKeywords.targetUrl }).from(rankKeywords).where(eq(rankKeywords.clientId, c.id));
  const targetOf = new Map(tracked.filter((t) => t.target).map((t) => [t.keyword, t.target!]));
  const byId = new Map(live.map((k) => [k.id, k]));
  const pillarOf = new Map(services.filter((s) => s.pillarUrl).map((s) => [topicKey(s.name, new Set(), "transactional"), s.pillarUrl!]));
  let created = 0, joined = 0, gaps = 0;
  for (const cl of clusters) {
    const ks = cl.keywordIds.map((id) => byId.get(id)!);
    const primaryKw = ks[0];
    const learn = cl.intent === "informational";
    const target = ks.map((k) => targetOf.get(k.keyword)).find(Boolean) ?? null, ranking = cl.pages[0] ?? null;
    const found = ks.map((k) => matchExistingPage(k.keyword, cl.intent, site)), match = found.find((m) => m?.how === "match")?.url ?? null, close = found.find((m) => m?.how === "close")?.url ?? null;
    // An article that ranks for a buyer's search keeps its ranking: the page made for that search takes the keyword.
    const article = !target && !learn && ranking && isArticle(ranking) && match && !samePage(match, ranking) ? ranking : null;
    const url = target ?? (article ? match : ranking) ?? pillarOf.get(topicKey(primaryKw.keyword, new Set(), cl.intent)) ?? match;
    const topic = topicKey(primaryKw.keyword, site.common, cl.intent);
    // An existing page that already owns this URL, cluster or topic takes the keywords as supporting.
    const page = pages.find((p) => (url && samePage(p.url, url)) || (p.cluster && normKw(p.cluster) === normKw(cl.name) && p.intent === cl.intent) || (!url && topic && p.primaryKeyword && topicKey(p.primaryKeyword, site.common, p.intent) === topic));
    if (page) {
      const primary = live.find((k) => k.pageId === page.id && k.role === "primary");
      for (const k of ks) {
        const better = primary && (k.searches ?? 0) > (primary.searches ?? 0);
        await db.update(seoKeywords).set({ pageId: page.id, role: "supporting", cluster: page.cluster ?? cl.name, note: better ? `Consider as Primary (more searches than “${primary!.keyword}”)` : k.note, updatedAt: now() }).where(eq(seoKeywords.id, k.id));
        joined++;
      }
      continue;
    }
    const serviceId = ks.find((k) => k.serviceId)?.serviceId ?? null;
    const pageType: PageType = url && pathOf(url) === "/" ? "home" : pageTypeFor(cl.intent, primaryKw.keyword);
    const others = [...new Map(ks.filter((k) => k.gscPage && k.impressions >= 20 && !samePage(k.gscPage, url)).map((k) => [pathOf(k.gscPage!), k.gscPage!])).values()];
    const risks = others.length ? await redirectRisks(c.id, others) : null, mergeSafe = !!risks && others.every((u) => isArticle(u) === learn && risks.get(pageKeyOf(u))?.level === "none");
    const kind = url ? pageKind(url) : "unknown";
    const pageIntent: SopIntent | null = kind === "article" ? "informational" : kind === "commercial" ? "transactional" : null;
    // The stored position belongs to the page Google shows; a page matched by its address hasn't ranked yet and needs improving, not a new body.
    const ranks = !!url && samePage(url, ranking);
    const action: PageAction = url && !ranks ? "improve" : decideAction({ url, position: primaryKw.position, pageIntent: pageType === "home" ? null : pageIntent, clusterIntent: cl.intent, thin: false });
    const note = mergeSafe ? `${others.map(pathOf).join(", ")} also show${others.length === 1 ? "s" : ""} for these searches but ${others.length === 1 ? "has" : "have"} no clicks and no top-20 rankings: move anything useful to this page, then 301 ${others.length === 1 ? "it" : "them"} here.`
      : others.length ? `${others.map(pathOf).join(", ")} also rank${others.length === 1 ? "s" : ""} for these searches. Keep and link here; don't redirect. ${others.map((u) => risks?.get(pageKeyOf(u))).find((r) => r?.level !== "none")?.text ?? ""}`.trim()
      : url && !ranks ? `Existing page matched ${target ? "from rank tracking" : "by its address or title"}; not ranking for this search yet.`
      : !url && close ? `Check ${pathOf(close)} first: it may already cover this search.` : null;
    const volume = ks.reduce((s, k) => s + (k.searches ?? 0), 0);
    const pillar = serviceId ? svcName.get(serviceId) ?? null : pageType === "service" ? cl.name : null;
    const [row] = await db.insert(seoPages).values({
      clientId: c.id, serviceId, pillar, cluster: cl.name, url, title: url ? null : titleCase(primaryKw.keyword), pageType, intent: cl.intent,
      primaryKeyword: primaryKw.keyword, action, note: note?.slice(0, 600) ?? null,
      sort: workOrderKey({ pageType, action, volume }),
    }).returning();
    pages.push(row);
    created++;
    if (!url) gaps++;
    for (const [i, k] of ks.entries()) await db.update(seoKeywords).set({ pageId: row.id, role: i === 0 ? "primary" : "supporting", cluster: cl.name, updatedAt: now() }).where(eq(seoKeywords.id, k.id));
  }
  return { created, joined, gaps };
}
/** A “new page” row that turns out to exist: the row takes the page's address, or joins the row that already has it. */
export async function adoptExistingPage(clientId: string, id: string, url: string) {
  const page = await getPage(clientId, id), to = new URL(url).toString();
  if (page.url) throw new Error("This row already has a page.");
  const owner = (await db.select().from(seoPages).where(eq(seoPages.clientId, clientId))).find((p) => p.id !== id && samePage(p.url, to));
  if (!owner) { await updatePage(clientId, id, { url: to, action: "improve", note: null }); return "row" as const; }
  await db.update(seoKeywords).set({ pageId: owner.id, role: "supporting", updatedAt: now() }).where(and(eq(seoKeywords.clientId, clientId), eq(seoKeywords.pageId, id)));
  await db.update(seoHiddenQueries).set({ pageId: owner.id }).where(and(eq(seoHiddenQueries.clientId, clientId), eq(seoHiddenQueries.pageId, id)));
  await db.update(seoOpenFacts).set({ pageId: owner.id }).where(and(eq(seoOpenFacts.clientId, clientId), eq(seoOpenFacts.pageId, id)));
  await deletePage(clientId, id);
  return "joined" as const;
}
const titleCase = (s: string) => s.replace(/\b\p{L}/gu, (m) => m.toUpperCase());

export type PagePatch = Partial<Pick<SeoPage, "pillar" | "cluster" | "url" | "title" | "pageType" | "intent" | "primaryKeyword" | "action" | "mergeInto" | "note" | "status">>;
export async function updatePage(clientId: string, id: string, p: PagePatch, acceptRisk = false) {
  const page = await getPage(clientId, id);
  // “Merge” ends in a redirect, so it is checked before it is saved: a page that still earns searches stays and links instead.
  const into = p.mergeInto !== undefined ? p.mergeInto : page.mergeInto, from = p.url !== undefined ? p.url : page.url;
  if ((p.action ?? page.action) === "merge" && ((p.action && p.action !== page.action) || (p.mergeInto && p.mergeInto !== page.mergeInto)) && !acceptRisk) {
    if (!from || !into) throw new Error("To merge, give this page's URL and the page it merges into, so the Hub can check what the redirect would lose.");
    const risk = await riskFor(clientId, from);
    if (risk.level !== "none") throw new Error(`Not saved. ${risk.text} Keep both pages and link this one to ${pathOf(into)} instead. To merge anyway, tick “Merge even if rankings are lost”.`);
  }
  const set: Partial<typeof seoPages.$inferInsert> = { ...p, updatedAt: now() };
  if (p.url !== undefined) set.url = p.url ? new URL(p.url).toString() : null;
  if (p.action && p.action !== page.action) set.brief = { ...page.brief, manualAction: true };
  set.sort = workOrderKey({ pageType: (p.pageType ?? page.pageType) as PageType, action: (p.action ?? page.action) as PageAction, volume: 0 });
  await db.update(seoPages).set(set).where(and(eq(seoPages.id, id), eq(seoPages.clientId, clientId)));
  if (p.primaryKeyword) {
    const k = normKw(p.primaryKeyword);
    await db.update(seoKeywords).set({ role: "supporting" }).where(and(eq(seoKeywords.pageId, id), eq(seoKeywords.role, "primary")));
    await db.update(seoKeywords).set({ pageId: id, role: "primary" }).where(and(eq(seoKeywords.clientId, clientId), eq(seoKeywords.keyword, k)));
  }
}
export async function addPage(clientId: string, p: { url: string | null; title: string | null; primaryKeyword: string; pageType: PageType; intent: SopIntent; pillar: string | null }) {
  const action: PageAction = p.url ? "improve" : "new";
  const [row] = await db.insert(seoPages).values({ clientId, url: p.url ? new URL(p.url).toString() : null, title: p.title, primaryKeyword: normKw(p.primaryKeyword) || null, pageType: p.pageType, intent: p.intent, pillar: p.pillar, cluster: p.primaryKeyword || p.title, action, sort: workOrderKey({ pageType: p.pageType, action, volume: 0 }) }).returning();
  if (p.primaryKeyword) await db.update(seoKeywords).set({ pageId: row.id, role: "primary" }).where(and(eq(seoKeywords.clientId, clientId), eq(seoKeywords.keyword, normKw(p.primaryKeyword))));
  return row;
}
export const deletePage = (clientId: string, id: string) => db.delete(seoPages).where(and(eq(seoPages.id, id), eq(seoPages.clientId, clientId)));
export async function moveKeyword(clientId: string, keywordId: string, pageId: string | null, role: "primary" | "supporting" = "supporting") {
  if (pageId && role === "primary") await db.update(seoKeywords).set({ role: "supporting" }).where(and(eq(seoKeywords.pageId, pageId), eq(seoKeywords.role, "primary")));
  const [k] = await db.update(seoKeywords).set({ pageId, role: pageId ? role : null, updatedAt: now() }).where(and(eq(seoKeywords.id, keywordId), eq(seoKeywords.clientId, clientId))).returning();
  if (k && pageId && role === "primary") await db.update(seoPages).set({ primaryKeyword: k.keyword, updatedAt: now() }).where(eq(seoPages.id, pageId));
}
export async function getPage(clientId: string, id: string) {
  const p = await db.query.seoPages.findFirst({ where: and(eq(seoPages.id, id), eq(seoPages.clientId, clientId)) });
  if (!p) throw new Error("That page is no longer in the Keyword Review.");
  return p;
}

/** Step 3.5: one rank-tracking group per page named "Pillar > Cluster > Page", primary keywords as main, target URL set. */
export async function syncRankTracking(c: Client) {
  const [pages, kws] = await Promise.all([db.select().from(seoPages).where(eq(seoPages.clientId, c.id)), db.select().from(seoKeywords).where(and(eq(seoKeywords.clientId, c.id), eq(seoKeywords.verdict, "keep")))]);
  let added = 0, moved = 0;
  for (const p of pages) {
    const mine = kws.filter((k) => k.pageId === p.id);
    if (!mine.length) continue;
    const group = rankGroupName(p.pillar, p.cluster, p.title ?? (p.url ? pathOf(p.url) : p.primaryKeyword));
    const prim = mine.filter((k) => k.role === "primary"), sup = mine.filter((k) => k.role !== "primary");
    for (const [list, main] of [[prim, true], [sup, false]] as const) {
      if (!list.length) continue;
      const r = await addKeywords(c, list.map((k) => ({ keyword: k.keyword, group })), main);
      added += r.added; moved += r.moved;
    }
    if (p.url) {
      const ids = (await db.select({ id: rankKeywords.id }).from(rankKeywords).where(and(eq(rankKeywords.clientId, c.id), inArray(rankKeywords.keyword, mine.map((k) => k.keyword))))).map((r) => r.id);
      if (ids.length) await setKeywordTarget(c.id, ids, p.url);
    }
  }
  return { added, moved };
}

// ─── The whole workbook ─────────────────────────────────
export type Workbook = Awaited<ReturnType<typeof workbook>>;
export async function workbook(clientId: string) {
  const [services, keywords, pages, queries, facts, wf, tracked, aiChecks, changes, releases, live] = await Promise.all([
    listServices(clientId),
    db.select().from(seoKeywords).where(eq(seoKeywords.clientId, clientId)).orderBy(desc(seoKeywords.searches), asc(seoKeywords.keyword)),
    db.select().from(seoPages).where(eq(seoPages.clientId, clientId)).orderBy(asc(seoPages.sort), asc(seoPages.createdAt)),
    db.select().from(seoHiddenQueries).where(eq(seoHiddenQueries.clientId, clientId)).orderBy(asc(seoHiddenQueries.createdAt)),
    db.select().from(seoOpenFacts).where(eq(seoOpenFacts.clientId, clientId)).orderBy(desc(seoOpenFacts.createdAt)),
    workflowRow(clientId),
    db.select({ keyword: rankKeywords.keyword, group: rankKeywords.groupName }).from(rankKeywords).where(eq(rankKeywords.clientId, clientId)),
    db.select().from(aiVisibilityChecks).where(and(eq(aiVisibilityChecks.clientId, clientId), eq(aiVisibilityChecks.month, monthStart()))),
    db.select({ id: seoChanges.id, url: seoChanges.url, status: seoChanges.status, sourceId: seoChanges.sourceId, applied: seoChanges.applied, field: seoChanges.field, before: seoChanges.before, after: seoChanges.after }).from(seoChanges).where(and(eq(seoChanges.clientId, clientId), eq(seoChanges.source, "sop"))),
    listReleases(clientId), liveEvidence(clientId),
  ]);
  return { services, keywords, pages, queries, facts, wf, tracked, aiChecks, changes, releases, live };
}

/** What the Hub can see about each SOP step, for the checklists. */
export async function sopFacts(c: Client, w: Workbook): Promise<SopFacts> {
  const { services, keywords: ks, pages, queries, wf, tracked, aiChecks, changes } = w;
  const a = wf.audits as Record<string, Record<string, unknown> | undefined>;
  const kept = ks.filter((k) => k.verdict === "keep");
  const ctx = verdictContext(c, services), google = groupVariants(ks).map((g) => googleCheckOf(g.head, ctx, w.live));
  const trackedSet = new Set(tracked.map((t) => t.keyword));
  const mappedUrls = pages.filter((p) => p.url).map((p) => p.url!);
  const idx = mappedUrls.length ? await db.select().from(indexStatus).where(and(eq(indexStatus.clientId, c.id), inArray(indexStatus.url, mappedUrls))) : [];
  const audits = pages.map((p) => p.audit as PageAudit).filter((x) => x?.readAt);
  const perPage = pages.map((p) => queries.filter((q) => q.pageId === p.id));
  return {
    services: services.length, servicesWithSegments: services.filter((s) => s.segments.length > 0).length,
    seedGroupsPerService: services.map((s) => new Set(seedKeywords(s).map((x) => x.group)).size), plannerKeywords: ks.filter((k) => k.sources.includes("research")).length,
    keywords: ks.length, sources: new Set(ks.flatMap((k) => k.sources).filter((s) => s !== "seed" && s !== "area")).size, withData: ks.filter((k) => k.volumeKnown || k.impressions > 0).length,
    googleDue: google.filter((g) => g === "due").length, googleDone: google.filter((g) => g === "done").length,
    pending: ks.filter((k) => k.verdict === "pending").length, excludedNoReason: ks.filter((k) => k.verdict === "exclude" && !k.excludeReason).length,
    keptNoPriority: kept.filter((k) => !k.priority).length,
    highKeywords: kept.filter((k) => k.priority === "high").length, highMapped: kept.filter((k) => k.priority === "high" && k.pageId).length,
    duplicatePrimaries: cannibalisation(pages.map((p) => ({ id: p.id, url: p.url, primary: p.primaryKeyword, intent: p.intent as SopIntent, cluster: p.cluster }))).length,
    gaps: pages.filter((p) => !p.url).length, pages: pages.length,
    pagesTracked: pages.filter((p) => ks.some((k) => k.pageId === p.id && trackedSet.has(k.keyword))).length,
    spamPages: typeof a.health?.spam === "number" ? a.health.spam as number : null, hiddenLinks: typeof a.health?.hiddenLinks === "number" ? a.health.hiddenLinks as number : null,
    briefs: pages.filter((p) => (p.brief as { writtenAt?: string }).writtenAt).length, pagesRead: audits.length,
    proposed: changes.length,
    querySourcesPerPage: perPage.map((qs) => new Set(qs.map((q) => q.source)).size).filter((_, i) => pages[i].status !== "todo" || perPage[i].length),
    typesCoveredPerPage: perPage.filter((qs) => qs.length).map((qs) => typeCoverage(qs.map(asHidden)).filter((t) => t.status === "covered" || t.status === "not_relevant").length),
    unansweredQueries: queries.filter((q) => q.placement !== "not_relevant" && q.placement !== "open_fact" && !q.answered).length,
    richOk: audits.filter((x) => x.rich && x.rich.every((r) => r.ok || r.level === "should")).length,
    wordingHits: audits.reduce((s, x) => s + (x.wording?.length ?? 0), 0),
    factsBlockOk: audits.filter((x) => x.rich?.find((r) => r.key === "key_facts")?.ok).length,
    aiBlocked: a.ai ? (a.ai.robots as { allowed: boolean }[] | undefined)?.filter((r) => !r.allowed).length ?? null : null,
    serverHtmlOk: a.ai ? Boolean((a.ai.serverText as { ok?: boolean } | undefined)?.ok) : null,
    llmsHandWritten: a.ai ? Boolean((a.ai.llms as { handWritten?: boolean } | undefined)?.handWritten) : null,
    orgCount: a.ai && typeof a.ai.orgCount === "number" ? a.ai.orgCount as number : null,
    aiChecksThisMonth: aiChecks.length,
    duplicateMeta: audits.length ? audits.filter((x) => x.onpage?.find((o) => o.key === "meta_one")?.ok === false).length : null,
    duplicateH1: audits.length ? audits.filter((x) => x.onpage?.find((o) => o.key === "h1_one")?.ok === false).length : null,
    broken: audits.length ? audits.filter((x) => x.http !== 200).length : null,
    httpsOk: audits.length ? audits.every((x) => (x.finalUrl ?? "").startsWith("https://")) : null,
    schemaErrors: audits.length ? audits.reduce((s, x) => s + (x.schema?.findings.filter((f) => f.severity === "high").length ?? 0), 0) : null,
    schemaPagesChecked: audits.filter((x) => x.schema).length,
    faqMismatch: audits.length ? audits.filter((x) => x.schema?.findings.some((f) => /FAQPage/.test(f.text) && f.severity !== "low")).length : null,
    submitted: pages.filter((p) => p.url && ((p.indexing as IndexingState).indexnowAt || (p.indexing as IndexingState).inspectedAt)).length,
    mappedLive: pages.filter((p) => p.url && (p.audit as PageAudit).http === 200).length,
    mappedIndexed: pages.filter((p) => p.url && idx.some((i) => samePage(i.url, p.url) && i.state === "indexed")).length,
    mapped404: pages.filter((p) => p.url && ((p.audit as PageAudit).http === 404 || (p.audit as PageAudit).http === 410)).length,
  };
}
export async function sopStates(c: Client, w?: Workbook) {
  const wb = w ?? await workbook(c.id);
  return stepStates(await sopFacts(c, wb), wb.wf.ticks as Ticks);
}

// ─── Step 4–9: read a page and check it ─────────────────
export type PageAudit = {
  readAt?: string; http?: number; finalUrl?: string; error?: string;
  snapshot?: { title: string; meta: string; h1: string; firstLine: string; words: number; headings: string[] };
  onpage?: Check[]; rich?: Check[]; quality?: Check[]; wording?: { word: string; kind: string; excerpt: string }[];
  schema?: { types: string[]; findings: SchemaFinding[] }; faq?: { q: string; a: string }[]; hiddenLinks?: number;
};
export type IndexingState = { indexnowAt?: string; indexnow?: string; inspectedAt?: string; publishedAt?: string };
export const asHidden = (q: SeoHiddenQuery) => ({ question: q.question, type: q.type as ReturnType<typeof queryType>, source: q.source as QuerySource, placement: q.placement as Placement, answered: q.answered });

async function fetchHtml(url: string) {
  const res = await safeFetch(url, { headers: UA, signal: AbortSignal.timeout(20000) });
  return { status: res.status, finalUrl: res.url || url, html: res.status < 400 ? (await res.text()).slice(0, 3_000_000) : "" };
}
/** Hidden or off-screen links in the content (hacked-site check). */
function hiddenLinks(html: string) {
  return [...html.matchAll(/<(div|span|p)\b[^>]*style\s*=\s*["'][^"']*(display\s*:\s*none|visibility\s*:\s*hidden|left\s*:\s*-\d{3,}px|font-size\s*:\s*0)[^"']*["'][^>]*>([\s\S]{0,3000}?)<\/\1>/gi)].filter((m) => /<a\b[^>]*href\s*=\s*["']https?:/i.test(m[3])).length;
}

/** Reads the live page (a read-only backup of what is there now) and runs the on-page, content, schema and quality checks. */
/** `keep`: when the page can't be read, leave the last good result in place. */
export async function readPage(c: Client, pageId: string, o: { keep?: boolean } = {}) {
  const p = await getPage(c.id, pageId);
  if (!p.url) throw new Error("This page doesn't exist yet: write it from the brief, then add its URL.");
  const [services, queries, changes] = await Promise.all([
    listServices(c.id), db.select().from(seoHiddenQueries).where(eq(seoHiddenQueries.pageId, p.id)),
    db.select().from(seoChanges).where(and(eq(seoChanges.clientId, c.id), eq(seoChanges.sourceId, p.id))),
  ]);
  let audit: PageAudit = { readAt: now().toISOString() };
  try {
    const r = await fetchHtml(p.url);
    audit = { ...audit, http: r.status, finalUrl: r.finalUrl };
    if (r.html) {
      const f = pageFacts(r.html, p.url), primary = p.primaryKeyword ?? "";
      const pillarUrl = services.find((s) => s.id === p.serviceId)?.pillarUrl ?? null;
      const contactUrl = f.links.find((l) => /contact/i.test(l)) ?? `${originOf(c) ?? ""}/contact/`;
      const prof = c.businessProfile ?? {};
      const wording = wordingHits(f.text, { offOffer: profileWords(prof.antiOffer), banned: profileWords(prof.avoid), proof: [prof.compliance, prof.keyFacts, prof.differentiators].join(" ") });
      const schema = schemaAudit(r.html, { url: p.url, pageType: p.pageType, visibleFaq: f.faq });
      // Mark the questions the live page already answers.
      for (const q of queries) { const ans = answeredOnPage(q.question, f); if (ans !== q.answered) await db.update(seoHiddenQueries).set({ answered: ans }).where(eq(seoHiddenQueries.id, q.id)); q.answered = ans; }
      const approved = changes.some((x) => ["approved", "live", "verified", "queued"].includes(x.status));
      audit = {
        ...audit,
        snapshot: { title: f.title, meta: f.description, h1: f.h1[0] ?? "", firstLine: f.first100.split(/(?<=[.!?])\s/)[0]?.slice(0, 300) ?? "", words: f.words, headings: f.headings.map((h) => `${"#".repeat(h.level)} ${h.text}`).slice(0, 40) },
        onpage: onPageChecks(f, primary), rich: richContentChecks(f, { primary, pageType: p.pageType, pillarUrl, contactUrl }),
        wording, schema, faq: f.faq.slice(0, 20), hiddenLinks: hiddenLinks(r.html),
        quality: qualityChecklist({ facts: f, primary, pageType: p.pageType, hiddenQueries: queries.map(asHidden), wording, schemaOk: !schema.findings.some((x) => x.severity === "high"), changesApproved: approved, backupTaken: approved, live: { http200: r.status === 200, indexingSubmitted: Boolean((p.indexing as IndexingState).indexnowAt || (p.indexing as IndexingState).inspectedAt) }, pillarUrl, contactUrl }),
      };
    }
  } catch (e) { audit = { ...audit, error: errText(e) }; }
  if (o.keep && !audit.snapshot) return p.audit as PageAudit;
  await db.update(seoPages).set({ audit, updatedAt: now() }).where(eq(seoPages.id, p.id));
  return audit;
}

// ─── Step 4: the brief ──────────────────────────────────
export type Brief = {
  writtenAt?: string; manualAction?: boolean;
  competitors?: { url: string; title: string; headings: string[]; error?: string }[];
  coverage?: string; gaps?: string[];
  factsAvailable?: string[]; factsMissing?: string[];
  linksTo?: string[]; linksFrom?: string[]; cta?: string; outline?: string[]; notes?: string;
  /** The version of the client profile it was written from. */
  profileKey?: string;
};
/** Whether a person has checked the current client profile, so briefs can be written from it. */
export const profileState = (c: Client, wf: Pick<Workbook["wf"], "audits">) => reviewState(wf.audits.profileReview as ProfileReview | undefined, c.businessProfile);
/** A person confirms the profile is right; keywords still to decide are then checked against it. */
export async function confirmProfile(c: Client, by: string, key: string) {
  if (key !== profileKey(c.businessProfile)) throw new Error("The profile changed while this page was open. Read it again, then confirm.");
  await saveAudit(c.id, "profileReview", { at: now().toISOString(), by: by.slice(0, 60), key } satisfies ProfileReview);
  return applyProfile(c);
}
/** The page brief: what the top pages cover and miss, hidden queries, facts available/missing, links and CTA. */
export async function writeBrief(c: Client, pageId: string, competitorUrls: string[]) {
  const p = await getPage(c.id, pageId);
  const checked = profileState(c, await workflowRow(c.id));
  if (!checked.ok) throw new Error(`${checked.why} Check it in SEO → Pages → Page briefs first: briefs are written from it.`);
  const [kws, pages, queries, facts, services] = await Promise.all([
    db.select().from(seoKeywords).where(eq(seoKeywords.pageId, p.id)),
    db.select().from(seoPages).where(eq(seoPages.clientId, c.id)),
    db.select().from(seoHiddenQueries).where(eq(seoHiddenQueries.pageId, p.id)),
    db.select().from(seoOpenFacts).where(eq(seoOpenFacts.clientId, c.id)),
    listServices(c.id),
  ]);
  const competitors: NonNullable<Brief["competitors"]> = [];
  for (const u of competitorUrls.slice(0, 3)) {
    try { const r = await fetchHtml(u); const f = pageFacts(r.html, u); competitors.push({ url: u, title: f.title, headings: f.headings.filter((h) => h.level <= 3).map((h) => h.text).slice(0, 25) }); }
    catch (e) { competitors.push({ url: u, title: "", headings: [], error: errText(e) }); }
  }
  const prof = c.businessProfile ?? {};
  const factsAvailable = [...factLines(prof.keyFacts, 12), ...facts.filter((f) => f.status === "answered" && f.answer).map((f) => `${f.question} ${f.answer}`)].slice(0, 20);
  const factsMissing = facts.filter((f) => f.status === "open" || f.status === "asked").filter((f) => !f.pageId || f.pageId === p.id).map((f) => f.question).slice(0, 20);
  const pillarUrl = services.find((s) => s.id === p.serviceId)?.pillarUrl ?? pages.find((x) => x.pageType === "service" && x.pillar === p.pillar && x.id !== p.id)?.url ?? null;
  const related = pages.filter((x) => x.id !== p.id && x.url && x.pillar && x.pillar === p.pillar).map((x) => x.url!).slice(0, 6);
  const origin = originOf(c) ?? "";
  const linksTo = [...new Set([pillarUrl, ...related, `${origin}/contact/`].filter((x): x is string => !!x))];
  const linksFrom = pages.filter((x) => x.id !== p.id && x.url && (x.pillar === p.pillar || x.pageType === "home" || (p.pageType === "service" && x.pageType === "blog" && x.serviceId === p.serviceId))).map((x) => x.url!).slice(0, 8);
  const brief: Brief = { ...(p.brief as Brief), writtenAt: now().toISOString(), competitors, factsAvailable, factsMissing, linksTo, linksFrom, cta: prof.conversion ?? "Request a quote", profileKey: profileKey(prof) };
  const problems = services.find((s) => s.id === p.serviceId)?.problems ?? [];
  if (await aiReady()) {
    try {
      const sys = "You plan one web page for an SEO agency's client. Follow the agency SOP: offer first; never invent facts, numbers, prices, reviews or certifications; use only the facts given. Plain English, short.";
      const user = `${brandContext(c)}\nPage: ${p.url ?? "(new page)"} · type ${p.pageType} · intent ${p.intent}\nPrimary keyword: ${p.primaryKeyword}\nSupporting: ${kws.filter((k) => k.role !== "primary").map((k) => k.keyword).slice(0, 20).join(", ")}\nHidden queries: ${queries.map((q) => q.question).slice(0, 25).join(" | ")}\nTop pages and their headings:\n${competitors.map((x) => `- ${x.url}: ${x.headings.slice(0, 15).join(" · ")}`).join("\n") || "(none given)"}${problems.length ? `\nBuyer problems this page should answer: ${problems.slice(0, 10).join(" | ")}` : ""}\nClient facts: ${factsAvailable.join(" | ") || "(none)"}\n\nReturn {"coverage": "one or two sentences on what the top pages cover", "gaps": ["what they miss that this page should answer", ...max 6], "outline": ["H2 headings in order, question or clear statement form, following the service-page structure", ...max 12], "notes": "anything to watch, e.g. claims that need a client fact"}`;
      const r = await aiJson<{ coverage?: string; gaps?: string[]; outline?: string[]; notes?: string }>(sys, user, 1500);
      brief.coverage = String(r.coverage ?? "").slice(0, 600); brief.gaps = (r.gaps ?? []).map(String).slice(0, 8); brief.outline = (r.outline ?? []).map(String).slice(0, 14); brief.notes = String(r.notes ?? "").slice(0, 600);
    } catch (e) { brief.notes = `AI summary not available: ${errText(e)}`; }
  }
  await db.update(seoPages).set({ brief, status: p.status === "todo" ? "brief" : p.status, updatedAt: now() }).where(eq(seoPages.id, p.id));
  return brief;
}

// ─── Step 5: hidden queries and open facts ──────────────
/** Builds the question list from free sources: the SOP checklist, Google autocomplete, Search Console and competitor headings (and AI when set up). */
export async function collectQueries(c: Client, pageId: string) {
  const p = await getPage(c.id, pageId);
  const kw = p.primaryKeyword ?? p.cluster ?? p.title ?? "";
  if (!kw) throw new Error("Set the page's primary keyword first.");
  const services = await listServices(c.id);
  const alt = services.find((s) => s.id === p.serviceId)?.alternatives[0] ?? null;
  const add: { question: string; source: QuerySource }[] = sopQuestions(kw, alt).map((q) => ({ question: q.question, source: "sop" }));
  for (const pr of [kw, `how ${kw}`, `what ${kw}`, `${kw} price`, `is ${kw}`]) { for (const s of (await suggest(pr)).filter(isQuestionText)) add.push({ question: asQuestion(s), source: "autocomplete" }); }
  if (p.url) {
    const rows = await db.select({ q: gscFacts.query, imp: sql<number>`sum(${gscFacts.impressions})::int` }).from(gscFacts).where(and(eq(gscFacts.clientId, c.id), eq(gscFacts.page, p.url), gte(gscFacts.date, daysAgo(90)))).groupBy(gscFacts.query).orderBy(desc(sql`sum(${gscFacts.impressions})`)).limit(200);
    for (const r of rows.filter((r) => isQuestionText(r.q)).slice(0, 20)) add.push({ question: asQuestion(r.q), source: "gsc" });
  }
  for (const comp of (p.brief as Brief).competitors ?? []) for (const h of comp.headings.filter((h) => h.trim().endsWith("?")).slice(0, 10)) add.push({ question: h.trim(), source: "competitor" });
  if (await aiReady()) {
    try {
      const r = await aiJson<{ questions?: string[] }>("You list the follow-up questions a buyer asks an AI assistant before buying. Questions only, no answers. Stay within what the business sells.", `${brandContext(c)}\nKeyword: ${kw}\nReturn {"questions": [up to 10 short questions]}`, 800);
      for (const q of (r.questions ?? []).map(String).filter((q) => q.length > 8).slice(0, 10)) add.push({ question: asQuestion(q), source: "ai" });
    } catch { /* AI is optional */ }
  }
  return addQueries(c, p.id, add);
}
/** Adds questions and checks the live page for them straight away, so ones it already answers are not listed as open. */
export async function addQueries(c: Client, pageId: string, qs: { question: string; source: QuerySource }[]) {
  const seen = new Set<string>(), rows = qs.map((q) => ({ ...q, question: q.question.replace(/\s+/g, " ").trim().slice(0, 300) })).filter((q) => q.question.length > 5 && !seen.has(q.question.toLowerCase()) && seen.add(q.question.toLowerCase()));
  if (!rows.length) return 0;
  const out = await db.insert(seoHiddenQueries).values(rows.map((q) => ({ clientId: c.id, pageId, question: q.question, source: q.source, type: queryType(q.question) }))).onConflictDoNothing().returning({ id: seoHiddenQueries.id });
  if (out.length && (await getPage(c.id, pageId)).url) await readPage(c, pageId, { keep: true });
  return out.length;
}
export async function setQuery(clientId: string, id: string, p: { placement?: Placement; type?: string; answered?: boolean }) {
  const [q] = await db.update(seoHiddenQueries).set(p).where(and(eq(seoHiddenQueries.id, id), eq(seoHiddenQueries.clientId, clientId))).returning();
  if (q && p.placement === "open_fact") {
    const exists = await db.query.seoOpenFacts.findFirst({ where: and(eq(seoOpenFacts.clientId, clientId), eq(seoOpenFacts.question, q.question)) });
    if (!exists) await db.insert(seoOpenFacts).values({ clientId, pageId: q.pageId, question: q.question });
  }
  return q;
}
export const deleteQuery = (clientId: string, id: string) => db.delete(seoHiddenQueries).where(and(eq(seoHiddenQueries.id, id), eq(seoHiddenQueries.clientId, clientId)));

export async function addFact(clientId: string, question: string, pageId: string | null) {
  const q = question.replace(/\s+/g, " ").trim().slice(0, 300);
  if (q.length < 5) throw new Error("Write the fact you need from the client as a question.");
  await db.insert(seoOpenFacts).values({ clientId, question: q, pageId });
}
export async function setFact(clientId: string, id: string, p: { status?: string; answer?: string | null; sourceUrl?: string | null }) {
  const set: Partial<typeof seoOpenFacts.$inferInsert> = {};
  if (p.answer !== undefined) { set.answer = p.answer?.slice(0, 1000) || null; if (p.answer) { set.status = "answered"; set.answeredAt = now(); } }
  if (p.sourceUrl !== undefined) set.sourceUrl = p.sourceUrl;
  if (p.status) { set.status = p.status; if (p.status === "asked") set.askedAt = now(); }
  await db.update(seoOpenFacts).set(set).where(and(eq(seoOpenFacts.id, id), eq(seoOpenFacts.clientId, clientId)));
}
/** One message asking the client every open fact at once (SOP: ask once in bulk; never fill them in yourself). */
export function factsRequest(c: Pick<Client, "name" | "contactName">, open: { question: string }[]) {
  return [`Hi ${c.contactName || c.name} team,`, "", "To finish the website pages we are working on, we need a few facts from you. We only publish what you confirm, so please answer what you can:", "", ...open.map((f, i) => `${i + 1}. ${f.question}`), "", "If something should not be published (for example prices), just say so.", "", "Thank you!"].join("\n");
}

// ─── Proposals (Current → Proposed), all drafts for approval ────
/** Title, meta and H1 aimed at the mapped keyword, written from the live page (never from memory). */
export async function proposeOnPage(c: Client, pageId: string) {
  const p = await getPage(c.id, pageId);
  if (!p.url) throw new Error("A new page has no live title yet. Create it first, then add its URL.");
  const wait = await freezeReason(c.id, p.url, "title", "set");
  if (wait) throw new Error(wait);
  const audit = (p.audit as PageAudit).snapshot ? p.audit as PageAudit : await readPage(c, pageId);
  if (!audit.snapshot) throw new Error(audit.error ?? "The page could not be read.");
  if (!(await aiReady())) throw new Error("Set up AI in Settings → Connections to draft titles, or write them in Titles & descriptions.");
  const s = audit.snapshot, prof = c.businessProfile ?? {};
  const sys = "You rewrite a page's SEO title, meta description and H1 for an SEO agency. Rules: title 50–60 characters, primary keyword first, benefit or brand after a pipe; meta 140–160 characters = answer + offer + audience + reason to click; H1 contains the primary keyword. Offer first. Never invent facts, numbers, prices, reviews or certifications. Use only the client facts given. Never use words the client never sells.";
  const user = `${brandContext(c)}${await learnedContext(c.id, "website_copy")}\nNever sell / never say: ${[prof.antiOffer, prof.avoid].filter(Boolean).join("; ") || "(none)"}\nPage: ${p.url}\nPrimary keyword: ${p.primaryKeyword}\nIntent: ${p.intent}\nCurrent title: ${s.title}\nCurrent meta: ${s.meta}\nCurrent H1: ${s.h1}\nFirst line: ${s.firstLine}\nReturn {"title": "...", "meta": "...", "h1": "...", "why": "one line"}`;
  const r = await aiJson<{ title?: string; meta?: string; h1?: string; why?: string }>(sys, user, 700);
  const made: string[] = [];
  for (const [field, before, after] of [["title", s.title, r.title], ["meta", s.meta, r.meta], ["h1", s.h1, r.h1]] as const) {
    const v = String(after ?? "").trim();
    if (!v || v === before) continue;
    try { await proposeChange({ clientId: c.id, url: p.url, field, after: v, before, reason: `SEO SOP · ${p.primaryKeyword}: ${String(r.why ?? "aimed at the mapped keyword").slice(0, 300)}`, source: "sop", sourceId: p.id }); made.push(field); } catch { /* same as live */ }
  }
  if (made.length) await db.update(seoPages).set({ status: "review", updatedAt: now() }).where(eq(seoPages.id, p.id));
  return made;
}

/** Schema for the page built from its visible FAQ and the profile (no ratings, prices or awards), as a draft. */
export async function proposeSchema(c: Client, pageId: string) {
  const p = await getPage(c.id, pageId);
  if (!p.url) throw new Error("Create the page first.");
  const origin = originOf(c);
  if (!origin) throw new Error("Set the client's website first.");
  const audit = (p.audit as PageAudit).readAt ? p.audit as PageAudit : await readPage(c, pageId);
  const services = await listServices(c.id);
  const svc = services.find((s) => s.id === p.serviceId);
  const crumbs = [{ name: "Home", url: `${origin}/` }, ...(svc?.pillarUrl && !samePage(svc.pillarUrl, p.url) ? [{ name: svc.name, url: svc.pillarUrl }] : []), ...(p.pageType === "home" ? [] : [{ name: audit.snapshot?.h1 || p.title || p.primaryKeyword || "Page", url: p.url }])];
  const schema = buildSchema({ pageType: p.pageType, url: p.url, name: audit.snapshot?.h1 || p.title || p.primaryKeyword || c.name, description: audit.snapshot?.meta || "", siteUrl: origin, orgName: c.name, areaServed: svc?.areas.length ? svc.areas : splitList(c.businessProfile?.markets, 6), serviceType: svc?.name, faq: audit.faq?.filter((f) => f.a).slice(0, 12), breadcrumbs: crumbs.length > 1 ? crumbs : undefined });
  if (!(schema["@graph"] as unknown[]).length) throw new Error("Nothing to add for this page type.");
  return proposeChange({ clientId: c.id, url: p.url, field: "schema", after: JSON.stringify(schema), reason: `Schema: ${p.pageType} schema matching the visible page${audit.faq?.length ? ` (FAQ ${audit.faq.length} questions, word for word)` : ""}.`, source: "sop", sourceId: p.id });
}

// ─── Step 7: AI search ──────────────────────────────────
/** robots.txt, the home page (server HTML, Organization nodes) and /llms.txt. */
export async function auditAiAccess(c: Client) {
  const origin = originOf(c);
  if (!origin) throw new Error("Set the client's website first.");
  const get = async (u: string) => { try { const r = await safeFetch(u, { headers: UA, signal: AbortSignal.timeout(15000) }); return { status: r.status, type: r.headers.get("content-type") ?? "", body: (await r.text()).slice(0, 2_000_000) }; } catch (e) { return { status: 0, type: "", body: "", error: errText(e) }; } };
  const [robots, home, llms] = await Promise.all([get(`${origin}/robots.txt`), get(`${origin}/`), get(`${origin}/llms.txt`)]);
  const nodes = extractJsonLd(home.body).nodes;
  const orgCount = new Set(nodes.filter((n) => (Array.isArray(n["@type"]) ? n["@type"] : [n["@type"]]).some((t) => ["Organization", "LocalBusiness", "Corporation", "ProfessionalService", "OnlineStore", "Store"].includes(String(t)))).map((n) => String(n["@id"] ?? n.name ?? ""))).size;
  const sameAs = nodes.flatMap((n) => (Array.isArray(n.sameAs) ? n.sameAs : n.sameAs ? [n.sameAs] : []).map(String));
  const result = { at: now().toISOString(), robots: robotsAccess(robots.status === 200 ? robots.body : null), robotsStatus: robots.status, serverText: serverText(home.body), homeStatus: home.status, llms: llmsAudit(llms.status, llms.body, llms.type), llmsBody: llms.status === 200 ? llms.body.slice(0, 20000) : "", orgCount, sameAs };
  await saveAudit(c.id, "ai", result);
  return result;
}
/** A hand-written-style /llms.txt from the Keyword Review, as a draft (the old file is the "before", kept for undo). */
export async function proposeLlms(c: Client, body?: string) {
  const origin = originOf(c);
  if (!origin) throw new Error("Set the client's website first.");
  const pages = (await db.select().from(seoPages).where(eq(seoPages.clientId, c.id)).orderBy(asc(seoPages.sort))).filter((p) => p.url && ["home", "service", "location", "product", "category", "comparison", "about"].includes(p.pageType));
  const text = body?.trim() || draftLlmsTxt({
    name: c.name, summary: c.businessProfile?.offerings?.split("\n")[0] ?? c.industry ?? c.name, facts: factLines(c.businessProfile?.keyFacts, 6),
    pages: pages.map((p) => ({ url: p.url!, title: p.title ?? titleCase(p.primaryKeyword ?? pathOf(p.url!)), line: (p.audit as PageAudit).snapshot?.meta || `${titleCase(p.primaryKeyword ?? "")}${p.pillar ? ` · ${p.pillar}` : ""}`, group: p.pageType === "product" || p.pageType === "category" ? "Products" : p.pageType === "home" || p.pageType === "about" ? "About" : "Services" })),
    contactUrl: `${origin}/contact/`,
  });
  const w = await workflowRow(c.id);
  const before = String((w.audits as { ai?: { llmsBody?: string } }).ai?.llmsBody ?? "");
  return proposeChange({ clientId: c.id, url: `${origin}/llms.txt`, field: "site_file", target: { path: "/llms.txt" }, after: text, before, reason: "AI search: hand-written /llms.txt listing the buyer pages with one line each. The old file stays as the undo.", source: "sop" });
}
/** The one site-wide Organization node, as a draft schema change on the home page. */
export async function proposeOrganization(c: Client, sameAs: string[]) {
  const origin = originOf(c);
  if (!origin) throw new Error("Set the client's website first.");
  const schema = organizationSchema({ siteUrl: origin, name: c.name, sameAs: sameAs.filter((u) => /^https?:\/\//.test(u)).slice(0, 12), local: c.businessType === "local_service" });
  return proposeChange({ clientId: c.id, url: `${origin}/`, field: "schema", after: JSON.stringify(schema), reason: "AI search: one Organization node with a single #organization @id and sameAs links to every profile. Remove other Organization snippets (theme, header/footer) after a backup.", source: "sop" });
}
export async function logAiCheck(clientId: string, userId: string | null, p: { prompt: string; assistant: string; present: boolean; said: string; sources: string }) {
  const prompt = p.prompt.trim().slice(0, 300);
  if (!prompt) throw new Error("Write the question you asked.");
  await db.insert(aiVisibilityChecks).values({ clientId, month: monthStart(), prompt, assistant: p.assistant, present: p.present, said: p.said.trim().slice(0, 1000) || null, sources: splitList(p.sources, 15).map((s) => s.slice(0, 300)), createdBy: userId });
}
export async function aiHistory(clientId: string) {
  const rows = await db.select().from(aiVisibilityChecks).where(eq(aiVisibilityChecks.clientId, clientId)).orderBy(desc(aiVisibilityChecks.createdAt)).limit(300);
  const months = [...new Set(rows.map((r) => r.month))];
  return { rows, months: months.map((m) => ({ month: m, ...aiVisibility(rows.filter((r) => r.month === m)) })) };
}

// ─── Site health (before step 4) ────────────────────────
const SPAM = /\b(casino|slot|slots|betting|bet365|poker|viagra|cialis|pharma|porn|xxx|escort|loan app|replica|crypto bonus|togel|judi)\b|[\u3040-\u30ff\u4e00-\u9fff]/i;
/** Spam in Search Console and the sitemap (hack leftovers), plus hidden links found on mapped pages. */
export async function healthCheck(c: Client) {
  const [q, urls, pages] = await Promise.all([
    db.select({ query: gscFacts.query, page: gscFacts.page }).from(gscFacts).where(and(eq(gscFacts.clientId, c.id), gte(gscFacts.date, daysAgo(90)))).limit(50000),
    db.select({ url: indexStatus.url }).from(indexStatus).where(eq(indexStatus.clientId, c.id)),
    db.select().from(seoPages).where(eq(seoPages.clientId, c.id)),
  ]);
  const spamUrls = [...new Set([...q.filter((r) => SPAM.test(r.query) || SPAM.test(decodeURIComponent(r.page))).map((r) => r.page), ...urls.filter((u) => SPAM.test(decodeURIComponent(u.url))).map((u) => u.url)].filter(Boolean))].slice(0, 100);
  const spamQueries = [...new Set(q.filter((r) => SPAM.test(r.query)).map((r) => r.query))].slice(0, 30);
  const hidden = pages.filter((p) => ((p.audit as PageAudit).hiddenLinks ?? 0) > 0).map((p) => p.url!);
  const result = { at: now().toISOString(), spam: spamUrls.length, spamUrls, spamQueries, hiddenLinks: hidden.length, hiddenPages: hidden, pagesRead: pages.filter((p) => (p.audit as PageAudit).readAt).length };
  await saveAudit(c.id, "health", result);
  return result;
}

// ─── Step 10: IndexNow ──────────────────────────────────
/** Makes the client's IndexNow key and drafts its key file for approval (the file must be live before submitting). */
export async function setupIndexNow(c: Client) {
  const origin = originOf(c);
  if (!origin) throw new Error("Set the client's website first.");
  const w = await workflowRow(c.id);
  const key = w.indexnowKey && isIndexNowKey(w.indexnowKey) ? w.indexnowKey : randomBytes(16).toString("hex");
  if (key !== w.indexnowKey) await db.update(seoWorkflow).set({ indexnowKey: key, updatedAt: now() }).where(eq(seoWorkflow.clientId, c.id));
  await proposeChange({ clientId: c.id, url: `${origin}/${key}.txt`, field: "site_file", target: { path: `/${key}.txt` }, after: key, before: "", reason: "Indexing: IndexNow key file. Once it is live, changed pages are submitted to Bing, Yandex and others for free.", source: "sop" }).catch((e) => { if (!/already shows/.test(errText(e))) throw e; });
  return key;
}
/** Submits URLs through IndexNow (free). Needs the key file live on the site. */
export async function submitIndexNow(c: Pick<Client, "id" | "website" | "gscSiteUrl">, urls: string[]) {
  const origin = originOf(c);
  const w = await workflowRow(c.id);
  if (!origin || !w.indexnowKey) return { ok: false, text: "IndexNow is not set up for this client." };
  const body = indexNowBody(origin, w.indexnowKey, urls);
  if (!body.urlList.length) return { ok: false, text: "No URLs on the client's site to submit." };
  let status = 0;
  try { status = (await fetch("https://api.indexnow.org/indexnow", { method: "POST", headers: { "content-type": "application/json; charset=utf-8", ...UA }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) })).status; } catch (e) { return { ok: false, text: `IndexNow could not be reached: ${errText(e)}` }; }
  const r = indexNowResult(status);
  if (r.ok) {
    const pages = await db.select().from(seoPages).where(eq(seoPages.clientId, c.id));
    for (const p of pages.filter((p) => body.urlList.some((u) => samePage(u, p.url)))) await db.update(seoPages).set({ indexing: { ...(p.indexing as IndexingState), indexnowAt: now().toISOString(), indexnow: r.text } }).where(eq(seoPages.id, p.id));
  }
  return r;
}
export async function markInspected(clientId: string, pageId: string, on: boolean) {
  const p = await getPage(clientId, pageId);
  const ix = { ...(p.indexing as IndexingState) };
  if (on) ix.inspectedAt = now().toISOString(); else delete ix.inspectedAt;
  await db.update(seoPages).set({ indexing: ix }).where(eq(seoPages.id, p.id));
}
export const inspectUrl = (c: Pick<Client, "gscSiteUrl">, url: string) => c.gscSiteUrl ? `https://search.google.com/search-console/inspect?${new URLSearchParams({ resource_id: c.gscSiteUrl, id: url })}` : null;
export async function indexRows(clientId: string, urls: string[]) {
  return urls.length ? db.select().from(indexStatus).where(and(eq(indexStatus.clientId, clientId), inArray(indexStatus.url, urls))) : [];
}

// ─── Exports (one SEO sheet per client) ─────────────────
export type SheetTab = "review" | "map" | "seed" | "buyer" | "excluded" | "facts" | "changes";
export const SHEET_TABS: Record<SheetTab, string> = { review: "Keyword Review", map: "Keyword Map", seed: "Seed Research", buyer: "Buyer Keywords", excluded: "Excluded Keywords", facts: "Open facts", changes: "Change log" };
export async function sheetRows(clientId: string, tab: SheetTab): Promise<{ head: string[]; rows: (string | number | null)[][] }> {
  const w = await workbook(clientId);
  const pageOf = new Map(w.pages.map((p) => [p.id, p]));
  const svc = new Map(w.services.map((s) => [s.id, s.name]));
  if (tab === "review") return { head: ["Pillar", "URL", "Primary keyword", "Volume", "Intent", "Supporting keywords", "Total volume", "Action", "Note", "Status"], rows: w.pages.map((p) => { const ks = w.keywords.filter((k) => k.pageId === p.id); const prim = ks.find((k) => k.role === "primary"); return [p.pillar, p.url ?? `(new) ${p.title ?? ""}`, p.primaryKeyword, prim?.searches ?? null, p.intent, ks.filter((k) => k.role !== "primary").map((k) => k.keyword).join(", "), ks.reduce((s, k) => s + (k.searches ?? 0), 0), p.action, p.note, p.status]; }) };
  if (tab === "map") return { head: ["Pillar", "Cluster", "Page", "Keyword", "Role", "Volume", "Intent", "Priority"], rows: w.keywords.filter((k) => k.pageId).map((k) => { const p = pageOf.get(k.pageId!); return [p?.pillar ?? "", p?.cluster ?? "", p?.url ?? p?.title ?? "", k.keyword, k.role, k.searches, k.intent, k.priority]; }) };
  if (tab === "excluded") return { head: ["Keyword", "Volume", "Reason", "Note"], rows: w.keywords.filter((k) => k.verdict === "exclude").map((k) => [k.keyword, k.searches, k.excludeReason, k.note]) };
  if (tab === "buyer") return { head: ["Page", "URL", "Keyword", "Role", "Intent", "Priority"], rows: w.keywords.filter((k) => k.verdict === "keep").map((k) => { const p = k.pageId ? pageOf.get(k.pageId) : null; return [p?.title ?? p?.primaryKeyword ?? "", p?.url ?? "", k.keyword, k.role ?? "", k.intent, k.priority ?? "Hold"]; }) };
  if (tab === "facts") return { head: ["Question", "Status", "Answer", "Source page"], rows: w.facts.map((f) => [f.question, f.status, f.answer, f.sourceUrl]) };
  if (tab === "changes") {
    const rows = await db.select().from(seoChanges).where(and(eq(seoChanges.clientId, clientId), inArray(seoChanges.status, ["live", "verified", "rolled_back", "approved", "queued"]))).orderBy(desc(seoChanges.createdAt)).limit(500);
    return { head: ["Date", "URL", "Change", "Approved by", "Backup", "Verified live", "Indexing submitted"], rows: rows.map((r) => [(r.appliedAt ?? r.approvedAt ?? r.createdAt).toISOString().slice(0, 10), r.url, `${r.field}: ${r.after.slice(0, 120)}`, r.approvedBy, r.before || r.applied.before ? "Yes (previous value kept)" : "", r.verifiedAt ? r.verifiedAt.toISOString().slice(0, 10) : "", (r.applied as { indexing?: { at?: string } }).indexing?.at?.slice(0, 10) ?? ""]) };
  }
  return { head: ["Keyword", "Seed group", "Service", "Sources", "Volume", "Impressions", "Position", "Difficulty", "CPC", "Intent", "What Google shows", "Verdict", "Priority", "Page", "In Keyword Map"], rows: w.keywords.map((k) => [k.keyword, k.seedGroup, k.serviceId ? svc.get(k.serviceId) ?? "" : "", k.sources.join(" "), k.searches, k.impressions, k.position, k.difficulty, k.cpc, k.intent, k.serpShows, k.verdict, k.priority, k.pageId ? pageOf.get(k.pageId)?.url ?? pageOf.get(k.pageId)?.title ?? "" : "", k.pageId ? "yes" : "no"]) };
}

/** Pages the monthly report lists: done this month (before → after) and next month's pages. */
export async function reportWork(clientId: string, since: Date) {
  const [pages, changes, ai] = await Promise.all([
    db.select().from(seoPages).where(eq(seoPages.clientId, clientId)).orderBy(asc(seoPages.sort)),
    db.select().from(seoChanges).where(and(eq(seoChanges.clientId, clientId), eq(seoChanges.source, "sop"), gte(seoChanges.createdAt, since))),
    aiHistory(clientId),
  ]);
  const done = pages.filter((p) => changes.some((ch) => ch.sourceId === p.id && ["live", "verified"].includes(ch.status)));
  const next = pages.filter((p) => !["live", "indexed"].includes(p.status) && !done.includes(p)).slice(0, 8);
  return { done: done.map((p) => ({ url: p.url, keyword: p.primaryKeyword, action: p.action, changes: changes.filter((ch) => ch.sourceId === p.id).map((ch) => ({ field: ch.field, before: ch.before, after: ch.after, status: ch.status })) })), next: next.map((p) => ({ url: p.url, title: p.title, keyword: p.primaryKeyword, action: p.action })), ai: ai.months[0] ?? null };
}

export { suggestVerdict };
