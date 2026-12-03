import { asc } from "drizzle-orm";
import { googleAssets, metaAssets } from "@/lib/asset-discovery";
import { takenElsewhere } from "@/lib/client-auto-link";
import { clientNames } from "@/lib/client-groups";
import { db, clients, type Client } from "@/lib/db";
import type { MatchAssets, MatchSlot } from "@/lib/client-match-rules";
import { ClientOnboarding } from "./client-onboarding";


export async function ClientForm({ client }: { client?: Client }) {
  const [assets, all, meta, taken] = await Promise.all([googleAssets(), db.select({ name: clients.name, clientGroup: clients.clientGroup }).from(clients).orderBy(asc(clients.name)), client ? null : metaAssets().catch(() => null), client ? null : takenElsewhere().catch((): Awaited<ReturnType<typeof takenElsewhere>> => ({}))]);
  // Clients this business could belong to: every client already in the Hub, except this business itself.
  const groups = clientNames(all.filter((x) => x.name !== client?.name));
  // New clients only: account lists and already-linked ids for the suggested matches on the Connections step.
  const match: { assets: MatchAssets; taken: Partial<Record<MatchSlot, string[]>> } | null = client ? null : {
    assets: { gscSites: assets?.sites, ga4: assets?.properties, googleAds: assets?.ads, metaAdAccounts: meta?.adAccounts.data, pages: meta?.pages.data },
    taken: Object.fromEntries(Object.entries(taken ?? {}).map(([k, v]) => [k, [...v]])),
  };
  return <ClientOnboarding client={client} assets={assets} groups={groups} match={match} />;
}
