/*
 * Signed links for Google Sheets IMPORTDATA: a sheet can't log in, so the link carries a token made from the client id,
 * a random value saved for that client (new value = old links stop) and the Hub's secret. Pure: tests can load it.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export function feedToken(secret: string, clientId: string, nonce: string): string {
  return createHmac("sha256", secret).update(`index-sheet:${clientId}:${nonce}`).digest("hex").slice(0, 40);
}

export function tokenMatches(expected: string, given: string | null | undefined): boolean {
  const a = Buffer.from(expected), b = Buffer.from(String(given ?? ""));
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The Sheets formula that pulls the feed; it refreshes about every hour. */
export const importFormula = (url: string) => `=IMPORTDATA("${url}")`;
