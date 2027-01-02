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

type Config = Record<string, string>;

/**
 * Save config (and the secret when one is given; a blank secret keeps the saved one). A link that now points to another source counts as not read yet.
 * `settings`: the config, or what makes it from the saved one (row locked; undefined for a first link). Returns the config as it was saved.
 */
export async function saveLink(clientId: string, provider: ExtraProvider, settings: Config | ((was: Config | undefined) => Config), secret?: string | null): Promise<Config> {
  const sealed = secret ? seal(PURPOSE, secret) : undefined;
  return db.transaction(async (tx) => {
    const [old] = await tx.select().from(clientIntegrations).where(and(eq(clientIntegrations.clientId, clientId), eq(clientIntegrations.provider, provider))).for("update");
    const config = withNotes(provider, old?.config, typeof settings === "function" ? settings(old?.config) : settings), startOver = isNewSource(provider, old?.config, config) ? { lastSyncAt: null, createdAt: new Date() } : {};
    await tx.insert(clientIntegrations).values({ clientId, provider, config, secret: sealed ?? null, lastError: null })
      .onConflictDoUpdate({ target: [clientIntegrations.clientId, clientIntegrations.provider], set: { config, lastError: null, ...startOver, ...(sealed ? { secret: sealed } : {}) } });
    return config;
  });
}

/** Change a link from its current row (locked, so two changes can't overwrite each other). `change` returns what to set, or null to leave it all. Null when nothing was set, also when not linked. */
export async function changeLink(clientId: string, provider: ExtraProvider, change: (row: ClientIntegration) => Partial<Pick<ClientIntegration, "config" | "lastSyncAt" | "lastError">> | null): Promise<ClientIntegration | null> {
  const where = and(eq(clientIntegrations.clientId, clientId), eq(clientIntegrations.provider, provider));
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(clientIntegrations).where(where).for("update"), set = row ? change(row) : null;
    if (!set) return null;
    await tx.update(clientIntegrations).set(set).where(where);
    return { ...row, ...set };
  });
}

/** Change only the saved config, the same way. Leaves the secret and last error alone; null when not linked. */
export async function updateLinkConfig(clientId: string, provider: ExtraProvider, change: (config: Config) => Config): Promise<Config | null> {
  return (await changeLink(clientId, provider, (row) => ({ config: change(row.config) })))?.config ?? null;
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
