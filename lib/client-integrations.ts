import "server-only";
import { and, eq } from "drizzle-orm";
import { db, clientIntegrations, type ClientIntegration, type ExtraProvider } from "./db";
import { seal, open } from "./secret-box";

/*
 * Extra per-client connections: DBS Business Suite, IndiaMART, Google Business Profile, Merchant Center, LinkedIn.
 * Secrets are sealed with AES-GCM; only `publicIntegration` (no secret) ever reaches a page.
 */

const PURPOSE = "client-integration";

export async function getLink(clientId: string, provider: ExtraProvider): Promise<ClientIntegration | null> {
  const [row] = await db.select().from(clientIntegrations).where(and(eq(clientIntegrations.clientId, clientId), eq(clientIntegrations.provider, provider)));
  return row ?? null;
}

export async function linksOf(clientId: string): Promise<ClientIntegration[]> {
  return db.select().from(clientIntegrations).where(eq(clientIntegrations.clientId, clientId));
}

export async function allLinks(provider: ExtraProvider): Promise<ClientIntegration[]> {
  return db.select().from(clientIntegrations).where(eq(clientIntegrations.provider, provider));
}

/** The saved secret in plain text (server only). */
export function secretOf(row: ClientIntegration): string | null {
  return row.secret ? open(PURPOSE, row.secret) : null;
}

/** Save config (and the secret when one is given; a blank secret keeps the saved one). */
export async function saveLink(clientId: string, provider: ExtraProvider, config: Record<string, string>, secret?: string | null) {
  const sealed = secret ? seal(PURPOSE, secret) : undefined;
  await db.insert(clientIntegrations).values({ clientId, provider, config, secret: sealed ?? null, lastError: null })
    .onConflictDoUpdate({ target: [clientIntegrations.clientId, clientIntegrations.provider], set: { config, lastError: null, ...(sealed ? { secret: sealed } : {}) } });
}

/** Merge sync-time facts (rating, review link) into the saved config without touching the secret or the last error. */
export async function mergeLinkConfig(clientId: string, provider: ExtraProvider, patch: Record<string, string>) {
  const row = await db.query.clientIntegrations.findFirst({ where: and(eq(clientIntegrations.clientId, clientId), eq(clientIntegrations.provider, provider)) });
  if (row) await db.update(clientIntegrations).set({ config: { ...row.config, ...patch } }).where(and(eq(clientIntegrations.clientId, clientId), eq(clientIntegrations.provider, provider)));
}

export async function removeLink(clientId: string, provider: ExtraProvider) {
  await db.delete(clientIntegrations).where(and(eq(clientIntegrations.clientId, clientId), eq(clientIntegrations.provider, provider)));
}

export async function markLinkSync(clientId: string, provider: ExtraProvider, error: string | null) {
  await db.update(clientIntegrations).set(error ? { lastError: error.slice(0, 500) } : { lastSyncAt: new Date(), lastError: null })
    .where(and(eq(clientIntegrations.clientId, clientId), eq(clientIntegrations.provider, provider)));
}

export type PublicLink = { provider: ExtraProvider; config: Record<string, string>; hasSecret: boolean; lastSyncAt: Date | null; lastError: string | null };
export const publicLink = (r: ClientIntegration): PublicLink => ({ provider: r.provider, config: r.config, hasSecret: !!r.secret, lastSyncAt: r.lastSyncAt, lastError: r.lastError });
