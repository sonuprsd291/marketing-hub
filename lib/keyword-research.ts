import "server-only";
import { and, desc, eq, inArray, notInArray } from "drizzle-orm";
import { db, keywordResearch, keywordStats, rankKeywords, type Client, type KeywordResearch } from "./db";
import { aiJson, brandContext } from "./ai";
import { googleKeywordIdeas, googleAdsCurrency } from "./integrations/google";
import { dataforseoKeywordIdeas } from "./integrations/dataforseo";
import { getKeywordDataConfig } from "./keyword-data-config";
import { spentThisMonth, addSpend } from "./keyword-data";
import { LANGUAGES, plannerRefused, dataforseoReady } from "./keyword-data-math";
import { normKeyword } from "./rank-math";
import { missingProfile } from "./business-profile";
import {
  ideasFromPlanner, ideasFromDfs, plannerSeed, ideaRows, ideasForAi, cleanStrategy, cleanAiSeeds,
  IDEAS_PRICE_PER_REQUEST_USD, KEEP_SEARCHES, INTENT_LABEL, PAGE_TYPES, MAX_SEEDS,
  type ResearchInput, type IdeaRow, type KeywordStrategy, type AiSeeds,
} from "./keyword-research-math";

/** Where ideas can come from right now: Keyword Planner (free) and/or DataForSEO (paid, capped). */
export async function researchSources(c: Pick<Client, "googleAdsCustomerId">) {
  const cfg = await getKeywordDataConfig();
  const account = cfg.plannerCustomerId || c.googleAdsCustomerId?.replace(/\D/g, "") || "";
  return { cfg, account, dfs: dataforseoReady(cfg), ready: Boolean(account || dataforseoReady(cfg)) };
}

/**
 * Runs one search and saves it. Keyword Planner first; DataForSEO when Google refuses or no Ads account is set
 * (within the monthly DataForSEO limit). Nothing on the client's site or ads changes.
 */
export async function runResearch(c: Client, input: ResearchInput, o: { goal: string | null; userId: string | null; locationCode?: number; languageCode?: string }): Promise<KeywordResearch> {
  const { cfg, account, dfs } = await researchSources(c);
  if (!account && !dfs) throw new Error("No keyword data source yet. Link this client's Google Ads account, or set one in Settings → Connections → Keyword data (or connect DataForSEO there).");
  const locationCode = o.locationCode ?? cfg.locationCode, languageCode = LANGUAGES[o.languageCode ?? ""] ? o.languageCode! : cfg.languageCode;
  let ideas = null, source = "google_ads", currency: string | null = null, cost = 0, refused: string | null = null;
  if (account) {
    try {
      ideas = ideasFromPlanner(await googleKeywordIdeas(account, plannerSeed(input), locationCode, LANGUAGES[languageCode]?.googleId ?? 1000), input.seeds);
      currency = (await googleAdsCurrency(account)) || null;
    } catch (e) {
      if (!plannerRefused(e)) throw e;
      if (!dfs) throw new Error(`Google Ads won't give keyword ideas for account ${account}: Keyword Planner needs Basic or Standard API access. Or connect DataForSEO in Settings → Connections → Keyword data.`);
      refused = account;
    }
  }
  if (!ideas) {
    const spent = await spentThisMonth();
    if (spent.costUsd + IDEAS_PRICE_PER_REQUEST_USD > cfg.monthlyCapUsd) throw new Error(`Monthly DataForSEO limit of $${cfg.monthlyCapUsd} reached ($${spent.costUsd.toFixed(2)} spent). Raise it in Settings → Connections → Keyword data, or wait until next month.`);
    const r = await dataforseoKeywordIdeas({ login: cfg.dataforseoLogin, password: cfg.dataforseoPassword }, input, { locationCode, languageCode });
    await addSpend(r.cost, 0);
    ideas = ideasFromDfs(r.results, input.seeds);
    source = "dataforseo"; currency = "USD"; cost = r.cost;
  }
  const [row] = await db.insert(keywordResearch).values({ clientId: c.id, seeds: input.seeds, url: input.url, locationCode, languageCode, source, currency, ideas, goal: o.goal, costUsd: cost, createdBy: o.userId }).returning();
  // Keep the latest searches per client.
  const keep = await db.select({ id: keywordResearch.id }).from(keywordResearch).where(eq(keywordResearch.clientId, c.id)).orderBy(desc(keywordResearch.createdAt)).limit(KEEP_SEARCHES);
  await db.delete(keywordResearch).where(and(eq(keywordResearch.clientId, c.id), notInArray(keywordResearch.id, keep.map((k) => k.id)))).catch(() => undefined);
  return refused ? { ...row, source: `dataforseo (Google Ads refused Keyword Planner for ${refused})` } : row;
}

export async function listResearch(clientId: string) {
  return db.select({ id: keywordResearch.id, seeds: keywordResearch.seeds, url: keywordResearch.url, source: keywordResearch.source, createdAt: keywordResearch.createdAt, goal: keywordResearch.goal, hasStrategy: keywordResearch.strategy })
    .from(keywordResearch).where(eq(keywordResearch.clientId, clientId)).orderBy(desc(keywordResearch.createdAt)).limit(KEEP_SEARCHES);
}

export async function getResearch(clientId: string, id?: string | null) {
  const where = id ? and(eq(keywordResearch.clientId, clientId), eq(keywordResearch.id, id)) : eq(keywordResearch.clientId, clientId);
  const [row] = await db.select().from(keywordResearch).where(where).orderBy(desc(keywordResearch.createdAt)).limit(1);
  return row ?? null;
}

/** Ideas with the client's Search Console position, tracked flag, intent and opportunity score. */
export async function researchRows(clientId: string, ideas: KeywordResearch["ideas"]): Promise<IdeaRow[]> {
  const keys = ideas.map((i) => i.keyword);
  const [gsc, tracked] = keys.length ? await Promise.all([
    db.select({ query: keywordStats.query, position: keywordStats.position, clicks: keywordStats.clicks }).from(keywordStats).where(and(eq(keywordStats.clientId, clientId), inArray(keywordStats.query, keys))),
    db.select({ k: rankKeywords.keyword }).from(rankKeywords).where(and(eq(rankKeywords.clientId, clientId), inArray(rankKeywords.keyword, keys))),
  ]) : [[], []];
  const g = new Map<string, { position: number; clicks: number }>();
  for (const r of gsc) { const k = normKeyword(r.query), prev = g.get(k); if (!prev || r.clicks > prev.clicks) g.set(k, { position: r.position, clicks: r.clicks }); }
  return ideaRows(ideas, g, new Set(tracked.map((t) => t.k)));
}

/** The client's profile in a form the AI can plan with, plus what is missing from it. */
function businessBrief(c: Client, goal: string | null) {
  const missing = missingProfile(c.businessProfile).map((f) => f.label);
  return {
    missing,
    text: `${brandContext(c)}${goal ? `\nGoal for this keyword research: ${goal}` : ""}${missing.length ? `\nProfile fields still empty (do not guess them; say what they would change): ${missing.join(", ")}` : ""}`,
  };
}

/** Top Search Console queries: what Google already connects the site with. */
async function knownQueries(clientId: string) {
  const rows = await db.select({ q: keywordStats.query, clicks: keywordStats.clicks, impressions: keywordStats.impressions, position: keywordStats.position }).from(keywordStats).where(eq(keywordStats.clientId, clientId)).orderBy(desc(keywordStats.impressions)).limit(40);
  return rows.map((r) => `${r.q} | ${r.impressions} impr | ${r.clicks} clicks | pos ${r.position.toFixed(1)}`).join("\n");
}

const INTENTS = Object.entries(INTENT_LABEL).map(([k, v]) => `${k} (${v})`).join(", ");

/** AI reads the business profile and goal, and suggests seed keywords across intents. Costs one AI call; no keyword data spend. */
export async function suggestSeeds(c: Client, goal: string | null): Promise<AiSeeds & { missing: string[] }> {
  const brief = businessBrief(c, goal);
  const tracked = await db.select({ k: rankKeywords.keyword }).from(rankKeywords).where(eq(rankKeywords.clientId, c.id)).limit(60);
  const raw = await aiJson<unknown>(
    `You are a senior SEO strategist planning keyword research for one business. Suggest exactly ${MAX_SEEDS} short seed keywords (1-4 words, the way real customers type them into Google in the business's market and language) that a keyword tool will expand into ideas.
Rules: only about what the business actually sells and where it sells it; cover the buying journey across intents (${INTENTS}), weighted toward the goal and the main conversion action; include the market/city when the business is local; no brand names of competitors; no keywords the profile says to avoid; avoid near-duplicates.
Return JSON {"seeds":[{"keyword":"...","intent":"buy|local|compare|learn|general","why":"one short reason tied to the business"}],"note":"one sentence on the angle you chose, and what a missing profile field would change (if any)"}.`,
    `${brief.text}\n\nAlready tracked keywords: ${tracked.map((t) => t.k).join(", ") || "none"}\n\nTop Search Console queries (query | impressions | clicks | position):\n${await knownQueries(c.id) || "none yet"}`,
    1500,
  );
  return { ...cleanAiSeeds(raw), missing: brief.missing };
}

/**
 * AI keyword strategy from a saved search: topic clusters by intent, each mapped to one page (new or an existing one),
 * with priority, quick wins and keywords to skip. Only keywords from the research can appear, with their real volumes.
 */
export async function buildStrategy(c: Client, research: KeywordResearch): Promise<KeywordStrategy> {
  const brief = businessBrief(c, research.goal);
  const rows = ideasForAi(await researchRows(c.id, research.ideas));
  if (!rows.length) throw new Error("This search has no keywords with search volume to plan with. Try broader seeds.");
  const list = rows.map((r) => `${r.keyword} | ${r.searches ?? "?"} | ${r.intent} | ${r.position ?? "-"}${r.tracked ? " | tracked" : ""}`).join("\n");
  const raw = await aiJson<unknown>(
    `You are a senior SEO strategist. Turn keyword research into a practical plan for this business. Use ONLY keywords from the list, spelled exactly as given; never invent keywords or numbers.
Steps: 1) Drop keywords the business can't serve (wrong product, market, competitor brand, job seekers, free/DIY when they sell a service) into "skipped" with a short reason. 2) Group the rest into topic clusters by search intent (${INTENTS}): one cluster = one page that should rank for all its keywords, and keywords with different intent never share a cluster. 3) Map each cluster to a page type (${PAGE_TYPES.join(", ")}): buy → service/product/category page, local → location page, compare → comparison page, learn → article or faq. If the client already ranks for the cluster's keywords and you know the page from the profile or site, set "page" to that URL on the client's site; otherwise leave it empty (a new page). 4) Priority 1 = do this month (matches the goal and the main conversion action, buying or local intent, realistic), 2 = next, 3 = later. 5) quickWins = keywords at position 4-20 worth pushing now. 6) gaps = up to 5 short notes on what's missing (topics the business sells with no keywords here, or profile fields that would sharpen the plan).
Return JSON {"summary":"3-4 plain sentences: the strategy and why it fits the goal","clusters":[{"name":"short topic name","intent":"buy|local|compare|learn|general","pageType":"...","page":"","priority":1,"why":"one sentence","keywords":["..."]}],"quickWins":["..."],"skipped":[{"keyword":"...","why":"..."}],"gaps":["..."]}. At most 15 clusters, most valuable first.`,
    `${brief.text}\n\nResearch seeds: ${research.seeds.join(", ") || "-"}${research.url ? `\nResearch page: ${research.url}` : ""}\n\nKeywords (keyword | monthly searches | rule-based intent | client's Google position | tracked):\n${list}`,
    6000, { timeoutMs: 180000 },
  );
  const strategy = cleanStrategy(raw, research.ideas, c.website, brief.missing);
  if (!strategy.clusters.length) throw new Error("The AI didn't return a usable plan for these keywords. Try again, or run a broader search first.");
  await db.update(keywordResearch).set({ strategy }).where(eq(keywordResearch.id, research.id));
  return strategy;
}
