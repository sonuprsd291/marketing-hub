import { asc } from "drizzle-orm";
import { googleAssets } from "@/lib/asset-discovery";
import { clientNames } from "@/lib/client-groups";
import { db, clients, type Client } from "@/lib/db";
import { ClientOnboarding } from "./client-onboarding";


export async function ClientForm({ client }: { client?: Client }) {
  const [assets, all] = await Promise.all([googleAssets(), db.select({ name: clients.name, clientGroup: clients.clientGroup }).from(clients).orderBy(asc(clients.name))]);
  // Clients this business could belong to: every client already in the Hub, except this business itself.
  const groups = clientNames(all.filter((x) => x.name !== client?.name));
  return <ClientOnboarding client={client} assets={assets} groups={groups} />;
}
