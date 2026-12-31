import "server-only";
/** Keyword research on one screen (steps 1–2): reads the list, saves every edit at once, and keeps a history that can be undone. */
import { and, asc, desc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { db, clients, seoKeywords, seoMaps, seoPages, seoResearch, seoResearchSteps, seoServices, seoWorkflow, type Client, type SeoKeyword } from "./db";
import { aiReady } from "./keyword-research";
import { applyProfile, autoExcluded, lastClear, liveEvidence, listRuns, listServices, ownSeedsOf, workflowRow, refreshKeywordData } from "./seo-sop";
import { day, pageOne } from "./seo-google-check-rules";
import { sampleSeeds, seedBatches } from "./seo-seed-rules";
import { makeSorter, sortKeywords, vocabularyOf, isLeft, summarise, type Env, type Facts, type Kw, type Lock, type State } from "./seo-research-rules";
import { applyEdit, diffStates, playPatch, type Edit, type Patch } from "./seo-research-edit";
import type { ExcludeReason, Priority, SerpShows, SopIntent, Verdict } from "./seo-sop-keywords";
import { pageName } from "./seo-map-edit";
import { liveTitles } from "./seo-safe";
import { pageKeyOf } from "./seo-safe-rules";
import type { AiRun, AiTest } from "./seo-research-ai";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Row = SeoKeyword;
const STEPS = 400;

/** A keyword as people edit it. What the Hub excluded by itself is still undecided: only a person's verdict counts. */
const toKw = (r: Row): Kw => {
  // Decided before edits were marked: still a person's decision, so it is locked like one.
  const auto = autoExcluded(r), decided = !auto && r.verdict !== "pending", locks = r.locked as Lock[];
  return { k: r.keyword, v: auto ? "pending" : r.verdict as Verdict, r: auto ? null : r.excludeReason as ExcludeReason | null, p: r.priority as Priority | null, i: r.intent as SopIntent, s: r.serviceId, a: r.area, g: r.groupKey, x: r.serpShows as SerpShows | null, l: decided && !locks.includes("verdict") ? [...locks, "verdict"] : locks, by: r.editedBy, at: r.editedAt ? new Date(r.editedAt).toISOString() : null, ok: r.allowed, pg: r.pageId, ro: r.role };
};
const factsOf = (r: Row, live: Awaited<ReturnType<typeof liveEvidence>>): Facts => { const l = live.get(r.keyword); return { n: r.volumeKnown ? r.searches ?? 0 : r.searches, vk: r.volumeKey, known: r.volumeKnown, im: r.impressions, pos: r.position, src: r.sources, ai: r.aiCheck, live: l?.shows && l.showsDate ? { shows: l.shows, date: day(l.showsDate) } : null, one: pageOne(r, l) }; };

async function read(tx: Tx | typeof db, id: string) {
  const [c] = await tx.select().from(clients).where(eq(clients.id, id));
  if (!c) throw new Error("Client not found.");
  const services = await tx.select().from(seoServices).where(eq(seoServices.clientId, id)).orderBy(asc(seoServices.sort), asc(seoServices.createdAt)), rows = await tx.select().from(seoKeywords).where(eq(seoKeywords.clientId, id)), [res] = await tx.select().from(seoResearch).where(eq(seoResearch.clientId, id)), [map] = await tx.select({ s: seoMaps.synonyms }).from(seoMaps).where(eq(seoMaps.clientId, id)), [wf] = await tx.select({ audits: seoWorkflow.audits }).from(seoWorkflow).where(eq(seoWorkflow.clientId, id));
  const removed = (res?.removed ?? {}) as unknown as Record<string, Row>;
  const state: State = { kws: Object.fromEntries(rows.map((r) => [r.id, toKw(r)])), groups: res?.groups ?? {}, removed: Object.fromEntries(Object.entries(removed).map(([k, r]) => [k, toKw(r)])), rules: c.keywordRules, profile: c.businessProfile ?? {},
    services: Object.fromEntries(services.map((s) => [s.id, { name: s.name, kind: s.kind, segments: s.segments, problems: s.problems, alternatives: s.alternatives, areas: s.areas, pillarUrl: s.pillarUrl, sort: s.sort }])) };
  return { c, rows, removed, res, state, synonyms: map?.s.sets ?? [], seeds: wf ? ownSeedsOf(wf) : [] };
}
function envFor(d: Awaited<ReturnType<typeof read>>, live: Awaited<ReturnType<typeof liveEvidence>>): Env {
  let host = ""; try { host = new URL(d.c.website ?? "").hostname.replace(/^www\./, "").split(".")[0]; } catch {}
  return { name: d.c.name, website: d.c.website, brand: [d.c.name, host, ...(d.c.brandSearch?.terms ?? [])].filter(Boolean), synonyms: d.synonyms, seeds: d.seeds, facts: Object.fromEntries([...d.rows, ...Object.values(d.removed)].map((r) => [r.id, factsOf(r, live)])) };
}
/** The list, sorted, for the server's own work (AI, finishing, the connector). */
export async function readResearch(clientId: string) {
  const [d, live] = await Promise.all([read(db, clientId), liveEvidence(clientId)]), env = envFor(d, live), sorter = makeSorter(d.state, env, vocabularyOf(d.state));
  return { ...d, env, sorter, groups: sortKeywords(d.state, sorter, env) };
}
export async function researchSummary(clientId: string) { const d = await readResearch(clientId); return summarise(d.state, d.groups, d.sorter, d.env); }
const tagsOf = async (tx: Tx | typeof db, clientId: string) => {
  const [u] = await tx.select({ label: seoResearchSteps.label }).from(seoResearchSteps).where(and(eq(seoResearchSteps.clientId, clientId), eq(seoResearchSteps.state, "done"))).orderBy(desc(seoResearchSteps.n)).limit(1);
  const [r] = await tx.select({ label: seoResearchSteps.label }).from(seoResearchSteps).where(and(eq(seoResearchSteps.clientId, clientId), eq(seoResearchSteps.state, "undone"))).orderBy(asc(seoResearchSteps.n)).limit(1);
  return { undo: u?.label ?? null, redo: r?.label ?? null };
};

export type ResearchView = Awaited<ReturnType<typeof loadResearch>>;
export type Place = { stage: string; tab: string; group: string | null };
/** Everything the screen needs. Reading never writes. */
export async function loadResearch(clientId: string, userId?: string | null) {
  const [d, live, runs, tags, pages, wf, cleared, ai, titles] = await Promise.all([read(db, clientId), liveEvidence(clientId), listRuns(clientId), tagsOf(db, clientId), db.select({ id: seoPages.id, url: seoPages.url, title: seoPages.title, named: seoPages.named, main: seoPages.primaryKeyword }).from(seoPages).where(eq(seoPages.clientId, clientId)), workflowRow(clientId), lastClear(clientId), aiReady(), liveTitles(clientId)]);
  const services = Object.entries(d.state.services).map(([id, s]) => ({ id, ...s })), own = ownSeedsOf(wf), off = d.res?.seedsOff ?? [], plan = seedBatches(services, own, off), all = plan.batches.flatMap((b) => b.seeds.map((seed) => ({ seed, label: b.label })));
  return { state: d.state, env: envFor(d, live), rev: d.res?.rev ?? 0, ...tags, runs: runs.map((r) => ({ ...r, at: r.at.toISOString() })), pages: Object.fromEntries(pages.map((p) => [p.id, pageName({ name: p.title, named: p.named, main: p.main, url: p.url }, p.url ? titles.get(pageKeyOf(p.url)) : null)])),
    seeds: { sample: sampleSeeds(plan.batches), all, own, off, requests: plan.batches.length, left: plan.left }, confirmed: d.res?.confirmed ?? null, approved: d.res?.approved ?? null, ai: (d.res?.ai ?? null) as AiRun | null, aiTest: (d.res?.aiTest ?? null) as AiTest | null, aiReady: ai,
    place: (userId && d.res?.places[userId]) || null as Place | null, cleared: cleared ? { count: cleared.count, by: cleared.by, at: cleared.at.toISOString() } : null };
}

/** One writer at a time per client. */
const locked = <T>(clientId: string, work: (tx: Tx) => Promise<T>) => db.transaction(async (tx) => { await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`seo-research:${clientId}`}))`); await tx.insert(seoResearch).values({ clientId }).onConflictDoNothing(); return work(tx); });
const chunk = <T>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, (i + 1) * n));

/** Only the fields that changed, merged in the database: a field saved elsewhere at the same moment isn't lost. */
function mergeProfile(a: State["profile"], b: State["profile"]) {
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])] as (keyof State["profile"])[], put = Object.fromEntries(keys.filter((k) => b[k] !== undefined && b[k] !== a[k]).map((k) => [k, b[k]])), drop = keys.filter((k) => b[k] === undefined && a[k] !== undefined);
  return sql<State["profile"]>`(coalesce(${clients.businessProfile}, '{}'::jsonb) || ${JSON.stringify(put)}::jsonb) - array(select jsonb_array_elements_text(${JSON.stringify(drop)}::jsonb))`;
}
/** Writes the difference between two states. Only what a person can edit is written: numbers from Google never are. */
async function save(tx: Tx, d: Awaited<ReturnType<typeof read>>, after: State) {
  const id = d.c.id, before = d.state, was = new Map(d.rows.map((r) => [r.id, r])), at = new Date();
  if (after.services !== before.services) {
    for (const [sid, s] of Object.entries(after.services)) if (JSON.stringify(s) !== JSON.stringify(before.services[sid])) await tx.insert(seoServices).values({ id: sid, clientId: id, ...s }).onConflictDoUpdate({ target: seoServices.id, set: s, setWhere: eq(seoServices.clientId, id) });
    const gone = Object.keys(before.services).filter((s) => !after.services[s]);
    if (gone.length) await tx.delete(seoServices).where(and(eq(seoServices.clientId, id), inArray(seoServices.id, gone)));
  }
  if (after.profile !== before.profile || after.rules !== before.rules) await tx.update(clients).set({ ...(after.profile !== before.profile ? { businessProfile: mergeProfile(before.profile, after.profile) } : {}), keywordRules: after.rules, updatedAt: at }).where(eq(clients.id, id));
  const pages = new Set((await tx.select({ id: seoPages.id }).from(seoPages).where(eq(seoPages.clientId, id))).map((p) => p.id));
  const cols = (k: Kw, r: Row | undefined) => {
    const old = r ? toKw(r) : null, decided = !old || old.v !== k.v || old.r !== k.r, page = k.pg && pages.has(k.pg) ? k.pg : null;
    return { keyword: k.k, verdict: decided ? k.v : r!.verdict, excludeReason: decided ? k.r : r!.excludeReason, note: decided && r && autoExcluded(r) ? null : r?.note ?? null, priority: k.p, intent: k.i, serviceId: k.s && after.services[k.s] ? k.s : null, area: k.a, groupKey: k.g, serpShows: k.x, serpCheckedAt: old && old.x === k.x ? r!.serpCheckedAt : k.x ? at : null, locked: k.l as string[], editedBy: k.by, editedAt: k.at ? new Date(k.at) : null, allowed: k.ok, pageId: page, role: page ? k.ro : null, updatedAt: at };
  };
  const drop = Object.keys(before.kws).filter((k) => !after.kws[k]), add = Object.keys(after.kws).filter((k) => !before.kws[k]), edit = Object.keys(after.kws).filter((k) => before.kws[k] && before.kws[k] !== after.kws[k]);
  for (const part of chunk(drop, 500)) await tx.delete(seoKeywords).where(and(eq(seoKeywords.clientId, id), inArray(seoKeywords.id, part)));
  for (const part of chunk(add, 200)) await tx.insert(seoKeywords).values(part.map((k) => { const r = d.removed[k], base = r ? { sources: r.sources, seedGroup: r.seedGroup, searches: r.searches, volumeKnown: r.volumeKnown, impressions: r.impressions, clicks: r.clicks, position: r.position, gscPage: r.gscPage, difficulty: r.difficulty, cpc: r.cpc, aiCheck: r.aiCheck } : { sources: ["manual"], seedGroup: "other" }; return { id: k, clientId: id, ...base, ...cols(after.kws[k], undefined) }; })).onConflictDoNothing();
  for (const part of chunk(edit, 1000)) await tx.execute(sql`update seo_keywords k set verdict = x.verdict, exclude_reason = x."excludeReason", note = x.note, priority = x.priority, intent = x.intent, service_id = x."serviceId", area = x.area, group_key = x."groupKey", serp_shows = x."serpShows", serp_checked_at = x."serpCheckedAt", locked = x.locked, edited_by = x."editedBy", edited_at = x."editedAt", allowed = x.allowed, page_id = x."pageId", role = x.role, updated_at = now()
    from jsonb_to_recordset(${JSON.stringify(part.map((k) => ({ id: k, ...cols(after.kws[k], was.get(k)) })))}::jsonb) as x(id uuid, verdict text, "excludeReason" text, note text, priority text, intent text, "serviceId" uuid, area text, "groupKey" text, "serpShows" text, "serpCheckedAt" timestamptz, locked text[], "editedBy" text, "editedAt" timestamptz, allowed boolean, "pageId" uuid, role text) where k.id = x.id and k.client_id = ${id}`);
  const removed: Record<string, unknown> = {};
  for (const k of Object.keys(after.removed)) { const r = was.get(k) ?? d.removed[k]; if (r) removed[k] = { ...r, ...cols(after.removed[k], r) }; }
  await tx.update(seoResearch).set({ groups: after.groups, ...(after.removed !== before.removed ? { removed: removed as Record<string, Record<string, unknown>> } : {}), rev: sql`${seoResearch.rev} + 1`, updatedAt: at }).where(eq(seoResearch.clientId, id));
}

export type Command = Edit | "undo" | "redo" | { backTo: number };
export type Done = { rev: number; undo: string | null; redo: string | null; label: string; patch: Patch };
/** Applies one edit, undoes or redoes one, or goes back to an earlier point. Saved at once; the database is the truth. */
export async function editResearch(clientId: string, cmd: Command, by: string, o: { /** May change the client profile. */ clients: boolean; /** Last look before saving, with the state it is applied to. */ check?: (s: State) => void } = { clients: false }): Promise<Done> {
  const done = await locked(clientId, async (tx) => {
    const d = await read(tx, clientId), rev = (d.res?.rev ?? 0) + 1, steps = and(eq(seoResearchSteps.clientId, clientId)), at = new Date();
    o.check?.(d.state);
    let after: State, label: string, step: Patch | null = null;
    if (cmd === "undo" || cmd === "redo") {
      const [s] = await tx.select().from(seoResearchSteps).where(and(steps, eq(seoResearchSteps.state, cmd === "undo" ? "done" : "undone"))).orderBy(cmd === "undo" ? desc(seoResearchSteps.n) : asc(seoResearchSteps.n)).limit(1);
      if (!s) throw new Error(cmd === "undo" ? "Nothing to undo." : "Nothing to redo.");
      after = playPatch(d.state, s.patch as Patch, cmd === "undo"); label = `${cmd === "undo" ? "Undid" : "Redid"}: ${s.label}`;
      await tx.update(seoResearchSteps).set({ state: cmd === "undo" ? "undone" : "done" }).where(eq(seoResearchSteps.id, s.id));
    } else if ("backTo" in cmd) {
      const later = await tx.select().from(seoResearchSteps).where(and(steps, eq(seoResearchSteps.state, "done"), gt(seoResearchSteps.n, cmd.backTo))).orderBy(desc(seoResearchSteps.n)), [to] = await tx.select().from(seoResearchSteps).where(and(steps, eq(seoResearchSteps.n, cmd.backTo)));
      if (!later.length || !to) throw new Error("The list is already at that point.");
      after = later.reduce((s, x) => playPatch(s, x.patch as Patch, true), d.state); step = diffStates(d.state, after); label = `Go back to “${to.label}” (${later.length} change${later.length === 1 ? "" : "s"} taken back)`;
    } else { const live = envFor(d, new Map()), r = applyEdit(d.state, cmd, live, { by, at: at.toISOString() }); after = r.state; label = r.label; step = r.patch; }
    const patch = step ?? diffStates(d.state, after);
    if (!patch.length) return { ...(await tagsOf(tx, clientId)), rev: rev - 1, label: "Nothing changed.", patch, rules: false, added: [] as string[] };
    if (!o.clients && patch.some(([sec]) => sec === "profile")) throw new Error("Only an owner or admin can change the client profile.");
    await save(tx, d, after);
    if (step) {
      await tx.update(seoResearchSteps).set({ state: "dropped" }).where(and(steps, eq(seoResearchSteps.state, "undone")));
      const [last] = await tx.select({ n: seoResearchSteps.n }).from(seoResearchSteps).where(steps).orderBy(desc(seoResearchSteps.n)).limit(1), n = (last?.n ?? 0) + 1;
      await tx.insert(seoResearchSteps).values({ clientId, n, label: label.slice(0, 300), by: by.slice(0, 80), patch, at });
      await tx.delete(seoResearchSteps).where(and(steps, lt(seoResearchSteps.n, n - STEPS)));
    }
    const open = patch.some(([sec, id, , b]) => sec === "kw" && b !== null && (b as Partial<Kw>).v === "pending" && !!after.kws[id]);
    return { ...(await tagsOf(tx, clientId)), rev, label, patch, rules: open || patch.some(([sec]) => sec === "rules" || sec === "profile" || sec === "services"), added: step ? patch.filter(([sec, , a, b]) => sec === "kw" && a === null && b).map(([, , , b]) => (b as Kw).k) : [] };
  });
  // Undecided keywords carry the rules' own exclusions in the database, for the pages and tools that read them there.
  if (done.rules) { const [c] = await db.select().from(clients).where(eq(clients.id, clientId)); await applyProfile(c); }
  const { rev, undo, redo, label, patch } = done;
  return { rev, undo, redo, label, patch };
}

export const researchHistory = async (clientId: string) => (await db.select({ n: seoResearchSteps.n, label: seoResearchSteps.label, by: seoResearchSteps.by, at: seoResearchSteps.at, state: seoResearchSteps.state }).from(seoResearchSteps).where(eq(seoResearchSteps.clientId, clientId)).orderBy(desc(seoResearchSteps.n)).limit(200)).map((s) => ({ ...s, at: s.at.toISOString() }));
const patchRow = async (clientId: string, set: Partial<typeof seoResearch.$inferInsert>) => { await db.insert(seoResearch).values({ clientId, ...set }).onConflictDoUpdate({ target: seoResearch.clientId, set: { ...set, updatedAt: new Date() } }); };
export const saveResearch = patchRow;
export const bumpRev = (clientId: string) => db.insert(seoResearch).values({ clientId, rev: 1 }).onConflictDoUpdate({ target: seoResearch.clientId, set: { rev: sql`${seoResearch.rev} + 1` } });
/** Where a person stopped, so the screen opens there next time. */
export const savePlace = (clientId: string, userId: string, p: Place) => db.insert(seoResearch).values({ clientId, places: { [userId]: p } }).onConflictDoUpdate({ target: seoResearch.clientId, set: { places: sql`${seoResearch.places} || ${JSON.stringify({ [userId]: p })}::jsonb` } });
/** Numbers from Google for keywords just typed in. */
export const lookUp = (c: Client, keywords: string[]) => refreshKeywordData(c, keywords.slice(0, 1000));

/** The person says the list is done. Every group needs a verdict first; keywords without search data may stay open. */
export async function approveResearch(clientId: string, by: string) {
  const { groups } = await readResearch(clientId), left = groups.filter(isLeft).length;
  if (left) throw new Error(`${left.toLocaleString("en-IN")} group${left === 1 ? " is" : "s are"} still to decide.`);
  if (!groups.some((g) => g.verdict === "keep" || g.verdict === "mixed")) throw new Error("Keep at least one keyword first: the page map needs something to work with.");
  const approved = { by, at: new Date().toISOString() };
  await patchRow(clientId, { approved });
  return approved;
}
export { listServices };
