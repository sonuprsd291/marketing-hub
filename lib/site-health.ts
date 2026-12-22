import "server-only";
import { and, eq, inArray, lt } from "drizzle-orm";
import { db, alerts, siteConnections, type Alert, type Client, type SiteConnection } from "./db";
import { wordpressFor, shopifyFor } from "./site-connections";
import { today } from "./dates";
import { alertType, cleanError, keyAge, keyAgeAlert, loginAlert, type Provider } from "./site-health-rules";

type Result = { ok: true; data: Record<string, unknown> } | { ok: false; error: string };

/** Signs in with the saved key and reads something small. Never returns or logs the key. */
async function probe(conn: SiteConnection): Promise<Result> {
  try {
    if (conn.provider === "wordpress") {
      const wp = wordpressFor(conn);
      const me = await wp.me();
      // The plugin is optional: a missing plugin is not a failed login; an error reading it is only noted.
      const plugin = await wp.dbsStatus().then((p) => ({ p }), () => null);
      const checkedAt = new Date().toISOString();
      return { ok: true, data: { name: me.name, ...(plugin ? { dbsPlugin: plugin.p ? { version: plugin.p.version, engine: plugin.p.engine, admin: plugin.p.admin, updates: Boolean(plugin.p.updates), canUpdate: Boolean(plugin.p.canUpdate), checkedAt } : null } : {}) } };
    }
    const shop = shopifyFor(conn), info = await shop.shop();
    // Permissions are re-read too, so the scope list never goes stale. A failed read is not a failed login.
    const scopes = await shop.scopes().catch(() => null);
    return { ok: true, data: { name: info.name, ...(scopes ? { scopes, scopesCheckedAt: new Date().toISOString() } : {}) } };
  } catch (e) {
    return { ok: false, error: cleanError(e instanceof Error ? e.message : String(e)) };
  }
}

/** Opens a new alert unless the same kind is already open for this client; returns it when created. */
async function raise(clientId: string, a: { type: string; severity: string; message: string }, repeatDaily: boolean): Promise<Alert | null> {
  if (!repeatDaily) {
    const open = await db.select({ id: alerts.id }).from(alerts).where(and(eq(alerts.clientId, clientId), eq(alerts.type, a.type), eq(alerts.resolved, false))).limit(1);
    if (open.length) return null;
  }
  const day = today();
  const [created] = await db.insert(alerts).values({ ...a, clientId, day }).onConflictDoNothing().returning();
  // A newer alert of the same kind replaces older open ones, so each problem shows once.
  if (created) await db.update(alerts).set({ resolved: true }).where(and(eq(alerts.clientId, clientId), eq(alerts.type, a.type), eq(alerts.resolved, false), lt(alerts.day, day)));
  return created ?? null;
}

const resolve = (clientId: string, type: string) => db.update(alerts).set({ resolved: true }).where(and(eq(alerts.clientId, clientId), eq(alerts.type, type), eq(alerts.resolved, false)));

/**
 * Daily check of every saved website login for these clients (part of the daily job).
 * A failed login sets the connection to error and raises a critical alert; a working one clears it.
 * A key past its rotation date raises one warning until it is replaced. One site's failure never stops the others.
 */
export async function checkSiteConnections(list: Client[]) {
  const names = new Map(list.map((c) => [c.id, c.name]));
  const out = { checked: 0, failed: [] as string[], alerts: [] as { client: string; alert: Alert }[], errors: [] as string[] };
  if (!list.length) return out;
  const conns = await db.select().from(siteConnections).where(inArray(siteConnections.clientId, list.map((c) => c.id)));
  for (const conn of conns) {
    const client = names.get(conn.clientId) ?? "Client", provider = conn.provider as Provider;
    try {
      const r = await probe(conn);
      out.checked++;
      const at = new Date().toISOString();
      if (r.ok) {
        await db.update(siteConnections).set({ status: "ok", lastError: null, data: { ...conn.data, ...r.data, healthCheckedAt: at } }).where(eq(siteConnections.id, conn.id));
        await resolve(conn.clientId, alertType("site_login", provider));
      } else {
        out.failed.push(`${client} (${provider})`);
        await db.update(siteConnections).set({ status: "error", lastError: r.error, data: { ...conn.data, healthCheckedAt: at } }).where(eq(siteConnections.id, conn.id));
        const a = await raise(conn.clientId, loginAlert(provider, conn.siteUrl, r.error), true);
        if (a) out.alerts.push({ client, alert: a });
      }
      const age = keyAge(conn.data);
      if (age.due) {
        const a = await raise(conn.clientId, keyAgeAlert(provider, conn.siteUrl, age.days!), false);
        if (a) out.alerts.push({ client, alert: a });
      } else if (age.days !== null) await resolve(conn.clientId, alertType("site_key_age", provider));
    } catch (e) {
      out.errors.push(`${client}/${provider} check: ${cleanError(e instanceof Error ? e.message : String(e))}`);
    }
  }
  return out;
}
