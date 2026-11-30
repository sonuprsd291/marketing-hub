import { googleAssets, metaAssets } from "@/lib/asset-discovery";
import { takenElsewhere } from "@/lib/client-auto-link";
import type { Client } from "@/lib/db";
import type { MatchAssets, MatchSlot } from "@/lib/client-match-rules";
import { ClientOnboarding } from "./client-onboarding";


export async function ClientForm({ client }: { client?: Client }) {
  const [assets, meta, taken] = await Promise.all([googleAssets(), client ? null : metaAssets().catch(() => null), client ? null : takenElsewhere().catch((): Awaited<ReturnType<typeof takenElsewhere>> => ({}))]);
  // New clients only: account lists and already-linked ids for the suggested matches on the Connections step.
  const match: { assets: MatchAssets; taken: Partial<Record<MatchSlot, string[]>> } | null = client ? null : {
    assets: { gscSites: assets?.sites, ga4: assets?.properties, googleAds: assets?.ads, metaAdAccounts: meta?.adAccounts.data, pages: meta?.pages.data },
    taken: Object.fromEntries(Object.entries(taken ?? {}).map(([k, v]) => [k, [...v]])),
  };
  return <ClientOnboarding client={client} assets={assets} match={match} />;
}
