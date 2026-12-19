import "server-only";
import { randomBytes } from "node:crypto";
import { feedToken, tokenMatches } from "./sheet-feed-math";
import { getSetting, setSetting } from "./settings";

const key = (clientId: string) => `index_sheet_${clientId}`;
const secret = () => { const s = process.env.AUTH_SECRET; if (!s || s.length < 16) throw new Error("AUTH_SECRET is not set."); return s; };
const urlFor = (clientId: string, nonce: string) => `${(process.env.APP_URL || "").replace(/\/+$/, "")}/api/sheet-feed/index-coverage?${new URLSearchParams({ client: clientId, t: feedToken(secret(), clientId, nonce) })}`;

/** The client's live sheet link, or null when none has been made (or it was turned off). */
export async function sheetLink(clientId: string): Promise<string | null> {
  const nonce = await getSetting(key(clientId));
  return nonce ? urlFor(clientId, nonce) : null;
}

/** Makes a new link; any older link for the client stops working. */
export async function newSheetLink(clientId: string): Promise<string> {
  const nonce = randomBytes(12).toString("hex");
  await setSetting(key(clientId), nonce);
  return urlFor(clientId, nonce);
}

export async function stopSheetLink(clientId: string) { await setSetting(key(clientId), ""); }

export async function requireFeedAccess(clientId: string, token: string | null): Promise<boolean> {
  const nonce = await getSetting(key(clientId));
  return !!nonce && tokenMatches(feedToken(secret(), clientId, nonce), token);
}
