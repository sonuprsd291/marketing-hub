import "server-only";
import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { db, mapBranches, mapScans, mapSpots, type Client } from "./db";
import { getLink } from "./client-integrations";
import { today } from "./dates";
import { getSchedule } from "./tool-schedules";
import { dueSince, runsPerMonth, scheduleText } from "./tool-schedule-rules";
import { placeNames, locationId, placeLabels, placesOf, type GbpPlace } from "./gbp-locations-rules";
import { gbpCheckReport } from "./gbp-check";
import { dataforseoMapsLive, dataforseoMapsReady, dataforseoMapsResult, dataforseoPostMaps } from "./integrations/dataforseo";
import { addSpend, clientSpendKey, login, spentThisMonth } from "./keyword-data";
import { getKeywordDataConfig } from "./keyword-data-config";
import { dataforseoReady, type KeywordDataConfig } from "./keyword-data-math";
import { MAP_LIVE_PRICE_USD, MAX_MAP_KEYWORDS, POINTS, REACH_KM, findPlace, gapsOf, gridPoints, keywordCost, mapChecksAllowed, mapTag, parseMapTag, pickScan, readSpot, rivalsOf, scanSummary, suggestMapKeywords, type LatLng } from "./map-grid-rules";

/** Google Maps ranking grid per branch (DataForSEO, paid, inside the same monthly limits as live positions). Read-only: nothing changes on Google. */

const why = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);
const at = (clientId: string, location: string) => and(eq(mapBranches.clientId, clientId), eq(mapBranches.location, location));
const KEEP_DAYS = 180;

async function branchOf(clientId: string, location: string): Promise<GbpPlace> {
  const p = placesOf((await getLink(clientId, "gbp"))?.config).find((x) => locationId(x.location) === location);
  if (!p) throw new Error("That location isn't linked to this client.");
  return p;
}

/** Saves the searches, area and weekly switch. Changing the middle is optional; blank keeps it. */
export async function saveMapSetup(clientId: string, location: string, v: { keywords: string[]; reachKm: number; weekly?: boolean; center?: LatLng | null }) {
  await branchOf(clientId, location);
  if (v.keywords.length > MAX_MAP_KEYWORDS) throw new Error(`Up to ${MAX_MAP_KEYWORDS} searches per location. You entered ${v.keywords.length}.`);
  const set = { keywords: v.keywords, reachKm: REACH_KM.find((k) => k === v.reachKm) ?? 5, ...(v.weekly === undefined ? {} : { weekly: v.weekly }), ...(v.center ?? {}) };
  await db.insert(mapBranches).values({ clientId, location, ...set }).onConflictDoUpdate({ target: [mapBranches.clientId, mapBranches.location], set });
}

/** What is left this month under the agency's limit and this client's own. */
async function budget(cfg: KeywordDataConfig, clientId: string) {
  const [all, own] = await Promise.all([spentThisMonth(), spentThisMonth(clientSpendKey(clientId))]);
  const left = (wanted: number) => Math.min(mapChecksAllowed(all.costUsd, cfg.monthlyCapUsd, wanted), cfg.clientCapUsd > 0 ? mapChecksAllowed(own.costUsd, cfg.clientCapUsd, wanted) : wanted);
  return { left, full: "The monthly DataForSEO limit is reached. Map checks resume next month, or after raising the limit in Settings → Connections." };
}
async function spend(clientId: string, cost: number, calls: number) { await addSpend(cost, calls); await addSpend(cost, calls, clientSpendKey(clientId)); }

/** Queues a check of every saved search (one per search per day) and says what it did. */
export async function postMapChecks(c: Pick<Client, "id">, location: string): Promise<string> {
  const cfg = await getKeywordDataConfig();
  if (!dataforseoReady(cfg)) throw new Error("Connect DataForSEO in Settings → Connections → Keyword data first.");
  const p = await branchOf(c.id, location), [b] = await db.select().from(mapBranches).where(at(c.id, location));
  if (!b?.keywords.length) throw new Error("Add at least one search first.");
  if (!p.placeId) throw new Error("Google hasn't sent this location's place ID yet. Press Update now on Overview, then try again.");
  const placeId = p.placeId, day = today(), money = await budget(cfg, c.id);
  const done = await db.select({ keyword: mapScans.keyword }).from(mapScans).where(and(eq(mapScans.clientId, c.id), eq(mapScans.location, location), eq(mapScans.date, day)));
  const due = b.keywords.filter((k) => !done.some((d) => d.keyword === k)), allowed = money.left(due.length);
  if (!due.length) return "Every search was already checked today";
  if (!allowed) throw new Error(money.full);
  let center: LatLng | null = b.lat !== null && b.lng !== null ? { lat: b.lat, lng: b.lng } : null;
  if (!center) {
    const r = await dataforseoMapsLive(login(cfg), [p.title, p.address].filter(Boolean).join(", ").slice(0, 700), cfg);
    await spend(c.id, r.cost || MAP_LIVE_PRICE_USD, 1);
    center = findPlace(r.items, placeId);
    if (!center) throw new Error("The branch couldn't be found on Google Maps by its name and address. Open it on Google Maps, copy the full link from the address bar and paste it under Searches and area.");
    await db.update(mapBranches).set(center).where(at(c.id, location));
  }
  const spots = gridPoints(center, b.reachKm), errors: string[] = [];
  let started = 0, cost = 0;
  for (const keyword of due.slice(0, allowed)) {
    // The row comes first: it is what stops a second click from paying twice.
    const [scan] = await db.insert(mapScans).values({ clientId: c.id, location, placeId, keyword, date: day, ...center, reachKm: b.reachKm, expected: POINTS }).onConflictDoNothing().returning({ id: mapScans.id });
    if (!scan) continue;
    try {
      const r = await dataforseoPostMaps(login(cfg), keyword, spots.map((s, i) => ({ ...s, tag: mapTag(scan.id, i) })), cfg);
      await spend(c.id, r.cost, r.accepted);
      cost += r.cost;
      if (!r.accepted) throw new Error(`DataForSEO: ${r.error ?? "the check was refused"}`);
      if (r.accepted < POINTS) await db.update(mapScans).set({ expected: r.accepted }).where(eq(mapScans.id, scan.id));
      started++;
    } catch (e) { await db.delete(mapScans).where(eq(mapScans.id, scan.id)); if (!errors.includes(why(e))) errors.push(why(e)); }
  }
  if (!started && errors.length) throw new Error(errors[0]);
  const skipped = due.length - allowed;
  return `${started} search${started === 1 ? "" : "es"} being checked ($${cost.toFixed(2)})${skipped > 0 ? `; ${skipped} skipped to stay under the monthly limit` : ""}${errors.length ? `. Not started: ${errors.join("; ")}` : ""}`;
}

/** Reads finished checks. Safe to run often: reading costs nothing. */
export async function collectMapResults(max = 500): Promise<{ saved: number; errors: string[] }> {
  const cfg = await getKeywordDataConfig();
  if (!dataforseoReady(cfg)) return { saved: 0, errors: [] };
  // Nothing asked for lately = nothing to read.
  const [open] = await db.select({ id: mapScans.id }).from(mapScans).where(sql`${mapScans.createdAt} > now() - interval '4 days' and ${mapScans.expected} > (select count(*) from ${mapSpots} where ${mapSpots.scanId} = ${mapScans.id})`).limit(1);
  if (!open) return { saved: 0, errors: [] };
  const auth = login(cfg), ready = (await dataforseoMapsReady(auth)).flatMap((t) => { const tag = parseMapTag(t.tag); return tag ? [{ id: t.id, ...tag }] : []; }).slice(0, max);
  if (!ready.length) return { saved: 0, errors: [] };
  const scans = new Map((await db.select({ id: mapScans.id, placeId: mapScans.placeId }).from(mapScans).where(inArray(mapScans.id, [...new Set(ready.map((t) => t.scanId))]))).map((s) => [s.id, s.placeId]));
  let saved = 0;
  const errors: string[] = [], queue = [...ready];
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let t = queue.shift(); t; t = queue.shift()) {
      try {
        const r = await dataforseoMapsResult(auth, t.id), placeId = scans.get(t.scanId);
        if (!placeId || !r.ok) continue;
        const v = readSpot(r.items, placeId);
        await db.insert(mapSpots).values({ scanId: t.scanId, point: t.point, ...v }).onConflictDoUpdate({ target: [mapSpots.scanId, mapSpots.point], set: v });
        saved++;
      } catch (e) { if (errors.length < 3 && !errors.includes(why(e))) errors.push(why(e)); }
    }
  }));
  return { saved, errors };
}

/** Daily, per client: starts the automatic check of each branch that has it on and is due (Settings → Tools & schedules). */
export async function mapGridWeekly(c: Client): Promise<string[]> {
  await db.delete(mapScans).where(and(eq(mapScans.clientId, c.id), lt(mapScans.date, new Date(Date.now() - KEEP_DAYS * 86400000).toISOString().slice(0, 10))));
  const rows = await db.select().from(mapBranches).where(and(eq(mapBranches.clientId, c.id), eq(mapBranches.weekly, true)));
  if (!rows.length || !dataforseoReady(await getKeywordDataConfig())) return [];
  const linked = placesOf((await getLink(c.id, "gbp"))?.config).map((p) => locationId(p.location)), errors: string[] = [], plan = await getSchedule("map_ranking");
  if (!plan.on) return [];
  const last = await db.select({ location: mapScans.location, date: sql<string>`max(${mapScans.date})::text` }).from(mapScans).where(eq(mapScans.clientId, c.id)).groupBy(mapScans.location);
  for (const b of rows) {
    const date = last.find((l) => l.location === b.location)?.date;
    if (!b.keywords.length || !linked.includes(b.location) || !dueSince("map_ranking", plan, date, today())) continue;
    await postMapChecks(c, b.location).catch((e) => errors.push(why(e)));
  }
  return errors;
}

/** Everything the Map ranking tab shows for one branch and one search. */
export async function mapReport(c: Client, ask: { location?: string; keyword?: string; date?: string } = {}, now = new Date()) {
  const places = placesOf((await getLink(c.id, "gbp"))?.config);
  if (!places.length) return null;
  const labels = placeLabels(places), names = placeNames(places), place = places.find((p) => locationId(p.location) === ask.location) ?? places[0], location = locationId(place.location);
  const [plan, [setup], cfg, checks] = await Promise.all([getSchedule("map_ranking"), db.select().from(mapBranches).where(at(c.id, location)), getKeywordDataConfig(), gbpCheckReport(c)]);
  const check = checks.find((x) => x.location === place.location), keywords = setup?.keywords ?? [];
  const keyword = keywords.find((k) => k === ask.keyword) ?? keywords[0] ?? null;
  const scans = keyword ? await db.select({ id: mapScans.id, date: mapScans.date, expected: mapScans.expected, createdAt: mapScans.createdAt, lat: mapScans.lat, lng: mapScans.lng, reachKm: mapScans.reachKm, got: sql<number>`(select count(*) from ${mapSpots} where ${mapSpots.scanId} = ${mapScans.id})::int` })
    .from(mapScans).where(and(eq(mapScans.clientId, c.id), eq(mapScans.location, location), eq(mapScans.keyword, keyword))).orderBy(desc(mapScans.date)).limit(30) : [];
  const { shown, before, running } = pickScan(scans, ask.date, now), ids = [shown, before].flatMap((s) => (s ? [s.id] : []));
  const rows = ids.length ? await db.select().from(mapSpots).where(inArray(mapSpots.scanId, ids)).orderBy(mapSpots.point) : [];
  const spots = rows.filter((r) => r.scanId === shown?.id), old = rows.filter((r) => r.scanId === before?.id);
  const you = { rating: Number(place.rating) || null, reviews: place.reviewCount ? Number(place.reviewCount) : null, category: check?.facts?.category ?? null };
  const rivals = rivalsOf(spots, places.flatMap((p) => (p.placeId ? [p.placeId] : [])));
  return {
    places: places.map((p) => ({ id: locationId(p.location), label: labels.get(p.location)!, short: names.get(p.location) || p.title })), location, label: labels.get(place.location)!,
    connected: dataforseoReady(cfg), keywords, keyword, reachKm: setup?.reachKm ?? 5, weekly: setup?.weekly ?? false, schedule: scheduleText("map_ranking", plan), runs: runsPerMonth(plan), located: setup?.lat != null,
    suggestions: suggestMapKeywords((check?.keywords?.rows ?? []).map((r) => r.keyword), keywords, [c.name, place.title]),
    scan: shown && { ...shown, points: gridPoints(shown, shown.reachKm), spots }, dates: scans.filter((s) => s.got > 0).map((s) => s.date), running,
    // Compared only when both checks covered the same area.
    summary: scanSummary(spots), previous: before && shown && before.reachKm === shown.reachKm && before.lat === shown.lat && before.lng === shown.lng ? { date: before.date, ...scanSummary(old) } : null,
    you, rivals, gaps: gapsOf(you, rivals), cost: keywordCost(Math.max(1, keywords.length)),
  };
}
