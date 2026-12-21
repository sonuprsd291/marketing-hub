import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  cleanKeywordConfig, KEYWORD_DATA_DEFAULTS, dataforseoReady, parseVolumes, staleKeywords, volumeLabel,
  estimateCost, checksAllowed, usd, serpTag, parseSerpTag, hostOf, sitePosition, monthKey,
} from "../lib/keyword-data-math.ts";
import { normKeyword } from "../lib/rank-math.ts";

test("config is cleaned: digits-only account, known language, cap and depth within limits", () => {
  const c = cleanKeywordConfig({ plannerCustomerId: "123-456-7890", languageCode: "XX", monthlyCapUsd: "5000", depth: "37", locationCode: "abc" });
  assert.equal(c.plannerCustomerId, "1234567890");
  assert.equal(c.languageCode, "en");
  assert.equal(c.monthlyCapUsd, 1000);
  assert.equal(c.depth, 40);
  assert.equal(c.locationCode, 2356);
  assert.equal(cleanKeywordConfig({ depth: 3 }).depth, 10);
  assert.equal(cleanKeywordConfig({ monthlyCapUsd: -4 }).monthlyCapUsd, 0);
  assert.deepEqual(cleanKeywordConfig({}), KEYWORD_DATA_DEFAULTS);
  assert.equal(dataforseoReady(c), false);
  assert.equal(dataforseoReady({ dataforseoLogin: "a@b.c", dataforseoPassword: "x" }), true);
  // Paid source: a saved login stays off until switched on.
  assert.equal(dataforseoReady(cleanKeywordConfig({ dataforseoLogin: "a@b.c", dataforseoPassword: "x" })), false);
  assert.equal(dataforseoReady(cleanKeywordConfig({ dataforseoLogin: "a@b.c", dataforseoPassword: "x", dataforseoOn: "on" })), true);
});

test("Keyword Planner results map to each requested keyword, close variants included", () => {
  const results = [
    { text: "Water Bottle", closeVariants: ["water bottles"], keywordMetrics: { avgMonthlySearches: "33100", competition: "HIGH", competitionIndex: "87", lowTopOfPageBidMicros: "2500000", highTopOfPageBidMicros: "12345678",
      monthlySearchVolumes: [{ year: "2026", month: "FEBRUARY", monthlySearches: "200" }, { year: "2025", month: "DECEMBER", monthlySearches: "100" }, { year: "2026", month: "JANUARY", monthlySearches: "150" }] } },
    { text: "rare term", keywordMetrics: {} },
  ];
  const out = parseVolumes(results, ["water bottle", "water bottles", "rare term", "unknown"], normKeyword);
  assert.equal(out.length, 4);
  assert.deepEqual(out[0], { keyword: "water bottle", searches: 33100, competition: "high", competitionIndex: 87, lowBid: 2.5, highBid: 12.35, trend: [100, 150, 200] });
  assert.equal(out[1].searches, 33100);
  assert.equal(out[2].searches, null);
  assert.equal(out[2].competition, null);
  assert.deepEqual(out[3], { keyword: "unknown", searches: null, competition: null, competitionIndex: null, lowBid: null, highBid: null, trend: [] });
});

test("only missing or 4-week-old volumes are asked for again", () => {
  const now = new Date("2026-12-09T00:00:00Z");
  const saved = [{ keyword: "fresh", updatedAt: new Date("2026-12-01T00:00:00Z") }, { keyword: "old", updatedAt: new Date("2026-10-01T00:00:00Z") }];
  assert.deepEqual(staleKeywords(["fresh", "old", "new", "new"], saved, now), ["old", "new"]);
  assert.deepEqual(staleKeywords(["a", "b", "c"], [], now, 28, 2), ["a", "b"]);
});

test("volume labels are short", () => {
  assert.equal(volumeLabel(null), "—");
  assert.equal(volumeLabel(0), "0");
  assert.equal(volumeLabel(880), "880");
  assert.equal(volumeLabel(1240), "1.2K");
  assert.equal(volumeLabel(33100), "33K");
  assert.equal(volumeLabel(1_500_000), "1.5M");
});

test("monthly cap: checks stop once the limit is reached and never exceed it", () => {
  assert.equal(estimateCost(1, 30), 0.0018);
  assert.equal(estimateCost(200, 10), 0.12);
  assert.equal(checksAllowed(0, 10, 30, 200), 200);
  assert.equal(checksAllowed(9.999, 10, 30, 200), 0);
  assert.equal(checksAllowed(10, 10, 30, 200), 0);
  assert.equal(checksAllowed(12, 10, 30, 200), 0);
  assert.equal(checksAllowed(0, 0, 30, 200), 0);
  const n = checksAllowed(9.9, 10, 30, 200);
  assert.equal(n, 55);
  assert.ok(9.9 + estimateCost(n, 30) <= 10);
});

test("task tags round-trip and reject anything not made by the Hub", () => {
  const id = "3f2b8c1e-0d4a-4b7e-9c2f-1a2b3c4d5e6f";
  assert.deepEqual(parseSerpTag(serpTag(id, "2026-12-09")), { keywordId: id, date: "2026-12-09" });
  assert.equal(parseSerpTag("someone-else"), null);
  assert.equal(parseSerpTag(`hub:${id}:yesterday`), null);
  assert.equal(parseSerpTag(undefined), null);
  assert.ok(serpTag(id, "2026-12-09").length < 255);
});

test("site position: best organic result for the client's domain, subdomains count, ads and other sites don't", () => {
  assert.equal(hostOf("https://www.GableTopPak.com/page"), "gabletoppak.com");
  assert.equal(hostOf("gabletoppak.com"), "gabletoppak.com");
  assert.equal(hostOf(""), "");
  const items = [
    { type: "paid", rank_group: 1, domain: "www.gabletoppak.com", url: "https://www.gabletoppak.com/ad" },
    { type: "organic", rank_group: 1, domain: "competitor.com", url: "https://competitor.com/" },
    { type: "organic", rank_group: 4, domain: "blog.gabletoppak.com", url: "https://blog.gabletoppak.com/post" },
    { type: "organic", rank_group: 7, domain: "www.gabletoppak.com", url: "https://www.gabletoppak.com/" },
    { type: "organic", rank_group: 2, domain: "notgabletoppak.com", url: "https://notgabletoppak.com/" },
  ];
  assert.deepEqual(sitePosition(items, "https://gabletoppak.com"), { position: 4, url: "https://blog.gabletoppak.com/post" });
  assert.equal(sitePosition(items, "https://elsewhere.com"), null);
  assert.equal(sitePosition(items, null), null);
  assert.equal(sitePosition(null, "gabletoppak.com"), null);
});

test("dollar amounts stay readable when small", () => {
  assert.equal(usd(0), "$0.00");
  assert.equal(usd(0.0036), "$0.0036");
  assert.equal(usd(12.5), "$12.50");
});

test("month key is YYYY-MM", () => {
  assert.equal(monthKey(new Date("2026-12-09T10:00:00Z")), "2026-12");
});

test("live checks are opt-in, owner/admin only, and secrets stay encrypted", () => {
  const schema = readFileSync(new URL("../lib/db/schema.ts", import.meta.url), "utf8");
  assert.match(schema, /serpTracking: boolean\("serp_tracking"\)\.notNull\(\)\.default\(false\)/);
  const actions = readFileSync(new URL("../app/(app)/seo/rank-actions/actions.ts", import.meta.url), "utf8");
  for (const fn of ["toggleSerpTracking", "checkLiveNow", "checkLiveTicked"]) assert.match(actions, new RegExp(`export async function ${fn}\\(fd: FormData\\) \\{\\n  await requirePermission\\("manage_clients"\\)`));
  const settings = readFileSync(new URL("../app/(app)/settings/keyword-data-actions.ts", import.meta.url), "utf8");
  assert.equal(settings.match(/await requirePermission\("manage_settings"\)/g)?.length, 3);
  const config = readFileSync(new URL("../lib/keyword-data-config.ts", import.meta.url), "utf8");
  assert.match(config, /seal\(PURPOSE/);
  const job = readFileSync(new URL("../lib/keyword-data.ts", import.meta.url), "utf8");
  // Daily checks only when turned on; a one-off check of chosen keywords (owner/admin, connector: manage_clients) is the only exception.
  assert.match(job, /if \(\(!c\.serpTracking && !oneOff\) \|\| !dfsConfigured\(cfg\)\) return null/);
  assert.match(job, /const oneOff = !!o\.only;/);
  const write = readFileSync(new URL("../lib/mcp-write.ts", import.meta.url), "utf8");
  assert.match(write, /checkLivePositionsTool[\s\S]*?allowChange\(w, "drafts", "manage_clients"\)/);
  assert.match(job, /checksAllowed\(/);
});

test("DataForSEO volumes map like Keyword Planner's; bad keywords are filtered before sending", async () => {
  const { parseDfsVolumes, dfsKeywordOk, plannerRefused } = await import("../lib/keyword-data-math.ts");
  const out = parseDfsVolumes([
    { keyword: "Water In Carton", search_volume: 1900, competition: "HIGH", competition_index: 80, low_top_of_page_bid: 0.114, high_top_of_page_bid: 2.5, monthly_searches: [{ year: 2026, month: 11, search_volume: 200 }, { year: 2025, month: 12, search_volume: 100 }] },
    { keyword: "rare", search_volume: null, competition: null },
  ], ["water in carton", "rare", "missing"], normKeyword);
  assert.deepEqual(out[0], { keyword: "water in carton", searches: 1900, competition: "high", competitionIndex: 80, lowBid: 0.11, highBid: 2.5, trend: [100, 200] });
  assert.equal(out[1].searches, null);
  assert.equal(out[2].searches, null);
  assert.equal(dfsKeywordOk("water in carton"), true);
  assert.equal(dfsKeywordOk("price? (india)"), false);
  assert.equal(dfsKeywordOk("a ".repeat(11).trim()), false);
  assert.equal(dfsKeywordOk("x".repeat(81)), false);
  assert.equal(plannerRefused(new Error("[google-ads-keyword-planner] 403: The caller does not have permission")), true);
  assert.equal(plannerRefused(new Error("fetch failed")), false);
});

test("volumeState / volumeCell: no Google Ads figure shows the Search Console floor instead of a blank", async () => {
  const { volumeState, volumeCell } = await import("../lib/keyword-data-math.ts");
  assert.deepEqual(volumeState({ searches: 140 }, 217), { kind: "volume", searches: 140 });
  assert.deepEqual(volumeState({ searches: 0 }, 50), { kind: "volume", searches: 0 }); // Google's own 0 stays 0
  assert.deepEqual(volumeState({ searches: null }, 132), { kind: "no_data", floor: 132 });
  assert.deepEqual(volumeState({ searches: null }, 0), { kind: "no_data", floor: null });
  assert.deepEqual(volumeState(undefined, 12), { kind: "not_fetched", floor: 12 });
  assert.equal(volumeCell(volumeState({ searches: 1400 }, 0)).text, "1.4K");
  const nd = volumeCell(volumeState({ searches: null }, 132));
  assert.equal(nd.text, "≥132"); assert.match(nd.hint, /no figure/); assert.match(nd.hint, /132 times/);
  assert.equal(volumeCell(volumeState({ searches: null }, null)).text, "Low");
  assert.equal(volumeCell(volumeState(undefined, null)).text, "—");
});
