/**
 * Whether a saved link now points to another source. What was read until then came from the old one, so saveLink() makes the link start over as
 * not read yet. Pure: no server imports, so scripts/test-client-integrations.mjs can load it.
 */
import type { ExtraProvider } from "./db";

/** The setting that says where a link reads from. An IndiaMART key doesn't say whose account it opens, and a Google profile keeps its figures and reviews per location. */
export const SOURCE: Partial<Record<ExtraProvider, string>> = { dbs_suite: "url", merchant: "accountId", linkedin: "orgId" };

/** `was`: the saved settings, none for a first link. A CRM that only moved to a new domain can't be told from another CRM, so every new address counts; a new key, label or name doesn't. */
export function isNewSource(provider: ExtraProvider, was: Record<string, string> | undefined, now: Record<string, string>): boolean {
  const key = SOURCE[provider];
  return !!key && !!was && was[key] !== now[key];
}

/** The settings for a LinkedIn page picked from the list. The same page again keeps its followers, also when the sync that follows fails. */
export const pageSettings = (org: { id: string; name: string; vanity: string | null }, was?: Record<string, string>): Record<string, string> =>
  ({ ...(was?.orgId === org.id ? was : {}), orgId: org.id, name: org.name, ...(org.vanity ? { vanity: org.vanity } : {}) });
