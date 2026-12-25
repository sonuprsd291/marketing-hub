/**
 * Re-seal every saved credential with the current CREDENTIALS_KEY (format v2).
 *
 *   npm run credentials:reseal            # dry run: counts only, changes nothing
 *   npm run credentials:reseal -- --apply # re-seals
 *
 * Use it once after setting CREDENTIALS_KEY (moves values off the AUTH_SECRET key), and when rotating the master key:
 * set the new CREDENTIALS_KEY, put the old one in CREDENTIALS_KEY_PREVIOUS, run with --apply, then remove the old key.
 *
 * Before --apply: back up the database and .env (deploy/backup.sh) and store CREDENTIALS_KEY somewhere safe off the
 * server. Values re-sealed with it can only be opened with it.
 *
 * Each value is opened, re-sealed, checked by opening it again, and written only if it hasn't changed since it was
 * read. Prints table names and counts only: never a value.
 *
 * Google and Meta agency OAuth tokens (integrations table) were stored as plain text before they were encrypted: the
 * re-seal seals those too. Until then the app still reads them as they are.
 */
import "dotenv/config";
import { and, eq } from "drizzle-orm";
import { db } from "../lib/db/index.ts";
import { pushDevices, siteConnections, clientIntegrations, repoConnections, settings, integrations } from "../lib/db/schema.ts";
import { seal, open, needsReseal, sealedWith, credentialKeyInfo } from "../lib/secret-box.ts";

const SETTINGS = {
  wp_plugin_signing_key: "wp-plugin-signing",
  google_connection_config: "google-config",
  ai_connection_config: "ai-config",
  email_connection_config: "email-config",
  bing_connection_config: "bing-config",
  youtube_connection_config: "youtube-config",
  linkedin_connection_config: "linkedin-config",
  push_keys: "push-keys",
};

/** Every place a sealed value lives: how to list it and how to swap it (only if still unchanged). */
const TARGETS = [
  {
    name: "site_connections", purpose: "site-connection",
    rows: async () => (await db.select({ id: siteConnections.id, value: siteConnections.secret }).from(siteConnections)),
    write: (r, next) => db.update(siteConnections).set({ secret: next }).where(and(eq(siteConnections.id, r.id), eq(siteConnections.secret, r.value))).returning({ id: siteConnections.id }),
  },
  {
    name: "client_integrations", purpose: "client-integration",
    rows: async () => (await db.select({ clientId: clientIntegrations.clientId, provider: clientIntegrations.provider, value: clientIntegrations.secret }).from(clientIntegrations)).filter((r) => r.value),
    write: (r, next) => db.update(clientIntegrations).set({ secret: next }).where(and(eq(clientIntegrations.clientId, r.clientId), eq(clientIntegrations.provider, r.provider), eq(clientIntegrations.secret, r.value))).returning({ p: clientIntegrations.provider }),
  },
  {
    name: "repo_connections", purpose: "repo-connection",
    rows: async () => (await db.select({ id: repoConnections.id, value: repoConnections.secret }).from(repoConnections)),
    write: (r, next) => db.update(repoConnections).set({ secret: next }).where(and(eq(repoConnections.id, r.id), eq(repoConnections.secret, r.value))).returning({ id: repoConnections.id }),
  },
  {
    name: "push_devices", purpose: "push-device",
    rows: async () => (await db.select({ id: pushDevices.id, value: pushDevices.secret }).from(pushDevices)),
    write: (r, next) => db.update(pushDevices).set({ secret: next }).where(and(eq(pushDevices.id, r.id), eq(pushDevices.secret, r.value))).returning({ id: pushDevices.id }),
  },
  // Agency OAuth tokens: one purpose per provider (see tokenPurpose in lib/settings.ts). May still be plain text.
  ...[["access_token", "accessToken"], ["refresh_token", "refreshToken"]].map(([column, field]) => ({
    name: `integrations.${column}`, purpose: (r) => `oauth-token:${r.provider}`, plaintext: true,
    rows: async () => (await db.select({ provider: integrations.provider, value: integrations[field] }).from(integrations)).filter((r) => r.value),
    write: (r, next) => db.update(integrations).set({ [field]: next }).where(and(eq(integrations.provider, r.provider), eq(integrations[field], r.value))).returning({ p: integrations.provider }),
  })),
  ...Object.entries(SETTINGS).map(([key, purpose]) => ({
    name: `settings.${key}`, purpose,
    rows: async () => (await db.select({ key: settings.key, value: settings.value }).from(settings).where(eq(settings.key, key))).filter((r) => r.value),
    write: (r, next) => db.update(settings).set({ value: next }).where(and(eq(settings.key, r.key), eq(settings.value, r.value))).returning({ key: settings.key }),
  })),
];

export async function reseal({ apply, log = console.log } = {}) {
  const info = credentialKeyInfo();
  if (!info.configured) throw new Error("CREDENTIALS_KEY is not set. Add it to .env (openssl rand -base64 48), restart the app, then run this again.");
  log(`Current key id ${info.keyId}${info.previous ? `, ${info.previous} previous key(s) kept for reading` : ""}. ${apply ? "Re-sealing." : "Dry run: nothing is changed. Add --apply to re-seal."}`);
  const totals = { current: 0, toReseal: 0, plaintext: 0, resealed: 0, changed: 0, failed: 0 };
  for (const t of TARGETS) {
    const rows = await t.rows();
    const stat = { current: 0, toReseal: 0, plaintext: 0, resealed: 0, changed: 0, failed: 0 };
    for (const r of rows) {
      const unsealed = t.plaintext && !sealedWith(r.value);
      if (!unsealed && !needsReseal(r.value)) { stat.current++; continue; }
      stat.toReseal++;
      if (unsealed) stat.plaintext++;
      if (!apply) continue;
      try {
        const purpose = typeof t.purpose === "function" ? t.purpose(r) : t.purpose;
        const plain = unsealed ? r.value : open(purpose, r.value), next = seal(purpose, plain);
        if (open(purpose, next) !== plain) throw new Error("check failed");
        const done = await t.write(r, next);
        if (done.length) stat.resealed++; else stat.changed++;
      } catch {
        stat.failed++; // the message could describe the value; only the count is printed
      }
    }
    if (rows.length) log(`${t.name}: ${rows.length} saved · ${stat.current} already current · ${stat.toReseal} to re-seal${stat.plaintext ? ` (${stat.plaintext} not encrypted yet)` : ""}${apply ? ` · ${stat.resealed} re-sealed${stat.changed ? ` · ${stat.changed} changed meanwhile (run again)` : ""}${stat.failed ? ` · ${stat.failed} could not be opened` : ""}` : ""}`);
    for (const k of Object.keys(totals)) totals[k] += stat[k];
  }
  log(`Total: ${totals.current} current, ${totals.toReseal} to re-seal${apply ? `, ${totals.resealed} re-sealed, ${totals.failed} failed` : ""}.`);
  return totals;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  reseal({ apply: process.argv.includes("--apply") })
    .then((t) => process.exit(t.failed ? 1 : 0))
    .catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
