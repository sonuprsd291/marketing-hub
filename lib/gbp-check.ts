import "server-only";
import { and, eq, gte, inArray, lt, notInArray, sql } from "drizzle-orm";
import { db, gbpChanges, gbpChecks, gbpDaily, type Client } from "./db";
import { getLink } from "./client-integrations";
import { locationId, placeLabels, placesOf, type GbpPlace } from "./gbp-locations-rules";
import { GBP_CHECK, KEEP_DAYS, checkProfile, factsOf, linkFacts, keywordRows, mergeChanges, monthBack, outsideChanges, tooOld, type GbpFacts, type LinkFacts, type ProfileKeywords } from "./gbp-check-rules";
import type { ProfileEdit } from "./gbp-profile-rules";
import { gbpLocationDetails, gbpMonthlyKeywords } from "./integrations/google-business";
import { safeFetch } from "./safe-fetch";
import { getSetting } from "./settings";

/** Google Business Profile check and Maps searches per branch. Read-only: edits are drafted in gbp-profile.ts and need approval. */

const why = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^\[[\w-]+\]\s*(\d+:\s*)?/, "").slice(0, 300);
/** Searches are monthly figures, so they are read again only every few days. */
const KEYWORDS_EVERY = 3 * 86400000;

/** Google publishes a month a few days after it ends; until then the month before it is the newest. */
async function readKeywords(id: string, now: Date): Promise<ProfileKeywords> {
  for (const back of [1, 2]) {
    const month = monthBack(now, back), rows = await gbpMonthlyKeywords(id, month);
    if (rows.length || back === 2) { const previousMonth = monthBack(now, back + 1); return { month, previousMonth, rows: keywordRows(rows, rows.length ? await gbpMonthlyKeywords(id, previousMonth) : []) }; }
  }
  throw new Error("unreachable");
}

/** Drops what is past the keep limit, for every client, and this client's branches that are no longer linked. */
export async function tidyGbpChecks(clientId: string, ids: string[]) {
  const cutoff = new Date(Date.now() - KEEP_DAYS * 86400000);
  await db.update(gbpChecks).set({ facts: null, factsAt: null }).where(lt(gbpChecks.factsAt, cutoff));
  await db.update(gbpChecks).set({ keywords: null, keywordsAt: null }).where(lt(gbpChecks.keywordsAt, cutoff));
  await db.delete(gbpChecks).where(and(eq(gbpChecks.clientId, clientId), ids.length ? notInArray(gbpChecks.location, ids) : undefined));
}

/** Opens the profile's website link as a visitor would. Null when it can't be read: a site that blocks the Hub isn't a broken one. */
async function readLink(f: GbpFacts): Promise<LinkFacts | null> {
  if (!f.website) return null;
  try {
    const r = await safeFetch(f.website, { signal: AbortSignal.timeout(15000), headers: { "user-agent": "MarketingHubAudit/1.0 (+profile link check)" } });
    return linkFacts({ status: r.status, url: r.url || f.website, html: (await r.text()).slice(0, 1_500_000) }, f.phone);
  } catch { return null; }
}

/** Reads one branch. Each half is saved on its own; one that fails keeps the last good answer and says why. */
export async function syncGbpCheck(clientId: string, p: GbpPlace, now = new Date(), mine: ProfileEdit[] = []) {
  const location = locationId(p.location), where = and(eq(gbpChecks.clientId, clientId), eq(gbpChecks.location, location));
  const [old] = await db.select().from(gbpChecks).where(where);
  const due = !old?.keywordsAt || !!old.keywordsError || now.getTime() - old.keywordsAt.getTime() >= KEYWORDS_EVERY;
  const [d, k] = await Promise.allSettled([gbpLocationDetails(location).then(factsOf).then(async (f) => ({ ...f, link: await readLink(f) })), due ? readKeywords(location, now) : null]);
  let changes = old?.changes ?? [];
  if (d.status === "fulfilled" && old?.facts) {
    // An edit sent from the Hub since the last look isn't somebody else's.
    const sent = await db.select({ edit: gbpChanges.edit }).from(gbpChanges).where(and(eq(gbpChanges.clientId, clientId), eq(gbpChanges.location, location), gte(gbpChanges.appliedAt, old.factsAt ?? now)));
    changes = mergeChanges(changes, outsideChanges(old.facts, d.value, [...mine, ...sent.map((s) => s.edit)], now.toISOString()), now);
  }
  const set = {
    changes,
    ...(d.status === "fulfilled" ? { facts: d.value, factsAt: now, factsError: null } : { factsError: why(d.reason) }),
    ...(k.status === "rejected" ? { keywordsError: why(k.reason) } : k.value ? { keywords: k.value, keywordsAt: now, keywordsError: null } : {}),
  };
  await db.insert(gbpChecks).values({ clientId, location, ...set }).onConflictDoUpdate({ target: [gbpChecks.clientId, gbpChecks.location], set });
}

/** Changes made outside the Hub that nobody has looked at yet, per linked branch. */
export async function outsideEdits(clientId: string) {
  const places = placesOf((await getLink(clientId, "gbp"))?.config), labels = placeLabels(places);
  if (!places.length) return [];
  const rows = await db.select({ location: gbpChecks.location, changes: gbpChecks.changes }).from(gbpChecks).where(eq(gbpChecks.clientId, clientId));
  return places.flatMap((p) => { const r = rows.find((x) => x.location === locationId(p.location)); return r?.changes.length ? [{ id: r.location, label: places.length > 1 ? labels.get(p.location)! : null, changes: r.changes }] : []; });
}
export const acceptOutsideEdits = (clientId: string, location: string) => db.update(gbpChecks).set({ changes: [] }).where(and(eq(gbpChecks.clientId, clientId), eq(gbpChecks.location, location)));

/** The check for every linked branch, main first. */
export async function gbpCheckReport(c: Client) {
  const places = placesOf((await getLink(c.id, "gbp"))?.config), labels = placeLabels(places), ids = places.map((p) => locationId(p.location));
  if (!places.length) return [];
  // Google's figures run 2–3 days late.
  const end = Date.now() - 3 * 86400000, start = new Date(end - (GBP_CHECK.callDays - 1) * 86400000).toISOString().slice(0, 10), last = new Date(end).toISOString().slice(0, 10);
  const [rows, activity, saved] = await Promise.all([
    db.select().from(gbpChecks).where(and(eq(gbpChecks.clientId, c.id), inArray(gbpChecks.location, ids))),
    db.select({ location: gbpDaily.location, days: sql<number>`count(*)::int`, views: sql<number>`sum(${gbpDaily.views})::int`, calls: sql<number>`sum(${gbpDaily.calls})::int`, clicks: sql<number>`sum(${gbpDaily.websiteClicks})::int` }).from(gbpDaily)
      .where(and(eq(gbpDaily.clientId, c.id), inArray(gbpDaily.location, ids), gte(gbpDaily.date, start), sql`${gbpDaily.date} <= ${last}`)).groupBy(gbpDaily.location),
    getSetting(`gmb_profile:${c.id}`),
  ]);
  let savedPhone: string | null = null;
  try { savedPhone = (JSON.parse(saved ?? "{}") as { phone?: string }).phone || null; } catch {}
  return places.map((p, i) => {
    const r = rows.find((x) => x.location === ids[i]), facts = r && !tooOld(r.factsAt) ? r.facts : null, keywords = r && !tooOld(r.keywordsAt) ? r.keywords : null;
    return {
      location: p.location, label: labels.get(p.location)!, mapsUri: p.mapsUri ?? null, facts, checkedAt: facts ? r!.factsAt : null, factsError: r?.factsError ?? null,
      // The phone saved in the Hub is the main branch's.
      result: facts ? checkProfile(facts, { site: c.website, branches: places.length, savedPhone: i === 0 ? savedPhone : null, activity: activity.find((a) => a.location === ids[i]) ?? null }) : null,
      keywords, keywordsError: r?.keywordsError ?? null,
    };
  });
}
