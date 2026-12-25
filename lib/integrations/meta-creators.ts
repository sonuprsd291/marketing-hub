import "server-only";
import { ApiError, jsonFetch } from "./http";
import type { RawCreator } from "../creator-search-rules";

export type CreatorPage = { data?: RawCreator[]; paging?: { next?: string; cursors?: { after?: string } } };

/** Reads Meta's Creator Discovery API as one brand. Read only: nothing is sent to creators. */
export function metaCreators(igUserId: string, token: string, params: Record<string, string>) {
  return jsonFetch<CreatorPage>("meta-creators", `${graph()}/${igUserId}/creator_marketplace_creators?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000),
  });
}

/**
 * Reads one creator by username. Before app review Meta refuses that lookup (error 210) even for the app's own Instagram Testers,
 * but does list them, so then the brand's list is read and only the exact username is accepted.
 */
export function creatorLookup(ask: (params: Record<string, string>) => Promise<CreatorPage>, username: string) {
  let listed = false;
  const fromList = async (fields: string) => (await ask({ fields: /(^|,)username(,|$)/.test(fields) ? fields : `username,${fields}` })).data?.find((r) => r.username?.toLowerCase() === username.toLowerCase());
  return async (fields: string): Promise<RawCreator | undefined> => {
    if (listed) return fromList(fields);
    try { return (await ask({ username, fields })).data?.[0]; }
    catch (e) {
      // 3961033 = no such username: nothing to look for in the list.
      if (!(e instanceof ApiError) || e.code !== 210 || e.subcode === 3961033) throw e;
      const found = await fromList(fields).catch(() => undefined);
      if (!found) throw e;
      listed = true;
      return found;
    }
  };
}

const graph = () => `https://graph.facebook.com/${process.env.META_API_VERSION || "v26.0"}`;

/** Sends one message to a creator's Partnership folder. Only call for a message a person approved. */
export function sendCreatorMessage(pageId: string, token: string, messagingId: string, text: string) {
  return jsonFetch<{ message_id?: string }>("meta-creators", `${graph()}/${pageId}/messages`, {
    method: "POST", headers: { Authorization: `Bearer ${token}` }, json: { recipient: { id: messagingId }, message: { text }, folder: "partnership" }, signal: AbortSignal.timeout(30000),
  });
}

export type ThreadMessage = { id: string; created_time?: string; from?: { username?: string }; to?: { data?: { username?: string }[] }; message?: string };
/** Newest Partnership-folder threads with their latest messages. Meta allows 2 calls a second per Page, so they are read one by one. */
export async function partnershipThreads(pageId: string, token: string, max = 10) {
  const get = <T,>(path: string, q: Record<string, string>) => jsonFetch<{ data?: T[] }>("meta-creators", `${graph()}/${path}?${new URLSearchParams(q)}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
  const threads = (await get<{ id: string; updated_time?: string }>(`${pageId}/conversations`, { platform: "instagram", folder: "partnership" })).data ?? [];
  const out: { updated: string | null; messages: ThreadMessage[] }[] = [];
  for (const t of threads.slice(0, max)) {
    await new Promise((r) => setTimeout(r, 550));
    out.push({ updated: t.updated_time ?? null, messages: (await get<ThreadMessage>(`${t.id}/messages`, { fields: "id,created_time,from,to,message" })).data ?? [] });
  }
  return { threads: out, more: threads.length > max };
}
