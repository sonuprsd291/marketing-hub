import "server-only";
import { and, inArray, isNotNull, like, or, eq, isNull } from "drizzle-orm";
import { db, clients, settings, siteConnections, clientIntegrations } from "@/lib/db";
import { parseHistory } from "@/lib/data-history";
import { SOURCE_LABEL, type Source } from "@/lib/metrics";
import { offers } from "@/lib/client-services";
import type { BrokenSync } from "@/lib/today-rules";

const LINK_LABEL: Record<string, string> = { dbs_suite: "DBS Business Suite", indiamart: "IndiaMART", gbp: "Google Business Profile", merchant: "Merchant Center", linkedin: "LinkedIn" };
const SITE_LABEL: Record<string, string> = { shopify: "Shopify", wordpress: "WordPress" };
const LINKED: Partial<Record<Source, "gscSiteUrl" | "ga4PropertyId" | "metaAdAccountId" | "googleAdsCustomerId">> = { gsc: "gscSiteUrl", ga4: "ga4PropertyId", meta: "metaAdAccountId", google_ads: "googleAdsCustomerId" };

/** Active clients whose latest sync failed, per source still linked. Error text is never returned: it can hold account details. */
export async function brokenSyncs(ids: string[] | null): Promise<BrokenSync[]> {
  const scope = ids ? (ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]) : null;
  const [list, history, sites, links] = await Promise.all([
    db.select({ id: clients.id, gscSiteUrl: clients.gscSiteUrl, ga4PropertyId: clients.ga4PropertyId, metaAdAccountId: clients.metaAdAccountId, googleAdsCustomerId: clients.googleAdsCustomerId, services: clients.services })
      .from(clients).where(and(or(eq(clients.active, true), isNull(clients.active)), scope ? inArray(clients.id, scope) : undefined)),
    db.select({ key: settings.key, value: settings.value }).from(settings).where(like(settings.key, "data_history:%")),
    db.select({ clientId: siteConnections.clientId, provider: siteConnections.provider }).from(siteConnections).where(and(eq(siteConnections.status, "error"), scope ? inArray(siteConnections.clientId, scope) : undefined)),
    db.select({ clientId: clientIntegrations.clientId, provider: clientIntegrations.provider }).from(clientIntegrations).where(and(isNotNull(clientIntegrations.lastError), scope ? inArray(clientIntegrations.clientId, scope) : undefined)),
  ]);
  const byId = new Map(list.map((c) => [c.id, c]));
  const out = new Map<string, Set<string>>();
  const anchor = new Map<string, NonNullable<BrokenSync["anchor"]>>();
  const add = (id: string, label: string, where: NonNullable<BrokenSync["anchor"]>) => {
    if (!byId.has(id)) return;
    (out.get(id) ?? out.set(id, new Set()).get(id)!).add(label);
    if (!anchor.has(id)) anchor.set(id, where);
  };
  for (const h of history) {
    const [, id, source] = h.key.split(":");
    const c = byId.get(id); if (!c || parseHistory(h.value).status !== "error") continue;
    const col = LINKED[source as Source];
    // Only sources still linked: an old error on an unlinked account is not a problem.
    if (col && !c[col]) continue;
    // An ad account of a client who doesn't buy ads from the agency: nobody uses its numbers.
    if ((source === "meta" && !offers(c, "meta_ads")) || (source === "google_ads" && !offers(c, "google_ads"))) continue;
    add(id, source === "store_orders" ? "Store orders" : SOURCE_LABEL[source as Source] ?? source, source === "store_orders" || source === "shopify" || source === "woocommerce" ? "site-connections" : "channels");
  }
  for (const s of sites) add(s.clientId, SITE_LABEL[s.provider] ?? s.provider, "site-connections");
  for (const l of links) add(l.clientId, LINK_LABEL[l.provider] ?? l.provider, "lead-sources");
  return [...out].map(([clientId, s]) => ({ clientId, sources: [...s].sort(), anchor: anchor.get(clientId) }));
}
