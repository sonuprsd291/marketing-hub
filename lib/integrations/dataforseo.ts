import "server-only";
import { jsonFetch, ApiError } from "./http";
import type { SerpItem, DfsVolumeResult } from "../keyword-data-math";
import { MAP_DEPTH, type LatLng, type MapItem } from "../map-grid-rules";

const BASE = "https://api.dataforseo.com/v3";
export type DfsLogin = { login: string; password: string };
type DfsTask<R> = { id?: string; status_code?: number; status_message?: string; cost?: number; data?: { tag?: string }; result?: R[] | null };
type DfsResponse<R> = { status_code?: number; status_message?: string; cost?: number; tasks?: DfsTask<R>[] };

async function call<R>(auth: DfsLogin, path: string, json?: unknown): Promise<DfsResponse<R>> {
  let r: DfsResponse<R>;
  try {
    r = await jsonFetch<DfsResponse<R>>("dataforseo", `${BASE}${path}`, {
      method: json === undefined ? "GET" : "POST", json,
      headers: { Authorization: `Basic ${Buffer.from(`${auth.login}:${auth.password}`).toString("base64")}` },
      signal: AbortSignal.timeout(60000),
    });
  } catch (e) {
    // Error replies carry DataForSEO's own message as JSON; show that in plain words.
    const m = e instanceof ApiError ? /"status_message":"([^"]+)"/.exec(e.message)?.[1] : null;
    if (m) throw new Error(`DataForSEO: ${m}${e instanceof ApiError && e.status === 401 ? " Check the API login and API password in Settings → Connections → Keyword data." : ""}`);
    throw new Error(`DataForSEO could not be reached: ${e instanceof Error ? e.message.slice(0, 150) : "network error"}`);
  }
  // 20000 = ok. Anything else is an account-level problem (wrong login, no balance); never include the password.
  if (r.status_code !== 20000) throw new Error(`DataForSEO: ${r.status_message ?? "request failed"} (${r.status_code ?? "no status"})`);
  return r;
}

/** Account balance, also used to test the login. */
export async function dataforseoBalance(auth: DfsLogin): Promise<number> {
  const r = await call<{ money?: { balance?: number } }>(auth, "/appendix/user_data");
  return Number(r.tasks?.[0]?.result?.[0]?.money?.balance ?? 0);
}

export type SerpTask = { keyword: string; tag: string };
/** Queues Google organic checks (standard queue, the cheapest). Returns DataForSEO's charged cost and how many tasks it accepted. */
export async function dataforseoPostSerp(auth: DfsLogin, tasks: SerpTask[], o: { locationCode: number; languageCode: string; depth: number; device?: "mobile" | "desktop"; locationName?: string | null }) {
  // A client's own city ("Mumbai,Maharashtra,India") when set; otherwise the agency's country code.
  const where = o.locationName ? { location_name: o.locationName } : { location_code: o.locationCode };
  let cost = 0, accepted = 0;
  const errors: string[] = [];
  for (let i = 0; i < tasks.length; i += 100) {
    const r = await call<unknown>(auth, "/serp/google/organic/task_post", tasks.slice(i, i + 100).map((t) => ({ keyword: t.keyword, tag: t.tag, ...where, language_code: o.languageCode, depth: o.depth, device: o.device ?? "mobile", priority: 1 })));
    cost += Number(r.cost ?? 0);
    for (const t of r.tasks ?? []) { if (t.status_code === 20100) accepted++; else if (t.status_message) errors.push(t.status_message); }
  }
  return { cost, accepted, errors: [...new Set(errors)].slice(0, 3) };
}

/** IDs of finished checks waiting to be read (up to 1,000 per call). Reading results is free. */
export async function dataforseoReady(auth: DfsLogin): Promise<{ id: string; tag: string }[]> {
  const r = await call<{ id?: string; tag?: string }>(auth, "/serp/google/organic/tasks_ready");
  return (r.tasks ?? []).flatMap((t) => t.result ?? []).filter((x) => x.id).map((x) => ({ id: String(x.id), tag: String(x.tag ?? "") }));
}

export async function dataforseoSerpResult(auth: DfsLogin, id: string): Promise<{ tag: string; items: SerpItem[]; ok: boolean }> {
  const r = await call<{ items?: SerpItem[] | null }>(auth, `/serp/google/organic/task_get/regular/${encodeURIComponent(id)}`);
  const t = r.tasks?.[0];
  return { tag: String(t?.data?.tag ?? ""), items: t?.result?.[0]?.items ?? [], ok: t?.status_code === 20000 };
}

/** Google Ads search volume through DataForSEO (live, up to 1,000 keywords per request). Used when Google refuses Keyword Planner. */
export async function dataforseoVolumes(auth: DfsLogin, keywords: string[], o: { locationCode: number; languageCode: string }) {
  const results: DfsVolumeResult[] = [];
  let cost = 0;
  for (let i = 0; i < keywords.length; i += 1000) {
    const r = await call<DfsVolumeResult>(auth, "/keywords_data/google_ads/search_volume/live", [{ keywords: keywords.slice(i, i + 1000), location_code: o.locationCode, language_code: o.languageCode, search_partners: false }]);
    cost += Number(r.cost ?? 0);
    const t = r.tasks?.[0];
    if (t && t.status_code !== 20000) throw new Error(`DataForSEO: ${t.status_message ?? "search volume request failed"}`);
    results.push(...(t?.result ?? []));
  }
  return { results, cost };
}

/** Keyword ideas through DataForSEO (live, one request): from up to 20 keywords, or from a page/site when no keywords are given. */
export async function dataforseoKeywordIdeas(auth: DfsLogin, input: { seeds: string[]; url: string | null }, o: { locationCode: number; languageCode: string }) {
  const body = input.seeds.length
    ? { path: "/keywords_data/google_ads/keywords_for_keywords/live", task: { keywords: input.seeds.slice(0, 20), location_code: o.locationCode, language_code: o.languageCode, search_partners: false, sort_by: "search_volume" } }
    : { path: "/keywords_data/google_ads/keywords_for_site/live", task: { target: input.url, location_code: o.locationCode, language_code: o.languageCode, search_partners: false, sort_by: "search_volume" } };
  const r = await call<DfsVolumeResult>(auth, body.path, [body.task]);
  const t = r.tasks?.[0];
  if (t && t.status_code !== 20000) throw new Error(`DataForSEO: ${t.status_message ?? "keyword ideas request failed"}`);
  return { results: t?.result ?? [], cost: Number(r.cost ?? 0) };
}

/** Queues one Google Maps search from each spot (standard queue, the cheapest). Up to 100 spots per call. */
export async function dataforseoPostMaps(auth: DfsLogin, keyword: string, spots: (LatLng & { tag: string })[], o: { languageCode: string; device?: "mobile" | "desktop" }) {
  const r = await call<unknown>(auth, "/serp/google/maps/task_post", spots.map((s) => ({ keyword, tag: s.tag, location_coordinate: `${s.lat},${s.lng},14z`, language_code: o.languageCode, device: o.device ?? "mobile", depth: MAP_DEPTH, priority: 1 })));
  const accepted = (r.tasks ?? []).filter((t) => t.status_code === 20100).length;
  return { cost: Number(r.cost ?? 0), accepted, error: (r.tasks ?? []).find((t) => t.status_code !== 20100)?.status_message ?? null };
}
/** Finished Maps checks waiting to be read (up to 1,000 per call; listed for three days). Reading is free. */
export async function dataforseoMapsReady(auth: DfsLogin): Promise<{ id: string; tag: string }[]> {
  const r = await call<{ id?: string; tag?: string }>(auth, "/serp/google/maps/tasks_ready");
  return (r.tasks ?? []).flatMap((t) => t.result ?? []).filter((x) => x.id).map((x) => ({ id: String(x.id), tag: String(x.tag ?? "") }));
}
/** "No search results" is an answer (nobody shows there), not a failure. */
const answered = (code: number | undefined) => code === 20000 || code === 40102;
export async function dataforseoMapsResult(auth: DfsLogin, id: string): Promise<{ ok: boolean; items: MapItem[] }> {
  const t = (await call<{ items?: MapItem[] | null }>(auth, `/serp/google/maps/task_get/advanced/${encodeURIComponent(id)}`)).tasks?.[0];
  return { ok: answered(t?.status_code), items: t?.result?.[0]?.items ?? [] };
}
/** One Maps search answered straight away, country-wide: used once per branch to find where it is. */
export async function dataforseoMapsLive(auth: DfsLogin, keyword: string, o: { languageCode: string; locationCode: number }): Promise<{ items: MapItem[]; cost: number }> {
  const r = await call<{ items?: MapItem[] | null }>(auth, "/serp/google/maps/live/advanced", [{ keyword, location_code: o.locationCode, language_code: o.languageCode, depth: MAP_DEPTH }]), t = r.tasks?.[0];
  if (t && !answered(t.status_code)) throw new Error(`DataForSEO: ${t.status_message ?? "Maps lookup failed"}`);
  return { items: t?.result?.[0]?.items ?? [], cost: Number(r.cost ?? 0) };
}
