import "server-only";
import { inArray, sql } from "drizzle-orm";
import { db, clients, clientIntegrations, metricsDaily, settings, siteConnections } from "./db";
import { historyKey, parseHistory } from "./data-history";
import { SOURCE_LABEL, type Source } from "./metrics";
import { getBingKey } from "./service-config";
import { today, type Range } from "./dates";
import { sourceState, type SourceState } from "./source-state-rules";

const OTHER: Record<string, string> = { gbp: "Google Business Profile", dbs_suite: "DBS Business Suite", indiamart: "IndiaMART", merchant: "Merchant Center", linkedin: "LinkedIn" };
export type SourceEntry = { clientId: string; client: string; source: string; label: string; connected: boolean; first: string | null; last: string | null; selected: number; linked: string | null; lastSync: string | null; state: SourceState };

/** Every data source of these clients with what can honestly be said about it. `sources` limits the list, and then a source that isn't connected is listed too. */
export async function sourceEntries(clientIds: string[], range?: Range, sources?: Source[]): Promise<SourceEntry[]> {
  if (!clientIds.length) return [];
  const keys = Object.keys(SOURCE_LABEL) as Source[];
  const [list, rows, sites, links, history, bingKey] = await Promise.all([
    db.select({ id: clients.id, name: clients.name, website: clients.website, gsc: clients.gscSiteUrl, ga4: clients.ga4PropertyId, meta: clients.metaAdAccountId, google_ads: clients.googleAdsCustomerId }).from(clients).where(inArray(clients.id, clientIds)),
    db.select({ clientId: metricsDaily.clientId, source: metricsDaily.source, first: sql<string>`min(${metricsDaily.date})::text`, last: sql<string>`max(${metricsDaily.date})::text`,
      active: sql<number>`count(distinct ${metricsDaily.date}) filter (where ${metricsDaily.date} > (select max(m.date) - 28 from metrics_daily m where m.client_id = ${metricsDaily.clientId} and m.source = ${metricsDaily.source}))::int`,
      selected: range ? sql<number>`count(distinct ${metricsDaily.date}) filter (where ${metricsDaily.date} between ${range.start} and ${range.end})::int` : sql<number>`0` }).from(metricsDaily).where(inArray(metricsDaily.clientId, clientIds)).groupBy(metricsDaily.clientId, metricsDaily.source),
    db.select({ clientId: siteConnections.clientId, provider: siteConnections.provider, data: siteConnections.data, syncOrders: siteConnections.syncOrders, status: siteConnections.status }).from(siteConnections).where(inArray(siteConnections.clientId, clientIds)),
    sources ? [] : db.select({ clientId: clientIntegrations.clientId, provider: clientIntegrations.provider, at: clientIntegrations.lastSyncAt, error: clientIntegrations.lastError, created: clientIntegrations.createdAt }).from(clientIntegrations).where(inArray(clientIntegrations.clientId, clientIds)),
    db.select({ key: settings.key, value: settings.value }).from(settings).where(inArray(settings.key, clientIds.flatMap((id) => keys.map((s) => historyKey(id, s))))),
    getBingKey().catch(() => null),
  ]);
  const hist = new Map(history.map((h) => [h.key, parseHistory(h.value)])), now = today();
  return list.flatMap((c) => {
    const own = keys.filter((s) => !sources || sources.includes(s)).flatMap((source): SourceEntry[] => {
      const row = rows.find((r) => r.clientId === c.id && r.source === source), h = hist.get(historyKey(c.id, source)) ?? {};
      const site = source === "shopify" || source === "woocommerce" ? sites.find((s) => s.clientId === c.id && s.provider === (source === "shopify" ? "shopify" : "wordpress") && s.syncOrders && (source === "shopify" || s.data.woocommerce)) : undefined;
      // One Bing key serves every client; a site counts as connected once Bing has answered for it.
      const connected = source === "shopify" || source === "woocommerce" ? Boolean(site) : source === "bing" ? Boolean(bingKey && c.website && (row || h.lastSuccess)) : Boolean(c[source as "gsc" | "ga4" | "meta" | "google_ads"]);
      if (!connected && !row && !sources) return [];
      const lastSync = h.lastSuccess ?? (typeof site?.data.lastSync === "string" ? site.data.lastSync : null), linked = h.linkedAt ?? (typeof site?.data.linkedAt === "string" ? site.data.linkedAt : null);
      const state = sourceState({ source, connected, first: row?.first, last: row?.last, activeDays: row ? Number(row.active) : undefined, linkedAt: linked, lastSuccess: lastSync, error: h.status === "error" || site?.status === "error", today: now });
      return [{ clientId: c.id, client: c.name, source, label: SOURCE_LABEL[source], connected, first: row?.first ?? null, last: row?.last ?? null, selected: Number(row?.selected ?? 0), linked, lastSync, state }];
    });
    const other = links.filter((l) => l.clientId === c.id && OTHER[l.provider]).map((l): SourceEntry => {
      const at = l.at?.toISOString() ?? null, linked = l.created?.toISOString() ?? null;
      return { clientId: c.id, client: c.name, source: l.provider, label: OTHER[l.provider], connected: true, first: null, last: null, selected: 0, linked, lastSync: at, state: sourceState({ source: l.provider, connected: true, linkedAt: linked, lastSuccess: at, error: !!l.error, today: now }) };
    });
    return [...own, ...other];
  });
}
