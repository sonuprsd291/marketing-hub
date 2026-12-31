import test from "node:test";
import assert from "node:assert/strict";
import { makeSorter, sortKeywords, vocabularyOf, isLeft, needOf, excludeFor, ruleWords, summarise, aiQueue, pickExamples, scoreAi, NO_FACTS } from "../lib/seo-research-rules.ts";
import { applyEdit, playPatch, PagesError, previewEdit, acceptEdit, bulkSays, bulkSet, excludeEdit, toCsv, planImport, emptyKw } from "../lib/seo-research-edit.ts";
import { sopIntent, normKw } from "../lib/seo-sop-keywords.ts";

const who = { by: "Asha", at: "2026-12-23T10:00:00.000Z" };
const svc = (name, x = {}) => ({ name, kind: "product", segments: [], problems: [], alternatives: [], areas: ["Pune", "Nashik"], pillarUrl: null, sort: 0, ...x });
/** A made-up client. Rows: [keyword, searches, extra keyword fields, extra facts]. */
function make(rows, extra = {}) {
  const env = { name: "Zebra Lamps", website: "https://zebralamps.example", brand: ["zebra lamps"], synonyms: [], facts: {} };
  const state = { kws: {}, groups: {}, removed: {}, services: { s1: svc("Desk lamp"), s2: svc("Floor lamp", { sort: 1, areas: ["Pune"] }) }, profile: { offerings: "Desk lamp\nFloor lamp", antiOffer: "lava lamp", competitors: "Glowco" }, rules: [], ...extra };
  rows.forEach(([k, n, kw = {}, f = {}], i) => { const id = `k${i}`; state.kws[id] = { ...emptyKw(normKw(k), env), ok: false, i: sopIntent(k), ...kw }; env.facts[id] = { ...NO_FACTS, n, known: true, src: ["planner"], ...f }; });
  return { state, env, id: (k) => Object.keys(state.kws).find((i) => state.kws[i].k === normKw(k)) };
}
const sort = (m, s = m.state) => { const sorter = makeSorter(s, m.env, vocabularyOf(s)); return { sorter, groups: sortKeywords(s, sorter, m.env) }; };
const of = (groups, id) => groups.find((g) => g.ids.includes(id));
const ai = (key, x) => ({ fit: "yes", reason: null, why: "fits", intent: null, key, at: "", sure: true, verdict: "keep", ...x });

test("variants are one group led by the most searched", () => {
  const m = make([["desk lamp", 900], ["desk lamps", 400], ["lamp desk", 90], ["floor lamp", 700], ["how to clean a desk lamp", 200], ["desk lamp in pune", 50]]), { groups } = sort(m), g = of(groups, "k0");
  assert.deepEqual(g.ids, ["k0", "k1", "k2"]); assert.equal(g.main, "k0"); assert.equal(g.searches, 1390); assert.equal(g.service, "s1");
  assert.notEqual(of(groups, "k5").key, g.key, "another area is another group"); assert.equal(of(groups, "k5").area, "pune");
});

test("rules first, buying words that fit are clear, everything else needs a person", () => {
  const m = make([["buy desk lamp", 900], ["lava lamp", 800], ["glowco desk lamp", 300], ["desk lamp jobs", 100], ["desk lamp in chennai", 80], ["garden bench", 500], ["how desk lamp works", 60], ["certified desk lamp", 70]]), { groups } = sort(m), tab = (i) => of(groups, `k${i}`).tab, sug = (i) => of(groups, `k${i}`).sug;
  assert.equal(tab(0), "keep"); assert.deepEqual([1, 2, 3, 4].map(tab), Array(4).fill("exclude"));
  assert.deepEqual([1, 2, 4].map((i) => sug(i).r), ["not_sold", "competitor", "location"]);
  assert.deepEqual([5, 6, 7].map(tab), Array(3).fill("needs"), "never guess");
});

test("area keywords without data stay as “No search data”, are not excluded and don't count as left", () => {
  const m = make([["desk lamp in nashik", null, {}, { src: ["area"] }], ["purple widget", null]]), { groups } = sort(m);
  assert.equal(of(groups, "k0").tab, "nodata"); assert.equal(isLeft(of(groups, "k0")), false);
  assert.equal(of(groups, "k1").sug.r, "no_volume");
});

test("AI: sure goes to the clear tabs, not sure goes to Needs you, a rule always wins, an old reading counts for nothing", () => {
  const m = make([["reading light", 500], ["garden bench", 400], ["bed light", 300], ["lava lamp", 200], ["desk lamp shop", 100], ["study light", 90]]), key = sort(m).sorter.key, put = (i, x) => { m.env.facts[`k${i}`].ai = ai(key, x); };
  put(0, {}); put(1, { fit: "no", verdict: "exclude", reason: "not_sold" }); put(2, { sure: false }); put(3, {}); put(4, { fit: "no", verdict: "exclude", reason: "not_sold" }); m.env.facts.k5.ai = { ...ai("old", {}) };
  const { groups, sorter } = sort(m), tab = (i) => of(groups, `k${i}`).tab;
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(tab), ["keep", "exclude", "needs", "exclude", "needs", "needs"]);
  assert.deepEqual(aiQueue(m.state, groups, m.env, sorter).map((g) => g.main), ["k5"], "only new or changed ones are sent");
  for (const k of Object.values(m.state.kws)) assert.equal(k.v, "pending", "AI never sets a verdict");
});

/** Sells in Pune and Nashik first, and anywhere in India. */
const nation = { services: { s1: svc("Desk lamp", { areas: ["Pune", "Nashik", "Pan India"] }) } };
test("“Needs you” says why: another place, another business, or everything else", () => {
  const m = make([["reading light in chennai", 900], ["reading light bihar", 800], ["reading light in pune", 700], ["reading light pune to chennai", 600], ["reading light", 500], ["orbit light house", 400], ["reading light near ferndale", 300], ["zebra lamps orbit", 200], ["orbit reading light", 150]], nation), key = sort(m).sorter.key, put = (i, x) => { m.env.facts[`k${i}`].ai = ai(key, { sure: false, ...x }); };
  const need = (s = m.state) => { const { groups, sorter } = sort(m, s); return Object.keys(m.state.kws).map((id) => { const g = of(groups, id); assert.equal(g.tab, "needs", m.state.kws[id].k); return needOf(g, s, sorter); }); };
  assert.deepEqual(need(), ["place", "place", "other", "other", "other", "other", "other", "other", "other"], "without the AI: the places the Hub knows");
  put(5, { intent: "navigational" }); put(6, { area: "ferndale" }); put(7, { intent: "navigational" }); put(8, { verdict: "exclude", reason: "competitor" });
  assert.deepEqual(need(), ["place", "place", "other", "other", "other", "business", "place", "other", "business"], "the AI knows more places and names; the client's own name is no other business");
  // What a person set wins over the words and the AI.
  const set = (s, id, set) => applyEdit(s, { op: "set", ids: [id], set }, m.env, who).state, mine = set(set(set(set(m.state, "k0", { area: "" }), "k4", { area: "Chennai" }), "k5", { intent: "commercial" }), "k6", { area: "Pune" });
  assert.deepEqual(need(mine), ["other", "place", "other", "other", "place", "other", "other", "other", "business"]);
  m.env.seeds = ["reading light in chennai"]; assert.equal(need()[0], "other", "a place the team searches for on purpose isn't another place");
});

test("“always exclude” offers the other place, not the ordinary words beside it, and never a word the team searches for", () => {
  const m = make([["reading light bihar", 900], ["reading light near ferndale", 800], ["garden bench", 700], ["reading light in pune", 600]], nation); m.env.facts.k1.ai = ai(sort(m).sorter.key, { sure: false, area: "ferndale" });
  const words = () => { const { groups, sorter } = sort(m); return ["k0", "k1", "k2", "k3"].map((id) => ruleWords(of(groups, id), m.state, sorter)); };
  assert.deepEqual(words(), [["bihar"], ["ferndale"], ["garden", "bench"], ["reading", "light"]]); m.env.seeds = ["reading light", "bench"]; assert.deepEqual(words().slice(2), [["garden"], []]);
});

test("excluding groups together gives each its own reason, in one step to undo", () => {
  const m = make([["reading light in chennai", 900], ["reading lights in chennai", 800], ["orbit light house", 400], ["garden bench", 300], ["reading light in bihar", 200], ["garden stool", 100, { v: "keep", l: ["verdict"] }]], nation), key = sort(m).sorter.key; m.env.facts.k2.ai = ai(key, { sure: false, intent: "navigational" }); m.env.facts.k3.ai = ai(key, { sure: false, verdict: "exclude", reason: "different_meaning" });
  const { groups, sorter } = sort(m), take = (...ids) => ids.map((id) => of(groups, id)).map((g) => ({ ids: g.ids, reason: excludeFor(g, m.state, sorter) })), out = excludeEdit(m.state, take("k0", "k2", "k3", "k4")), a = applyEdit(m.state, out.edit, m.env, who);
  assert.deepEqual(["k0", "k1", "k2", "k3", "k4"].map((id) => [a.state.kws[id].v, a.state.kws[id].r]), [["exclude", "location"], ["exclude", "location"], ["exclude", "competitor"], ["exclude", "different_meaning"], ["exclude", "location"]]);
  assert.equal(a.label, "Exclude 4 groups"); assert.deepEqual(out.reasons.sort(), ["competitor", "different_meaning", "location"]); assert.deepEqual(playPatch(a.state, a.patch, true), m.state);
  const one = excludeEdit(m.state, take("k0", "k4")); assert.deepEqual([one.edit.op, one.reasons], ["set", ["location"]], "one reason: a plain edit");
  // What someone decided stays, on screen and when the button's request arrives late.
  const all = excludeEdit(m.state, [...take("k0"), { ids: ["k5"], reason: "not_sold" }]); assert.deepEqual(all.ids, ["k0", "k1"]);
  const later = applyEdit(m.state, { op: "set", ids: ["k2"], set: { verdict: "keep" } }, m.env, who).state, late = applyEdit(later, out.edit, m.env, who).state; assert.deepEqual([late.kws.k2.v, late.kws.k3.v], ["keep", "exclude"]);
  const plain = make([["garden bench", 300]]), p = sort(plain); assert.equal(excludeFor(p.groups[0], plain.state, p.sorter), "not_sold", "no reason known: the usual one");
});

test("a verdict on a group, an own verdict for one keyword, undo and redo", () => {
  const m = make([["desk lamp", 900], ["desk lamps", 400], ["lamp desk", 90]]), a = applyEdit(m.state, { op: "set", ids: ["k1"], set: { verdict: "exclude", reason: "other" }, own: true }, m.env, who), b = applyEdit(a.state, { op: "set", ids: ["k0", "k1", "k2"], set: { verdict: "keep" } }, m.env, who);
  assert.deepEqual(["k0", "k1", "k2"].map((i) => b.state.kws[i].v), ["keep", "exclude", "keep"]); assert.match(b.label, /own stayed/);
  assert.equal(b.state.kws.k0.by, "Asha"); assert.ok(b.state.kws.k0.l.includes("verdict")); assert.ok(b.state.kws.k0.p);
  assert.equal(m.state.kws.k0.v, "pending", "the state given is untouched");
  assert.deepEqual(playPatch(b.state, b.patch, true), a.state); assert.deepEqual(playPatch(playPatch(b.state, b.patch, true), JSON.parse(JSON.stringify(b.patch))), b.state);
});

test("editing the intent doesn't regroup, reset brings the suggestion back", () => {
  const m = make([["desk lamp", 900], ["desk lamps", 400]]), a = applyEdit(m.state, { op: "set", ids: ["k1"], set: { intent: "informational", service: "s2", area: "Pune" } }, m.env, who).state;
  assert.equal(sort(m, a).groups.length, 1); assert.deepEqual([a.kws.k1.i, a.kws.k1.s, a.kws.k1.a], ["informational", "s2", "pune"]);
  const r = applyEdit(a, { op: "reset", ids: ["k1"], fields: ["intent", "service", "area"] }, m.env, who).state.kws.k1;
  assert.deepEqual([r.i, r.s, r.a, r.l, r.by], [m.state.kws.k1.i, null, null, [], null]);
});

test("merge, split, rename and main keyword; removed keywords can come back", () => {
  const m = make([["desk lamp", 900], ["desk lamps", 400], ["floor lamp", 700]]), g = sort(m).groups, to = of(g, "k0");
  const merged = applyEdit(m.state, { op: "join", ids: ["k2"], to: to.key, with: to.ids }, m.env, who).state; assert.equal(sort(m, merged).groups.length, 1);
  const split = applyEdit(merged, { op: "join", ids: ["k1"], to: "m:1", name: "Lamps" }, m.env, who).state, sg = sort(m, split).groups; assert.equal(of(sg, "k1").name, "Lamps"); assert.equal(sg.length, 2);
  const main = applyEdit(merged, { op: "main", key: to.key, id: "k2", ids: ["k0", "k1", "k2"] }, m.env, who).state; assert.equal(sort(m, main).groups[0].main, "k2");
  const gone = applyEdit(m.state, { op: "remove", ids: ["k1"] }, m.env, who); assert.ok(gone.state.removed.k1); assert.deepEqual(playPatch(gone.state, gone.patch, true).kws.k1, m.state.kws.k1);
  assert.equal(applyEdit(gone.state, { op: "restore", ids: ["k1"] }, m.env, who).state.kws.k1.k, "desk lamps");
  assert.equal(applyEdit(gone.state, { op: "add", kws: [{ id: "n1", k: "Desk Lamps" }, { id: "n2", k: "desk lamp" }, { id: "n3", k: "wall lamp" }] }, m.env, who).state.kws.n3.k, "wall lamp");
  assert.throws(() => applyEdit(m.state, { op: "add", kws: [{ id: "n", k: "desk lamp" }] }, m.env, who), /Nothing new/);
});

test("always exclude: previewed, never overrides a person, undone in one step, never the client's own words", () => {
  const m = make([["reading light", 500], ["reading light repair", 90], ["repair desk", 40, { v: "keep", l: ["verdict"], by: "Asha" }]]), e = { op: "rule", word: "repair", reason: "not_sold", on: true }, p = previewEdit(m.state, e, m.env);
  assert.deepEqual(p.changed.map((x) => x.keyword), ["reading light repair"]); assert.equal(p.stays[0].keyword, "repair desk");
  const a = applyEdit(m.state, e, m.env, who); assert.equal(of(sort(m, a.state).groups, "k1").sug.why, "“repair” is always excluded for this client."); assert.equal(a.state.kws.k2.v, "keep");
  assert.deepEqual(playPatch(a.state, a.patch, true).rules, []);
  assert.throws(() => applyEdit(m.state, { ...e, word: "lamp" }, m.env, who), /own keywords/);
});

test("taking a mapped keyword off Keep names its page and asks", () => {
  const m = make([["desk lamp", 900, { v: "keep", pg: "p1", ro: "primary" }]]), e = { op: "set", ids: ["k0"], set: { verdict: "exclude", reason: "other" } };
  assert.throws(() => applyEdit(m.state, e, m.env, who), (x) => x instanceof PagesError && x.hits[0].page === "p1");
  assert.equal(applyEdit(m.state, { ...e, pages: "update" }, m.env, who).state.kws.k0.pg, null);
  const left = applyEdit(m.state, { ...e, pages: "leave" }, m.env, who).state.kws.k0; assert.equal(left.pg, "p1"); assert.ok(left.l.includes("page"));
});

test("spreadsheet: an export brought back changes nothing, edits are listed first", () => {
  const m = make([["desk lamp", 900], ["desk lamps", 400], ["garden bench", 300], ["desk lamp in pune", 200], ["buy desk lamp", 100, { v: "keep" }]]), { groups, sorter } = sort(m), csv = toCsv(m.state, groups, m.env, sorter), plan = (t) => planImport(m.state, t, m.env, () => "n1");
  assert.deepEqual(plan(csv), { edit: null, lines: [], problems: [] });
  const r = plan("Keyword,Verdict,Reason,Area\ngarden bench,Exclude,not_sold\ndesk lamp,Maybe\nwall lamp,Keep\n"); assert.ok(r.lines.some((l) => /Add 1 keyword/.test(l))); assert.match(r.problems[0], /Maybe/);
  const s = applyEdit(m.state, r.edit, m.env, who).state; assert.equal(s.kws.k2.v, "exclude"); assert.equal(s.kws.n1.v, "keep");
});

test("examples start with corrections; the test lists every wrong sure exclude", () => {
  const m = make([["reading light", 500, { v: "keep" }], ["garden bench", 400, { v: "exclude", r: "not_sold" }], ["bed light", 300, { v: "keep" }]]), key = sort(m).sorter.key;
  m.env.facts.k2.ai = ai(key, { fit: "no", verdict: "exclude" }); const ex = pickExamples(m.state, sort(m).groups, m.env);
  assert.equal(ex[0].keyword, "bed light"); assert.equal(ex[0].corrected, true); assert.equal(ex.length, 3);
  const t = (human, a, sure, searches) => ({ keyword: `${human}${searches}`, searches, human, ai: a, sure, why: "" }), r = scoreAi([t("keep", "exclude", true, 10), t("keep", "exclude", true, 90), t("keep", "exclude", false, 5), t("exclude", "exclude", true, 1)]);
  assert.deepEqual([r.rate, r.sureRate, r.wrongExcludes.map((x) => x.searches)], [25, 33, [90, 10]]);
});

test("accepting a tab, the summary and its gaps; 2,500 keywords sort fast", () => {
  const m = make([["buy desk lamp", 900], ["lava lamp", 800], ["garden bench", 10]]), { groups } = sort(m), s = applyEdit(m.state, acceptEdit(m.state, groups.filter((g) => g.tab !== "needs")), m.env, who).state, x = sort(m, s), sum = summarise(s, x.groups, x.sorter, m.env);
  assert.deepEqual([sum.kept, sum.excluded, sum.undecided, sum.left], [1, 1, 1, 1]); assert.ok(sum.gaps.some((g) => g.service === "Floor lamp" && g.area === null)); assert.ok(sum.covered.some((g) => g.service === "Desk lamp"));
  const w = ["desk", "floor", "table", "wall", "red", "blue", "steel", "wood", "led", "small"], big = make(Array.from({ length: 2500 }, (_, i) => [`${w[i % 10]} ${w[(i / 10 | 0) % 10]} lamp ${["price", "shop", "design", "online", "for office"][i % 5]} q${i / 50 | 0}x`, i])), t = performance.now(), { sorter } = sort(big), ms = performance.now() - t, t2 = performance.now(); sortKeywords(big.state, sorter, big.env); const again = performance.now() - t2; if (process.env.TIMES) console.log("ms", ms, again);
  assert.ok(ms < 1500, `${ms} ms`);
});

// ─── Kept work is safe in bulk ──────────────────────────
test("“Exclude all” never touches a keyword someone kept, on screen or sent later", () => {
  const m = make([["lava lamp", 800], ["lava lamps", 300], ["lamp lava", 90]]);
  m.state = applyEdit(m.state, { op: "set", ids: ["k1"], set: { verdict: "keep" }, own: true }, m.env, who).state;
  const { groups } = sort(m), pool = groups.filter((g) => g.tab === "exclude"), e = acceptEdit(m.state, pool), after = applyEdit(m.state, e, m.env, who).state;
  assert.equal(after.kws.k1.v, "keep"); assert.deepEqual(["k0", "k2"].map((i) => after.kws[i].v), ["exclude", "exclude"]);
  // Another person keeps k2 while the button's request is on its way: the server checks again.
  const later = applyEdit(m.state, { op: "set", ids: ["k2"], set: { verdict: "keep" } }, m.env, who).state, r = applyEdit(later, e, m.env, who).state;
  assert.equal(r.kws.k2.v, "keep"); assert.equal(r.kws.k0.v, "exclude");
});
test("a group with any human decision is never in Clear exclude", () => {
  for (const v of ["keep", "hold", "exclude"]) {
    const m = make([["lava lamp", 800, { g: "own:x" }], ["lava lamps", 300, { g: "own:x" }], ["lamp lava", 90, { g: "own:x" }]]); m.state = applyEdit(m.state, { op: "set", ids: ["k1"], set: { verdict: v, ...(v === "exclude" ? { reason: "other" } : {}) }, own: true }, m.env, who).state;
    const g = of(sort(m).groups, "k0"); assert.ok(g.ids.includes("k1")); assert.equal(g.tab, "needs", v);
  }
});
test("the button says the real effect; a mixed bulk change keeps what was decided", () => {
  const m = make([["desk lamp", 900], ["desk lamps", 400, { v: "keep", l: ["verdict"] }], ["lamp desk", 90, { v: "keep", l: ["verdict"] }]]), all = ["k0", "k1", "k2"];
  assert.equal(bulkSays(m.state, all), "1 undecided keyword, 2 kept stay");
  const b = bulkSet(m.state, all, { verdict: "exclude", reason: "other" }); assert.deepEqual([b.ids, b.stay], [["k0"], ["k1", "k2"]]);
  assert.deepEqual(all.map((i) => applyEdit(m.state, b.edit, m.env, who).state.kws[i].v), ["exclude", "keep", "keep"]);
  assert.deepEqual(bulkSet(m.state, ["k1", "k2"], { verdict: "hold" }).ids, ["k1", "k2"], "decisions are changed only when nothing undecided is in the selection");
});
test("one word rules out its own keyword, not the group; maker searches sit apart from buyers", () => {
  const m = make([["desk lamp", 900], ["desk lamp price", 400], ["desk lamp manufacturer", 300], ["desk lamp suppliers", 200], ["desk lamp price per piece", 50], ["desk lamp machine", 40]], { rules: [{ word: "manufacturer", reason: "not_sold" }] }), { groups } = sort(m);
  assert.equal(of(groups, "k0").tab, "keep"); assert.ok(of(groups, "k0").ids.includes("k1")); assert.ok(of(groups, "k0").ids.includes("k4"), "per piece is how it is counted");
  assert.deepEqual(of(groups, "k2").ids, ["k2"]); assert.equal(of(groups, "k2").tab, "exclude");
  for (const i of ["k3", "k5"]) assert.notEqual(of(groups, i).key, of(groups, "k0").key, i);
});
test("rule exclusions are counted as undecided, under one name", () => {
  const m = make([["buy desk lamp", 900, { v: "keep", l: ["verdict"] }], ["lava lamp", 800], ["lava lamp blue", 80], ["garden bench", 10], ["old thing", 5, { v: "exclude", r: "other", l: ["verdict"] }]]), { groups, sorter } = sort(m), sum = summarise(m.state, groups, sorter, m.env);
  assert.deepEqual([sum.kept, sum.excluded, sum.undecided, sum.byRule], [1, 1, 3, 2]); assert.ok(sum.left > 0); assert.equal(sum.kept + sum.excluded + sum.held + sum.undecided + sum.noData, 5);
});
test("a gap is judged by the keyword's words, and a whole country is no gap", () => {
  const m = make([["desk lamp in nashik", 40, { v: "keep", l: ["verdict"] }], ["desk lamp", 900, { v: "keep", l: ["verdict"], s: "s2" }]], { services: { s1: svc("Desk lamp", { areas: ["Nashik", "Pune", "India", "Pan India"] }), s2: svc("Floor lamp", { sort: 1, areas: ["India"] }) } }), { groups, sorter } = sort(m), gaps = summarise(m.state, groups, sorter, m.env).gaps.filter((g) => g.service === "Desk lamp").map((g) => g.area);
  assert.deepEqual(gaps, ["Pune"]);
});
