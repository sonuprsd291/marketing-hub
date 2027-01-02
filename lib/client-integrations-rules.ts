/**
 * Whether a saved link now points to another source. What was read until then came from the old one, so saveLink() makes the link start over as
 * not read yet. Pure: no server imports, so scripts/test-client-integrations.mjs can load it.
 */
import type { ExtraProvider } from "./db";

/** The setting that says where a link reads from. Only the Business Suite: the other links would need more than new dates for another account. */
const SOURCE: Partial<Record<ExtraProvider, string>> = { dbs_suite: "url" };

/** `was`: the saved settings, none for a first link. A CRM that only moved to a new domain can't be told from another CRM, so every new address counts; a new key or label doesn't. */
export function isNewSource(provider: ExtraProvider, was: Record<string, string> | undefined, now: Record<string, string>): boolean {
  const key = SOURCE[provider];
  return !!key && !!was && was[key] !== now[key];
}
