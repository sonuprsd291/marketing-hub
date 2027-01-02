import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gte, inArray, lt } from "drizzle-orm";
import { db, adChanges, campaignStats, clients, crmLeads, type AdChange, type Client } from "./db";
import { approveAdChange, rejectAdChange } from "./ad-actions";
import { linksOf } from "./client-integrations";
import { shift } from "./dates";
import { totalsFor } from "./metrics";
import { getSetting, setSetting } from "./settings";
import { crmByCampaign, crmByPlatform, keyClient, makeKey, parseKeyRecord, platformFigures, r2, suiteAdsSetting, type AdLead, type Platform, type Window } from "./suite-ads-rules";

/*
 * What a client's Business Suite (Ads app) may read and decide with its ads key: that client's Google and Meta spend,
 * lead counts and waiting ad changes. No other client, no other data, no personal details.
 */

const sha = (v: string) => createHash("sha256").update(v).digest("hex");

export const suiteAdsKeyInfo = async (clientId: string) => { const k = parseKeyRecord(await getSetting(suiteAdsSetting(clientId))); return k ? { approve: k.approve, createdAt: k.createdAt } : null; };
/** Makes a key and returns it once. The client's older key stops working. */
export async function createSuiteAdsKey(clientId: string, approve: boolean) {
  const key = makeKey(clientId, randomBytes(24).toString("base64url"));
  await setSetting(suiteAdsSetting(clientId), JSON.stringify({ hash: sha(key), approve, createdAt: new Date().toISOString() }));
  return key;
}
export const removeSuiteAdsKey = (clientId: string) => setSetting(suiteAdsSetting(clientId), "");

/** The active client a request's key opens, or null. */
export async function requireSuiteAdsAccess(req: Request): Promise<{ client: Client; approve: boolean } | null> {
  const key = /^Bearer\s+(\S{1,200})$/i.exec(req.headers.get("authorization") ?? "")?.[1] ?? "", id = keyClient(key);
  if (!id) return null;
  const saved = parseKeyRecord(await getSetting(suiteAdsSetting(id)));
  if (!saved || !timingSafeEqual(Buffer.from(saved.hash), Buffer.from(sha(key)))) return null;
  const client = await db.query.clients.findFirst({ where: and(eq(clients.id, id), eq(clients.active, true)) });
  return client ? { client, approve: saved.approve } : null;
}

const PLATFORMS: Platform[] = ["google_ads", "meta"];
const DAY = 86400000;
const shape = (x: AdChange) => ({ id: x.id, platform: x.platform, action: x.action, title: x.title, reason: x.reason, status: x.status, error: x.error, createdAt: x.createdAt });

/** Leads that came in on these days (India time). */
const leadsIn = (clientId: string, w: Window): Promise<AdLead[]> => db
  .select({ channel: crmLeads.channel, campaign: crmLeads.campaign, campaignId: crmLeads.campaignId, createdAt: crmLeads.createdAt, stageType: crmLeads.stageType, value: crmLeads.value, invoiced: crmLeads.invoiced })
  .from(crmLeads).where(and(eq(crmLeads.clientId, clientId), eq(crmLeads.forwarded, false), inArray(crmLeads.channel, ["google_ads", "meta_ads", "whatsapp_ads"]),
    gte(crmLeads.createdAt, new Date(`${w.start}T00:00:00+05:30`)), lt(crmLeads.createdAt, new Date(+new Date(`${w.end}T00:00:00+05:30`) + DAY))));

export async function suiteAds(c: Client, range: Window, approve: boolean) {
  const days = Math.round((+new Date(range.end) - +new Date(range.start)) / DAY) + 1;
  const before = { start: shift(range.start, -days), end: shift(range.start, -1) };
  const [links, leads, stats, waiting, recent, ...totals] = await Promise.all([
    linksOf(c.id), leadsIn(c.id, range),
    db.select().from(campaignStats).where(and(eq(campaignStats.clientId, c.id), inArray(campaignStats.platform, PLATFORMS))).orderBy(desc(campaignStats.spend)).limit(200),
    db.select().from(adChanges).where(and(eq(adChanges.clientId, c.id), inArray(adChanges.status, ["draft", "approved", "failed"]))).orderBy(desc(adChanges.createdAt)).limit(50),
    db.select().from(adChanges).where(and(eq(adChanges.clientId, c.id), inArray(adChanges.status, ["live", "rejected", "rolled_back"]))).orderBy(desc(adChanges.createdAt)).limit(10),
    ...PLATFORMS.map(async (p) => ({ p, now: await totalsFor(c.id, p, range), prev: await totalsFor(c.id, p, before) })),
  ]);
  const hasCrm = links.some((l) => l.provider === "dbs_suite"), counts = crmByPlatform(leads);
  const platforms = [], campaigns = [];
  for (const { p, now, prev } of totals) {
    const rows = stats.filter((s) => s.platform === p), figures = platformFigures(now, prev, rows.length);
    if (!figures) continue;
    // Campaign figures cover the 7 days before the last sync (lib/jobs/sync.ts), whatever period was asked for
    const synced = rows[0] ? new Date(+rows[0].syncedAt + 330 * 60000).toISOString().slice(0, 10) : null;
    const campaignRange = synced ? { start: shift(synced, -7), end: shift(synced, -1) } : range;
    platforms.push({ platform: p, ...figures, campaignRange, crm: hasCrm ? counts[p] : null });
    const crm = hasCrm && rows.length ? crmByCampaign(rows, await leadsIn(c.id, campaignRange)) : null;
    campaigns.push(...rows.map((x, i) => ({ id: x.campaignId, platform: p, name: x.name, status: x.status, spend: r2(x.spend), clicks: x.clicks, leads: r2(x.leads), crm: crm ? crm[i] : null })));
  }
  return {
    clientId: c.id, client: c.name, currency: c.currency || "INR", range, canApprove: approve,
    syncedAt: stats.reduce<Date | null>((d, s) => (!d || s.syncedAt > d ? s.syncedAt : d), null),
    // Tells "not connected" from "no data", also for a platform that is left out of `platforms`
    connected: { google_ads: !!c.googleAdsCustomerId, meta: !!c.metaAdAccountId } satisfies Record<Platform, boolean>,
    platforms, campaigns, waiting: waiting.map(shape), recent: recent.map(shape),
  };
}

/** Approve (applies now, within the client's Paid limits) or reject one waiting change of this client. Null = not theirs or not waiting. */
export async function decideFromSuite(c: Client, id: string, decision: "approve" | "reject", by: string) {
  const ch = await db.query.adChanges.findFirst({ where: and(eq(adChanges.id, id), eq(adChanges.clientId, c.id)) });
  if (!ch || !["draft", "approved", "failed"].includes(ch.status)) return null;
  const r = decision === "approve" ? await approveAdChange(id, `Business Suite · ${by}`) : await rejectAdChange(id);
  return { status: r.status, error: r.status === "failed" ? r.error : null };
}
