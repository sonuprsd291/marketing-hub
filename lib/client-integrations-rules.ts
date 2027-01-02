/**
 * Whether a saved link now points to another source. What was read until then came from the old one, so saveLink() makes the link start over as
 * not read yet. Pure: no server imports, so scripts/test-client-integrations.mjs can load it.
 */
import type { ExtraProvider } from "./db";

/**
 * The setting that says where a link reads from. An IndiaMART key doesn't say whose account it is for, so the form asks, and another account gets another date there
 * (formSettings in indiamart-rules.ts). Not Google Business Profile, whose locations share one sync date.
 */
export const SOURCE: Partial<Record<ExtraProvider, string>> = { dbs_suite: "url", indiamart: "accountAt", merchant: "accountId", linkedin: "orgId" };
/** What a sync notes in the settings. It belongs to the source it was read from. */
const NOTED: Partial<Record<ExtraProvider, string[]>> = { linkedin: ["followers", "followersAt"] };

/** `was`: the saved settings, none for a first link. A CRM that only moved to a new domain can't be told from another CRM, so every new address counts; a new key, label or name doesn't. */
export function isNewSource(provider: ExtraProvider, was: Record<string, string> | undefined, now: Record<string, string>): boolean {
  const key = SOURCE[provider];
  return !!key && !!was && was[key] !== now[key];
}

/** The settings to save. What a sync noted stays when the same source is chosen again, and goes with the old one. */
export function withNotes(provider: ExtraProvider, was: Record<string, string> | undefined, now: Record<string, string>): Record<string, string> {
  if (!was || isNewSource(provider, was, now)) return now;
  return { ...Object.fromEntries((NOTED[provider] ?? []).flatMap((k) => (was[k] === undefined ? [] : [[k, was[k]]]))), ...now };
}
