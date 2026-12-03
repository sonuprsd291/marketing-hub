/** Errors a browser tab hits when the Hub was redeployed after the tab was opened. Pure, so scripts/test-stale-build.mjs can import it. */
export function isStaleBuildError(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  const { name = "", message = "" } = e as { name?: string; message?: string };
  return name === "UnrecognizedActionError" || name === "ChunkLoadError"
    || /Failed to find Server Action|Server Action .* was not found|Loading chunk [\w-]+ failed|Failed to fetch dynamically imported module/i.test(String(message));
}
