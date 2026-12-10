import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanGroup, parseGroupedKeywords, groupStats } from "../lib/rank-math.ts";

test("group names are trimmed, single-spaced, capped at 40 characters; blank means no group", () => {
  assert.equal(cleanGroup("  Water   Bottles "), "Water Bottles");
  assert.equal(cleanGroup(""), null);
  assert.equal(cleanGroup("   "), null);
  assert.equal(cleanGroup(undefined), null);
  assert.equal(cleanGroup("x".repeat(60)).length, 40);
});

test("keywords without headings all go to the chosen group", () => {
  assert.deepEqual(parseGroupedKeywords("Water in Carton\ncustom branded water bottles", "Bottles"), [
    { keyword: "water in carton", group: "Bottles" },
    { keyword: "custom branded water bottles", group: "Bottles" },
  ]);
  assert.deepEqual(parseGroupedKeywords("a b, c d"), [{ keyword: "a b", group: null }, { keyword: "c d", group: null }]);
});

test("a line ending in ':' starts a group for the lines below; duplicates keep their first group", () => {
  const r = parseGroupedKeywords("plain one\nBottles:\nbranded bottles\nwater bottle, steel bottle\n\nCartons :\nwater in carton\nbranded bottles", "Default");
  assert.deepEqual(r, [
    { keyword: "plain one", group: "Default" },
    { keyword: "branded bottles", group: "Bottles" },
    { keyword: "water bottle", group: "Bottles" },
    { keyword: "steel bottle", group: "Bottles" },
    { keyword: "water in carton", group: "Cartons" },
  ]);
});

test("an empty heading falls back to the chosen group; lists stop at the limit", () => {
  assert.deepEqual(parseGroupedKeywords(":\nab", "G"), [{ keyword: "ab", group: "G" }]);
  assert.equal(parseGroupedKeywords(Array.from({ length: 300 }, (_, i) => `kw ${i}`).join("\n")).length, 200);
});

test("group stats: average of ranking keywords, top 10, movers, clicks; A–Z with ungrouped last", () => {
  const s = groupStats([
    { group: null, current: 30, change: null, clicks: 0 },
    { group: "Cartons", current: 4, change: 2, clicks: 10 },
    { group: "Cartons", current: 12, change: -3, clicks: 2 },
    { group: "Cartons", current: null, change: null, clicks: 0 },
    { group: "Bottles", current: 1, change: 0.2, clicks: 5 },
  ]);
  assert.deepEqual(s.map((g) => g.group), ["Bottles", "Cartons", null]);
  assert.deepEqual(s[1], { group: "Cartons", keywords: 3, ranking: 2, avgPosition: 8, top10: 1, up: 1, down: 1, clicks: 12 });
  assert.equal(s[0].up, 0);
  assert.deepEqual(groupStats([{ group: "X", current: null, change: null, clicks: 0 }])[0].avgPosition, null);
});

test("schema and migration add the group column", () => {
  assert.match(readFileSync(new URL("../lib/db/schema.ts", import.meta.url), "utf8"), /groupName: text\("group_name"\)/);
  assert.match(readFileSync(new URL("../drizzle/0036_keyword_groups.sql", import.meta.url), "utf8"), /ADD COLUMN "group_name" text/);
});
