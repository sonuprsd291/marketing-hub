import "server-only";
import { trackedNow } from "./tracked-keywords";
import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { db, clients, rankKeywords, rankHistory, keywordStats, keywordVolumes, serpRanks, serpResults, apiSpend, settings, type Client } from "./db";
import { serpDomains } from "./seo-insights-math";
import { googleKeywordVolumes } from "./integrations/google";
import { dataforseoPostSerp, dataforseoReady, dataforseoSerpResult, dataforseoVolumes, type DfsLogin } from "./integrations/dataforseo";
import { getKeywordDataConfig } from "./keyword-data-config";
import { normKeyword } from "./rank-math";
import { today } from "./dates";
import { getSchedule } from "./tool-schedules";
import { dueSince, scheduleText } from "./tool-schedule-rules";
import { LANGUAGES, parseVolumes, parseDfsVolumes, dfsKeywordOk, plannerRefused, VOLUME_PRICE_PER_REQUEST_USD, staleKeywords, volumeGaps, mergeVolumes, checksAllowed, dueLiveChecks, serpTag, parseSerpTag, sitePosition, serpFeatures, LOCATIONS, dataforseoReady as dfsConfigured, monthKey, type KeywordDataConfig, type Volume } from "./keyword-data-math";

const DFS = "dataforseo";
export const login = (c: KeywordDataConfig): DfsLogin => ({ login: c.dataforseoLogin, password: c.dataforseoPassword });
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);

// ─── Search volume (Google Ads Keyword Planner, free) ───
/** Tracked keywords plus the Search Console queries most likely to be suggested. */
async function wantedKeywords(clientId: string) {
  const [tracked, queries] = await Promise.all([
    db.select({ k: rankKeywords.keyword }).from(rankKeywords).where(eq(rankKeywords.clientId, clientId)),
    db.select({ q: keywordStats.query }).from(keywordStats).where(and(eq(keywordStats.clientId, clientId), gte(keywordStats.impressions, 30))).orderBy(desc(keywordStats.impressions)).limit(300),
  ]);
  return [...tracked.map((r) => r.k), ...queries.map((r) => normKeyword(r.q))].filter((k) => k.length >= 2 && k.length <= 80 && k.split(" ").length <= 10);
}

/** Google's own refusal, explained: what to fix, and whether DataForSEO can stand in. */
const plannerHelp = (account: string) =>
  `Google Ads won't give search volumes for account ${account}. Google only allows Keyword Planner with Basic or Standard API access (set in Google Cloud Console for the Hub's Cloud project); Explorer access isn't enough. Or connect DataForSEO in Settings → Connections → Keyword data to get volumes from there instead (about $0.08 per 1,000 keywords).`;

/**
 * Fills in monthly searches for keywords that have none or are 4+ weeks old.
 * Google Ads Keyword Planner first (free). DataForSEO when Google refuses, or when no Ads account is set and DataForSEO is connected (within the monthly limit).
 * Null = no source to ask.
 */
export async function refreshVolumes(c: Pick<Client, "id" | "googleAdsCustomerId">, only?: string[]) {
  const cfg = await getKeywordDataConfig();
  const account = cfg.plannerCustomerId || c.googleAdsCustomerId?.replace(/\D/g, "") || "";
  const dfsOn = dfsConfigured(cfg);
  if (!account && !dfsOn) return null;
  const wanted = only ?? await wantedKeywords(c.id);
  if (!wanted.length) return "0 keywords";
  const saved = await db.select({ keyword: keywordVolumes.keyword, updatedAt: keywordVolumes.updatedAt }).from(keywordVolumes).where(and(eq(keywordVolumes.clientId, c.id), inArray(keywordVolumes.keyword, wanted)));
  const stale = staleKeywords(wanted, saved, new Date());
  if (!stale.length) return "search volumes up to date";
  let rows: Volume[] | null = null, source = "Google Ads";
  if (account) {
    try { rows = parseVolumes(await googleKeywordVolumes(account, stale, cfg.locationCode, LANGUAGES[cfg.languageCode]?.googleId ?? 1000), stale, normKeyword); }
    catch (e) { if (!plannerRefused(e)) throw e; if (!dfsOn) throw new Error(plannerHelp(account)); }
  }
  let filled = 0;
  if (rows && dfsOn) {
    // Google Ads gives no figure for rare or specific phrases; DataForSEO usually has one. Within the monthly limit only.
    const gaps = volumeGaps(rows, stale).filter(dfsKeywordOk);
    const spent = await spentThisMonth();
    if (gaps.length && spent.costUsd + Math.ceil(gaps.length / 1000) * VOLUME_PRICE_PER_REQUEST_USD <= cfg.monthlyCapUsd) {
      try {
        const r = await dataforseoVolumes(login(cfg), gaps, cfg);
        await addSpend(r.cost, 0);
        const m = mergeVolumes(rows, parseDfsVolumes(r.results, gaps, normKeyword));
        rows = m.rows; filled = m.filled.length;
        if (m.filled.length) await saveVolumes(c.id, rows.filter((v) => m.filled.includes(v.keyword)), "dataforseo");
        rows = rows.filter((v) => !m.filled.includes(v.keyword));
      } catch { /* Google's figures still count */ }
    }
  }
  if (!rows) {
    const spent = await spentThisMonth();
    const estimate = Math.ceil(stale.length / 1000) * VOLUME_PRICE_PER_REQUEST_USD;
    if (spent.costUsd + estimate > cfg.monthlyCapUsd) throw new Error(`Monthly DataForSEO limit of $${cfg.monthlyCapUsd} reached ($${spent.costUsd.toFixed(2)} spent), so search volumes wait until next month or a higher limit.`);
    const ok = stale.filter(dfsKeywordOk);
    const r = ok.length ? await dataforseoVolumes(login(cfg), ok, cfg) : { results: [], cost: 0 };
    await addSpend(r.cost, 0);
    rows = parseDfsVolumes(r.results, stale, normKeyword);
    source = "DataForSEO";
  }
  const stored = await saveVolumes(c.id, rows, source === "DataForSEO" ? "dataforseo" : "google_ads");
  return `${stored + filled} search volume${stored + filled === 1 ? "" : "s"} updated from ${source}${source === "DataForSEO" && account ? " (Google Ads refused Keyword Planner)" : ""}${filled ? ` (${filled} filled in from DataForSEO where Google Ads had no figure)` : ""}`;
}

/** Stores volumes (newest wins), noting where they came from. */
export async function saveVolumes(clientId: string, rows: Volume[], source: string) {
  const values = rows.map((v) => ({ clientId, keyword: v.keyword, searches: v.searches, competition: v.competition, competitionIndex: v.competitionIndex, lowBid: v.lowBid, highBid: v.highBid, trend: v.trend, source, updatedAt: new Date() }));
  for (let i = 0; i < values.length; i += 500) {
    await db.insert(keywordVolumes).values(values.slice(i, i + 500)).onConflictDoUpdate({
      target: [keywordVolumes.clientId, keywordVolumes.keyword],
      set: { searches: sql`excluded.searches`, competition: sql`excluded.competition`, competitionIndex: sql`excluded.competition_index`, lowBid: sql`excluded.low_bid`, highBid: sql`excluded.high_bid`, trend: sql`excluded.trend`, source: sql`excluded.source`, updatedAt: sql`excluded.updated_at` },
    });
  }
  return values.length;
}

/**
 * Volumes for any keywords, tracked or not: missing or 4+ week old ones are fetched (Keyword Planner free,
 * else DataForSEO within the monthly limit). Returns what is stored afterwards, plus a note on the fetch.
 */
export async function lookupVolumes(c: Pick<Client, "id" | "googleAdsCustomerId">, keywords: string[], fetch = true) {
  const list = [...new Set(keywords.map(normKeyword).filter((k) => k.length >= 2 && k.length <= 80))].slice(0, 1000);
  let note: string | null = null, error: string | null = null;
  if (fetch && list.length) {
    try {
      note = await refreshVolumes(c, list);
      if (note === null) error = "No volume source is connected. Link a Google Ads account or DataForSEO in Settings → Connections → Keyword data, or upload a Keyword Planner file in Search terms → Search volumes.";
    } catch (e) { error = (e instanceof Error ? e.message : String(e)).slice(0, 600); }
  }
  return { keywords: list, volumes: await volumesFor(c.id, list), note, error };
}

export async function volumesFor(clientId: string, keywords: string[]): Promise<Map<string, Volume & { source: string | null; updatedAt: Date }>> {
  if (!keywords.length) return new Map();
  const rows = await db.select().from(keywordVolumes).where(and(eq(keywordVolumes.clientId, clientId), inArray(keywordVolumes.keyword, keywords)));
  return new Map(rows.map((r) => [r.keyword, { keyword: r.keyword, searches: r.searches, competition: r.competition as Volume["competition"], competitionIndex: r.competitionIndex, lowBid: r.lowBid, highBid: r.highBid, trend: r.trend, source: r.source, updatedAt: r.updatedAt }]));
}

// ─── Spend ──────────────────────────────────────────────
export async function spentThisMonth(provider = DFS) {
  const [r] = await db.select({ cost: apiSpend.costUsd, calls: apiSpend.calls }).from(apiSpend).where(and(eq(apiSpend.provider, provider), eq(apiSpend.month, monthKey(new Date()))));
  return { costUsd: r?.cost ?? 0, calls: r?.calls ?? 0 };
}
export async function addSpend(costUsd: number, calls: number, provider = DFS) {
  await db.insert(apiSpend).values({ provider, month: monthKey(new Date()), costUsd, calls }).onConflictDoUpdate({
    target: [apiSpend.provider, apiSpend.month], set: { costUsd: sql`${apiSpend.costUsd} + ${costUsd}`, calls: sql`${apiSpend.calls} + ${calls}` },
  });
}

// ─── Live Google positions (DataForSEO, paid, opt-in per client) ───
const postedKey = (clientId: string) => `serp_posted_${clientId}`;
/** Each client's own DataForSEO spend, next to the agency total, for the per-client limit. */
export const clientSpendKey = (clientId: string) => `${DFS}:client:${clientId}`;

/** The keywords due a live check today: last live check per keyword, and how far Search Console moved it in the last week. */
async function liveDue(kws: { id: string; keyword: string; main: boolean }[], day: string, everyDays: number) {
  const ids = kws.map((k) => k.id);
  const weekAgo = new Date(Date.parse(`${day}T00:00:00Z`) - 8 * 864e5).toISOString().slice(0, 10);
  const [last, moves] = await Promise.all([
    db.select({ id: serpRanks.keywordId, date: sql<string>`max(${serpRanks.date})::text` }).from(serpRanks).where(inArray(serpRanks.keywordId, ids)).groupBy(serpRanks.keywordId),
    db.select({ id: rankHistory.keywordId, date: rankHistory.date, position: rankHistory.position }).from(rankHistory).where(and(inArray(rankHistory.keywordId, ids), gte(rankHistory.date, weekAgo))).orderBy(rankHistory.date),
  ]);
  const lastBy = new Map(last.map((r) => [r.id, r.date]));
  const moved = new Map<string, number>();
  for (const k of ids) { const h = moves.filter((m) => m.id === k); if (h.length >= 2) moved.set(k, h[0].position - h[h.length - 1].position); }
  const due = new Set(dueLiveChecks(kws.map((k) => ({ id: k.id, main: k.main, lastLive: lastBy.get(k.id) ?? null, moved: moved.get(k.id) ?? null })), day, everyDays));
  return kws.filter((k) => due.has(k.id)).sort((a, b) => Number(b.main) - Number(a.main));
}

/** Queues today's checks for one client, within the monthly cap. Runs once a day per client unless forced. */
export async function postSerpChecks(c: Pick<Client, "id" | "website" | "serpTracking" | "serpLocation">, o: { force?: boolean; only?: string[] } = {}): Promise<string | null> {
  const cfg = await getKeywordDataConfig();
  // `only` = a one-off check of chosen keywords: allowed without daily live checks, still within the monthly limit.
  const oneOff = !!o.only;
  if ((!c.serpTracking && !oneOff) || !dfsConfigured(cfg)) return null;
  if (!c.website) throw new Error("Add the client's website so live positions can be matched.");
  const day = today();
  const posted = oneOff ? null : await db.query.settings.findFirst({ where: eq(settings.key, postedKey(c.id)) });
  if (posted?.value === day && !o.force) return "live positions already requested today";
  // Settings → Tools & schedules decides the days. "Check now" and one-off checks always run.
  const plan = await getSchedule("rankings");
  if (!oneOff && !o.force && !dueSince("rankings", plan, posted?.value, day)) return `live positions not due today (${scheduleText("rankings", plan)})`;
  const all = await db.select({ id: rankKeywords.id, keyword: rankKeywords.keyword, main: rankKeywords.main }).from(rankKeywords).where(and(eq(rankKeywords.clientId, c.id), oneOff ? inArray(rankKeywords.id, o.only!.length ? o.only! : ["00000000-0000-0000-0000-000000000000"]) : trackedNow));
  if (!all.length) return "0 keywords";
  // On a daily schedule: main keywords every day and the rest on a slower cycle (or when Search Console shows a move). Any other schedule checks every keyword on its day.
  // ("Check now" with force, and one-off checks, check every keyword asked for.)
  const kws = oneOff || o.force || plan.every !== "day" ? all : await liveDue(all, day, cfg.otherEveryDays);
  const waiting = all.length - kws.length;
  if (!kws.length) {
    await db.insert(settings).values({ key: postedKey(c.id), value: day }).onConflictDoUpdate({ target: settings.key, set: { value: day } });
    return `no live checks due today (${waiting} keyword${waiting === 1 ? "" : "s"} on the ${cfg.otherEveryDays}-day cycle)`;
  }
  const spent = await spentThisMonth();
  const clientKey = clientSpendKey(c.id), clientSpent = cfg.clientCapUsd > 0 ? await spentThisMonth(clientKey) : null;
  const allowed = Math.min(checksAllowed(spent.costUsd, cfg.monthlyCapUsd, cfg.depth, kws.length), clientSpent ? checksAllowed(clientSpent.costUsd, cfg.clientCapUsd, cfg.depth, kws.length) : kws.length);
  if (!allowed) throw new Error(clientSpent && clientSpent.costUsd >= cfg.clientCapUsd - 1e-9
    ? `This client's monthly DataForSEO limit of $${cfg.clientCapUsd} is reached ($${clientSpent.costUsd.toFixed(2)} spent). Live checks resume next month or after raising the limit in Settings.`
    : `Monthly DataForSEO limit of $${cfg.monthlyCapUsd} reached ($${spent.costUsd.toFixed(2)} spent). Live checks resume next month or after raising the limit in Settings.`);
  const r = await dataforseoPostSerp(login(cfg), kws.slice(0, allowed).map((k) => ({ keyword: k.keyword, tag: serpTag(k.id, day) })), { ...cfg, locationName: c.serpLocation });
  await addSpend(r.cost, r.accepted);
  await addSpend(r.cost, r.accepted, clientKey);
  if (!oneOff) await db.insert(settings).values({ key: postedKey(c.id), value: day }).onConflictDoUpdate({ target: settings.key, set: { value: day } });
  return `${r.accepted} live check${r.accepted === 1 ? "" : "s"} requested ($${r.cost.toFixed(4)})${allowed < kws.length ? `; ${kws.length - allowed} skipped to stay under the monthly limit` : ""}${!oneOff && waiting ? `; ${waiting} not due yet` : ""}${r.errors.length ? `; DataForSEO: ${r.errors.join("; ")}` : ""}`;
}

/** Reads finished checks and stores each keyword's position. Safe to run often: reading results costs nothing. */
export async function collectSerpResults(max = 300): Promise<{ saved: number; errors: string[] }> {
  const cfg = await getKeywordDataConfig();
  if (!dfsConfigured(cfg)) return { saved: 0, errors: [] };
  const auth = login(cfg);
  const ready = (await dataforseoReady(auth)).filter((t) => parseSerpTag(t.tag)).slice(0, max);
  if (!ready.length) return { saved: 0, errors: [] };
  const ids = [...new Set(ready.map((t) => parseSerpTag(t.tag)!.keywordId))];
  const sites = new Map((await db.select({ id: rankKeywords.id, website: clients.website, location: clients.serpLocation }).from(rankKeywords).innerJoin(clients, eq(clients.id, rankKeywords.clientId)).where(inArray(rankKeywords.id, ids))).map((r) => [r.id, r]));
  let saved = 0;
  const errors: string[] = [];
  for (const t of ready) {
    try {
      const res = await dataforseoSerpResult(auth, t.id);
      const tag = parseSerpTag(res.tag || t.tag);
      // Keyword removed since the check was queued: the result is read (so it leaves the queue) and dropped.
      if (!tag || !sites.has(tag.keywordId) || !res.ok) continue;
      const site = sites.get(tag.keywordId);
      const hit = sitePosition(res.items, site?.website), f = serpFeatures(res.items, site?.website);
      const v = { position: hit?.position ?? null, url: hit?.url || null, depth: cfg.depth, device: cfg.device, location: site?.location ?? LOCATIONS.find((l) => l.code === cfg.locationCode)?.label ?? String(cfg.locationCode), localPack: f.localPack, aiOverview: f.aiOverview };
      await db.insert(serpRanks).values({ keywordId: tag.keywordId, date: tag.date, ...v })
        .onConflictDoUpdate({ target: [serpRanks.keywordId, serpRanks.date], set: { ...v, checkedAt: new Date() } });
      // Who else ranks: kept for competitor share of voice and the keyword gap (no extra DataForSEO cost).
      const domains = serpDomains(res.items, 20);
      await db.delete(serpResults).where(and(eq(serpResults.keywordId, tag.keywordId), eq(serpResults.date, tag.date)));
      if (domains.length) await db.insert(serpResults).values(domains.map((d) => ({ keywordId: tag.keywordId, date: tag.date, ...d }))).onConflictDoNothing();
      saved++;
    } catch (e) { if (errors.length < 3) errors.push(errText(e)); }
  }
  if (saved) await db.delete(serpResults).where(lt(serpResults.date, new Date(Date.now() - 180 * 86_400_000).toISOString().slice(0, 10))).catch(() => undefined);
  return { saved, errors };
}

/** Daily, per client: search volumes, then today's live checks. Each part fails on its own. */
export async function keywordDataDaily(c: Client): Promise<string[]> {
  const errors: string[] = [];
  if ((await getSchedule("volumes")).on) await refreshVolumes(c).catch((e) => errors.push(`search volume: ${errText(e)}`));
  await postSerpChecks(c).catch((e) => errors.push(`live positions: ${errText(e)}`));
  return errors;
}

export type LivePosition = { position: number | null; previous: number | null; date: string; url: string | null; depth: number; device: string | null; location: string | null; localPack: number | null; aiOverview: boolean };
/** Latest live position per tracked keyword, with the one from about a week before for the change. */
export async function livePositions(keywordIds: string[]): Promise<Map<string, LivePosition>> {
  if (!keywordIds.length) return new Map();
  const rows = await db.select().from(serpRanks).where(and(inArray(serpRanks.keywordId, keywordIds), gte(serpRanks.date, sql`current_date - 40`))).orderBy(desc(serpRanks.date));
  const out = new Map<string, LivePosition>();
  for (const id of keywordIds) {
    const h = rows.filter((r) => r.keywordId === id);
    if (!h.length) continue;
    const last = h[0], weekAgo = new Date(new Date(`${last.date}T00:00:00Z`).getTime() - 7 * 86_400_000).toISOString().slice(0, 10);
    const prev = h.find((r) => r.date <= weekAgo);
    out.set(id, { position: last.position, previous: prev ? prev.position : null, date: last.date, url: last.url, depth: last.depth, device: last.device, location: last.location, localPack: last.localPack, aiOverview: last.aiOverview });
  }
  return out;
}

/** Every live check per keyword since `since` (oldest first), for history, comparisons and live drop alerts. */
export async function liveHistory(keywordIds: string[], since: string) {
  if (!keywordIds.length) return new Map<string, (typeof serpRanks.$inferSelect)[]>();
  const rows = await db.select().from(serpRanks).where(and(inArray(serpRanks.keywordId, keywordIds), gte(serpRanks.date, since))).orderBy(serpRanks.date);
  const out = new Map<string, (typeof serpRanks.$inferSelect)[]>();
  for (const r of rows) out.set(r.keywordId, [...(out.get(r.keywordId) ?? []), r]);
  return out;
}

export async function setSerpLocation(clientId: string, location: string | null) {
  await db.update(clients).set({ serpLocation: location, updatedAt: new Date() }).where(eq(clients.id, clientId));
}

export async function setSerpTracking(clientId: string, on: boolean) {
  await db.update(clients).set({ serpTracking: on, updatedAt: new Date() }).where(eq(clients.id, clientId));
}
