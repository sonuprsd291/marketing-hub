import "server-only";
/**
 * The Keyword Review draft on the server: load, edit, rebuild, save after approval, and put an earlier version back.
 * Every edit autosaves to seo_maps; seo_pages and seo_keywords change only in saveMap and restoreVersion.
 */
import { createHash } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, notInArray, sql } from "drizzle-orm";
import { db, rankKeywords, seoHiddenQueries, seoKeywords, seoMaps, seoMapVersions, seoOpenFacts, seoPages, serpResults, type Client, type SeoPage } from "./db";
import { aiJson } from "./ai";
import { aiReady } from "./keyword-research";
import { listServices } from "./seo-sop";
import { frozenPages, pageFacts, redirectRisks, siteIndex } from "./seo-safe";
import { pageKeyOf } from "./seo-safe-rules";
import { groupSearches, makeReader, cleanSynonyms, size, SYNONYM_SYSTEM, type GroupContext } from "./seo-group-rules";
import { askText, makeJudge, newAsks, planMap, readAnswers, SAME_PAGE_SYSTEM, tooManyNew, totalLine, type MapKeyword, type PlanInput, type SiteRow, type Verdicts } from "./seo-map-rules";
import { applyEdit, byPage, diffStates, emptyState, needsSave, notBuilt, pageName, playPatch, reconcile, rowOrder, saveSet, type Edit, type Env, type MapPage, type MapState, type SaveSet, type SitePageRow, type Step } from "./seo-map-edit";
import { daysAgo } from "./dates";
import { SOP_INTENT_LABEL, normKw, splitList, type PageAction, type PageStatus, type PageType, type Priority, type SopIntent } from "./seo-sop-keywords";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const HISTORY = 60, VERSIONS = 20;
/** The same page or topic always gets the same id for a client, so a rebuild never duplicates a row. */
const idFor = (clientId: string, key: string) => { const h = createHash("sha256").update(`${clientId}|${key}`).digest("hex"); return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };
/** Kept keywords, plus ones a person left on their page on purpose when they changed the verdict. */
const mapped = sql`((${seoKeywords.verdict} = 'keep' and (${seoKeywords.priority} is distinct from 'hold' or ${seoKeywords.pageId} is not null)) or (${seoKeywords.pageId} is not null and 'page' = any(${seoKeywords.locked})))`;

const rowOf = (p: SeoPage): MapPage => {
  const brief = p.brief as { manualAction?: boolean; writtenAt?: string };
  return { id: p.id, name: p.title, url: p.url, main: p.primaryKeyword, pillar: p.pillar, cluster: p.cluster, serviceId: p.serviceId, type: p.pageType as PageType, intent: p.intent as SopIntent, action: p.action as PageAction, status: p.status as PageStatus, priority: p.priority as Priority | null, mergeInto: p.mergeInto, note: p.note, why: p.why, approved: !!p.approvedAt,
    // Work that has started counts as a person's decision too.
    named: p.named,
    locked: p.locked || !!brief.manualAction || !!brief.writtenAt || p.status !== "todo" };
};
async function readLive(tx: Tx | typeof db, clientId: string): Promise<MapState> {
  const pages = await tx.select().from(seoPages).where(eq(seoPages.clientId, clientId)), kws = await tx.select({ k: seoKeywords.keyword, p: seoKeywords.pageId }).from(seoKeywords).where(and(eq(seoKeywords.clientId, clientId), mapped));
  return { ...emptyState(), pages: Object.fromEntries(pages.map((p) => [p.id, rowOf(p)])), kw: Object.fromEntries(kws.map((k) => [k.k, k.p])) };
}
async function readDraft(tx: Tx | typeof db, clientId: string, lock = false) {
  const live = await readLive(tx, clientId), q = tx.select().from(seoMaps).where(eq(seoMaps.clientId, clientId)), [row] = lock ? await q.for("update") : await q;
  const state = row ? reconcile(row.base as unknown as MapState, live, { ...emptyState(), ...(row.state as unknown as MapState) }) : live;
  return { live, state, history: (row?.history ?? []) as Step[], pos: row?.pos ?? 0, rev: row?.rev ?? 0, synonyms: row?.synonyms ?? { asked: [], sets: [] } };
}
type Draft = Awaited<ReturnType<typeof readDraft>>;
async function writeDraft(tx: Tx, clientId: string, d: Pick<Draft, "live" | "state" | "history" | "pos" | "rev"> & { synonyms?: Draft["synonyms"] }) {
  const set = { state: d.state as unknown as Record<string, unknown>, base: d.live as unknown as Record<string, unknown>, history: d.history, pos: d.pos, rev: d.rev, updatedAt: new Date(), ...(d.synonyms ? { synonyms: d.synonyms } : {}) };
  await tx.insert(seoMaps).values({ clientId, ...set }).onConflictDoUpdate({ target: seoMaps.clientId, set });
}
/** One writer at a time per client, also for the very first edit. */
const locked = <T>(clientId: string, work: (tx: Tx) => Promise<T>) => db.transaction(async (tx) => { await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`seo-map:${clientId}`}))`); return work(tx); });
const addStep = (d: Draft, step: Step) => { d.history = [...d.history.slice(0, d.pos), step].slice(-HISTORY); d.pos = d.history.length; d.rev++; };

/** Live pages of the site plus rows whose address the sitemap no longer lists. */
async function sitePages(c: Client, state: MapState, read = false): Promise<{ all: SiteRow[]; live: Set<string>; gone: Set<string> }> {
  const [index, facts] = await Promise.all([siteIndex(c, read), pageFacts(c.id)]), out = new Map<string, SiteRow>(), gone = new Set(facts.broken);
  for (const [k, http] of facts.read) if (http === 404 || http === 410) gone.add(k);
  for (const { page } of index.pages) out.set(pageKeyOf(page.url), { id: idFor(c.id, `url:${pageKeyOf(page.url)}`), url: page.url, title: page.title ?? null, h1: page.h1 ?? null });
  const live = new Set(out.keys()); for (const [k, http] of facts.read) if (http === 200 && !gone.has(k)) live.add(k);
  for (const p of Object.values(state.pages)) if (p.url && !out.has(pageKeyOf(p.url))) out.set(pageKeyOf(p.url), { id: idFor(c.id, `url:${pageKeyOf(p.url)}`), url: p.url, title: p.named ? p.name : null, h1: p.main, built: !notBuilt(p, live, gone) });
  return { all: [...out.values()], live, gone: new Set([...gone].filter((k) => !live.has(k))) };
}
async function keywordRows(clientId: string): Promise<MapKeyword[]> {
  const [rows, tracked] = await Promise.all([
    db.select({ keyword: seoKeywords.keyword, searches: seoKeywords.searches, volumeKnown: seoKeywords.volumeKnown, volumeKey: seoKeywords.volumeKey, impressions: seoKeywords.impressions, position: seoKeywords.position, gscPage: seoKeywords.gscPage, intent: seoKeywords.intent, serviceId: seoKeywords.serviceId, priority: seoKeywords.priority }).from(seoKeywords).where(and(eq(seoKeywords.clientId, clientId), mapped)).orderBy(desc(sql`coalesce(${seoKeywords.searches}, 0)`), asc(seoKeywords.keyword)),
    db.select({ keyword: rankKeywords.keyword, target: rankKeywords.targetUrl }).from(rankKeywords).where(eq(rankKeywords.clientId, clientId)),
  ]);
  const target = new Map(tracked.map((t) => [t.keyword, t.target]));
  return rows.map((r) => ({ ...r, target: target.get(r.keyword) ?? null }));
}
const envOf = ({ all: site, live }: { all: SiteRow[]; live: Set<string> }, kws: MapKeyword[]): Env => { const sizes = new Map(kws.map((k) => [k.keyword, size(k)])); return { site: new Map(site.map((s) => [s.id, { id: s.id, url: s.url, title: s.title }])), size: (k) => sizes.get(k) ?? 0, ...(live.size ? { live } : {}) }; };
export function groupContext(c: Client, services: { id: string; name: string; areas: string[] }[], vocabulary: string[], synonyms: string[][]): GroupContext {
  let host = ""; try { host = new URL(c.website ?? "").hostname.replace(/^www\./, "").split(".")[0]; } catch {}
  return { brand: [c.name, host], areas: [...new Set([...services.flatMap((s) => s.areas), ...splitList(c.businessProfile?.markets)])], services, vocabulary, synonyms };
}
const tags = (d: Draft): { rev: number; undo: string | null; redo: string | null } => ({ rev: d.rev, undo: d.history[d.pos - 1]?.label ?? null, redo: d.history[d.pos]?.label ?? null });

export type MapView = Awaited<ReturnType<typeof loadMap>>;
/** Everything the screen needs. Reading never writes. */
export async function loadMap(c: Client) {
  const [d, kws, services, frozen, versions] = await Promise.all([readDraft(db, c.id), keywordRows(c.id), listServices(c.id), frozenPages(c.id), listVersions(c.id)]);
  const { all: site, live, gone } = await sitePages(c, d.state), rowKeys = new Set(Object.values(d.state.pages).filter((p) => p.url).map((p) => pageKeyOf(p.url!)));
  return { website: c.website, state: d.state, live: d.live, ...tags(d), history: d.history.slice(0, d.pos).slice(-30).reverse().map(({ label, by, at }) => ({ label, by, at })),
    site: site.filter((s) => !rowKeys.has(pageKeyOf(s.url))).map(({ id, url, title }): SitePageRow => ({ id, url, title })), siteTitles: Object.fromEntries(site.filter((s) => s.title && live.has(pageKeyOf(s.url)) && rowKeys.has(pageKeyOf(s.url))).map((s) => [pageKeyOf(s.url), s.title!])), livePages: live.size, builtKeys: [...live], goneKeys: [...gone],
    keywords: kws.map((k) => ({ k: k.keyword, s: k.volumeKnown ? k.searches : null, v: k.volumeKey, i: k.impressions, n: k.intent })), context: groupContext(c, services.map((s) => ({ id: s.id, name: s.name, areas: s.areas })), [], d.synonyms.sets),
    frozen: Object.fromEntries([...frozen].map(([k, r]) => [k, r.freezeUntil])), versions };
}

/** Applies one edit, or undoes / redoes the last. The draft on the server is the truth; the caller may be behind. */
export async function editMap(c: Client, edit: Edit | "undo" | "redo", by: string, o: { connector?: boolean } = {}) {
  const [kws, first] = await Promise.all([keywordRows(c.id), readDraft(db, c.id)]), env = envOf(await sitePages(c, first.state), kws);
  return locked(c.id, async (tx) => {
    const d = await readDraft(tx, c.id, true), before = d.state;
    let label: string;
    if (edit === "undo") { const st = d.history[d.pos - 1]; if (!st) throw new Error("Nothing to undo."); d.state = playPatch(before, st.patch, true); d.pos--; d.rev++; label = `Undid: ${st.label}`; }
    else if (edit === "redo") { const st = d.history[d.pos]; if (!st) throw new Error("Nothing to redo."); d.state = playPatch(before, st.patch); d.pos++; d.rev++; label = `Redid: ${st.label}`; }
    else { const r = applyEdit(before, edit, env, { website: c.website, keepApproval: !o.connector }); if (!r.patch.length) return { ...tags(d), label: "Nothing changed.", patch: [], state: d.state, env }; d.state = r.state; label = r.label; addStep(d, { label: r.label, by, at: new Date().toISOString(), patch: r.patch }); }
    await writeDraft(tx, c.id, d);
    return { ...tags(d), label, patch: diffStates(before, d.state), state: d.state, env };
  });
}

/** Asks the AI once which new words mean the same for this client. Answers are kept, so a second run groups the same way. No AI = no synonyms. */
async function learnSynonyms(c: Client, services: { name: string }[], kws: MapKeyword[], ctx: GroupContext, known: Draft["synonyms"]): Promise<Draft["synonyms"]> {
  if (!(await aiReady())) return known;
  const reader = makeReader({ ...ctx, synonyms: [] }), topics = groupSearches(kws, reader).map((g) => g.reading.words), count = new Map<string, number>();
  for (const t of topics) for (const w of t) count.set(w, (count.get(w) ?? 0) + 1);
  const words = [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([w]) => w).filter((w) => w.length > 2 && !/\d/.test(w)).slice(0, 400), asked = new Set(known.asked), fresh = words.filter((w) => !asked.has(w));
  if (!fresh.length) return known;
  const raw = await aiJson(SYNONYM_SYSTEM, JSON.stringify({ services: services.map((s) => s.name).slice(0, 40), words }), 2000, { feature: "keywords", timeoutMs: 45000 }).catch(() => null);
  if (raw === null) return known;
  const used = new Set(known.sets.flat()), apart = [...topics, ...services.map((s) => reader.topic(s.name)).flatMap((a, i, all) => all.slice(i + 1).map((b) => [...a.filter((w) => !b.includes(w)), ...b.filter((w) => !a.includes(w))]))];
  return { ...known, asked: [...new Set([...known.asked, ...words])].slice(-2000), sets: [...known.sets, ...cleanSynonyms(raw, words.filter((w) => !used.has(w)), apart)] };
}

/** The same question for the whole research list, so its groups and the page map join the same words. */
export async function refreshSynonyms(c: Client, keywords: MapKeyword[]) {
  const [services, first] = await Promise.all([listServices(c.id), readDraft(db, c.id)]), ctx = groupContext(c, services.map((s) => ({ id: s.id, name: s.name, areas: s.areas })), keywords.map((k) => k.keyword), []);
  const synonyms = await learnSynonyms(c, services, keywords, ctx, first.synonyms);
  if (synonyms !== first.synonyms) await locked(c.id, async (tx) => writeDraft(tx, c.id, { ...(await readDraft(tx, c.id, true)), synonyms }));
  return synonyms.sets;
}

/** The first Google results already saved for this client's tracked keywords. Reads the database only. */
async function savedResults(clientId: string) {
  const rows = await db.select({ k: rankKeywords.keyword, d: serpResults.date, u: sql<string>`coalesce(${serpResults.url}, ${serpResults.domain})` }).from(serpResults).innerJoin(rankKeywords, eq(rankKeywords.id, serpResults.keywordId)).where(and(eq(rankKeywords.clientId, clientId), gte(serpResults.date, daysAgo(120)))).orderBy(desc(serpResults.date), asc(serpResults.position));
  const out = new Map<string, string[]>(), day = new Map<string, string>();
  for (const r of rows) { const k = normKw(r.k); if (!day.has(k)) day.set(k, r.d); if (day.get(k) === r.d) out.set(k, [...(out.get(k) ?? []), r.u.replace(/[?#].*$/, "").replace(/\/+$/, "")]); }
  return out;
}
/** Asks the AI, once per pair, whether two searches want the same page. What nobody can answer stays “Check first”. */
async function judgePairs(services: { name: string }[], input: Omit<PlanInput, "judge">, reader: ReturnType<typeof makeReader>, results: Map<string, string[]>, known: Verdicts): Promise<Verdicts> {
  let pairs = known; if (!(await aiReady())) return pairs;
  // A new answer can bring a page closer to the next search, so ask again until nothing new comes up.
  for (let round = 0; round < 3; round++) {
    const asks = newAsks(planMap({ ...input, judge: makeJudge(results, pairs) }, reader).asks, pairs).slice(0, 160); if (!asks.length) break;
    const got = await Promise.all(chunks(asks, 40).map(async (part) => readAnswers(await aiJson(SAME_PAGE_SYSTEM, JSON.stringify({ services: services.map((s) => s.name).slice(0, 40), searches: askText(part) }), 2500, { feature: "keywords", timeoutMs: 45000 }).catch(() => null), part)));
    const more = Object.assign({}, ...got) as Verdicts; if (!Object.keys(more).length) break;
    pairs = { ...pairs, ...more };
  }
  return Object.fromEntries(Object.entries(pairs).slice(-4000));
}

/** Step 1: suggests pages for every kept keyword. The result is a draft; nothing is saved to the map. */
export async function suggestMap(c: Client, by: string) {
  const [kws, services, first] = await Promise.all([keywordRows(c.id), listServices(c.id), readDraft(db, c.id)]);
  if (!kws.length) throw new Error("Keep some keywords first (step 2), then group them.");
  const found = await sitePages(c, first.state, true), site = found.all;
  if (c.website && !site.length) throw new Error("The Hub could not read any page of this website, so it can't tell new pages from existing ones. Check the sitemap in Indexing, then try again.");
  const svc = services.map((s) => ({ id: s.id, name: s.name, areas: s.areas })), vocabulary = [...site.flatMap((s) => [s.title ?? "", s.h1 ?? ""]), ...kws.map((k) => k.keyword)], ctx = groupContext(c, svc, vocabulary, []);
  const [learned, results] = await Promise.all([learnSynonyms(c, services, kws, ctx, first.synonyms), savedResults(c.id)]), reader = makeReader({ ...ctx, synonyms: learned.sets });
  const input = (state: MapState): Omit<PlanInput, "judge"> => ({ keywords: kws, site: site.filter((s) => !state.hidden[pageKeyOf(s.url)]), services: services.map((s) => ({ id: s.id, name: s.name, kind: s.kind, pillarUrl: s.pillarUrl })), state, idFor: (k) => idFor(c.id, k) });
  const synonyms: Draft["synonyms"] = { ...learned, pairs: await judgePairs(services, input(first.state), reader, results, learned.pairs ?? {}) };
  return locked(c.id, async (tx) => {
    const d = await readDraft(tx, c.id, true), before = d.state;
    const plan = planMap({ ...input(before), judge: makeJudge(results, synonyms.pairs ?? {}) }, reader), patch = diffStates(before, plan.state);
    d.state = plan.state; if (patch.length) addStep(d, { label: "Suggest pages", by, at: new Date().toISOString(), patch });
    await writeDraft(tx, c.id, { ...d, synonyms });
    return { ...tags(d), counts: plan.counts, total: totalLine(plan.counts), tooMany: tooManyNew(plan.counts), changed: patch.length > 0, state: d.state, env: envOf(found, kws) };
  });
}

export type SavePreview = { add: string[]; change: string[]; remove: string[]; placed: number; moved: number; unassigned: number; waiting: number; risks: { page: string; text: string }[]; any: boolean; rev: number };
async function describe(c: Client, live: MapState, state: MapState, x: SaveSet, rev: number): Promise<SavePreview> {
  const { all } = await sitePages(c, state), titles = new Map(all.map((r) => [pageKeyOf(r.url), r.title])), called = (p: MapPage) => pageName(p, p.url ? titles.get(pageKeyOf(p.url)) : null);
  const name = (s: MapState) => (id: string) => called(s.pages[id]), merging = x.pages.filter((p) => p.action === "merge" && p.url && (live.pages[p.id]?.action !== "merge" || live.pages[p.id]?.mergeInto !== p.mergeInto));
  const risks = merging.length ? await redirectRisks(c.id, merging.map((p) => p.url!)) : new Map(), to = Object.entries(x.kw), used = new Set(Object.values(state.kw));
  return { add: x.add.map(name(state)), change: x.change.map(name(state)), remove: x.remove.map(name(live)), placed: to.filter(([k, v]) => v && !live.kw[k]).length, moved: to.filter(([k, v]) => v && live.kw[k]).length, unassigned: to.filter(([, v]) => !v).length, waiting: x.waiting.filter((id) => used.has(id) || live.pages[id]).length, any: needsSave(x), rev,
    risks: merging.flatMap((p) => { const r = risks.get(pageKeyOf(p.url!)); return r && r.level !== "none" ? [{ page: called(p), text: r.text }] : []; }) };
}
export async function previewSave(c: Client): Promise<SavePreview> { const d = await readDraft(db, c.id); return describe(c, d.live, d.state, saveSet(d.live, d.state), d.rev); }

type Snapshot = { pages: SeoPage[]; kw: { id: string; pageId: string | null; role: string | null; cluster: string | null }[]; queries: (typeof seoHiddenQueries.$inferSelect)[]; facts: { id: string; pageId: string | null }[] };
async function snapshot(tx: Tx, clientId: string, label: string, by: string) {
  const pages = await tx.select().from(seoPages).where(eq(seoPages.clientId, clientId)), kw = await tx.select({ id: seoKeywords.id, pageId: seoKeywords.pageId, role: seoKeywords.role, cluster: seoKeywords.cluster }).from(seoKeywords).where(and(eq(seoKeywords.clientId, clientId), sql`${seoKeywords.pageId} is not null`)), queries = await tx.select().from(seoHiddenQueries).where(eq(seoHiddenQueries.clientId, clientId)), facts = await tx.select({ id: seoOpenFacts.id, pageId: seoOpenFacts.pageId }).from(seoOpenFacts).where(eq(seoOpenFacts.clientId, clientId));
  await tx.insert(seoMapVersions).values({ clientId, label, by, data: { pages, kw, queries, facts } as unknown as Record<string, unknown> });
  const old = (await tx.select({ id: seoMapVersions.id }).from(seoMapVersions).where(eq(seoMapVersions.clientId, clientId)).orderBy(desc(seoMapVersions.createdAt)).offset(VERSIONS)).map((v) => v.id).slice(0, -1); // the first one stays: it is the map before the Hub's own suggestions
  if (old.length) await tx.delete(seoMapVersions).where(inArray(seoMapVersions.id, old));
}
/** A page holds each question once: one it already has is not moved there again. */
const free = (page: string) => sql`not exists (select 1 from seo_hidden_queries o where o.page_id = ${page} and o.question = ${seoHiddenQueries.question})`;
const chunks = <T,>(xs: T[], k = 500) => Array.from({ length: Math.ceil(xs.length / k) }, (_, i) => xs.slice(i * k, i * k + k));

/** Step 4: writes the approved pages to the map. The map as it was is kept as a version first. */
export async function saveMap(c: Client, by: string, o: { rev?: number; acceptRisk?: boolean } = {}) {
  const services = new Set((await listServices(c.id)).map((s) => s.id));
  return locked(c.id, async (tx) => {
    const d = await readDraft(tx, c.id, true), x = saveSet(d.live, d.state);
    if (!needsSave(x)) throw new Error(x.waiting.length ? "Approve at least one page first. Only approved pages are saved." : "There is nothing to save.");
    if (o.rev !== undefined && o.rev !== d.rev) throw new Error("The map changed after this summary was made. Check the new summary, then save.");
    const info = await describe(c, d.live, d.state, x, d.rev);
    if (info.risks.length && !o.acceptRisk) throw new Error(`Not saved. ${info.risks[0].page} is set to Merge. ${info.risks[0].text} Keep it and link to the other page, or confirm that the rankings may be lost.`);
    await snapshot(tx, c.id, `Before saving ${x.add.length + x.change.length + x.remove.length} page changes`, by);
    const now = new Date(), vol = byPage(d.state, () => 0);
    for (const p of x.pages) {
      // Reports read the saved title: a name nobody typed follows the main keyword.
      if (!p.named && p.main) { p.name = pageName({ ...p, url: null }); d.state.pages[p.id] = p; }
      const set = { serviceId: p.serviceId && services.has(p.serviceId) ? p.serviceId : null, pillar: p.pillar, cluster: p.cluster, url: p.url, title: p.name, named: !!p.named, pageType: p.type, intent: p.intent, primaryKeyword: p.main, action: p.action, status: p.status, priority: p.priority, mergeInto: p.mergeInto, note: p.note, why: p.why, locked: p.locked, approvedAt: now, sort: rowOrder(p, (vol.get(p.id) ?? []).length), updatedAt: now };
      await tx.insert(seoPages).values({ id: p.id, clientId: c.id, ...set }).onConflictDoUpdate({ target: seoPages.id, set, setWhere: eq(seoPages.clientId, c.id) });
    }
    const by2 = new Map<string | null, string[]>(); for (const [k, to] of Object.entries(x.kw)) by2.set(to, [...(by2.get(to) ?? []), k]);
    for (const [to, ks] of by2) for (const part of chunks(ks)) await tx.update(seoKeywords).set({ pageId: to, role: to ? "supporting" : null, cluster: to ? d.state.pages[to]?.main ?? null : null, updatedAt: now }).where(and(eq(seoKeywords.clientId, c.id), inArray(seoKeywords.keyword, part)));
    const touched = x.pages.map((p) => p.id);
    for (const part of chunks(touched)) await tx.update(seoKeywords).set({ role: sql`case when ${seoKeywords.keyword} = (select primary_keyword from seo_pages where id = ${seoKeywords.pageId}) then 'primary' else 'supporting' end` }).where(and(eq(seoKeywords.clientId, c.id), inArray(seoKeywords.pageId, part)));
    // Questions and open facts follow their page into the one it was merged with.
    for (const id of x.remove) { let to: string | undefined = d.state.merged[id]; for (let i = 0; to && d.state.merged[to] && i < 20; i++) to = d.state.merged[to]; if (to && (touched.includes(to) || d.live.pages[to]) && !x.remove.includes(to)) { await tx.update(seoHiddenQueries).set({ pageId: to }).where(and(eq(seoHiddenQueries.clientId, c.id), eq(seoHiddenQueries.pageId, id), free(to))); await tx.update(seoOpenFacts).set({ pageId: to }).where(and(eq(seoOpenFacts.clientId, c.id), eq(seoOpenFacts.pageId, id))); } }
    if (x.remove.length) await tx.delete(seoPages).where(and(eq(seoPages.clientId, c.id), inArray(seoPages.id, x.remove)));
    for (const id of x.remove) { delete d.state.gone[id]; delete d.state.merged[id]; }
    await writeDraft(tx, c.id, { ...d, live: await readLive(tx, c.id), rev: d.rev + 1 });
    return { ...info, rev: d.rev + 1 };
  });
}

export const listVersions = async (clientId: string) => (await db.select({ id: seoMapVersions.id, label: seoMapVersions.label, by: seoMapVersions.by, at: seoMapVersions.createdAt, pages: sql<number>`jsonb_array_length(${seoMapVersions.data}->'pages')::int` }).from(seoMapVersions).where(eq(seoMapVersions.clientId, clientId)).orderBy(desc(seoMapVersions.createdAt)).limit(VERSIONS)).map((v) => ({ ...v, at: v.at.toISOString() }));
/** Puts an earlier saved map back (the newest one when no id is given). The map it replaces becomes a version, so this can be undone too. Page briefs and progress made since stay. */
export async function restoreVersion(c: Client, versionId: string | null, by: string) {
  const services = new Set((await listServices(c.id)).map((s) => s.id));
  return locked(c.id, async (tx) => {
    const [v] = await tx.select().from(seoMapVersions).where(and(eq(seoMapVersions.clientId, c.id), ...(versionId ? [eq(seoMapVersions.id, versionId)] : []))).orderBy(desc(seoMapVersions.createdAt)).limit(1);
    if (!v) throw new Error("There is no earlier version yet. One is kept each time the map is saved.");
    const s = v.data as unknown as Snapshot, d = await readDraft(tx, c.id, true), before = d.state, now = new Date(), when = v.createdAt.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
    await snapshot(tx, c.id, `Before going back to ${when}`, by);
    const ids = s.pages.map((p) => p.id), have = new Map((await tx.select({ id: seoPages.id, locked: seoPages.locked }).from(seoPages).where(eq(seoPages.clientId, c.id))).map((p) => [p.id, p.locked])), date = (x: Date | string | null) => (x ? new Date(x) : null);
    for (const p of s.pages) {
      const set = { serviceId: p.serviceId && services.has(p.serviceId) ? p.serviceId : null, pillar: p.pillar, cluster: p.cluster, url: p.url, title: p.title, named: p.named ?? false, pageType: p.pageType, intent: p.intent, primaryKeyword: p.primaryKeyword, action: p.action, priority: p.priority, mergeInto: p.mergeInto, note: p.note, why: p.why, locked: p.locked || !!have.get(p.id), approvedAt: date(p.approvedAt), sort: p.sort, updatedAt: now };
      if (have.has(p.id)) await tx.update(seoPages).set(set).where(and(eq(seoPages.id, p.id), eq(seoPages.clientId, c.id)));
      else await tx.insert(seoPages).values({ ...p, ...set, clientId: c.id, createdAt: date(p.createdAt)! });
    }
    const was = new Map(s.kw.map((k) => [k.id, k])), groups = new Map<string, string[]>();
    await tx.update(seoKeywords).set({ pageId: null, role: null }).where(and(eq(seoKeywords.clientId, c.id), sql`${seoKeywords.pageId} is not null`));
    for (const k of was.values()) if (k.pageId) { const g = JSON.stringify([k.pageId, k.role, k.cluster]); groups.set(g, [...(groups.get(g) ?? []), k.id]); }
    for (const [g, l] of groups) { const [pageId, role, cluster] = JSON.parse(g); for (const part of chunks(l)) await tx.update(seoKeywords).set({ pageId, role, cluster, updatedAt: now }).where(and(eq(seoKeywords.clientId, c.id), eq(seoKeywords.verdict, "keep"), inArray(seoKeywords.id, part))); }
    const queries = new Map((await tx.select({ id: seoHiddenQueries.id, pageId: seoHiddenQueries.pageId }).from(seoHiddenQueries).where(eq(seoHiddenQueries.clientId, c.id))).map((q) => [q.id, q.pageId])), lost = s.queries.filter((q) => !queries.has(q.id) && !have.has(q.pageId));
    for (const q of s.queries) if (queries.has(q.id) && queries.get(q.id) !== q.pageId) await tx.update(seoHiddenQueries).set({ pageId: q.pageId }).where(and(eq(seoHiddenQueries.id, q.id), free(q.pageId)));
    for (const part of chunks(lost, 200)) await tx.insert(seoHiddenQueries).values(part.map((q) => ({ ...q, ...Object.fromEntries(Object.entries(q).filter(([k, v]) => /At$/.test(k) && v).map(([k, v]) => [k, new Date(v as unknown as string)])) }))).onConflictDoNothing();
    for (const f of s.facts) if (f.pageId) await tx.update(seoOpenFacts).set({ pageId: f.pageId }).where(and(eq(seoOpenFacts.id, f.id), eq(seoOpenFacts.clientId, c.id)));
    await tx.delete(seoPages).where(and(eq(seoPages.clientId, c.id), ...(ids.length ? [notInArray(seoPages.id, ids)] : [])));
    const live = await readLive(tx, c.id); d.live = live; d.state = { ...live, hidden: before.hidden, apart: before.apart };
    addStep(d, { label: `Go back to the map of ${when}`, by, at: now.toISOString(), patch: diffStates(before, d.state) });
    await writeDraft(tx, c.id, d);
    return { when, pages: s.pages.length, ...tags(d) };
  });
}
export const intentName = (i: string) => SOP_INTENT_LABEL[i as SopIntent] ?? i;
