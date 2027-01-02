import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, clientIntegrations, type ClientIntegration, type ExtraProvider } from "./db";
import { SOURCE, isNewSource, withNotes } from "./client-integrations-rules";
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

/** Save config (and the secret when one is given; a blank secret keeps the saved one). A link that now points to another source counts as not read yet. */
export async function saveLink(clientId: string, provider: ExtraProvider, settings: Record<string, string>, secret?: string | null) {
  const sealed = secret ? seal(PURPOSE, secret) : undefined;
  await db.transaction(async (tx) => {
    const [old] = await tx.select().from(clientIntegrations).where(and(eq(clientIntegrations.clientId, clientId), eq(clientIntegrations.provider, provider))).for("update");
    const config = withNotes(provider, old?.config, settings), startOver = isNewSource(provider, old?.config, config) ? { lastSyncAt: null, createdAt: new Date() } : {};
    await tx.insert(clientIntegrations).values({ clientId, provider, config, secret: sealed ?? null, lastError: null })
      .onConflictDoUpdate({ target: [clientIntegrations.clientId, clientIntegrations.provider], set: { config, lastError: null, ...startOver, ...(sealed ? { secret: sealed } : {}) } });
  });
}

/** Change the saved config from its current value (row locked, so two changes can't overwrite each other). Leaves the secret and last error alone; null when not linked. */
export async function updateLinkConfig(clientId: string, provider: ExtraProvider, change: (config: Record<string, string>) => Record<string, string>) {
  const where = and(eq(clientIntegrations.clientId, clientId), eq(clientIntegrations.provider, provider));
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(clientIntegrations).where(where).for("update");
    if (!row) return null;
    const config = change(row.config);
    await tx.update(clientIntegrations).set({ config }).where(where);
    return config;
  });
}

export async function removeLink(clientId: string, provider: ExtraProvider) {
  await db.delete(clientIntegrations).where(and(eq(clientIntegrations.clientId, clientId), eq(clientIntegrations.provider, provider)));
}

/**
 * How a sync went. `read`: the link as that sync found it. Another address, account or page can be saved meanwhile, and this says nothing about that one, so nothing is noted then.
 * The first good read also sets `createdAt`, because the days read are counted back from it (leadDays). `start`: from where instead (linkStart).
 */
export async function markLinkSync(clientId: string, provider: ExtraProvider, error: string | null, read?: ClientIntegration, start?: Date) {
  const first = start || (read && !read.lastSyncAt) ? { createdAt: start ?? new Date() } : {}, key = SOURCE[provider];
  await db.update(clientIntegrations).set(error ? { lastError: error.slice(0, 500) } : { lastSyncAt: new Date(), lastError: null, ...first })
    .where(and(eq(clientIntegrations.clientId, clientId), eq(clientIntegrations.provider, provider), read && key ? sql`${clientIntegrations.config}->>${key}::text = ${read.config[key]}` : undefined));
}

export type PublicLink = { provider: ExtraProvider; config: Record<string, string>; hasSecret: boolean; lastSyncAt: Date | null; lastError: string | null };
export const publicLink = (r: ClientIntegration): PublicLink => ({ provider: r.provider, config: r.config, hasSecret: !!r.secret, lastSyncAt: r.lastSyncAt, lastError: r.lastError });
