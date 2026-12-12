/**
 * The Google permissions (OAuth scopes) the Hub asks for, what each is for, and which ones Google actually granted.
 * Google lets people untick permissions on its consent screen; an unticked one only fails later with
 * "403 insufficient authentication scopes", so the Hub checks at connect time and says which are missing.
 * Pure (no server imports) so scripts/test-google-scopes.mjs can import it.
 */

const AUTH = "https://www.googleapis.com/auth/";
export const GOOGLE_SCOPES = [
  { scope: "openid", label: "Sign-in", check: false },
  { scope: "email", label: "Email address", check: false },
  { scope: `${AUTH}webmasters.readonly`, label: "Search Console", check: true },
  { scope: `${AUTH}webmasters`, label: "Search Console sitemaps and indexing", check: true },
  { scope: `${AUTH}analytics.readonly`, label: "Google Analytics", check: true },
  { scope: `${AUTH}adwords`, label: "Google Ads", check: true },
  // Google Business Profile (reviews, replies, calls/directions) and Merchant Center (product feed, Shopping results)
  { scope: `${AUTH}business.manage`, label: "Business Profile", check: true },
  { scope: `${AUTH}content`, label: "Merchant Center", check: true },
] as const;
export const REQUESTED_SCOPES: string[] = GOOGLE_SCOPES.map((s) => s.scope);

/** Google's space-separated `scope` from a token response; null when it didn't send one. */
export function parseGranted(scope: unknown): string[] | null {
  if (typeof scope !== "string" || !scope.trim()) return null;
  return [...new Set(scope.trim().split(/\s+/))];
}

/** Permissions the Hub needs that Google didn't grant. Unknown (null) means not checked yet: nothing is reported missing. */
export function missingGoogleScopes(granted: string[] | null | undefined): { scope: string; label: string }[] {
  if (!granted) return [];
  const have = new Set(granted);
  // Search Console full access includes read-only.
  if (have.has(`${AUTH}webmasters`)) have.add(`${AUTH}webmasters.readonly`);
  return GOOGLE_SCOPES.filter((s) => s.check && !have.has(s.scope)).map(({ scope, label }) => ({ scope, label }));
}

/** Granted scopes as stored on the Google integration row (`data.grantedScopes`). */
export function storedGranted(data: unknown): string[] | null {
  const g = (data as { grantedScopes?: unknown } | null | undefined)?.grantedScopes;
  return Array.isArray(g) && g.every((x) => typeof x === "string") ? g : null;
}

/** Which permission each Google API call needs, by the service name used in its errors. */
const SERVICE_SCOPE: Record<string, string> = {
  "search-console": `${AUTH}webmasters`, ga4: `${AUTH}analytics.readonly`, "ga4-admin": `${AUTH}analytics.readonly`, "google-ads": `${AUTH}adwords`, "google-ads-keyword-planner": `${AUTH}adwords`,
  merchant: `${AUTH}content`, "google-business": `${AUTH}business.manage`,
};
export const scopeLabel = (service: string) => GOOGLE_SCOPES.find((s) => s.scope === SERVICE_SCOPE[service])?.label ?? null;

/** Google's "the sign-in doesn't include this permission" error. */
export const isScopeError = (message: string) => /insufficient authentication scopes|ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficientPermissions|Insufficient Permission/i.test(message);

export function scopeErrorText(service: string) {
  const label = scopeLabel(service);
  return label
    ? `Google didn't give the Hub permission for ${label}. Reconnect Google in Settings → Connections and tick ${label} on Google's permission screen.`
    : "Google didn't give the Hub a permission this needs. Reconnect Google in Settings → Connections and tick every permission on Google's permission screen.";
}

/** The note after connecting, when some permissions were left unticked. */
export function connectNote(missing: { label: string }[]): string | null {
  if (!missing.length) return null;
  const names = missing.map((m) => m.label);
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `Google connected, but ${list} ${names.length === 1 ? "wasn't" : "weren't"} allowed. Those parts won't work until you reconnect and tick ${names.length === 1 ? "it" : "them"} on Google's permission screen.`;
}
