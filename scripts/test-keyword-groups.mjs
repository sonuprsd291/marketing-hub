import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanGroup, parseGroupedKeywords, groupStats, groupSections } from "../lib/rank-math.ts";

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

test("groupSections: one collapsible section per group, filtered rows, sensible default open state", () => {
  const k = (id, group, current, o = {}) => ({ id, group, current, change: 0, clicks: 1, main: false, ...o });
  const all = [k("a", "Cartons", 3), k("b", "Cartons", 15, { change: -2 }), k("c", "Bottles", 7, { main: true }), k("d", null, null)];
  const s = groupSections(all, all, false);
  assert.deepEqual(s.map((x) => [x.key, x.label, x.rows.length]), [["Bottles", "Bottles", 1], ["Cartons", "Cartons", 2], ["_none", "Ungrouped", 1]]);
  assert.equal(s[1].stats.avgPosition, 9); assert.equal(s[1].stats.down, 1);
  assert.ok(s.every((x) => x.open), "a short list opens every group");
  // The summary row's distribution bar and impressions cover the whole group.
  assert.deepEqual(s[1].dist, { top3: 1, top10: 0, striking: 1, deep: 0, few: 0, none: 0 });
  assert.equal(groupSections([k("a", "C", 3, { impressions: 40 }), k("b", "C", 8, { impressions: 2 })], [], false).length, 0, "a group with no shown keywords is left out");
  assert.equal(groupSections([k("a", "C", 3, { impressions: 40 }), k("b", "C", 8)], [k("a", "C", 3)], true)[0].impressions, 40);
  // A filter keeps whole-group stats but only lists matching keywords, and hides groups with none.
  const f = groupSections(all, [all[1]], true);
  assert.deepEqual(f.map((x) => [x.key, x.rows.map((r) => r.id), x.stats.keywords, x.open]), [["Cartons", ["b"], 2, true]]);
  // A long list opens only the groups holding a main keyword (or the first group).
  const many = Array.from({ length: 40 }, (_, i) => k(`x${i}`, i % 2 ? "Bottles" : "Cartons", i + 1, { main: i === 3 }));
  assert.deepEqual(groupSections(many, many, false).map((x) => [x.key, x.open]), [["Bottles", true], ["Cartons", false]]);
  const noMain = many.map((r) => ({ ...r, main: false }));
  assert.deepEqual(groupSections(noMain, noMain, false).map((x) => [x.key, x.open]), [["Bottles", true], ["Cartons", false]]);
});

test("group order: saved order first, new groups A–Z after, ungrouped always last", async () => {
  const { byGroupOrder, cleanGroupOrder, moveKey, renameInOrder, groupStats: gs } = await import("../lib/rank-math.ts");
  assert.deepEqual(["Paper", null, "Brand", "White Label", "Alkaline"].sort(byGroupOrder(["White Label", "paper"])), ["White Label", "Paper", "Alkaline", "Brand", null]);
  assert.deepEqual(["b", "a"].sort(byGroupOrder(null)), ["a", "b"]);
  const k = (group) => ({ group, current: 5, change: 0, clicks: 0 });
  assert.deepEqual(gs([k("A"), k(null), k("B")], ["B"]).map((g) => g.group), ["B", "A", null]);
  assert.deepEqual(cleanGroupOrder([" Paper ", "paper", "", 3, "Brand"]), ["Paper", "Brand"]);
  assert.deepEqual(cleanGroupOrder("nope"), []);
  assert.deepEqual(moveKey(["a", "b", "c"], "c", -1), ["a", "c", "b"]);
  assert.deepEqual(moveKey(["a", "b", "c"], "a", -1), ["a", "b", "c"]);
  assert.deepEqual(renameInOrder(["A", "B", "C"], "B", "Bee"), ["A", "Bee", "C"]);
  assert.deepEqual(renameInOrder(["A", "B", "C"], "B", "c"), ["A", "C"], "a merge keeps the target's place");
  assert.deepEqual(renameInOrder(["A", "B"], "A", null), ["B"]);
  assert.equal(renameInOrder(null, "A", "B"), null);
});
