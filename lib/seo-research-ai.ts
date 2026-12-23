import "server-only";
/** The AI in keyword research: reads groups the rules can't settle, in the background and in batches. It saves suggestions only. */
import { and, eq, gte, sql } from "drizzle-orm";
import { db, aiUsage } from "./db";
import { aiJson, brandContext } from "./ai";
import { aiReady } from "./keyword-research";
import type { AiCheck } from "./seo-fit-rules";
import { AI_BATCH, AI_WORKERS, RESEARCH_SYSTEM, cleanResearch, researchPrompt, type Ask } from "./seo-research-ai-rules";
import { NO_FACTS, aiQueue, freshAi, pickExamples, scoreAi, svcRows, type Group, type TestResult, type Tried } from "./seo-research-rules";
import { readResearch, saveResearch, bumpRev } from "./seo-research";
import { refreshSynonyms } from "./seo-map";
import type { Verdict } from "./seo-sop-keywords";

type AskAi = (system: string, user: string, maxTokens: number) => Promise<unknown>;
const FEATURE = "Keyword research", ask: AskAi = (s, u, n) => aiJson(s, u, n, { feature: FEATURE, timeoutMs: 120_000 });
export type AiRun = { startedAt: string; at: string; running: boolean; by: string; total: number; done: number; sure: number; unsure: number; cost: number; error?: string };
export type AiTest = TestResult & { at: string; by: string; cost: number; decided: number };
const STALE = 4 * 60_000, LIMIT = 8 * 60_000;
/** A run that stopped without finishing (a restart) doesn't block the next one. */
export const aiRunning = (r: AiRun | null | undefined) => Boolean(r?.running && Date.now() - Date.parse(r.at) < STALE);
type Read = Awaited<ReturnType<typeof readResearch>>;
const cost = async (client: string, since: Date) => Number((await db.select({ usd: sql<string>`coalesce(sum(${aiUsage.costUsd}), 0)` }).from(aiUsage).where(and(eq(aiUsage.feature, FEATURE), eq(aiUsage.client, client), gte(aiUsage.at, since))))[0]?.usd ?? 0);
const text = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 240);

/** Asks about groups in batches. `each` gets the checked answers of one batch. Stops after the time limit or two failures in a row. */
async function inBatches(d: Read, groups: Group[], examples: ReturnType<typeof pickExamples>, askAi: AskAi, each: (got: { g: Group; a: AiCheck }[], size: number) => Promise<void>) {
  const services = svcRows(d.state.services), brand = brandContext(d.c), rules = d.state.rules.map((r) => r.word), batches: Group[][] = [], t0 = Date.now();
  for (let i = 0; i < groups.length; i += AI_BATCH) batches.push(groups.slice(i, i + AI_BATCH));
  let failed = 0, error: string | undefined;
  const worker = async () => {
    for (let b = batches.shift(); b && failed < 2 && Date.now() - t0 < LIMIT; b = batches.shift()) {
      const batch = b, asks: Ask[] = batch.map((g) => ({ keywords: [g.main, ...g.ids.filter((id) => id !== g.main)].map((id) => d.state.kws[id].k), searches: g.searches }));
      try { const got = cleanResearch(await askAi(RESEARCH_SYSTEM, researchPrompt(brand, services, rules, examples, asks), 6000), asks, services.map((s) => s.id), d.sorter.key, new Date().toISOString()); if (!got.size) throw new Error("The AI's answer couldn't be read."); failed = 0; await each([...got].map(([i, a]) => ({ g: batch[i], a })), batch.length); } catch (e) { failed++; error = text(e); }
    }
  };
  await Promise.all(Array.from({ length: AI_WORKERS }, worker));
  return error;
}
/** Saves readings on every keyword of their groups. The intent follows only while no person set it. */
async function saveReadings(clientId: string, rows: { id: string; ai: AiCheck }[]) {
  if (rows.length) await db.execute(sql`update seo_keywords k set ai_check = x.ai, intent = case when k.verdict = 'pending' and k.serp_shows is null and not ('intent' = any(k.locked)) and x.ai->>'intent' is not null then x.ai->>'intent' else k.intent end
    from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as x(id uuid, ai jsonb) where k.id = x.id and k.client_id = ${clientId}`);
}

export async function aiState(clientId: string) { const d = await readResearch(clientId); return { run: (d.res?.ai ?? null) as AiRun | null, waiting: aiQueue(d.state, d.groups, d.env, d.sorter).length }; }
/** Reads what is new or changed. Never touches a verdict, a person's edit or a number from Google. */
export async function runResearchAi(clientId: string, by: string, o: { ask?: AskAi; max?: number } = {}): Promise<AiRun> {
  if (!o.ask && !(await aiReady())) throw new Error("AI isn't set up. Add a provider in Settings → AI provider. You can sort the keywords by hand without it.");
  let d = await readResearch(clientId); const startedAt = new Date(), at = startedAt.toISOString();
  if (aiRunning(d.res?.ai as AiRun | null)) throw new Error("The AI is already reading this list.");
  if (!Object.keys(d.state.services).length && !d.state.profile.offerings?.trim()) throw new Error("Add a service first: the AI needs something to compare the searches with.");
  const run: AiRun = { startedAt: at, at, running: true, by, total: 0, done: 0, sure: 0, unsure: 0, cost: 0 }, put = async () => { run.at = new Date().toISOString(); run.cost = await cost(d.c.name, startedAt); await saveResearch(clientId, { ai: { ...run } }); };
  await put();
  try {
    if (!o.ask) { const pending = d.rows.filter((r) => r.verdict !== "exclude"); await refreshSynonyms(d.c, pending.map((r) => ({ keyword: r.keyword, searches: r.searches, volumeKnown: r.volumeKnown, impressions: r.impressions, position: r.position, gscPage: r.gscPage, intent: r.intent, serviceId: r.serviceId, priority: r.priority, target: null }))).catch(() => null); d = await readResearch(clientId); }
    const queue = aiQueue(d.state, d.groups, d.env, d.sorter), copy: { id: string; ai: AiCheck }[] = [], todo: Group[] = [];
    // A new spelling of a group that was read takes over its reading: nothing to pay for.
    for (const g of queue) { const known = g.ids.map((id) => freshAi(d.env.facts[id] ?? NO_FACTS, d.sorter)).find(Boolean); if (known) copy.push(...g.ids.map((id) => ({ id, ai: known }))); else todo.push(g); }
    await saveReadings(clientId, copy);
    const work = todo.slice(0, o.max ?? todo.length); run.total = work.length; await put();
    run.error = await inBatches(d, work, pickExamples(d.state, d.groups, d.env), o.ask ?? ask, async (got) => {
      await saveReadings(clientId, got.flatMap(({ g, a }) => g.ids.map((id) => ({ id, ai: a }))));
      run.done += got.length; run.sure += got.filter((x) => x.a.sure).length; run.unsure += got.filter((x) => !x.a.sure).length; await put();
    });
  } catch (e) { run.error = text(e); } finally { run.running = false; await put(); await bumpRev(clientId); }
  return run;
}

/** Compares the AI with what people decided: it doesn't see the answers, and nothing on the list changes. */
export async function testResearchAi(clientId: string, by: string, o: { ask?: AskAi; max?: number } = {}): Promise<AiTest> {
  if (!o.ask && !(await aiReady())) throw new Error("AI isn't set up. Add a provider in Settings → AI provider.");
  const d = await readResearch(clientId), startedAt = new Date();
  // Only what the AI would be asked about: a person's decision that no rule or missing volume explains.
  const decided = d.groups.filter((g) => !g.open && g.verdict !== "mixed" && g.verdict !== "pending" && d.state.kws[g.main].r !== "no_volume" && !d.sorter.block(d.state.kws[g.main].k)).sort((a, b) => (a.key < b.key ? -1 : 1));
  if (decided.length < 10) throw new Error(`The test needs at least 10 groups a person decided without a rule. There ${decided.length === 1 ? "is" : "are"} ${decided.length} so far.`);
  const size = Math.min(o.max ?? 200, Math.max(8, decided.length - Math.min(20, Math.floor(decided.length / 4)))), stride = decided.length / size, tested = Array.from({ length: size }, (_, i) => decided[Math.floor(i * stride)]), skip = new Set(tested.map((g) => g.key)), rows: Tried[] = [];
  const error = await inBatches(d, tested, pickExamples(d.state, d.groups, d.env, 20, skip), o.ask ?? ask, async (got) => { for (const { g, a } of got) rows.push({ keyword: d.state.kws[g.main].k, searches: g.searches, human: g.verdict as Verdict, ai: a.verdict!, sure: !!a.sure, why: a.why }); });
  if (!rows.length) throw new Error(`The AI didn't answer. ${error ?? ""}`.trim());
  const test: AiTest = { ...scoreAi(rows, tested.length - rows.length), at: new Date().toISOString(), by, cost: await cost(d.c.name, startedAt), decided: decided.length };
  await saveResearch(clientId, { aiTest: { ...test } });
  return test;
}
export const runOf = async (clientId: string) => ((await db.query.seoResearch.findFirst({ where: (t, { eq: is }) => is(t.clientId, clientId), columns: { ai: true } }))?.ai ?? null) as AiRun | null;
