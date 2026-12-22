import "server-only";
import { getSetting, setSetting } from "./settings";
import { parseStandards, type Standards } from "./ad-metrics";
import type { Client } from "./db";

/** Agency standards are kept per currency, because costs in one currency mean nothing in another. */
const agencyKey = (currency: string) => `ad_standards:${currency.toUpperCase()}`;
const clientKey = (id: string) => `ad_standards:client:${id}`;

export async function getAdStandards(c: Pick<Client, "id" | "currency">): Promise<{ agency: Standards; client: Standards }> {
  const [agency, client] = await Promise.all([getSetting(agencyKey(c.currency || "INR")), getSetting(clientKey(c.id))]);
  return { agency: parseStandards(agency), client: parseStandards(client) };
}
export const saveAdStandards = (c: Pick<Client, "id" | "currency">, scope: "agency" | "client", v: Standards) =>
  setSetting(scope === "agency" ? agencyKey(c.currency || "INR") : clientKey(c.id), JSON.stringify(v));
