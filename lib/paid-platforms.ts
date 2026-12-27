/** Which ad platforms a client's paid checks cover. Pure: no server imports, so it can be unit-tested. */
export type Platform = "meta" | "google_ads";
export const PLATFORMS: { id: Platform; tool: "meta_ads" | "google_ads"; label: string }[] = [{ id: "meta", tool: "meta_ads", label: "Meta Ads" }, { id: "google_ads", tool: "google_ads", label: "Google Ads" }];
type Switches = { on: boolean; meta: boolean; google: boolean };
const KEY = { meta: "meta", google_ads: "google" } as const;

/** Is this platform checked for the client? `on` is the client's main switch. */
export const platformOn = (v: Switches, p: Platform) => v.on && v[KEY[p]];
/**
 * Switches one platform and leaves the others as they are. `has` = the platforms this client uses.
 * With none left the main switch goes off and both are ready again, so turning it back on covers everything.
 */
export function withPlatform<T extends Switches>(v: T, p: Platform, want: boolean, has: Platform[]): T {
  const next = (x: Platform) => (x === p ? want : platformOn(v, x));
  if (!has.some(next)) return { ...v, on: false, meta: true, google: true };
  const keep = (x: Platform) => (has.includes(x) ? next(x) : true);
  return { ...v, on: true, meta: keep("meta"), google: keep("google_ads") };
}
/** Budget pacing and AI ideas look at all platforms together, so only one platform's run does them: the first that is running. */
export const sharedRunner = (running: Platform[]): Platform | null => PLATFORMS.find((x) => running.includes(x.id))?.id ?? null;
