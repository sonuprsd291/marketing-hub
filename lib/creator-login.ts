import "server-only";
import { getIntegration, saveIntegration } from "./settings";
import { jsonFetch } from "./integrations/http";
import { CREATOR_LOGIN_PLACE, CreatorLoginError, judgeLogin, loginState, type TokenFacts } from "./creator-login-rules";

const graph = () => `https://graph.facebook.com/${process.env.META_API_VERSION || "v26.0"}`;
const ask = <T,>(path: string, token: string) => jsonFetch<T>("meta-creators", `${graph()}/${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });

/** What the Hub knows about the creator login. Never includes the token. */
export async function creatorLogin() {
  const row = await getIntegration("meta_creators"), expires = row?.expiresAt ?? null;
  return { state: loginState(Boolean(row?.accessToken), expires), name: row?.accountLabel ?? null, expires, scopes: (row?.data?.scopes as string[] | undefined) ?? null };
}

/** Checks a pasted login with Meta and saves it (encrypted) only when it is usable. */
export async function saveCreatorLogin(token: string) {
  const d = await ask<{ data?: TokenFacts }>(`debug_token?${new URLSearchParams({ input_token: token })}`, token).catch(() => { throw new CreatorLoginError("Meta didn't accept this login. Copy the whole token and try again."); });
  const v = judgeLogin(d.data);
  if (v.problem !== null) throw new CreatorLoginError(v.problem);
  const me = await ask<{ name?: string }>("me?fields=name", token).catch(() => null);
  await saveIntegration("meta_creators", { accessToken: token, expiresAt: v.expires, accountLabel: me?.name ?? null, data: { scopes: v.scopes } });
  return { name: me?.name ?? null, missing: v.missing, expires: v.expires };
}
export const removeCreatorLogin = () => saveIntegration("meta_creators", { accessToken: null, expiresAt: null, accountLabel: null, data: {} });

/** The Page access token for creator calls. Never falls back to the main Meta token, which can't have these permissions. */
export async function creatorToken(pageId: string): Promise<string> {
  const row = await getIntegration("meta_creators"), state = loginState(Boolean(row?.accessToken), row?.expiresAt ?? null);
  if (!row?.accessToken) throw new CreatorLoginError(`Creator search and messages need their own Facebook login. Add it in ${CREATOR_LOGIN_PLACE}.`);
  if (state === "ended") throw new CreatorLoginError(`The creator login has ended. Add a new one in ${CREATOR_LOGIN_PLACE}.`);
  const page = await ask<{ access_token?: string }>(`${pageId}?fields=access_token`, row.accessToken);
  if (!page.access_token) throw new CreatorLoginError("The creator login has no access to this client's Facebook Page. Make it again and select this Page and its Instagram account.");
  return page.access_token;
}
