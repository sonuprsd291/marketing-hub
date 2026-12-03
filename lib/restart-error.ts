/*
 * Pure check: does a page error look like the Hub restarting or just updating (not a real bug)?
 * True for network drops and for a browser still holding the previous version's code:
 * missing JS chunks, a server action from the old build, or a cut-off RSC stream.
 * Server-side errors carry a digest and are real errors, so they never match.
 */
const PATTERNS = [
  /failed to fetch/i, /networkerror/i, /load failed/i, /network request failed/i, /connection closed/i,
  /chunkloaderror/i, /loading chunk [\w-]+ failed/i, /loading css chunk/i, /failed to fetch dynamically imported module/i,
  /importing a module script failed/i, /failed to find server action/i, /server action.*(not found|older or newer deployment)/i,
  /unexpected end of (json|input)/i,
];

export function looksLikeRestart(e: { name?: string; message?: string; digest?: string } | null | undefined): boolean {
  if (!e || e.digest) return false;
  const text = `${e.name ?? ""} ${e.message ?? ""}`;
  return PATTERNS.some((p) => p.test(text));
}

/** How long to keep retrying before showing the normal error page (the updater's restart takes 1–3 minutes). */
export const RESTART_WAIT_MS = 4 * 60_000;
export const RESTART_POLL_MS = 4_000;
