import "server-only";
import { foldSections } from "./gsc-sync-math";
import { adviceOf } from "./advice";
import { and, desc, eq, inArray, notInArray } from "drizzle-orm";
import { createHash } from "node:crypto";
import { db, settings, keywordResearch, keywordStats, pageStats, rankKeywords, type Client, type KeywordResearch } from "./db";
import { aiJson, brandContext } from "./ai";
import { getAiProviders, providerReady } from "./service-config";
import { googleKeywordIdeas, googleAdsCurrency, googleKeywordVolumes, gscQuery } from "./integrations/google";
import { daysAgo } from "./dates";
import { dataforseoKeywordIdeas } from "./integrations/dataforseo";
import { getKeywordDataConfig } from "./keyword-data-config";
import { spentThisMonth, addSpend, saveVolumes } from "./keyword-data";
import { LANGUAGES, plannerRefused, dataforseoReady, parseVolumes, hostOf } from "./keyword-data-math";
import { normKeyword } from "./rank-math";
import type { SeedBatch } from "./seo-seed-rules";
import { missingProfile } from "./business-profile";
import {
  ideasFromPlanner, ideasFromDfs, plannerSeed, ideaRows, ideasForAi, cleanStrategy, cleanAiSeeds, gscByQuery, gscQueryPattern, gscExtraQueries, gscSeeds, goalTerms, combineSeeds, brandTerms, goalNeedsShort, cleanShortGoal, goalSummary, searchesOrEstimate, keywordIntent, COMMERCIAL_INTENTS,
  IDEAS_PRICE_PER_REQUEST_USD, KEEP_SEARCHES, INTENT_LABEL, PAGE_TYPES, MAX_SEEDS, MAX_IDEAS, GSC_DAYS, GSC_LABEL,
  type ResearchInput, type SeedOrigin, type IdeaRow, type KeywordStrategy, type AiSeeds, type Idea, type GscInfo, type GscLike, type GscQueryPageRow,
} from "./keyword-research-math";

/** Where ideas can come from right now: Keyword Planner (free) and/or DataForSEO (paid, capped). */
export async function researchSources(c: Pick<Client, "googleAdsCustomerId">) {
  const cfg = await getKeywordDataConfig();
  const account = cfg.plannerCustomerId || c.googleAdsCustomerId?.replace(/\D/g, "") || "";
  return { cfg, account, dfs: dataforseoReady(cfg), ready: Boolean(account || dataforseoReady(cfg)) };
}
export const gscOn = (c: Pick<Client, "gscSiteUrl">) => Boolean(c.gscSiteUrl);

/** Search Console query × page rows for the research (last 90 days): queries with a seed word, or the given page of the client's site. */
async function researchGsc(c: Client, input: ResearchInput): Promise<Map<string, GscInfo>> {
  if (!c.gscSiteUrl) return new Map();
  const pattern = gscQueryPattern(input.seeds);
  const ownPage = !input.seeds.length && input.url && hostOf(input.url) === hostOf(c.website) ? input.url : null;
  const filters = [
    ...(pattern ? [{ dimension: "query" as const, operator: "includingRegex" as const, expression: pattern }] : []),
    ...(ownPage ? [{ dimension: "page" as const, operator: "equals" as const, expression: ownPage }] : []),
  ];
  // A competitor's page with no seeds: Search Console has nothing to say about it.
  if (!filters.length && input.url) return new Map();
  const rows = await gscQuery(c.gscSiteUrl, { startDate: daysAgo(GSC_DAYS + 3), endDate: daysAgo(3), dimensions: ["query", "page"], rowLimit: 25000, ...(filters.length ? { dimensionFilterGroups: [{ groupType: "and", filters }] } : {}) });
  return gscByQuery(foldSections(rows, 1) as GscQueryPageRow[]);
}

/**
 * Runs one search and saves it. Keyword Planner first; DataForSEO when Google refuses or no Ads account is set
 * (within the monthly DataForSEO limit). Nothing on the client's site or ads changes.
 */
export async function runResearch(c: Client, input: ResearchInput, o: { goal: string | null; userId: string | null; locationCode?: number; languageCode?: string; useGsc?: boolean; seedOrigin?: Record<string, SeedOrigin> }): Promise<KeywordResearch & { gscNote?: string }> {
  const { cfg, account, dfs } = await researchSources(c);
  const useGsc = o.useGsc !== false && gscOn(c);
  if (!account && !dfs && !useGsc) throw new Error("No keyword data source yet. Connect Search Console or link Google Ads in Client setup, or set a Keyword Planner account / DataForSEO in Settings → Connections → Keyword data.");
  const locationCode = o.locationCode ?? cfg.locationCode, languageCode = LANGUAGES[o.languageCode ?? ""] ? o.languageCode! : cfg.languageCode;
  let ideas: Idea[] | null = null, source = "google_ads", currency: string | null = null, cost = 0, refused: string | null = null, gscNote: string | undefined;
  // Search Console first: free, and it is the client's own real searches and pages.
  const gsc = useGsc ? await researchGsc(c, input).catch((e) => { gscNote = `Search Console couldn't be read (${e instanceof Error ? e.message.slice(0, 120) : "error"}).`; return new Map<string, GscInfo>(); }) : new Map<string, GscInfo>();
  if (!account && !dfs) { ideas = []; source = "search_console"; }
  else if (account) {
    try {
      ideas = ideasFromPlanner(await googleKeywordIdeas(account, plannerSeed(input), locationCode, LANGUAGES[languageCode]?.googleId ?? 1000), input.seeds);
      currency = (await googleAdsCurrency(account)) || null;
    } catch (e) {
      if (!plannerRefused(e)) throw e;
      if (!dfs) throw new Error(`Google Ads won't give keyword ideas for account ${account}: Keyword Planner needs Basic or Standard API access. Or connect DataForSEO in Settings → Connections → Keyword data.`);
      refused = account;
    }
  }
  if (!ideas && dfs) {
    const spent = await spentThisMonth();
    if (spent.costUsd + IDEAS_PRICE_PER_REQUEST_USD > cfg.monthlyCapUsd) throw new Error(`Monthly DataForSEO limit of $${cfg.monthlyCapUsd} reached ($${spent.costUsd.toFixed(2)} spent). Raise it in Settings → Connections → Keyword data, or wait until next month.`);
    const r = await dataforseoKeywordIdeas({ login: cfg.dataforseoLogin, password: cfg.dataforseoPassword }, input, { locationCode, languageCode });
    await addSpend(r.cost, 0);
    ideas = ideasFromDfs(r.results, input.seeds);
    source = "dataforseo"; currency = "USD"; cost = r.cost;
  }
  ideas ??= [];
  // Search Console queries the keyword tool didn't suggest: add them, with Keyword Planner volumes when available (free).
  const extra = gscExtraQueries(gsc, new Set(ideas.map((i) => i.keyword)));
  if (extra.length) {
    let vols: Idea[] | null = null;
    if (account && !refused) vols = await googleKeywordVolumes(account, extra, locationCode, LANGUAGES[languageCode]?.googleId ?? 1000).then((r) => parseVolumes(r, extra, normKeyword)).catch(() => null);
    ideas = [...ideas, ...(vols ?? extra.map((keyword) => ({ keyword, searches: null, competition: null, competitionIndex: null, lowBid: null, highBid: null, trend: [] })))];
  }
  if (!ideas.length && source === "search_console") throw new Error(gscNote ?? "Search Console has no queries with these words in the last 90 days. Try broader seeds, or connect Google Ads / DataForSEO for new keyword ideas.");
  const gscRecord = useGsc && !gscNote ? Object.fromEntries(ideas.flatMap((i) => gsc.has(i.keyword) ? [[i.keyword, gsc.get(i.keyword)!]] : [])) : null;
  const [row] = await db.insert(keywordResearch).values({ clientId: c.id, seeds: input.seeds, url: input.url, locationCode, languageCode, source, currency, ideas, gsc: gscRecord, seedOrigin: o.seedOrigin ?? {}, goal: o.goal, costUsd: cost, createdBy: o.userId }).returning();
  await keepLatest(c.id);
  return { ...row, ...(refused ? { source: `dataforseo (Google Ads refused Keyword Planner for ${refused})` } : {}), gscNote };
}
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
  const { cfg, account } = await researchSources(c);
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

export async function listResearch(clientId: string) {
  return db.select({ id: keywordResearch.id, seeds: keywordResearch.seeds, url: keywordResearch.url, source: keywordResearch.source, createdAt: keywordResearch.createdAt, goal: keywordResearch.goal, hasStrategy: keywordResearch.strategy })
    .from(keywordResearch).where(eq(keywordResearch.clientId, clientId)).orderBy(desc(keywordResearch.createdAt)).limit(KEEP_SEARCHES);
}

export async function getResearch(clientId: string, id?: string | null) {
  const where = id ? and(eq(keywordResearch.clientId, clientId), eq(keywordResearch.id, id)) : eq(keywordResearch.clientId, clientId);
  const [row] = await db.select().from(keywordResearch).where(where).orderBy(desc(keywordResearch.createdAt)).limit(1);
  return row ?? null;
}

/**
 * Ideas with Search Console data (the search's 90-day snapshot with pages; older searches fall back to the latest
 * per-query totals), tracked flag, intent, goal fit and opportunity score.
 */
export async function researchRows(c: Client, research: Pick<KeywordResearch, "ideas" | "gsc" | "goal" | "strategy">): Promise<IdeaRow[]> {
  const clientId = c.id, ideas = research.ideas, keys = ideas.map((i) => i.keyword);
  const [gsc, tracked] = keys.length ? await Promise.all([
    db.select({ query: keywordStats.query, position: keywordStats.position, clicks: keywordStats.clicks, impressions: keywordStats.impressions, ctr: keywordStats.ctr }).from(keywordStats).where(and(eq(keywordStats.clientId, clientId), inArray(keywordStats.query, keys))),
    db.select({ k: rankKeywords.keyword }).from(rankKeywords).where(and(eq(rankKeywords.clientId, clientId), inArray(rankKeywords.keyword, keys))),
  ]) : [[], []];
  const g = new Map<string, GscLike>(research.gsc ? Object.entries(research.gsc) : []);
  if (!research.gsc) for (const r of gsc) { const k = normKeyword(r.query), prev = g.get(k); if (!prev || r.clicks > prev.clicks) g.set(k, { position: r.position, clicks: r.clicks, impressions: r.impressions, ctr: Math.round(r.ctr * 10) / 10 }); }
  return ideaRows(ideas, g, new Set(tracked.map((t) => t.k)), goalTerms(research.goal), researchBrands(c, research));
}
/** Own brand (name, website) and other brands (profile competitors, plus brands the AI spotted when it built the plan). */
export const researchBrands = (c: Client, research: Pick<KeywordResearch, "strategy">) =>
  brandTerms({ name: c.name, website: c.website, competitors: c.businessProfile?.competitors }, research.strategy?.brands ?? []);

/** The client's profile in a form the AI can plan with, plus what is missing from it. */
function businessBrief(c: Client, goal: string | null) {
  const missing = missingProfile(c.businessProfile).map((f) => f.label);
  return {
    missing,
    text: `${brandContext(c)}${goal ? `\nGoal for this keyword research: ${goal}` : ""}${missing.length ? `\nProfile fields still empty (do not guess them; say what they would change): ${missing.join(", ")}` : ""}`,
  };
}

/** Top Search Console queries: what Google already connects the site with. */
async function topQueries(clientId: string, limit: number) {
  return db.select({ query: keywordStats.query, clicks: keywordStats.clicks, impressions: keywordStats.impressions, position: keywordStats.position }).from(keywordStats).where(eq(keywordStats.clientId, clientId)).orderBy(desc(keywordStats.impressions)).limit(limit);
}
async function knownQueries(clientId: string) {
  const rows = await topQueries(clientId, 150);
  return rows.map((r) => { const intent = keywordIntent(r.query); return `${r.query} | ${r.impressions} impr | ${r.clicks} clicks | pos ${r.position.toFixed(1)} | ${COMMERCIAL_INTENTS.includes(intent) ? "commercial" : intent}`; }).join("\n");
}

/** Seed keywords from the client's own Search Console queries (no AI, no cost): commercial and goal-matching first. */
export async function searchConsoleSeeds(c: Client, goal: string | null) {
  if (!c.gscSiteUrl) throw new Error("Connect Search Console for this client first (Client setup → Channels).");
  const rows = await topQueries(c.id, 1000);
  if (!rows.length) throw new Error("No Search Console queries saved yet. They load with the next daily sync.");
  return gscSeeds(rows, goal);
}

const INTENTS = Object.entries(INTENT_LABEL).map(([k, v]) => `${k} (${v})`).join(", ");

/** AI reads the business profile and goal, and suggests seed keywords across intents. Costs one AI call; no keyword data spend. */
export async function suggestSeeds(c: Client, goal: string | null): Promise<AiSeeds & { missing: string[] }> {
  const brief = businessBrief(c, goal);
  const tracked = await db.select({ k: rankKeywords.keyword }).from(rankKeywords).where(eq(rankKeywords.clientId, c.id)).limit(60);
  const raw = await aiJson<unknown>(
    `You are a senior SEO strategist planning keyword research for one business. Suggest exactly ${MAX_SEEDS} short seed keywords (1-4 words, the way real customers type them into Google in the business's market and language) that a keyword tool will expand into ideas.
Rules: GROUND THEM IN SEARCH CONSOLE: when the site's real queries are listed, at least half of the seeds should be (or be the head term of) real commercial queries there, so the research builds on what Google already connects with the site; the rest fill gaps the business sells but has no queries for yet. THE GOAL DECIDES: if a goal is given, every seed must serve it (product line, market, customer type it names). COMMERCIAL KEYWORDS FIRST: at least 8 of the ${MAX_SEEDS} must be commercial (buy, local or compare intent: product/service + price, cost, supplier, manufacturer, dealer, wholesale, online, near me, in <city>, best, vs) and at most 2 informational (learn); only about what the business actually sells and where it sells it, weighted toward the goal and the main conversion action; include the market/city when the business is local; no brand names of competitors; no keywords the profile says to avoid; avoid near-duplicates.
List the seeds commercial first. Return JSON {"seeds":[{"keyword":"...","intent":"buy|local|compare|learn|general","why":"one short reason tied to the business"}],"note":"one sentence on the angle you chose, and what a missing profile field would change (if any)"}.`,
    `${brief.text}\n\nAlready tracked keywords: ${tracked.map((t) => t.k).join(", ") || "none"}\n\nThe site's real Search Console queries, most impressions first (query | impressions | clicks | position | intent):\n${await knownQueries(c.id) || "none yet (Search Console not connected or not synced)"}`,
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
  const rows = ideasForAi(await researchRows(c, research));
  if (!rows.length) throw new Error("This search has no keywords with search volume to plan with. Try broader seeds.");
  const path = (u: string | null) => u ? u.replace(/^https?:\/\/[^/]+/, "") || "/" : "-";
  const list = rows.map((r) => `${r.keyword} | ${r.searches ?? (r.estimated ? `~${searchesOrEstimate(null, r.gsc)}` : "?")} | ${r.intent} | ${r.commercial ? "commercial" : "informational"} | ${r.goalFit ? "goal" : "-"} | ${r.brand === "own" ? "own" : r.brand === "competitor" ? `other: ${r.brandName}` : "-"} | ${r.position ?? (r.gsc ? "too little data" : "-")} | ${path(r.page)} | ${GSC_LABEL[r.gscStatus]}${r.tracked ? " | tracked" : ""}`).join("\n");
  const pages = await db.select({ page: pageStats.page, clicks: pageStats.clicks, impressions: pageStats.impressions }).from(pageStats).where(eq(pageStats.clientId, c.id)).orderBy(desc(pageStats.impressions)).limit(50);
  const raw = await aiJson<unknown>(
    `You are a senior SEO strategist. Turn keyword research into a practical plan for this business. COMMERCIAL KEYWORDS ARE THE PRIORITY: the plan exists to bring enquiries and sales, so pages for buying, local and comparing searches come first, and informational content only supports them. Use ONLY keywords from the list, spelled exactly as given; never invent keywords or numbers.
Steps: 1) Drop keywords the business can't serve (wrong product, market, competitor brand, job seekers, free/DIY when they sell a service) into "skipped" with a short reason. 2) Group the rest into topic clusters by search intent (${INTENTS}): one cluster = one page that should rank for all its keywords, and keywords with different intent never share a cluster. 3) Map each cluster to a page type (${PAGE_TYPES.join(", ")}): buy → service/product/category page, local → location page, compare → comparison page, learn → article or faq. PAGE MAPPING FROM SEARCH CONSOLE: each keyword shows the client's page Google already ranks for it. If a cluster's keywords already rank with one page, set "page" to that full URL (improve it, don't create a duplicate); pick from the site's pages list when one clearly fits; otherwise leave it empty (a new page). Never put keywords of different intent on one page. Keywords marked "Split across pages" need one chosen page: say which in "why". 4) Priority 1 = do this month: ONLY commercial clusters (buy, local, compare, or keywords marked commercial) that serve the goal (keywords marked "goal" first) and the main conversion action. 2 = next (remaining commercial clusters, and at most 2 articles that directly feed a priority-1 page). 3 = later (other informational topics). List clusters commercial first. 5) quickWins = commercial keywords at position 4-20 worth pushing now (informational ones only if there are no commercial ones). 6) gaps = up to 5 short notes on what's missing (topics the business sells with no keywords here, or profile fields that would sharpen the plan).
Return JSON {"summary":"3-4 plain sentences: the strategy and why it fits the goal","clusters":[{"name":"short topic name","intent":"buy|local|compare|learn|general","pageType":"...","page":"","priority":1,"why":"one sentence","keywords":["..."]}],"quickWins":["..."],"skipped":[{"keyword":"...","why":"..."}],"gaps":["..."],"brands":["..."]}. brands = names of OTHER companies' brands that appear in the keywords (competitors, big consumer brands, marketplaces), lowercase, not the client's own brand; empty if none. At most 15 clusters, most valuable first.`,
    `${brief.text}\n\nResearch seeds: ${research.seeds.join(", ") || "-"}${research.url ? `\nResearch page: ${research.url}` : ""}\n\nKeywords, commercial first (keyword | monthly searches, ~ = estimated from Search Console impressions | rule-based intent | commercial? | matches goal? | brand (own / other: name) | client's Google position | client's ranking page | Search Console status | tracked):\n${list}\n\nThe site's pages in Search Console (path | clicks | impressions):\n${pages.map((p) => `${p.page} | ${p.clicks} | ${p.impressions}`).join("\n") || "none"}`,
    6000, { timeoutMs: 180000 },
  );
  const strategy = cleanStrategy(raw, research.ideas, c.website, brief.missing, new Date(), new Map(Object.entries(research.gsc ?? {})));
  const advice = await adviceOf(c.id);
  strategy.quickWins = strategy.quickWins.filter((k) => !advice.keyword(k));
  if (!strategy.clusters.length) throw new Error("The AI didn't return a usable plan for these keywords. Try again, or run a broader search first.");
  await db.update(keywordResearch).set({ strategy }).where(eq(keywordResearch.id, research.id));
  return strategy;
}

export async function aiReady() {
  const { enabled, providers } = await getAiProviders().catch(() => ({ enabled: false, providers: [] }));
  return enabled && providers.some(providerReady);
}

/**
 * The whole research in one go, built around the goal:
 * 1. Seeds: typed ones, or picked automatically from the site's real Search Console queries (commercial and goal-matching
 *    first) plus the AI's reading of the business profile for what Search Console doesn't cover.
 * 2. Keyword ideas (Keyword Planner / DataForSEO) merged with the site's own Search Console queries and pages.
 * 3. The plan: commercial pages first, each mapped to the page that already ranks or a new one.
 * Steps 1 and 3 fall back gracefully; the notes say what was skipped and why.
 */
/**
 * A long goal (e.g. the profile's full marketing goals) as one crisp line for the research: what to grow, for whom, where.
 * AI writes it once per goal text (cached in settings); rule-based summary when AI is off or fails. The full profile goals
 * still reach every AI prompt through the business brief, so exclusions and secondary lines aren't lost.
 */
export async function shortGoal(c: Client, text: string | null | undefined): Promise<string | null> {
  const t = String(text ?? "").trim();
  if (!t) return null;
  if (!goalNeedsShort(t)) return t;
  const key = `kw-goal:${createHash("sha256").update(t).digest("hex").slice(0, 24)}`;
  const [hit] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).catch(() => []);
  if (hit?.value) return hit.value;
  if (!(await aiReady())) return goalSummary(t);
  const goal = await aiJson<{ goal?: string }>(
    `You turn a client's marketing goals into ONE short keyword-research goal for an SEO tool's goal field. Say what to grow, for which customers and where (if a market is named): the main product or service only. At most 12 words and 80 characters, plain English, no dates, no who-confirmed-it, no "do not" clauses, no secondary offerings, no full stop. Example: "White-label packaged drinking water for businesses". Return JSON {"goal":"..."}.`,
    `Business: ${c.name}${c.industry ? ` (${c.industry})` : ""}\nGoals: ${t}`, 200, { timeoutMs: 20000 },
  ).then((r) => cleanShortGoal(r, t)).catch(() => goalSummary(t));
  await db.insert(settings).values({ key, value: goal }).onConflictDoUpdate({ target: settings.key, set: { value: goal } }).catch(() => {});
  return goal;
}

export async function researchFor(c: Client, o: { goal: string | null; seeds: string[]; url: string | null; userId: string | null; locationCode?: number; languageCode?: string }) {
  const notes: string[] = [];
  const goal = await shortGoal(c, o.goal || c.goals);
  const ai = await aiReady();
  let seeds = o.seeds, seedOrigin: Record<string, SeedOrigin> = Object.fromEntries(seeds.map((k) => [k, "you" as const]));
  if (!seeds.length && !o.url) {
    const fromGsc = c.gscSiteUrl ? await searchConsoleSeeds(c, goal).then((r) => r.map((x) => x.keyword)).catch(() => []) : [];
    const fromAi = ai ? await suggestSeeds(c, goal).then((r) => r.seeds.map((x) => x.keyword)).catch((e) => { notes.push(`AI seeds skipped (${e instanceof Error ? e.message.slice(0, 120) : "error"}).`); return []; }) : [];
    const picked = combineSeeds(fromGsc, fromAi);
    if (!picked.length) throw new Error(`Couldn't pick seed keywords automatically${!c.gscSiteUrl ? " (Search Console isn't connected)" : ""}${!ai ? " (AI isn't set up)" : ""}. Type a few under “Choose seeds yourself”, or fill in “What you sell” in the business profile.`);
    seeds = picked.map((p) => p.keyword);
    seedOrigin = Object.fromEntries(picked.map((p) => [p.keyword, p.from]));
  }
  const research = await runResearch(c, { seeds, url: o.url }, { goal, userId: o.userId, locationCode: o.locationCode, languageCode: o.languageCode, seedOrigin });
  if (research.gscNote) notes.push(research.gscNote);
  let strategy: KeywordStrategy | null = null;
  if (!ai) notes.push("The plan needs AI: add an AI provider in Settings to get it.");
  else if (research.ideas.length) strategy = await buildStrategy(c, research).catch((e) => { notes.push(`The plan couldn't be built this time (${e instanceof Error ? e.message.slice(0, 160) : "error"}). Use “Rebuild plan” to try again.`); return null; });
  return { research, strategy, notes };
}
