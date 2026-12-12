/**
 * Saved website logins: how old the key is, and what the daily health check does with a result.
 * Pure (no server imports) so scripts/test-site-health.mjs can import it. The check itself is in lib/site-health.ts.
 */

/** Replace a website key after this many days (also when someone with access leaves, or after a hack). */
export const KEY_ROTATE_DAYS = 180;
const DAY = 86_400_000;

export type KeyAge = { days: number | null; due: boolean; setAt: string | null; setBy: string | null };

/** Age of the saved key from connection data. Logins saved before tracking started have no date: age unknown. */
export function keyAge(data: { keySetAt?: unknown; keySetBy?: unknown } | null | undefined, now = new Date()): KeyAge {
  const setAt = typeof data?.keySetAt === "string" && !Number.isNaN(Date.parse(data.keySetAt)) ? data.keySetAt : null;
  const setBy = typeof data?.keySetBy === "string" && data.keySetBy.trim() ? data.keySetBy.trim().slice(0, 80) : null;
  const days = setAt ? Math.max(0, Math.floor((now.getTime() - Date.parse(setAt)) / DAY)) : null;
  return { days, due: days !== null && days >= KEY_ROTATE_DAYS, setAt, setBy };
}

/** Key fields to store on save: a newly typed key restarts the age; keeping the saved key keeps its date. */
export function keyFields(newKey: boolean, previous: { keySetAt?: unknown; keySetBy?: unknown } | null | undefined, setBy: string | null, now = new Date()) {
  if (newKey) return { keySetAt: now.toISOString(), keySetBy: setBy?.trim().slice(0, 80) || null };
  const prev = keyAge(previous, now);
  return { keySetAt: prev.setAt, keySetBy: prev.setBy };
}

export const PROVIDER_LABEL = { wordpress: "WordPress", shopify: "Shopify" } as const;
export type Provider = keyof typeof PROVIDER_LABEL;

/** Error text safe to store and show: one line, no credentials in URLs, at most 300 characters. */
export function cleanError(message: string) {
  return message.replace(/\/\/[^/\s:@]+:[^/\s@]+@/g, "//").replace(/\s+/g, " ").trim().slice(0, 300) || "Unknown error";
}

/** Alert types, one per provider so a working Shopify login never clears a broken WordPress one. */
export const alertType = (kind: "site_login" | "site_key_age", provider: Provider) => `${kind}:${provider}`;

/** Alert for a login that stopped working. Critical: syncs, drafts and approved fixes for this site will fail. */
export function loginAlert(provider: Provider, site: string, error: string) {
  const what = provider === "wordpress" ? "Application Password" : "access token";
  return {
    type: alertType("site_login", provider), severity: "critical" as const,
    message: `${PROVIDER_LABEL[provider]} login for ${site} failed the daily check: ${cleanError(error).replace(/[.\s]*$/, ".")} Check the ${what} in Client setup → Website & store.`,
  };
}

/** Alert for a key past its rotation date. */
export function keyAgeAlert(provider: Provider, site: string, days: number) {
  const how = provider === "wordpress"
    ? "Create a new Application Password for the dbs-hub user, save it in Client setup → Website & store, then revoke the old one in WordPress."
    : "Create a new access token, save it in Client setup → Website & store, then revoke the old one in Shopify.";
  return { type: alertType("site_key_age", provider), severity: "warning" as const, message: `The ${PROVIDER_LABEL[provider]} key for ${site} is ${days} days old (replace every ${KEY_ROTATE_DAYS}). ${how}` };
}

/** "45 days old · set 3 Nov 2026 by Asha" style text for the Website card. */
export function keyAgeText(age: KeyAge, date: (iso: string) => string) {
  if (age.days === null) return "Key age unknown: saved before key dates were tracked. Save a new key to start tracking.";
  const old = age.days === 0 ? "Set today" : `${age.days} day${age.days === 1 ? "" : "s"} old`;
  return `${old} · set ${date(age.setAt!)}${age.setBy ? ` by ${age.setBy}` : ""}`;
}
