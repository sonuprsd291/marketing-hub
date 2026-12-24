/* The separate Facebook login used only for creator search and messages. Meta doesn't offer these permissions on System User tokens. Pure (no server imports). */

export const CREATOR_LOGIN_PERMISSIONS = ["instagram_creator_marketplace_discovery", "instagram_creator_marketplace_messaging", "instagram_basic", "pages_show_list", "pages_manage_metadata", "pages_read_user_content", "business_management"] as const;
export const CREATOR_LOGIN_PLACE = "Settings → Connections → Creator login";
/** Days before the end when the Hub starts asking for a new login. */
export const WARN_DAYS = 10;
const MIN_DAYS = 7, DAY = 86400000;

/** A problem a person can fix; the message is safe to show. */
export class CreatorLoginError extends Error {}

export type TokenFacts = { is_valid?: boolean; scopes?: string[]; expires_at?: number; data_access_expires_at?: number };
export type LoginVerdict = { problem: string } | { problem: null; scopes: string[]; missing: string[]; expires: Date | null };

/** Whether a pasted login is worth saving. Nothing is saved when it isn't, so a working login is never replaced by a bad one. */
export function judgeLogin(d: TokenFacts | undefined, now = Date.now()): LoginVerdict {
  if (!d || !Array.isArray(d.scopes)) return { problem: "Meta couldn't check this login. Try again in a minute." };
  if (d.is_valid === false) return { problem: "This login is no longer valid. Make a new one." };
  if (!d.scopes.includes(CREATOR_LOGIN_PERMISSIONS[0])) return { problem: `This login doesn't have ${CREATOR_LOGIN_PERMISSIONS[0]}. Make it with your own Facebook login, not a System User.` };
  // 0 means it never ends. Meta also ends data access on its own date, so the earlier one counts.
  const ends = [d.expires_at, d.data_access_expires_at].filter((x): x is number => !!x).map((x) => x * 1000);
  const expires = ends.length ? new Date(Math.min(...ends)) : null;
  if (expires && expires.getTime() - now < MIN_DAYS * DAY) return { problem: "This login ends within a week. Open it in Meta's Access Token Debugger, click Extend Access Token, and paste the new one here." };
  return { problem: null, scopes: d.scopes, missing: CREATOR_LOGIN_PERMISSIONS.filter((p) => !d.scopes!.includes(p)), expires };
}

export type LoginState = "none" | "ended" | "ending" | "ok";
export function loginState(connected: boolean, expires: Date | null, now = Date.now()): LoginState {
  if (!connected) return "none";
  if (!expires) return "ok";
  const left = expires.getTime() - now;
  return left <= 0 ? "ended" : left < WARN_DAYS * DAY ? "ending" : "ok";
}
