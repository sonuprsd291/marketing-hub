import "server-only";
import { jsonFetch } from "./http";
import { pageToken } from "./meta";
import type { RawCreator } from "../creator-search-rules";

export type CreatorPage = { data?: RawCreator[]; paging?: { next?: string; cursors?: { after?: string } } };

/** The Page access token creator search needs (the Page linked to the brand's Instagram account). */
export const creatorToken = (pageId: string) => pageToken(pageId);

/** Reads Meta's Creator Discovery API as one brand. Read only: nothing is sent to creators. */
export function metaCreators(igUserId: string, token: string, params: Record<string, string>) {
  return jsonFetch<CreatorPage>("meta-creators", `https://graph.facebook.com/${process.env.META_API_VERSION || "v26.0"}/${igUserId}/creator_marketplace_creators?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000),
  });
}
