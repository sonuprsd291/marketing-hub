/** Comparison dates for the connector's date-range tools. Pure (no server imports) so scripts/test-mcp-range.mjs can import it. */

export type Compare = "previous" | "year";
export type Dates = { start: string; end: string };

/** The same day a year earlier; 29 February becomes the 28th. */
export function yearBefore(day: string): string {
  const [y, m, d] = day.split("-").map(Number), last = new Date(Date.UTC(y - 1, m, 0)).getUTCDate();
  return `${y - 1}-${String(m).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/**
 * Why a comparison can't be trusted, or null. Days before the Hub's first saved figure are missing, not zero:
 * comparing with them would show a rise that never happened.
 */
export function dataGap(firstDay: string | null | undefined, prev: Dates): string | null {
  if (!firstDay) return "Not compared: the Hub has no saved data here.";
  if (firstDay > prev.end) return `Not compared: the Hub's data here starts on ${firstDay}, after ${prev.start} to ${prev.end}.`;
  if (firstDay > prev.start) return `Not compared: the Hub's data here starts on ${firstDay}, so ${prev.start} to ${prev.end} is incomplete.`;
  return null;
}

/** % change to one decimal; null when there is nothing to compare with. */
export const changePct = (now: number | null | undefined, before: number | null | undefined) => (typeof now === "number" && typeof before === "number" && before ? Math.round(((now - before) / Math.abs(before)) * 1000) / 10 : null);
