/**
 * Fake Google Ads Keyword Planner + DataForSEO for tests. Replaces global fetch for those hosts only;
 * any other host gets a 503 so a test can never reach the real internet by accident.
 * Load with `--import ./scripts/fixtures/keyword-data-mock.mjs` or import it first.
 */
export const LOGIN = "test@agency.example", PASSWORD = "right-password-123";
const auth = `Basic ${Buffer.from(`${LOGIN}:${PASSWORD}`).toString("base64")}`;
const state = globalThis.__kwMock ??= { calls: [], pending: new Map(), maps: new Map(), mapPlaces: [], mapAnswer: () => null, nextId: 1, ranks: { carton: { position: 4, url: "https://www.example.com/carton" } }, adsDenied: new Set(["9999999999"]) };
export const mock = state;
export const reset = () => { state.calls.length = 0; state.pending.clear(); state.maps.clear(); };

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const ok = (tasks, cost = 0) => json({ version: "0.1", status_code: 20000, status_message: "Ok.", cost, tasks_count: tasks.length, tasks });

async function dataforseo(url, init) {
  if (init.headers?.Authorization !== auth) return json({ status_code: 40100, status_message: "You are not authorized to access this resource." }, 401);
  const path = url.pathname.replace(/^\/v3/, "");
  if (path === "/appendix/user_data") return ok([{ id: "u", status_code: 20000, result: [{ login: LOGIN, money: { balance: 49.5 } }] }]);
  if (path === "/serp/google/organic/task_post") {
    const body = JSON.parse(init.body);
    if (body.length > 100) return json({ status_code: 40000, status_message: "Too many tasks in one request." }, 400);
    const tasks = body.map((t) => {
      if (!t.keyword) return { id: "x", status_code: 40501, status_message: "Invalid Field: 'keyword'.", cost: 0, data: t };
      const id = `task-${state.nextId++}`, cost = 0.0006 * Math.ceil((t.depth ?? 10) / 10);
      state.pending.set(id, { ...t, cost });
      return { id, status_code: 20100, status_message: "Task Created.", cost, data: t };
    });
    return ok(tasks, tasks.reduce((a, t) => a + t.cost, 0));
  }
  if (path === "/serp/google/organic/tasks_ready") {
    // A task from some other tool on the same account, which the Hub must ignore.
    const result = [...state.pending].map(([id, t]) => ({ id, tag: t.tag, se: "google", se_type: "organic" })).concat([{ id: "foreign-1", tag: "other-tool", se: "google" }]);
    return ok([{ id: "r", status_code: 20000, result_count: result.length, result }]);
  }
  if (path === "/keywords_data/google_ads/search_volume/live") {
    const [t] = JSON.parse(init.body);
    if (t.keywords.length > 1000) return ok([{ id: "v", status_code: 40501, status_message: "Too many keywords.", result: null }]);
    const result = t.keywords.filter((k) => !k.includes("nodata")).map((k) => ({ keyword: k, location_code: t.location_code, language_code: t.language_code, search_volume: k.length * 10, competition: "LOW", competition_index: 12, low_top_of_page_bid: 0.11, high_top_of_page_bid: 0.876,
      monthly_searches: [{ year: 2026, month: 11, search_volume: 70 }, { year: 2026, month: 10, search_volume: 60 }] }));
    return ok([{ id: "v", status_code: 20000, status_message: "Ok.", cost: 0.075, result }], 0.075);
  }
  // Google Maps: queued spots, the ready list, one spot's answer and the immediate lookup that finds a branch.
  if (path === "/serp/google/maps/task_post") {
    const body = JSON.parse(init.body);
    if (body.some((t) => t.keyword.includes("refused"))) return ok(body.map((t) => ({ id: "x", status_code: 40501, status_message: "Invalid Field: 'keyword'.", cost: 0, data: t })));
    const tasks = body.map((t) => { const id = `map-${state.nextId++}`; state.maps.set(id, t); return { id, status_code: 20100, status_message: "Task Created.", cost: 0.0006, data: t }; });
    return ok(tasks, tasks.length * 0.0006);
  }
  if (path === "/serp/google/maps/tasks_ready") return ok([{ id: "r", status_code: 20000, result: [...state.maps].map(([id, t]) => ({ id, tag: t.tag })).concat([{ id: "foreign-2", tag: "other-tool" }]) }]);
  if (path === "/serp/google/maps/live/advanced") return ok([{ id: "l", status_code: 20000, cost: 0.002, result: [{ items: state.mapPlaces }] }], 0.002);
  const g = /^\/serp\/google\/maps\/task_get\/advanced\/(.+)$/.exec(path);
  if (g) {
    const t = state.maps.get(g[1]);
    state.maps.delete(g[1]);
    if (!t) return ok([{ id: g[1], status_code: 40403, status_message: "Results Expired.", result: null }]);
    const items = state.mapAnswer(t);
    return ok([{ id: g[1], ...(items ? { status_code: 20000, result: [{ items }] } : { status_code: 40102, status_message: "No Search Results.", result: null }), data: { tag: t.tag } }]);
  }
  const m = /^\/serp\/google\/organic\/task_get\/regular\/(.+)$/.exec(path);
  if (m) {
    const id = decodeURIComponent(m[1]), t = state.pending.get(id);
    if (!t) return ok([{ id, status_code: 40403, status_message: "Results Expired.", data: { tag: "other-tool" }, result: null }]);
    state.pending.delete(id);
    const hit = Object.entries(state.ranks).find(([k]) => t.keyword.includes(k))?.[1];
    const items = [
      { type: "paid", rank_group: 1, rank_absolute: 1, domain: "www.example.com", url: "https://www.example.com/ad" },
      { type: "organic", rank_group: 1, rank_absolute: 2, domain: "competitor.example", url: "https://competitor.example/" },
      ...(hit ? [{ type: "organic", rank_group: hit.position, rank_absolute: hit.position + 1, domain: new URL(hit.url).hostname, url: hit.url }] : []),
    ];
    return ok([{ id, status_code: 20000, status_message: "Ok.", data: { tag: t.tag, keyword: t.keyword }, result: [{ keyword: t.keyword, items }] }]);
  }
  return json({ status_code: 40400, status_message: "Not Found." }, 404);
}

async function googleAds(url, init) {
  const m = /customers\/(\d+):(?:generateKeywordHistoricalMetrics|generateKeywordIdeas)$/.exec(url.pathname);
  if (!m) return json({ error: { message: "not mocked" } }, 404);
  if (!String(init.headers?.Authorization ?? "").startsWith("Bearer ")) return json({ error: { message: "Request is missing required authentication credential." } }, 401);
  if (state.adsDenied.has(m[1])) return json({ error: { message: "The caller does not have permission" } }, 403);
  const body = JSON.parse(init.body);
  if (url.pathname.endsWith(":generateKeywordIdeas")) {
    const seeds = body.keywordSeed?.keywords ?? [];
    if (seeds.length > 20) return json({ error: { message: "Too many seed keywords." } }, 400);
    if (seeds.some((k) => k.includes("badtopic"))) return json({ error: { message: "Request contains an invalid argument." } }, 400);
    // A test can answer with its own list, page by page, as Google does for long lists.
    if (state.ideas) {
      const all = state.ideas(seeds), from = Number(body.pageToken ?? 0), size = Math.min(state.pageSize ?? 10000, body.pageSize ?? 10000), more = from + size < all.length;
      return json({ results: all.slice(from, from + size).map(([text, n]) => ({ text, keywordIdeaMetrics: n === null ? {} : { avgMonthlySearches: String(n), competition: "LOW", competitionIndex: "10" } })), ...(more ? { nextPageToken: String(from + size) } : {}) });
    }
    // Google answers about the topic, not with the seeds: new phrases with searches, one with none, one from a rival.
    const t = seeds[0] ?? "page", idea = (text, n) => ({ text, keywordIdeaMetrics: n === null ? {} : { avgMonthlySearches: String(n), competition: "LOW", competitionIndex: "10" } });
    return json({ results: [idea(`${t} bulk order`, 880), idea(`custom ${t}`, 1900), idea(`${t} rare phrase`, null), idea(`rivalco ${t}`, 5400)] });
  }
  const results = body.keywords.filter((k) => !k.includes("nodata") && !state.unsearched?.(k)).map((k) => ({
    text: k, keywordMetrics: { avgMonthlySearches: String(k.length * 100), competition: "MEDIUM", competitionIndex: "50", lowTopOfPageBidMicros: "1000000", highTopOfPageBidMicros: "5500000",
      monthlySearchVolumes: [{ year: "2026", month: "OCTOBER", monthlySearches: "90" }, { year: "2026", month: "NOVEMBER", monthlySearches: "110" }] },
  }));
  return json({ results });
}

const realFetch = state.realFetch ??= globalThis.fetch;
globalThis.fetch = async function mockedFetch(input, init = {}) {
  const url = new URL(typeof input === "string" ? input : input.url ?? String(input));
  if (url.hostname === "api.dataforseo.com") { state.calls.push({ host: "dataforseo", path: url.pathname, body: init.body ? JSON.parse(init.body) : null }); return dataforseo(url, init); }
  if (url.hostname === "googleads.googleapis.com") { state.calls.push({ host: "google-ads", path: url.pathname, headers: init.headers, body: init.body ? JSON.parse(init.body) : null }); return googleAds(url, init); }
  if (url.hostname === "localhost" || url.hostname === "127.0.0.1") return realFetch(input, init);
  return json({ error: { message: `blocked in test: ${url.hostname}` } }, 503);
};
