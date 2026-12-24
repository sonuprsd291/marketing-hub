import "server-only";
import { jsonFetch } from "./http";
import { pageToken } from "./meta";
import type { RawCreator } from "../creator-search-rules";

export type CreatorPage = { data?: RawCreator[]; paging?: { next?: string; cursors?: { after?: string } } };

/** The Page access token creator search needs (the Page linked to the brand's Instagram account). */
export const creatorToken = (pageId: string) => pageToken(pageId);

/** Reads Meta's Creator Discovery API as one brand. Read only: nothing is sent to creators. */
export function metaCreators(igUserId: string, token: string, params: Record<string, string>) {
  return jsonFetch<CreatorPage>("meta-creators", `${graph()}/${igUserId}/creator_marketplace_creators?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000),
  });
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
