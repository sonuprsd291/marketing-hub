/** Page planning on three made-up clients: no near-duplicate pages, places from the profile only, locked pages untouched. */
import test from "node:test";
import assert from "node:assert/strict";
import { makeReader } from "../lib/seo-group-rules.ts";
import { askText, makeJudge, newAsks, planMap, readAnswers, sameResults, tooManyNew, totalLine } from "../lib/seo-map-rules.ts";
import { applyEdit, emptyState, findIssues, byPage, saveSet } from "../lib/seo-map-edit.ts";

const INFO = /^(how|what|choosing|kinds)|types|guide/;
const row = (keyword, o = {}) => ({ keyword, searches: 200, volumeKnown: true, impressions: 50, position: null, gscPage: null, intent: INFO.test(keyword) ? "informational" : "transactional", serviceId: null, priority: "high", ...o });
function client({ services, areas, site, words, synonyms = [] }) {
  const pages = site.map(([path, title]) => ({ id: `s:${path}`, url: `https://made-up.example${path}`, title, h1: title })), svc = services.map((name) => ({ id: name, name, kind: "product", pillarUrl: null })), keywords = words.map((w) => (typeof w === "string" ? row(w) : w));
  const reader = makeReader({ brand: ["Zedmora", "made-up"], areas, services: svc, synonyms, vocabulary: [...site.map((s) => s[1]), ...keywords.map((k) => k.keyword)] });
  const plan = (state = emptyState(), judge, ks = keywords) => planMap({ keywords: ks, site: pages, services: svc, state, idFor: (k) => `n:${k}`, judge }, reader);
  return { plan, reader, env: { site: new Map(pages.map((p) => [p.id, p])), size: () => 1 } };
}
const together = (s, ks) => { const at = new Set(ks.map((k) => s.kw[k])); assert.equal(at.size, 1, `${ks}: ${[...at]}`); assert.ok([...at][0]); return [...at][0]; };

const shop = client({ services: ["Office chairs", "Standing desks"], areas: ["Pune"], site: [["/", "Zedmora"], ["/office-chairs/", "Office Chairs"]], words: ["office chair", "office chairs", "chair office", "office chair price", "buy office chair", "office chair near me", "mesh office chair", "mesh chair", "standing desk", "standing desks", "stand up desk", "height adjustable desk", "adjustable height desk", "types of office chairs", "kinds of office chairs", "how to choose an office chair", "choosing an office chair", "garden bench"] });
const local = client({ services: ["Pest control", "Termite treatment"], areas: ["Pune", "Nashik"], site: [["/", "Zedmora"], ["/pest-control/", "Pest control"]], words: ["pest control services", "pest controll", "pest control pune", "pune pest control", "pest control nashik", "pest control surat", "termite treatment pune", "termite control pune", "carpet cleaning pune"] });
const b2b = client({ services: ["Ball valves", "Gate valves"], areas: ["India", "Gujarat"], site: [["/", "Zedmora"], ["/ball-valves/", "Ball Valves"], ["/gate-valves/", "Gate Valves"]], words: ["ball valve", "ball valve manufacturer", "ball valve price list", "valve ball", "ball valve manufacturers in gujarat", "ball valve surat", "gate valves", "check valve", "what is a ball valve"] });

test("wording, plurals, order, price, buy and near me share the product's page; learning searches get their own", () => {
  const { state: s } = shop.plan();
  assert.equal(together(s, ["office chair", "office chairs", "chair office", "office chair price", "buy office chair", "office chair near me", "mesh office chair"]), "s:/office-chairs/");
  const apart = shop.plan(emptyState(), () => "different").state, learn = together(apart, ["types of office chairs", "kinds of office chairs"]); assert.notEqual(learn, "s:/office-chairs/"); assert.equal(apart.pages[learn].type, "blog"); together(apart, ["how to choose an office chair", "choosing an office chair"]);
  together(b2b.plan().state, ["ball valve", "ball valve manufacturer", "ball valve price list", "valve ball"]);
  assert.equal(together(local.plan().state, ["pest control services", "pest controll"]), "s:/pest-control/");
});
test("what wording can't settle is marked Check first with the closest page, never given a new page", () => {
  const { state: s, asks, counts } = shop.plan();
  for (const k of ["mesh chair", "stand up desk", "height adjustable desk"]) { assert.equal(s.kw[k], null, k); assert.equal(s.hints[k].kind, "check"); assert.ok(s.hints[k].page, k); assert.match(s.hints[k].why, /Check first/); }
  assert.ok(asks.length >= 3); assert.equal(counts.check, Object.values(s.hints).filter((h) => h.kind === "check").length);
});
test("an answer decides: same joins the page, different gets one page, and it is asked once", () => {
  let verdicts = {};
  for (let i = 0; i < 3; i++) { const asks = newAsks(shop.plan(emptyState(), makeJudge(new Map(), verdicts)).asks, verdicts); if (!asks.length) break;
    const raw = { answers: askText(asks).map((a) => ({ id: a.id, page: a.search === "mesh chair" ? 1 : /desk/.test(a.search) ? a.pages.findIndex((p) => /desk/i.test(p.name)) + 1 : 0 })) }; verdicts = { ...verdicts, ...readAnswers(raw, asks) }; }
  const r = shop.plan(emptyState(), makeJudge(new Map(), verdicts)), s = r.state;
  assert.equal(s.kw["mesh chair"], "s:/office-chairs/"); together(s, ["standing desk", "stand up desk", "height adjustable desk", "adjustable height desk"]); assert.equal(r.asks.length, 0); assert.equal(newAsks(r.asks, verdicts).length, 0);
  assert.deepEqual(shop.plan(s, makeJudge(new Map(), verdicts)).state, s, "a second run changes nothing");
});
test("Google results the Hub already has settle it before the AI", () => {
  const u = (from) => Array.from({ length: 10 }, (_, i) => `https://r${from + i}.example`);
  assert.equal(sameResults(u(0), u(5)), "same"); assert.equal(sameResults(u(0), u(9)), "different"); assert.equal(sameResults(u(0), u(7)), null); assert.equal(sameResults(u(0), ["x"]), null); assert.equal(sameResults(undefined, u(0)), null);
  const s = shop.plan(emptyState(), makeJudge(new Map([["stand up desk", u(0)], ["standing desk", u(2)]]), {})).state; together(s, ["stand up desk", "standing desk"]);
});
test("one round of answers settles a whole range of products", () => {
  const colours = ["oak", "pine", "steel", "glass", "cork", "wicker"], c = client({ services: ["Home furniture"], areas: [], site: [["/", "Zedmora"], ["/marble-table/", "Marble table"]], words: colours.map((x) => `${x} table`) }); let v = {}, rounds = 0;
  for (;;) { const asks = newAsks(c.plan(emptyState(), makeJudge(new Map(), v)).asks, v); if (!asks.length || rounds++ > 5) break; v = { ...v, ...readAnswers({ answers: askText(asks).map((a) => ({ id: a.id, page: 0 })) }, asks) }; }
  assert.equal(rounds, 1); assert.equal(c.plan(emptyState(), makeJudge(new Map(), v)).counts.new, 6);
});
test("bad AI answers are ignored", () => { const { asks } = shop.plan(); for (const raw of [null, {}, { answers: "x" }, { answers: [null, { id: 99, page: 1 }, { id: 1, page: 99 }, { id: 1, page: "1" }] }]) assert.deepEqual(readAnswers(raw, asks), {}); assert.equal(Object.values(readAnswers({ answers: [{ id: 1, page: null }] }, asks))[0], "unsure"); });
test("a page for a place needs the place and the service in the profile", () => {
  const { state: s, counts } = local.plan(), pune = together(s, ["pest control pune", "pune pest control"]);
  assert.equal(s.pages[pune].type, "location"); assert.ok(s.kw["pest control nashik"]); assert.notEqual(s.kw["pest control nashik"], pune);
  assert.equal(s.kw["pest control surat"], null); assert.equal(s.hints["pest control surat"].kind, "outside"); assert.match(s.hints["pest control surat"].why, /Surat is not one of the areas/);
  assert.equal(s.hints["termite control pune"].page, s.kw["termite treatment pune"]);
  assert.equal(s.kw["carpet cleaning pune"], null); assert.equal(s.hints["carpet cleaning pune"].kind, "outside"); assert.equal(counts.outside, 2);
  const b = b2b.plan().state; assert.equal(b.pages[b.kw["ball valve manufacturers in gujarat"]].type, "location"); assert.equal(b.hints["ball valve surat"].kind, "outside");
  // No areas in the profile yet: no place pages at all.
  const none = client({ services: ["Pest control"], areas: [], site: [["/", "Zedmora"], ["/pest-control/", "Pest control"]], words: ["pest control", "pest control pune"] }).plan().state; assert.equal(none.hints["pest control pune"].kind, "outside");
});
test("a new page says why and which page is closest, and can be added to that page in one step", () => {
  const { state: s } = local.plan(), id = s.kw["pest control pune"], p = s.pages[id];
  assert.equal(p.approved, false); assert.equal(p.closest, "s:/pest-control/"); assert.match(p.why, /No live page fits .*Closest page: \/pest-control/);
  const r = applyEdit(s, { op: "merge", pages: [id, p.closest], into: p.closest }, local.env).state; assert.equal(r.kw["pest control pune"], "s:/pest-control/"); assert.ok(!r.pages[id]);
  assert.match(shop.plan().state.pages[shop.plan().state.kw["garden bench"]].why, /No page on the site is close/);
});
test("a locked or approved planned page is an existing page: nothing is planned beside it, and it is not changed", () => {
  const planned = { id: "x", name: "Height adjustable desks", named: true, url: null, main: "height adjustable desks", pillar: null, cluster: null, serviceId: "Standing desks", type: "service", intent: "transactional", action: "new", status: "todo", priority: null, mergeInto: null, note: null, why: null, approved: true, locked: true };
  const { state: s } = shop.plan({ ...emptyState(), pages: { x: planned } });
  assert.deepEqual(s.pages.x, planned); for (const k of ["standing desk", "standing desks", "height adjustable desk"]) { assert.equal(s.kw[k], null, k); assert.equal(s.hints[k].page, "x", k); assert.notEqual(s.hints[k].kind, "check"); }
  assert.ok(!Object.values(s.pages).some((p) => p.id !== "x" && /desk/.test(p.main ?? "")));
});
test("nothing is saved until a person approves it, and the total comes first", () => {
  const { state: s, counts } = local.plan(); assert.equal(saveSet(emptyState(), s).pages.length, 0);
  assert.equal(totalLine({ existing: 30, new: 20 }), "50 pages: 30 existing, 20 new"); assert.equal(totalLine({ existing: 1, new: 0 }), "1 page: 1 existing, 0 new");
  assert.equal(tooManyNew({ existing: 30, new: 20 }), false); assert.equal(tooManyNew({ existing: 1, new: 2 }), true); assert.equal(tooManyNew(counts), true);
  assert.equal(findIssues(s, byPage(s, () => 1), (k, i) => local.reader.read(k, { intent: i }).key).filter((i) => i.kind === "same_search").length, 0);
});
