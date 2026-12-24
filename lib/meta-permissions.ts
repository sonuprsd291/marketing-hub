import "server-only";
import { metaToken } from "./integrations/meta";
import { jsonFetch } from "./integrations/http";

/** Every Meta permission the Hub uses and what stops working without it. */
export const META_PERMISSIONS: { perm: string; feature: string; area: "Paid" | "Facebook" | "Instagram" | "Account" }[] = [
  { perm: "ads_read", feature: "Ad results, reports, alerts and the paid autopilot", area: "Paid" },
  { perm: "ads_management", feature: "Ad changes (pause ads, budgets) and ad-account write check", area: "Paid" },
  { perm: "business_management", feature: "Finding ad accounts, Pages and Instagram accounts in the Business", area: "Account" },
  { perm: "pages_show_list", feature: "Listing Facebook Pages", area: "Facebook" },
  { perm: "pages_read_engagement", feature: "Page profile, likes, comments and shares", area: "Facebook" },
  { perm: "read_insights", feature: "Facebook account insights (views, engagement, follows)", area: "Facebook" },
  { perm: "pages_read_user_content", feature: "Facebook post results in What works (fallback when published posts can’t be read)", area: "Facebook" },
  { perm: "pages_manage_posts", feature: "Publishing and scheduling Facebook posts", area: "Facebook" },
  { perm: "instagram_basic", feature: "Instagram profile, posts and competitor accounts", area: "Instagram" },
  { perm: "instagram_manage_insights", feature: "Instagram insights and post results (views, saves, shares)", area: "Instagram" },
  { perm: "instagram_content_publish", feature: "Publishing and scheduling Instagram posts", area: "Instagram" },
];

/** Only needed for creator search and messages; never reported as missing, so nothing else looks broken without them. */
export const OPTIONAL_META_PERMISSIONS: { perm: string; feature: string }[] = [
  { perm: "instagram_creator_marketplace_discovery", feature: "Creator search from Claude (needs Meta’s app review for real creators)" },
  { perm: "pages_manage_metadata", feature: "Creator search from Claude" },
  { perm: "instagram_creator_marketplace_messaging", feature: "Sending approved messages to creators (needs Meta’s app review)" },
];

export type PermissionCheck = { granted: Set<string> | null; error: string | null; expires: Date | null; source: "debug_token" | "me/permissions" | null };

const V = () => process.env.META_API_VERSION || "v26.0";
/** Reads the scopes on the saved token. debug_token works for System User tokens; /me/permissions is the fallback. */
export async function checkMetaPermissions(): Promise<PermissionCheck> {
  let token: string;
  try { token = await metaToken(); } catch (e) { return { granted: null, error: e instanceof Error ? e.message : "Meta is not connected.", expires: null, source: null }; }
  const auth = { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000) };
  try {
    const d = await jsonFetch<{ data?: { scopes?: string[]; is_valid?: boolean; expires_at?: number } }>("meta", `https://graph.facebook.com/${V()}/debug_token?${new URLSearchParams({ input_token: token })}`, auth);
    if (d.data?.is_valid === false) return { granted: new Set(), error: "The saved token is no longer valid. Generate a new one.", expires: null, source: "debug_token" };
    if (Array.isArray(d.data?.scopes)) return { granted: new Set(d.data.scopes), error: null, expires: d.data.expires_at ? new Date(d.data.expires_at * 1000) : null, source: "debug_token" };
  } catch { /* fall back */ }
  try {
    const p = await jsonFetch<{ data?: { permission: string; status: string }[] }>("meta", `https://graph.facebook.com/${V()}/me/permissions`, auth);
    return { granted: new Set((p.data ?? []).filter((x) => x.status === "granted").map((x) => x.permission)), error: null, expires: null, source: "me/permissions" };
  } catch (e) { return { granted: null, error: e instanceof Error ? e.message.slice(0, 200) : "Could not read permissions.", expires: null, source: null }; }
}

export const missingPermissions = (c: PermissionCheck) => (c.granted ? META_PERMISSIONS.filter((p) => !c.granted!.has(p.perm)) : []);
