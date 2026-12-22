import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, seoKeywords, type Client, type SeoKeyword } from "./db";
import { aiJson, brandContext } from "./ai";
import { aiReady } from "./keyword-research";
import { listServices, ownSeedsOf, saveAudit, saveOwnSeeds, workflowRow } from "./seo-sop";
import { FIT_BATCH, FIT_MAX, FIT_SYSTEM, SEEDS_SYSTEM, cleanFit, fitKey, fitPrompt } from "./seo-fit-rules";
import { kindOf, SERVICE_KIND_LABEL, variantKey } from "./seo-sop-keywords";

type Ask = (system: string, user: string, maxTokens: number) => Promise<unknown>;
const ask: Ask = (s, u, n) => aiJson(s, u, n, { timeoutMs: 90000 });
export type FitRun = { at: string; running?: boolean; checked: number; misfits: number; left: number; error?: string };
export const fitRunOf = (wf: { audits: unknown }) => (wf.audits as { fit?: FitRun }).fit ?? null;
/** A check that stopped without finishing (a restart) doesn't block the next one. */
export const fitRunning = (r: FitRun | null) => Boolean(r?.running && Date.now() - Date.parse(r.at) < 10 * 60_000);

/** Searches the AI hasn't read against the current profile: undecided first, then kept ones, most searched first. Near-duplicates count once. */
export function fitQueue(rows: SeoKeyword[], key: string) {
  const groups = new Map<string, SeoKeyword[]>();
  for (const k of rows) if ((k.verdict === "pending" && !k.sources.includes("area")) || k.verdict === "keep") groups.set(variantKey(k.keyword), [...(groups.get(variantKey(k.keyword)) ?? []), k]);
  const size = (g: SeoKeyword[]) => Math.max(...g.map((k) => (k.searches ?? 0) * 10 + k.impressions)), open = (g: SeoKeyword[]) => g.some((k) => k.verdict === "pending");
  return [...groups.values()].filter((g) => g.some((k) => k.aiCheck?.key !== key)).sort((a, b) => Number(open(b)) - Number(open(a)) || size(b) - size(a));
}

/** Asks the AI whether each search fits the client profile and what the searcher wants. Saves suggestions only: no verdict changes. */
export async function checkKeywordFit(c: Client, o: { max?: number; ask?: Ask } = {}): Promise<FitRun> {
  if (!o.ask && !(await aiReady())) throw new Error("AI isn't set up. Add a provider in Settings → AI provider.");
  if (fitRunning(fitRunOf(await workflowRow(c.id)))) throw new Error("The AI is already checking this sheet. Refresh in a minute.");
  const services = await listServices(c.id);
  if (!services.length && !c.businessProfile?.offerings?.trim()) throw new Error("Add a service or fill in “What you sell” first: the AI needs something to check against.");
  const key = fitKey(c.businessProfile, services), queue = fitQueue(await db.select().from(seoKeywords).where(eq(seoKeywords.clientId, c.id)), key), todo = queue.slice(0, o.max ?? FIT_MAX), at = new Date().toISOString();
  const run: FitRun = { at, checked: 0, misfits: 0, left: queue.length };
  if (!todo.length) return run;
  await saveAudit(c.id, "fit", { ...run, running: true });
  const batches: SeoKeyword[][][] = [];
  for (let i = 0; i < todo.length; i += FIT_BATCH) batches.push(todo.slice(i, i + FIT_BATCH));
  const worker = async () => {
    for (let b = batches.shift(); b; b = batches.shift()) {
      const words = b.map((g) => g[0].keyword);
      try {
        const got = cleanFit(await (o.ask ?? ask)(FIT_SYSTEM, fitPrompt(brandContext(c), services, words), 6000), words, key, at);
        for (const g of b) {
          const f = got.get(g[0].keyword);
          if (!f) continue;
          const ids = g.map((k) => k.id), open = and(eq(seoKeywords.clientId, c.id), inArray(seoKeywords.id, ids));
          await db.update(seoKeywords).set({ aiCheck: f }).where(open);
          // The intent follows only while nobody has decided the keyword or tagged Google's results.
          const loose = g.filter((k) => k.verdict === "pending" && !k.serpShows).map((k) => k.id);
          if (f.intent && loose.length) await db.update(seoKeywords).set({ intent: f.intent }).where(and(inArray(seoKeywords.id, loose), eq(seoKeywords.verdict, "pending")));
          run.checked++; if (f.fit === "no") run.misfits++;
        }
      } catch (e) { run.error = (e instanceof Error ? e.message : String(e)).slice(0, 200); }
    }
  };
  try { await Promise.all([worker(), worker()]); } finally {
    run.left = queue.length - run.checked; run.at = new Date().toISOString();
    await saveAudit(c.id, "fit", run);
  }
  if (!run.checked) throw new Error(`The AI didn't answer. ${run.error ?? ""}`.trim());
  return run;
}

/** Adds natural seed searches to the team's own seeds, for a person to read before searching Keyword Planner. */
export async function suggestSeeds(c: Client, o: { ask?: Ask } = {}) {
  if (!o.ask && !(await aiReady())) throw new Error("AI isn't set up. Add a provider in Settings → AI provider.");
  const services = await listServices(c.id), own = ownSeedsOf(await workflowRow(c.id));
  if (!services.length) throw new Error("Add a service first.");
  const list = services.map((s) => `- ${s.name} [${SERVICE_KIND_LABEL[kindOf(s)]}]${s.segments.length ? ` for ${s.segments.join(", ")}` : ""}`).join("\n");
  const raw = await (o.ask ?? ask)(SEEDS_SYSTEM, `${brandContext(c)}\n\nServices:\n${list}\n\nAlready used: ${own.join(", ") || "none"}`, 1500) as { seeds?: unknown };
  const fresh = (Array.isArray(raw?.seeds) ? raw.seeds : []).filter((x): x is string => typeof x === "string").slice(0, 30);
  if (!fresh.length) throw new Error("The AI had no new seeds. Try again, or type your own.");
  const r = await saveOwnSeeds(c.id, [...own, ...fresh].join("\n"));
  return r.seeds.length - own.length;
}
