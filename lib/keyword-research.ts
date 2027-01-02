import "server-only";
import { and, desc, eq, notInArray } from "drizzle-orm";
import { db, keywordResearch, type Client } from "./db";
import { getAiProviders, providerReady } from "./service-config";
import { googleKeywordIdeas, googleAdsCurrency } from "./integrations/google";
import { getKeywordDataConfig } from "./keyword-data-config";
import { saveVolumes } from "./keyword-data";
import { LANGUAGES, plannerRefused } from "./keyword-data-math";
import { normKeyword } from "./rank-math";
import type { SeedBatch } from "./seo-seed-rules";
import { ideasFromPlanner, plannerSeed, KEEP_SEARCHES, MAX_IDEAS, type Idea } from "./keyword-research-math";

/** Keeps the latest searches per client. */
async function keepLatest(clientId: string) {
  const keep = await db.select({ id: keywordResearch.id }).from(keywordResearch).where(eq(keywordResearch.clientId, clientId)).orderBy(desc(keywordResearch.createdAt)).limit(KEEP_SEARCHES);
  await db.delete(keywordResearch).where(and(eq(keywordResearch.clientId, clientId), notInArray(keywordResearch.id, keep.map((k) => k.id)))).catch(() => undefined);
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/**
 * Asks Google Keyword Planner (never a paid source) about each batch of seeds, one request a second, and saves the
 * answers as one search. A batch that fails doesn't stop the others; its reason comes back in `failed`.
 */
export async function plannerIdeas(c: Client, batches: SeedBatch[], userId: string | null) {
  const cfg = await getKeywordDataConfig(), account = cfg.plannerCustomerId || c.googleAdsCustomerId?.replace(/\D/g, "") || "";
  if (!account) throw new Error("Google Keyword Planner isn't set up. Add the agency's Google Ads account in Settings → Connections → Keyword data, or link the client's own in Client setup.");
  const language = LANGUAGES[cfg.languageCode]?.googleId ?? 1000, lists: { i: number; serviceId: string | null; ideas: Idea[] }[] = [], failed: string[] = [];
  const ask = (b: SeedBatch) => googleKeywordIdeas(account, plannerSeed({ seeds: b.seeds, url: null }), cfg.locationCode, language);
  let refused = false;
  const one = async (b: SeedBatch, i: number) => {
    // One request starts every 1.1 seconds; a slow answer doesn't hold up the next.
    await pause(i * 1100);
    if (refused) return;
    try {
      const r = await ask(b).catch(async (e) => { if (!/RESOURCE_EXHAUSTED|\b429\b|quota|too many/i.test(String(e))) throw e; await pause(3000); return ask(b); });
      lists.push({ i, serviceId: b.serviceId, ideas: ideasFromPlanner(r, [], Infinity) });
    } catch (e) {
      if (plannerRefused(e)) { refused = true; throw new Error(`Google Ads won't give keyword ideas for account ${account}: Keyword Planner needs Basic or Standard API access (set in Google Cloud Console for the Hub's project).`); }
      failed.push(`${b.label}: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`);
    }
  };
  await Promise.all(batches.map(one));
  lists.sort((a, b) => a.i - b.i);
  if (!lists.length) throw new Error(`Keyword Planner didn't answer. ${failed[0] ?? ""}`.trim());
  /** Keeps the search (its best ideas) and the volumes, once the caller has ranked them. */
  const save = async (ideas: Idea[]) => {
    if (!ideas.length) return;
    // The saved search is named by its topics; the full seed list would be over a hundred phrases.
    const seeds = [...new Set(batches.flatMap((b) => b.serviceId ? [normKeyword(b.label)] : b.seeds))];
    await db.insert(keywordResearch).values({ clientId: c.id, seeds, url: null, locationCode: cfg.locationCode, languageCode: cfg.languageCode, source: "google_ads", currency: (await googleAdsCurrency(account)) || null, ideas: ideas.slice(0, MAX_IDEAS), gsc: null, seedOrigin: {}, goal: null, costUsd: 0, createdBy: userId });
    await keepLatest(c.id);
    await saveVolumes(c.id, ideas, "google_ads");
  };
  return { lists, failed, save };
}

export async function aiReady() {
  const { enabled, providers } = await getAiProviders().catch(() => ({ enabled: false, providers: [] }));
  return enabled && providers.some(providerReady);
}
