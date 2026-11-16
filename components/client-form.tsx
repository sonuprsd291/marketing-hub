import { googleAssets } from "@/lib/asset-discovery";
import type { Client } from "@/lib/db";
import { ClientOnboarding } from "./client-onboarding";


export async function ClientForm({ client }: { client?: Client }) {
  const assets = await googleAssets();
  return <ClientOnboarding client={client} assets={assets} />;
}
