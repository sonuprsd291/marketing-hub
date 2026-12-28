import test from "node:test";
import assert from "node:assert/strict";
import { pageThrough, monthsToArchive, monthRange, hiddenShare, foldSections, QUERY_CAP } from "../lib/gsc-sync-math.ts";

const row = (i) => ({ keys: [`q${i}`], clicks: 1, impressions: 10, ctr: 0.1, position: 5 });

test("sync pages past the old 1,000-row limit, up to the cap", async () => {
  const total = 2600, calls = [];
  const fetch = async (start, limit) => { calls.push([start, limit]); return Array.from({ length: Math.max(0, Math.min(limit, total - start)) }, (_, i) => row(start + i)); };
  const rows = await pageThrough(fetch, QUERY_CAP, 1000);
  assert.equal(rows.length, 2600);
  assert.deepEqual(calls, [[0, 1000], [1000, 1000], [2000, 1000]]);
  assert.equal((await pageThrough(fetch, 1500, 1000)).length, 1500); // capped
});

test("archive: oldest unarchived finished months first, never the partial edge month or the current one", () => {
  const m = monthsToArchive("2026-12-13", new Set(), 20);
  assert.equal(m[0], "2025-09"); // Dec 2026 minus 15 months; Aug 2025 is only partly held by Google
  assert.equal(m.at(-1), "2026-11");
  assert.equal(m.length, 15);
  assert.ok(!monthsToArchive("2026-12-02", new Set(), 20).includes("2026-11")); // Search Console still 3 days behind
  assert.deepEqual(monthsToArchive("2026-12-13", new Set(["2025-09"])), ["2025-10", "2025-11"]);
  assert.deepEqual(monthRange("2024-02"), { start: "2024-02-01", end: "2024-02-29" });
});

test("hidden searches: share of site clicks not in the query list", () => {
  assert.deepEqual(hiddenShare({ clicks: 200, impressions: 10000 }, [{ clicks: 120, impressions: 4000 }]), { clicks: 40, impressions: 60 });
  assert.deepEqual(hiddenShare({ clicks: 0, impressions: 0 }, []), { clicks: 0, impressions: 0 });
  assert.equal(hiddenShare({ clicks: 10, impressions: 10 }, [{ clicks: 12, impressions: 12 }]).clicks, 0); // never negative
});

test("a page and its #sections are one page", () => {
  const r = (page, clicks, impressions, position) => ({ keys: ["pots", page], clicks, impressions, ctr: 0, position });
  const out = foldSections([r("https://a.in/x", 2, 100, 4), r("https://a.in/x#price", 1, 300, 8), r("https://a.in/y", 9, 50, 1)], 1);
  assert.deepEqual(out.map((x) => [x.keys[1], x.clicks, x.impressions, x.position, x.ctr]), [["https://a.in/y", 9, 50, 1, 0], ["https://a.in/x", 3, 400, 7, 3 / 400]]);
  const same = [r("https://a.in/x", 1, 1, 1)];
  assert.equal(foldSections(same, 1), same);
  assert.equal(foldSections([{ keys: ["c# course", "https://a.in/x"], clicks: 1, impressions: 1, ctr: 1, position: 1 }], 1)[0].keys[0], "c# course", "only the address is cut");
});
