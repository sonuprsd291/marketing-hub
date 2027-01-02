import "server-only";
import { getSetting, setSetting } from "./settings";

const key = (clientId: string) => `refresh_dismissed:${clientId}`;
/** Pages a person dismissed on Pages to refresh. They stay off that list, and the weekly autopilot skips them, until they are brought back. */
export async function dismissedPages(clientId: string): Promise<Set<string>> {
  try { const v = JSON.parse((await getSetting(key(clientId))) ?? "[]"); return new Set(Array.isArray(v) ? v.map(String) : []); } catch { return new Set(); }
}
export const saveDismissed = (clientId: string, pages: Iterable<string>) => setSetting(key(clientId), JSON.stringify([...pages].slice(-500)));
