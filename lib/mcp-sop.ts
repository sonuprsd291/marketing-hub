import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db, clients, seoKeywords, type Client } from "./db";
import { ToolError, resolveClient } from "./mcp-tools";
import { allowChange, type Who } from "./mcp-write";
import { workbook, sopFacts, setKeywords, addQueries, logAiCheck, verdictContext, suggestionFor, googleCheckOf, listServices, saveService, saveOwnSeeds, ownSeedsOf, workflowRow, withVariants, clearSheet, clearCount, undoClear, CLEAR_LABEL, applyProfile, profileTerms, type ClearScope, findPlannerKeywords, importKeywords, expandAutocomplete, refreshKeywordData, buildMap, readPage, writeBrief, collectQueries, healthCheck, auditAiAccess, profileState, type PageAudit, type Brief, type RunReport, listRuns, skippedKeywords, autoExcluded } from "./seo-sop";
import { SKIP_LABEL, type SkipReason } from "./seo-rank-rules";
import { stepStates, currentStep, type Ticks } from "./seo-sop-steps";
import { seedBatches } from "./seo-seed-rules";
import { checkKeywordFit } from "./seo-keyword-ai";
import { aiReady } from "./keyword-research";
import { PROFILE_FIELDS, type ProfileKey } from "./business-profile";
import { groupVariants, kindOf, SERVICE_KIND_LABEL, notSeedable, normKw, googleSearchUrl, VERDICT_LABEL, SERP_SHOWS_LABEL, EXCLUDE_REASON_LABEL, PRIORITY_LABEL, SOURCE_LABEL, type KeywordSource, type Verdict, type SerpShows, type ExcludeReason, type Priority } from "./seo-sop-keywords";
import { typeCoverage, passed } from "./seo-sop-content";
import { ASSISTANT_LABEL } from "./seo-sop-site";
import { asHidden } from "./seo-sop";
import { frozenPages, logOutsideChange } from "./seo-safe";
import { pageKeyOf } from "./seo-safe-rules";

/*
 * The SEO steps (agency SOP) through the Claude connector. Read tools show the workbook; write tools only record
 * the team's research (what Google shows, questions buyers ask, AI answers) and run the Hub's own steps (services,
 * keywords from free sources, the Keyword Review, page briefs, site checks). Nothing here changes a website.
 */

const pageLabel = (p: { url: string | null; primaryKeyword: string | null }) => p.url ?? `(new page) ${p.primaryKeyword ?? ""}`;

/** Where the client is in the 12 steps, and the Keyword Review (one row per page). */
export async function keywordReview(c: Client, a: { pending?: boolean; limit?: number; offset?: number }) {
  const w = await workbook(c.id);
  const states = stepStates(await sopFacts(c, w), w.wf.ticks as Ticks), cur = currentStep(states);
  const ctx = verdictContext(c, w.services), groups = groupVariants(w.keywords), heads = groups.map((g) => g.head), others = new Map(groups.map((g) => [g.head.id, g.others.map((o) => o.keyword)]));
  const same = (k: { id: string }) => (others.get(k.id)?.length ? { sameSearch: others.get(k.id) } : {});
  const bySize = (x: { searches: number | null; impressions: number }, y: typeof x) => (y.searches ?? 0) + y.impressions - ((x.searches ?? 0) + x.impressions);
  const limit = Math.min(a.limit ?? 100, 500), offset = a.offset ?? 0, cut = <T,>(xs: T[]) => xs.slice(offset, offset + limit);
  const due = heads.filter((k) => googleCheckOf(k, ctx, w.live) === "due").sort(bySize), ready = heads.filter((k) => k.verdict === "pending" && googleCheckOf(k, ctx, w.live) !== "due").sort(bySize), most = Math.max(w.pages.length, a.pending ? due.length : 0, a.pending ? ready.length : 0);
  const frozen = await frozenPages(c.id);
  return {
    client: c.name,
    steps: states.map((s) => ({ step: s.step.n, title: s.step.title, done: `${s.done}/${s.total}`, open: s.items.filter((i) => !i.done).map((i) => i.label) })),
    now: cur ? `Step ${cur.step.n}: ${cur.step.title}` : "All steps done",
    services: w.services.map((s) => ({ name: s.name, type: SERVICE_KIND_LABEL[kindOf(s)], segments: s.segments, areas: s.areas })),
    keywords: { total: w.keywords.length, kept: w.keywords.filter((k) => k.verdict === "keep").length, excluded: w.keywords.filter((k) => k.verdict === "exclude").length, undecided: w.keywords.filter((k) => k.verdict === "pending").length, toCheckOnGoogle: due.length, readyToDecide: ready.length },
    paging: { offset, limit, nextOffset: offset + limit < most ? offset + limit : null, pages: w.pages.length, everyKeyword: "seo_keywords" },
    ...(a.pending ? {
      checkOnGoogle: cut(due)
        .map((k) => ({ keyword: k.keyword, searches: k.volumeKnown ? k.searches : null, impressions: k.impressions, intent: k.intent, verdict: VERDICT_LABEL[k.verdict as Verdict], ...same(k), googleUrl: googleSearchUrl(k.keyword) })),
      readyToDecide: cut(ready)
        .map((k) => { const s = suggestionFor(k, ctx, w.live); return { keyword: k.keyword, searches: k.volumeKnown ? k.searches : null, impressions: k.impressions, intent: k.intent, googleShows: k.serpShows ?? w.live.get(k.keyword)?.shows ?? null, suggestion: `${VERDICT_LABEL[s.verdict]}: ${s.why}`, ...same(k) }; }),
      note: "checkOnGoogle: only High and Medium keywords the Hub has no results for. Open googleUrl, look at the top 10, then call set_keyword_verdict with what Google shows (and a verdict when sure). readyToDecide needs no Google check: a person accepts the suggestions in the sheet, or set a verdict here.",
    } : {}),
    review: cut(w.pages).map((p) => {
      const ks = w.keywords.filter((k) => k.pageId === p.id);
      return { id: p.id, pillar: p.pillar, page: pageLabel(p), primary: p.primaryKeyword, intent: p.intent, supporting: ks.filter((k) => k.keyword !== p.primaryKeyword).map((k) => k.keyword), volume: ks.reduce((s, k) => s + (k.searches ?? 0), 0), action: p.action, note: p.note, status: p.status, ...(p.url && frozen.has(pageKeyOf(p.url)) ? { frozenUntil: frozen.get(pageKeyOf(p.url))!.freezeUntil } : {}) };
    }),
    rules: ["Leave pages with frozenUntil alone until that date: they changed recently and their result can't be read yet.", "Never redirect a page that has clicks or a top-20 ranking: keep it and link it to the main page."],
  };
}

/** One page of the Keyword Review: brief, hidden queries with coverage, checks and open facts. */
export async function pageBrief(c: Client, a: { page: string }) {
  const w = await workbook(c.id);
  const ref = a.page.trim();
  const p = w.pages.find((x) => x.id === ref) ?? w.pages.find((x) => x.url === ref) ?? w.pages.find((x) => x.primaryKeyword === normKw(ref)) ?? w.pages.find((x) => (x.url ?? "").includes(ref));
  if (!p) throw new ToolError(`No page “${ref}” in ${c.name}'s Keyword Review. Use seo_keyword_review for ids.`);
  const au = p.audit as PageAudit, b = p.brief as Brief, qs = w.queries.filter((q) => q.pageId === p.id);
  const sum = (x?: { ok: boolean; label: string; level: string }[]) => x ? { ...passed(x as never), failing: x.filter((i) => !i.ok).map((i) => i.label) } : null;
  return {
    client: c.name, id: p.id, page: pageLabel(p), type: p.pageType, intent: p.intent, action: p.action, status: p.status,
    keywords: w.keywords.filter((k) => k.pageId === p.id).map((k) => ({ keyword: k.keyword, role: k.role, searches: k.searches })),
    current: au.snapshot ?? null, readAt: au.readAt ?? null,
    clientProfile: profileState(c, w.wf).ok ? "checked" : `${profileState(c, w.wf).why} A person must confirm it in the Hub (SEO → Pages → Page briefs) before a brief can be written.`,
    brief: b.writtenAt ? { coverage: b.coverage, gaps: b.gaps, outline: b.outline, factsAvailable: b.factsAvailable, factsMissing: b.factsMissing, linksTo: b.linksTo, linksFrom: b.linksFrom, cta: b.cta } : null,
    hiddenQueries: qs.map((q) => ({ question: q.question, type: q.type, source: q.source, placement: q.placement, answeredOnPage: q.answered })),
    queryTypes: typeCoverage(qs.map(asHidden)).map((t) => ({ type: t.label, status: t.status })),
    checks: { onPage: sum(au.onpage), richContent: sum(au.rich), quality: sum(au.quality), schema: au.schema ?? null, wording: au.wording ?? [] },
    rule: "Never invent facts, prices, numbers or certifications. Missing facts go to the client as open facts.",
  };
}

export async function openFacts(c: Client) {
  const w = await workbook(c.id);
  const page = new Map(w.pages.map((p) => [p.id, pageLabel(p)]));
  return { client: c.name, facts: w.facts.map((f) => ({ question: f.question, status: f.status, answer: f.answer, page: f.pageId ? page.get(f.pageId) : "all pages", publishedAt: f.sourceUrl })) };
}

// ─── Write: research only (no website changes) ──────────
export async function setKeywordVerdict(w: Who, a: { client: string; items: { keyword: string; google_shows?: string; verdict?: string; reason?: string; priority?: string; note?: string }[] }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  const rows = await db.select().from(seoKeywords).where(and(eq(seoKeywords.clientId, c.id), inArray(seoKeywords.keyword, a.items.map((i) => normKw(i.keyword)))));
  const byKw = new Map(rows.map((r) => [r.keyword, r]));
  const done: string[] = [], missing: string[] = [], same = await withVariants(c.id, rows.map((r) => r.id));
  for (const i of a.items) {
    const k = byKw.get(normKw(i.keyword));
    if (!k) { missing.push(i.keyword); continue; }
    const verdict = i.verdict && i.verdict in VERDICT_LABEL ? i.verdict as Verdict : undefined;
    const reason = i.reason && i.reason in EXCLUDE_REASON_LABEL ? i.reason as ExcludeReason : null;
    if (verdict === "exclude" && !reason) throw new ToolError(`“${i.keyword}”: an excluded keyword needs a reason (${Object.keys(EXCLUDE_REASON_LABEL).join(", ")}).`);
    await setKeywords(c.id, same.get(k.id) ?? [k.id], {
      serpShows: i.google_shows && i.google_shows in SERP_SHOWS_LABEL ? i.google_shows as SerpShows : undefined, verdict, reason: verdict ? reason : undefined,
      priority: i.priority && i.priority in PRIORITY_LABEL ? i.priority as Priority : undefined, note: i.note?.slice(0, 300),
    });
    done.push(k.keyword);
  }
  return { client: c.name, saved: done.length, notInSheet: missing, note: missing.length ? "Keywords not in the sheet are skipped; add them in SEO → Keyword research." : undefined };
}

export async function addHiddenQueries(w: Who, a: { client: string; page: string; questions: string[]; source?: string }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  const brief = await pageBrief(c, { page: a.page });
  const src = ["paa", "autocomplete", "ai", "competitor", "sales", "forum", "manual"].includes(a.source ?? "") ? a.source! : "manual";
  const n = await addQueries(c, brief.id, a.questions.map((q) => ({ question: q, source: src as "manual" })));
  return { client: c.name, page: brief.page, added: n, note: "Place each question (H2, FAQ, open fact or not relevant) in SEO → Pages → Briefs." };
}

export async function logAiCheckTool(w: Who, a: { client: string; prompt: string; assistant: string; mentioned: boolean; said?: string; sources?: string[] }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  if (!(a.assistant in ASSISTANT_LABEL)) throw new ToolError(`Assistant must be one of ${Object.keys(ASSISTANT_LABEL).join(", ")}.`);
  await logAiCheck(c.id, w.userId, { prompt: a.prompt, assistant: a.assistant, present: a.mentioned, said: a.said ?? "", sources: (a.sources ?? []).join("\n") });
  return { client: c.name, logged: true };
}

// ─── Write: run the steps (fills the Hub's SEO workbook; nothing changes on the website) ──
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);
type ServiceIn = { type?: string; name: string; segments?: string[]; problems?: string[]; alternatives?: string[]; areas?: string[]; pillar_url?: string };
/** Step 1: services (added, or updated by name) and their seed keywords. */
export async function saveServicesTool(w: Who, a: { client: string; services: ServiceIn[] }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  const have = new Map((await listServices(c.id)).map((s) => [normKw(s.name), s.id]));
  let added = 0, updated = 0;
  for (const s of a.services) {
    const id = have.get(normKw(s.name)) ?? null;
    try {
      await saveService(c.id, { kind: s.type, name: s.name, segments: s.segments?.join("\n"), problems: s.problems?.join("\n"), alternatives: s.alternatives?.join("\n"), areas: s.areas?.join("\n"), pillarUrl: s.pillar_url }, id);
    } catch (e) { throw new ToolError(`“${s.name}”: ${msg(e)}`); }
    if (id) updated++; else added++;
  }
  const services = await listServices(c.id), noSeeds = services.flatMap(notSeedable);
  const touched = new Set(a.services.map((s) => normKw(s.name)));
  return { client: c.name, added, updated, services: services.filter((s) => touched.has(normKw(s.name))).map((s) => ({ name: s.name, type: SERVICE_KIND_LABEL[kindOf(s)], segments: s.segments, problems: s.problems, alternatives: s.alternatives, areas: s.areas, pillarUrl: s.pillarUrl })), servicesNote: "Fields you didn't send kept their old value.", seeds: seedBatches(services, []).batches.map((b) => ({ service: b.label, seeds: b.seeds })), seedsNote: "Seeds are only sent to Google Keyword Planner. They are not added to the sheet.", ...(noSeeds.length ? { noSeedsFor: noSeeds, noSeedsWhy: "Lists or long sentences can't become searches. Give one short name per entry." } : {}), next: "Call seo_pull_keywords: it asks Keyword Planner about these seeds, then adds the other free sources." };
}

/** Keyword Planner first: Google suggestions then expand the most searched keywords it found. */
const SOURCES = ["planner", "gsc", "autocomplete", "profile", "rank"] as const;
type PullSource = (typeof SOURCES)[number] | "research" | "area";
/** One source's run in words. */
const runOut = (r: RunReport) => ({ found: r.found, added: r.added, alreadyInSheet: r.already, skipped: Object.values(r.reasons).reduce((n, x) => n + x, 0), ...(r.excluded ? { addedButExcludedByProfile: r.excluded } : {}), skippedWhy: Object.fromEntries(Object.entries(r.reasons).map(([k, n]) => [SKIP_LABEL[k as SkipReason], n])), ...(r.note ? { note: r.note } : {}) });
/** Step 1: keywords from the free sources, then volume and Search Console data for every keyword. */
export async function pullKeywordsTool(w: Who, a: { client: string; sources?: PullSource[]; seeds?: string[]; keywords?: string[] }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  const sources: Record<string, ReturnType<typeof runOut> | string> = {}, seedsNotUsed: string[] = [];
  let excluded = 0;
  if (a.seeds?.length) seedsNotUsed.push(...(await saveOwnSeeds(c.id, [...ownSeedsOf(await workflowRow(c.id)), ...a.seeds].join("\n"))).skipped);
  let planner: { seeds: number; noAnswer?: string[]; servicesLeftOut?: string[] } | null = null;
  const take = (r: RunReport) => { excluded += r.excluded; return runOut(r); };
  const chosen: readonly PullSource[] = a.sources?.length ? a.sources : SOURCES;
  for (const src of [...chosen].sort((x, y) => Number(y === "planner") - Number(x === "planner"))) {
    if (src === "planner") {
      try { const r = await findPlannerKeywords(c, w.userId); sources.planner = take(r); if (r.areas) sources.area = take(r.areas); planner = { seeds: r.seeds, ...(r.failed.length ? { noAnswer: r.failed } : {}), ...(r.left.length ? { servicesLeftOut: r.left } : {}) }; } catch (e) { sources.planner = `skipped: ${msg(e)}`; }
      continue;
    }
    if (src === "area" && sources.area) continue;
    try { sources[src] = take(src === "autocomplete" ? await expandAutocomplete(c) : await importKeywords(c, src)); } catch (e) { sources[src] = `skipped: ${msg(e)}`; }
  }
  if (a.keywords?.length) sources.typed = take(await importKeywords(c, "manual", a.keywords.join("\n")));
  const data = await refreshKeywordData(c);
  const wb = await workbook(c.id);
  return { client: c.name, sources, ...(planner ? { keywordPlanner: planner } : {}), keywords: wb.keywords.length, withVolume: wb.keywords.filter((k) => k.volumeKnown).length, aiCheck: (await aiReady()) ? "Call seo_ai_check: the AI reads undecided keywords against the client profile." : "AI is not set up in the Hub.", dataNote: data.note, excludedByProfile: excluded + data.excluded, emptySeedsDropped: data.dropped, ...(seedsNotUsed.length ? { seedsNotUsed: seedsNotUsed.slice(0, 20), seedsNotUsedWhy: "One short search per entry, up to the seed limit." } : {}), next: "seo_keywords lists the whole sheet, and with list: skipped the keywords left out and why. Then check each keyword on Google and call set_keyword_verdict (seo_keyword_review with pending: true lists them)." };
}

/** The whole keyword sheet, or the skipped keywords, page by page. */
export async function keywordList(c: Client, a: { list?: "sheet" | "skipped"; verdict?: Verdict; source?: string; service?: string; contains?: string; limit?: number; offset?: number }) {
  const limit = Math.min(a.limit ?? 200, 500), offset = a.offset ?? 0, services = await listServices(c.id), nameOf = new Map(services.map((s) => [s.id, s.name])), text = normKw(a.contains ?? "");
  const svc = a.service ? services.find((s) => normKw(s.name) === normKw(a.service!)) : null;
  if (a.service && !svc) throw new ToolError(`No service “${a.service}”. ${c.name} has: ${services.map((s) => s.name).join(", ") || "none"}.`);
  const page = <T,>(rows: T[], out: (r: T) => unknown) => ({ client: c.name, total: rows.length, offset, returned: Math.max(0, Math.min(limit, rows.length - offset)), nextOffset: offset + limit < rows.length ? offset + limit : null, keywords: rows.slice(offset, offset + limit).map(out) });
  const source = a.source === "planner" ? "research" : a.source === "typed" ? "manual" : a.source;
  if (a.list === "skipped") {
    const rows = (await skippedKeywords(c.id, { source })).filter((k) => (!text || k.keyword.includes(text)) && (!svc || k.serviceId === svc.id));
    return { ...page(rows, (k) => ({ keyword: k.keyword, searches: k.source === "gsc" ? null : k.searches, ...(k.source === "gsc" ? { impressions: k.searches } : {}), service: k.serviceId ? nameOf.get(k.serviceId) ?? null : null, foundIn: SOURCE_LABEL[k.source], skippedBecause: k.why ?? SKIP_LABEL[k.reason] })), lastRuns: (await listRuns(c.id)).map((r) => ({ source: SOURCE_LABEL[r.source as KeywordSource] ?? r.source, at: r.at, ...runOut(r) })), note: "From each source's last run. A person can add them in SEO → Keyword research → Skipped keywords." };
  }
  const rows = (await db.select().from(seoKeywords).where(eq(seoKeywords.clientId, c.id)).orderBy(sql`${seoKeywords.searches} desc nulls last`, asc(seoKeywords.keyword)))
    .filter((k) => (!a.verdict || k.verdict === a.verdict) && (!source || k.sources.includes(source)) && (!svc || k.serviceId === svc.id) && (!text || k.keyword.includes(text)));
  return page(rows, (k) => ({ keyword: k.keyword, searches: k.searches ?? (k.volumeKnown || k.sources.includes("area") ? "No search data" : null), impressions: k.impressions, position: k.position, service: k.serviceId ? nameOf.get(k.serviceId) ?? null : null, foundIn: k.sources.map((s) => SOURCE_LABEL[s as KeywordSource] ?? s), intent: k.intent, verdict: VERDICT_LABEL[k.verdict as Verdict], ...(k.excludeReason ? { reason: EXCLUDE_REASON_LABEL[k.excludeReason as ExcludeReason] } : {}), priority: k.priority, ...(k.note ? { note: k.note } : {}), ...(autoExcluded(k) ? { undo: "set_keyword_verdict with verdict: pending" } : {}), onPage: Boolean(k.pageId) }));
}

/** Step 2: the AI reads keywords against the client profile. Suggestions only. */
export async function aiCheckTool(w: Who, a: { client: string }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  try { const r = await checkKeywordFit(c, { max: 240 }); return { client: c.name, checked: r.checked, dontFit: r.misfits, left: r.left, ...(r.error ? { someFailed: r.error } : {}), note: `Suggestions only: no verdict changed. ${r.left ? "Call again for the rest. " : ""}See readyToDecide in seo_keyword_review (pending: true).` }; } catch (e) { throw new ToolError(msg(e)); }
}

/** Clears keywords from the sheet. The first call only counts; the last clear can be undone. */
export async function clearKeywordsTool(w: Who, a: { client: string; what: ClearScope | "undo"; confirm?: boolean }) {
  await allowChange(w, "drafts", "delete_content");
  const c = await resolveClient(a.client);
  if (a.what === "undo") { try { return { client: c.name, putBack: await undoClear(c.id) }; } catch (e) { throw new ToolError(msg(e)); } }
  const n = await clearCount(c.id, a.what);
  if (!a.confirm) return { client: c.name, wouldClear: n, what: CLEAR_LABEL[a.what], note: "Nothing cleared yet. Tell the user the client and the number, and call again with confirm: true only after they agree." };
  return { client: c.name, cleared: await clearSheet(c.id, a.what, w.name), note: "Only the keyword sheet changed: pages, rank tracking and the website are untouched. To put them back call this with what: undo." };
}

/** Changes named fields of the client profile; the rest stay as they are. */
export async function updateProfileTool(w: Who, a: { client: string; fields: Partial<Record<ProfileKey, string>> }) {
  await allowChange(w, "drafts", "manage_clients");
  const c = await resolveClient(a.client), before: Record<string, string> = {}, set: Record<string, string> = {}, drop: string[] = [];
  for (const [k, raw] of Object.entries(a.fields) as [ProfileKey, string | undefined][]) {
    if (raw === undefined || !PROFILE_FIELDS.some((f) => f.key === k)) continue;
    const v = raw.replace(/\r\n/g, "\n").trim(), old = c.businessProfile?.[k] ?? "";
    if (v === old) continue;
    before[k] = old;
    if (v) set[k] = v; else drop.push(k);
  }
  if (!Object.keys(before).length) return { client: c.name, changed: [], note: "The profile already says this." };
  // Merged in the database, so a field saved in the Hub at the same moment isn't lost.
  const [row] = await db.update(clients).set({ businessProfile: sql`(coalesce(${clients.businessProfile}, '{}'::jsonb) || ${JSON.stringify(set)}::jsonb) - ${sql`array[${sql.join(drop.map((d) => sql`${d}`), sql`, `)}]::text[]`}`, updatedAt: new Date() }).where(eq(clients.id, c.id)).returning();
  const r = await applyProfile(row);
  return { client: c.name, changed: Object.keys(before), before, now: Object.fromEntries(Object.keys(before).map((k) => [k, row.businessProfile?.[k as ProfileKey] ?? ""])), keywordsExcluded: r.excluded, exclusionsLifted: r.lifted,
    neverSellReadAs: profileTerms(row, await listServices(c.id)).active.map((t) => t.term), note: "Keep “before” to put the old text back. A person must confirm the profile in SEO → Pages → Page briefs before new briefs are written. Run seo_ai_check to check keywords against the new profile." };
}

/** Step 3: groups kept keywords into pages (one primary keyword per page). */
export async function buildReviewTool(w: Who, a: { client: string }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  let r: { created: number; joined: number; gaps: number };
  try { r = await buildMap(c); } catch (e) { throw new ToolError(msg(e)); }
  return { client: c.name, existingPagesMatched: r.created - r.gaps, newPagesSuggested: r.gaps, keywordsJoinedToPages: r.joined, review: (await keywordReview(c, { limit: 50 })).review };
}

/** Page changes made outside the Hub: numbers from before saved, pages frozen for four weeks, then compared. */
export async function logChangeTool(w: Who, a: { client: string; pages: string[]; date: string; reason: string }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  let r: Awaited<ReturnType<typeof logOutsideChange>>;
  try { r = await logOutsideChange(c, { urls: a.pages, changedOn: a.date, reason: a.reason, by: w.name }); } catch (e) { throw new ToolError(msg(e)); }
  return { client: c.name, logged: r.logged.map((x) => ({ page: x.url, changedOn: x.changedOn, frozenUntil: x.freezeUntil, baselineSaved: Boolean(x.baseline) })), alreadyOnRecord: r.already };
}

/** Steps 4–5 for one page: read the live page, write the brief, collect the buyer questions. */
export async function preparePageTool(w: Who, a: { client: string; page: string; competitor_urls?: string[] }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  const { id, page } = await pageBrief(c, { page: a.page });
  const done: Record<string, string> = {};
  if (!page.startsWith("(new page)")) { const au = await readPage(c, id); done.read = au.error ? `failed: ${au.error}` : `HTTP ${au.http}`; } else done.read = "new page: nothing to read yet";
  try { await writeBrief(c, id, (a.competitor_urls ?? []).slice(0, 3)); done.brief = "written"; } catch (e) { done.brief = `failed: ${msg(e)}`; }
  try { done.questions = `${await collectQueries(c, id)} added`; } catch (e) { done.questions = `failed: ${msg(e)}`; }
  return { ...(await pageBrief(c, { page: id })), done };
}

/** Site setup: spam and hidden links (before pages are edited) and AI access (robots.txt, server HTML, /llms.txt, Organization). */
export async function siteCheckTool(w: Who, a: { client: string }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  const health = await healthCheck(c);
  let ai: Awaited<ReturnType<typeof auditAiAccess>> | { error: string };
  try { ai = await auditAiAccess(c); } catch (e) { ai = { error: msg(e) }; }
  return {
    client: c.name,
    health: { spamUrls: health.spamUrls.slice(0, 20), spamQueries: health.spamQueries.slice(0, 10), hiddenLinkPages: health.hiddenPages, pagesRead: health.pagesRead },
    ai: "error" in ai ? ai : { robots: ai.robots, serverText: ai.serverText, llms: ai.llms, homeStatus: ai.homeStatus },
    manual: ["Admin users and plugins (no unknown admins, no nulled plugins)", "Uploads, mu-plugins and themes over FTP for planted PHP"],
  };
}
