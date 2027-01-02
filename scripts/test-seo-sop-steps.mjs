import test from "node:test";
import assert from "node:assert/strict";
import { SOP_STEPS, stepStates, currentStep, autoCheck, stepOf } from "../lib/seo-sop-steps.ts";

const empty = { services: 0, servicesWithSegments: 0, seedGroupsPerService: [], plannerKeywords: 0, keywords: 0, sources: 0, withData: 0, googleDue: 0, googleDone: 0, pending: 0, excludedNoReason: 0, keptNoPriority: 0, highKeywords: 0, highMapped: 0, duplicatePrimaries: 0, gaps: 0, pages: 0, pagesTracked: 0, spamPages: null, hiddenLinks: null, briefs: 0, pagesRead: 0, proposed: 0, querySourcesPerPage: [], typesCoveredPerPage: [], unansweredQueries: 0, richOk: 0, wordingHits: 0, factsBlockOk: 0, aiBlocked: null, serverHtmlOk: null, llmsOk: null, orgCount: null, aiChecksThisMonth: 0, duplicateMeta: null, duplicateH1: null, broken: null, httpsOk: null, schemaErrors: null, schemaPagesChecked: 0, faqMismatch: null, submitted: 0, mappedLive: 0, mappedIndexed: 0, mapped404: 0 };

test("12 steps numbered once, in order, with no gaps", () => {
  assert.deepEqual(SOP_STEPS.map((s) => s.key), ["research", "filter", "map", "health", "ai", "pages", "queries", "rich", "onpage", "schema", "indexing", "results"]);
  assert.deepEqual(SOP_STEPS.map((s) => s.n), SOP_STEPS.map((_, i) => String(i + 1)));
  for (const s of SOP_STEPS) assert.ok(s.checklist.length > 0 && s.output && s.href, s.key);
});

test("a new client starts at step 1; nothing counts as done with no data", () => {
  const st = stepStates(empty, {});
  assert.equal(currentStep(st).step.key, "research");
  assert.equal(st.find((s) => s.step.key === "research").done, 0);
  assert.equal(st.find((s) => s.step.key === "indexing").items.find((i) => i.key === "no_404").done, false, "no pages checked yet");
});

test("the Hub ticks what it can see; a person ticks the rest", () => {
  const f = { ...empty, services: 2, servicesWithSegments: 2, seedGroupsPerService: [3, 3], plannerKeywords: 6, keywords: 10, sources: 3, withData: 10, pending: 4, googleDue: 2, googleDone: 3 };
  const st = stepStates(f, {});
  assert.equal(st[0].status, "done");
  assert.equal(currentStep(st).step.key, "filter");
  assert.deepEqual(autoCheck("research", "planner", { ...f, plannerKeywords: 0 }), [false, "0 keywords from Keyword Planner"]);
  assert.deepEqual(autoCheck("research", "sources", { ...f, sources: 2 }), [false, "2 sources used"]);
  assert.deepEqual(autoCheck("filter", "serp", f), [false, "2 High and Medium keywords to check on Google, 3 known"]);
  assert.equal(autoCheck("filter", "serp", { ...f, googleDue: 0 })[0], true);
  assert.deepEqual(autoCheck("filter", "serp", { ...f, googleDue: 0, googleDone: 0 }), [false, "No Google results on record yet"], "no data never ticks the step");
  assert.equal(autoCheck("filter", "excluded", empty)[0], false, "an empty sheet has nothing done");
  assert.equal(autoCheck("indexing", "no_404", { ...empty, mapped404: 0 })[0], false, "no pages checked is not a pass");
  assert.equal(autoCheck("filter", "serp", empty)[0], false, "no keywords yet is not done");
  const health = stepStates(f, { "health.files": { at: "2026-12-21T00:00:00Z", by: "Sonu" } }).find((s) => s.step.key === "health");
  assert.equal(health.items.find((i) => i.key === "files").done, true);
  assert.equal(health.items.find((i) => i.key === "files").manual, true);
  assert.equal(health.items.find((i) => i.key === "spam").manual, true, "no scan yet: a person ticks it");
});

test("pages belong to their step in the menu", () => {
  assert.equal(stepOf("/seo/services"), "research");
  assert.equal(stepOf("/seo/sheet"), "filter", "the sheet is one step, whichever list is open");
  assert.equal(stepOf("/seo/briefs"), "pages");
  assert.equal(stepOf("/seo/briefs", "queries"), "queries");
  assert.equal(stepOf("/seo/briefs", "onpage"), "onpage");
  assert.equal(stepOf("/seo/insights"), null, "Keyword insights belongs to no step");
  assert.equal(stepOf("/seo/review"), "map");
  assert.equal(stepOf("/seo/ai-search"), "ai");
  assert.equal(stepOf("/seo/schema"), "schema");
  assert.equal(stepOf("/seo/indexing"), "indexing");
  assert.equal(stepOf("/clients"), null);
});

test("four phases cover every step once, in order", async () => {
  const { PHASES, phaseStates, nextAction, phaseOf } = await import("../lib/seo-sop-steps.ts");
  assert.deepEqual(PHASES.map((p) => p.title), ["Keywords", "Site setup", "Pages", "Go live"]);
  const all = PHASES.flatMap((p) => p.steps);
  assert.deepEqual(all, SOP_STEPS.map((s) => s.key), "the phases list every step once, in number order");
  assert.equal(new Set(all).size, all.length);
  for (const s of SOP_STEPS) assert.ok(s.act.length > 5, `${s.key} has a button label`);
  assert.equal(phaseOf("ai").key, "site");
  const st = stepStates(empty, {});
  const ph = phaseStates(st);
  assert.notEqual(ph[0].status, "done");
  assert.equal(ph[0].total, 13, "keywords phase = 5 + 4 + 4 checks");
  const next = nextAction(st);
  assert.equal(next.phase.key, "keywords");
  assert.equal(next.label, "Add services and find keywords");
  assert.equal(next.item.key, "services");
  assert.equal(next.href, "/seo/services");
});

test("95% complete is done, with what is left listed; nothing and too little are not", () => {
  const f = { ...empty, services: 1, servicesWithSegments: 1, seedGroupsPerService: [3], plannerKeywords: 6, sources: 3, keywords: 2583, withData: 2577, left: { "research.data": ["odd pot", "rare pot"] } };
  const step = stepStates(f, {})[0], data = step.items.find((i) => i.key === "data");
  assert.equal(step.status, "done"); assert.deepEqual(data.left, { n: 6, names: ["odd pot", "rare pot"] });
  assert.notEqual(currentStep(stepStates(f, {})).step.key, "research", "6 of 2,583 never sends a client back to step 1");
  assert.equal(autoCheck("research", "data", { ...f, withData: 2453 })[0], false, "94.97%");
  assert.equal(autoCheck("research", "data", { ...f, keywords: 100, withData: 95 })[0], true);
  assert.equal(autoCheck("indexing", "indexed", { ...empty, mappedLive: 10, mappedIndexed: 9 })[0], false);
  assert.equal(autoCheck("indexing", "indexed", empty)[0], false, "no pages is not done");
  assert.equal(autoCheck("indexing", "no_404", { ...empty, mappedLive: 100, mapped404: 1 })[0], false, "one broken page is one too many");
  assert.equal(autoCheck("health", "spam", { ...empty, spamPages: 1, spamToCheck: 0 })[0], false);
  assert.equal(stepStates({ ...f, withData: 2583 }, {})[0].items.find((i) => i.key === "data").left, undefined);
});
