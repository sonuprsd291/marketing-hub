import test from "node:test";
import assert from "node:assert/strict";
import { applyEdit, byPage, diffStates, emptyState, findIssues, needsSave, notBuilt, pageName, planImport, playPatch, readCells, reconcile, saveSet, toCsv } from "../lib/seo-map-edit.ts";
import { makeReader } from "../lib/seo-group-rules.ts";

const P = (id, o = {}) => ({ id, name: null, url: `https://a.example/${id}`, main: null, pillar: null, cluster: null, serviceId: null, type: "service", intent: "transactional", action: "improve", status: "todo", priority: null, mergeInto: null, note: null, why: null, approved: false, locked: false, ...o });
const start = () => ({ ...emptyState(), pages: { one: P("one", { main: "red mug" }), two: P("two", { main: "blue bowl" }), new1: P("new1", { url: null, main: "glass jar", action: "new", name: "Glass Jar" }) }, kw: { "red mug": "one", "red mugs": "one", "mug red": "one", "blue bowl": "two", "blue bowls": "two", "glass jar": "new1", "tea tray": null } });
const sizes = { "red mug": 900, "red mugs": 500, "mug red": 10, "blue bowl": 300, "blue bowls": 100, "glass jar": 50, "tea tray": 5 };
const env = { size: (k) => sizes[k] ?? 0, site: new Map([["s9", { id: "s9", url: "https://a.example/trays", title: "Trays" }]]) };
const run = (s, ...es) => es.reduce((x, e) => applyEdit(x, e, env, { website: "https://a.example" }).state, s);

test("every edit can be undone and redone exactly", () => {
  const edits = [{ op: "move", kws: ["red mugs", "tea tray"], to: "two" }, { op: "move", kws: ["red mug"], to: null }, { op: "main", page: "two", kw: "blue bowls" }, { op: "merge", pages: ["one", "two"], into: "two" }, { op: "split", kws: ["red mugs", "mug red"], id: "x1" }, { op: "add", id: "x2", url: "/trays-2" }, { op: "set", pages: ["one", "new1"], set: { status: "writing", priority: "high" } }, { op: "remove", pages: ["one", "s9"] }, { op: "approve", pages: ["one", "two"], on: true }, { op: "move", kws: ["tea tray"], to: "s9" }, { op: "batch", edits: [{ op: "main", page: "one", kw: "mug red" }, { op: "remove", pages: ["two"] }] }];
  for (const e of edits) { const a = start(), copy = structuredClone(a), r = applyEdit(a, e, env, { website: "https://a.example" }); assert.deepEqual(a, copy, "input untouched"); assert.notDeepEqual(r.state, a, e.op); assert.deepEqual(playPatch(r.state, r.patch, true), a, e.op); assert.deepEqual(playPatch(a, r.patch), r.state, e.op); assert.ok(r.label); }
});
test("no keyword is ever lost, and a page that loses its main keyword gets its next one", () => {
  let s = run(start(), { op: "move", kws: ["red mug"], to: "two" }); assert.equal(s.pages.one.main, "red mugs"); assert.equal(s.pages.two.main, "blue bowl"); assert.ok(s.pages.two.locked);
  s = run(s, { op: "remove", pages: ["two", "one", "new1"] }); assert.deepEqual(Object.keys(s.kw).sort(), Object.keys(start().kw).sort()); assert.ok(Object.values(s.kw).every((p) => p === null));
});
test("merge moves every keyword; the live page itself is only taken off the list", () => {
  const s = run(start(), { op: "merge", pages: ["one", "two", "new1"], into: "one" }); assert.equal(byPage(s, env.size).get("one").length, 6); assert.deepEqual(Object.keys(s.pages), ["one"]); assert.equal(s.pages.one.main, "red mug"); assert.equal(s.merged.two, "one"); assert.equal(s.pages.one.action, "improve");
});
test("mistakes are refused with a reason", () => {
  assert.throws(() => run(start(), { op: "move", kws: ["nope"], to: "one" }), /Not a kept keyword/); assert.throws(() => run(start(), { op: "set", pages: ["two"], set: { url: "https://www.a.example/one/" } }), /already has a row/);
  assert.throws(() => run(start(), { op: "set", pages: ["two"], set: { action: "banana" } }), /isn't a valid action/); assert.throws(() => run(start(), { op: "merge", pages: ["one"], into: "one" }), /two or more/); assert.throws(() => run(start(), { op: "set", pages: ["one"], set: { action: "new" } }), /don't exist yet/);
});
test("needs attention: same main keyword, two pages for one search, no main keyword", () => {
  const s = start(); s.pages.two.main = "red mugs"; s.pages.new1.main = null; const reader = makeReader({ brand: [], areas: [], services: [] }), key = (k, intent) => reader.read(k, { intent }).key;
  assert.deepEqual(findIssues(s, byPage(s, env.size), key).map((i) => [i.page, i.kind]).sort(), [["new1", "main"], ["two", "same_search"]]);
  s.pages.two.main = "red mug"; assert.equal(findIssues(s, byPage(s, env.size), key)[0].kind, "duplicate");
});
test("save writes approved pages only, and keeps what waits", () => {
  const live = start(), d = run(live, { op: "move", kws: ["red mugs"], to: "two" }, { op: "split", kws: ["mug red"], id: "x1" }, { op: "remove", pages: ["new1"] });
  let x = saveSet(live, d); assert.deepEqual([x.pages, x.kw, x.remove], [[], { "glass jar": null }, ["new1"]]); assert.deepEqual(x.waiting.sort(), ["one", "two", "x1"]);
  x = saveSet(live, run(d, { op: "approve", pages: ["two"], on: true })); assert.deepEqual(x.change, ["two"]); assert.deepEqual(x.kw, { "red mugs": "two", "glass jar": null });
  x = saveSet(live, run(d, { op: "approve", pages: ["one", "two", "x1"], on: true })); assert.deepEqual(x.add, ["x1"]); assert.deepEqual(x.kw, { "red mugs": "two", "mug red": "x1", "glass jar": null }); assert.equal(needsSave(saveSet(live, live)), false);
});
test("a row the rebuild replaced stays until its keywords are on approved pages", () => {
  const live = start(), d = start(); delete d.pages.new1; d.kw["glass jar"] = "two"; assert.deepEqual(saveSet(live, d).remove, []); d.pages.two.approved = true; assert.deepEqual(saveSet(live, d).remove, ["new1"]);
});
test("changes made elsewhere join the draft; a person's edits win", () => {
  const base = start(), live = start(), d = run(start(), { op: "set", pages: ["one"], set: { pillar: "Mugs" } }, { op: "move", kws: ["red mugs"], to: "two" });
  live.pages.one.status = "live"; live.pages.one.pillar = "Other"; live.kw["new word"] = null; live.kw["red mugs"] = null; delete live.kw["tea tray"];
  const s = reconcile(base, live, d); assert.equal(s.pages.one.status, "live"); assert.equal(s.pages.one.pillar, "Mugs"); assert.equal(s.kw["new word"], null); assert.equal(s.kw["red mugs"], "two"); assert.ok(!("tea tray" in s.kw));
});
test("a rebuild is one step to undo", () => { const a = start(), b = run(a, { op: "merge", pages: ["one", "two"], into: "one" }); const p = diffStates(a, b); assert.deepEqual(playPatch(a, p), b); assert.deepEqual(playPatch(b, p, true), a); });
test("spreadsheet: out and straight back changes nothing; edits come back as a preview", () => {
  const s = start(), csv = toCsv(s, env, (k) => sizes[k]), id = () => "fresh"; let p = planImport(s, csv, env, id); assert.equal(p.edit, null, JSON.stringify(p.lines)); assert.deepEqual(p.problems, []);
  const cells = readCells(csv); assert.equal(cells.length, 8);
  p = planImport(s, "Page name\tMain keyword\tKeyword\tAction\nTea trays\ttea tray\ttea tray\tNew\nGlass Jar\t\tmug red\t\nGlass Jar\t\tunknown word\tBanana", env, id);
  assert.equal(p.lines.length, 4, p.lines.join("\n")); assert.equal(p.problems.length, 1, p.problems.join("\n"));
  const out = applyEdit(s, p.edit, env).state; assert.equal(out.kw["tea tray"], "fresh"); assert.equal(out.kw["mug red"], "new1"); assert.equal(out.pages.fresh.main, "tea tray");
  assert.match(planImport(s, "a,b\n1,2", env, id).problems[0], /Keyword/);
  assert.match(toCsv(run(s, { op: "set", pages: ["one"], set: { name: "=HYPERLINK(1)" } }), env, () => 1), /'=HYPERLINK/);
});
test("a price, buy or near-me search is another intent; “keep both” is for good and can be undone", () => {
  const reader = makeReader({ brand: [], areas: [], services: [] }), key = (k, intent) => reader.read(k, { intent }).key, of = (s) => findIssues(s, byPage(s, env.size), key).filter((i) => i.kind === "same_search");
  for (const main of ["red mug price", "buy red mug", "red mug near me"]) { const s = start(); s.pages.two.main = main; assert.deepEqual(of(s), [], main); }
  const s = start(); s.pages.two.main = "red mugs"; assert.equal(of(s).length, 1);
  const r = applyEdit(s, { op: "apart", pages: ["two", "one"] }, env); assert.deepEqual(of(r.state), []); assert.equal(of(playPatch(r.state, r.patch, true)).length, 1);
  assert.deepEqual(of(reconcile(s, s, r.state)), [], "it survives a reload"); delete r.state.apart; assert.equal(of(r.state).length, 1, "drafts from before still open");
});
test("names follow the live title, then the main keyword as it is now, unless a person typed one", () => {
  const p = P("x", { url: null, name: "Old Name", main: "red mug" }); assert.equal(pageName(p), "Red Mug"); assert.equal(pageName({ ...p, main: "blue mug" }), "Blue Mug"); assert.equal(pageName(p, "Live title"), "Live title"); assert.equal(pageName({ ...p, named: true }, "Live title"), "Old Name");
  const s = run(start(), { op: "set", pages: ["one"], set: { name: "My name" } }); assert.equal(pageName(s.pages.one, "Live title"), "My name"); assert.equal(pageName(run(s, { op: "set", pages: ["one"], set: { name: null } }).pages.one, "Live title"), "Live title");
  const a = start(), b = start(); b.pages.new1.main = "glass jar"; b.pages.new1.name = "Something Old"; assert.equal(needsSave(saveSet(a, b)), false, "a derived name is not a change");
});
test("a page exists when it is live, not when it has an address", () => {
  const live = new Set(["a.example/one"]), gone = new Set(["a.example/dead"]);
  const is = (path, action = "improve") => notBuilt({ url: path && `https://a.example/${path}`, action }, live, gone);
  assert.deepEqual([is("one"), is("one", "new"), is("planned", "new"), is("dead"), is(null, "new"), is("unknown")], [false, false, true, true, true, false]);
  const e = { ...env, live }, s = applyEdit(start(), { op: "set", pages: ["new1"], set: { url: "https://a.example/planned" } }, e, { website: "https://a.example" }).state; assert.equal(s.pages.new1.action, "new", "an address alone doesn't build it");
});
