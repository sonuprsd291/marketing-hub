import "server-only";
import { getSetting, setSetting } from "./settings";
import { KNOWN_UPDATES, mergeUpdates, parseStatusFeed, type SearchUpdate } from "./organic-drop-rules";

const FEED = "https://status.search.google.com/incidents.json";
const KEY = "search_status_updates_v2";
const DAY = 86400000;

/** Google ranking updates: built-in dates plus the live Search Status Dashboard feed (cached a day). Never throws. */
export async function searchUpdates(): Promise<SearchUpdate[]> {
  let live: SearchUpdate[] = [];
  try {
    const saved = JSON.parse((await getSetting(KEY)) ?? "null") as { at: number; items: SearchUpdate[] } | null;
    if (saved && Date.now() - saved.at < DAY && Array.isArray(saved.items)) live = saved.items;
    else {
      const res = await fetch(FEED, { signal: AbortSignal.timeout(8000), headers: { accept: "application/json" } });
      if (res.ok) {
        live = parseStatusFeed(await res.json()).slice(0, 200);
        await setSetting(KEY, JSON.stringify({ at: Date.now(), items: live }));
      } else if (saved?.items) live = saved.items;
    }
  } catch { /* offline or new feed shape: built-in dates only */ }
  return mergeUpdates(KNOWN_UPDATES, live);
}
