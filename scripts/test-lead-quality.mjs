import test from "node:test";
import assert from "node:assert/strict";
import { addQuality, isQualified, NO_QUALITY, placer, qualityNote, tally } from "../lib/lead-quality-math.ts";
import { judgeRows } from "../lib/ad-level-math.ts";
import { columnsFor, groupsFor, metric, metricsFor, toneOf } from "../lib/ad-metrics.ts";
import { addDays, buildHistory, matchOn, readRule, ruleIdeas, sayIn, saySimulation, simulate, starterRules, suggestRules, totalsOn } from "../lib/ad-rules-math.ts";

const END = "2026-12-20", g = { metrics: metricsFor("INR"), costKey: "cpl" };
const zero = { impressions: 0, reach: null, clicks: 0, outbound: 0, lpv: 0, videoPlays: 0, videoImpressions: 0, thruplays: 0, p50: 0, p100: 0, watchSeconds: 0, leads: 0, formLeads: 0, siteLeads: 0, carts: 0, cartValue: 0, checkouts: 0, checkoutValue: 0, purchases: 0, revenue: 0, spend: 0, ...NO_QUALITY };
const lead = (v = {}) => ({ day: END, known: END, campaignId: null, campaign: null, adsetId: null, adset: null, adId: null, ad: null, qualified: false, won: false, value: 0, ...v });
const C = "120250636952390028", tree = {
  campaigns: [{ id: C, name: "Wedding | Oct 6" }, { id: "120250636952390029", name: "Cities" }, { id: "120250636952390030", name: "Twin" }, { id: "120250636952390031", name: "twin " }],
  adsets: [{ id: "120250000000000010", name: "Broad", campaignId: C }, { id: "120250000000000011", name: "Broad", campaignId: "120250636952390029" }],
  ads: [{ id: "120250000000000100", name: "Reel", campaignId: C, adsetId: "120250000000000010" }, { id: "120250000000000101", name: "Reel", campaignId: "120250636952390029", adsetId: "120250000000000011" }],
};
const at = (l) => placer(tree)(lead(l));

test("the CRM's own stage type decides what qualified means", () => {
  const stages = [{ name: "Qualified", type: "qualified" }, { name: "Proposal", type: "qualified" }, { name: "Contacted", type: "open" }];
  assert.ok(isQualified({ name: "Proposal", type: "open" }, stages, false)); assert.ok(isQualified({ name: "Won", type: "won" }, [], false));
  assert.ok(!isQualified({ name: "Contacted", type: "open" }, stages, true), "moved back to an earlier stage");
  assert.ok(isQualified({ name: "Lost", type: "lost" }, stages, true)); assert.ok(!isQualified({ name: "Lost", type: "lost" }, stages, false)); assert.ok(!isQualified({ name: "Junk", type: "lost" }, stages, true));
});
test("leads are placed by ID, then by a name only one item has", () => {
  const full = { campaignId: C, adsetId: "120250000000000010", adId: "120250000000000100" };
  assert.deepEqual(at({ adId: "ag:120250000000000100" }), full); assert.deepEqual(at({ campaign: " wedding |  oct 6", adset: "broad", ad: "Reel" }), full);
  assert.deepEqual(at({ campaign: C }), { campaignId: C, adsetId: null, adId: null }, "the ID written as the name");
  assert.deepEqual(at({ adsetId: "120250000000000011" }).campaignId, "120250636952390029");
  assert.equal(at({ campaign: "Twin" }), null, "two campaigns with one name: no guess"); assert.equal(at({}), null);
  assert.equal(at({ campaignId: "120999999999999999", campaign: "Cities" }), null, "an ID from another campaign wins over the same name");
});
test("each level gets its own leads, and the total holds only placed ones", () => {
  const d = addQuality(tree, [lead({ adId: "120250000000000100", qualified: true, won: true, value: 900 }), lead({ campaign: "Wedding | Oct 6", value: 50 }), lead({ campaign: "Other" })]);
  assert.deepEqual([d.campaigns[0].crmLeads, d.adsets[0].crmLeads, d.ads[0].crmLeads, d.ads[1].crmLeads], [2, 1, 1, 0]);
  assert.deepEqual(d.total, { crmLeads: 2, qualified: 1, won: 1, wonValue: 900 }); assert.equal(d.unplaced, 1);
  assert.deepEqual(tally([]), NO_QUALITY);
});
test("no CRM leads means no figure, not zero", () => {
  const r = { ...zero, spend: 1000, leads: 10 };
  for (const k of ["crmLeads", "crmMatch", "qualified", "qualRate", "costQualified", "won", "costWon", "wonValue", "crmReturn"]) assert.equal(metric(k).value(r), null, k);
  const some = { ...r, crmLeads: 8, qualified: 2 };
  assert.equal(metric("qualRate").value(some), 25); assert.equal(metric("costQualified").value(some), 500); assert.equal(metric("costWon").value(some), null);
  assert.equal(toneOf(metric("qualRate"), some), null, "8 leads are too few to judge"); assert.equal(toneOf(metric("qualRate"), { ...some, crmLeads: 40 }), null); assert.equal(toneOf(metric("qualRate"), { ...some, crmLeads: 41, qualified: 1 }), "weak");
  assert.ok(!groupsFor([r], false).includes("quality")); assert.ok(groupsFor([some], false).includes("quality"));
  assert.ok(columnsFor("summary", false, ["quality"]).some((c) => c.key === "costQualified")); assert.ok(!columnsFor("summary", false, []).some((c) => c.key === "qualified"));
});
test("an ad with cheap junk no longer looks best", () => {
  const row = (id, v) => ({ ...zero, id, name: id, status: null, campaignId: "c", campaign: "c", adsetId: "s", adset: "s", ...v });
  const cheap = row("cheap", { spend: 3000, leads: 100 }), good = row("good", { spend: 3000, leads: 30 });
  assert.equal(judgeRows([cheap, good], false).get("cheap"), "best");
  const v = judgeRows([{ ...cheap, crmLeads: 90, qualified: 1 }, { ...good, crmLeads: 28, qualified: 9 }], false);
  assert.equal(v.get("good"), "best"); assert.equal(v.get("cheap"), "costly");
  const w = judgeRows([{ ...good, crmLeads: 40, qualified: 9 }, row("new", { spend: 900, leads: 12, crmLeads: 12 }), row("unmatched", { spend: 900, leads: 12 })], false);
  assert.equal(w.get("new"), "early"); assert.equal(w.get("unmatched"), null);
});
test("the note warns when stages look unused", () => {
  assert.match(qualityNote({ ...NO_QUALITY, crmLeads: 1388, qualified: 3 }, 1), /Only 3 of 1,388.*1 Meta lead in the CRM couldn’t/); assert.equal(qualityNote({ ...NO_QUALITY, crmLeads: 100, qualified: 20 }, 0), null);
});

const days = (id, n, v) => Array.from({ length: n }, (_, i) => ({ ...zero, id, name: `Ad ${id}`, adsetId: `s${id}`, adset: `Set ${id}`, campaignId: "c1", campaign: "Soap", date: addDays(END, -i), ...v }));
const hist = (rows, leads) => buildHistory(rows, addDays(END, -89), END, { leads });
const many = (adId, n, q, known = END) => Array.from({ length: n }, (_, i) => lead({ adId, day: addDays(END, -1 - (i % 25)), known, qualified: i < q }));
const rule = (field, op, v, more = {}) => readRule({ level: "ad", groups: [[{ field, op, v, with: "value", days: 30 }]], action: { type: "pause" }, cooldown: 7, ...more }, g.metrics).spec;
const hit = (s, h, id = "1", d = h.days.length - 1) => !!matchOn(s, h, h.items.ad.find((x) => x.id === id), d, g);
test("rules can use quality, and never act on ads without CRM leads", () => {
  const rows = [...days("1", 90, { spend: 100, leads: 1 }), ...days("2", 90, { spend: 100, leads: 1 })], h = hist(rows, many("1", 40, 1));
  for (const s of [rule("qualRate", "lt", 5), rule("qualified", "lte", 1)]) { assert.ok(hit(s, h, "1")); assert.ok(!hit(s, h, "2")); }
  assert.ok(!hit(rule("qualified", "eq", 0, { enough: false }), hist(rows, []), "1"));
  const s = rule("qualRate", "lt", 5), sim = simulate(s, h, 30, g);
  assert.match(saySimulation(s, sim, g, sayIn("INR")), new RegExp(`Of those, ${sim.after.crm} are in the CRM and ${sim.after.qualified} qualified`)); assert.ok(sim.after.crm > 0);
  assert.match(simulate(rule("qualRate", "lt", 5), hist(rows, []), 60, g).notes.join(), /never match/);
  assert.equal(totalsOn(h, "campaign", h.items.campaign[0], 89, 30).crmLeads, 40);
});
test("past days don't know what a lead became later", () => {
  const h = hist(days("1", 90, { spend: 100, leads: 1 }), many("1", 25, 25)), it = h.items.ad[0], last = h.days.length - 1;
  assert.equal(totalsOn(h, "ad", it, last, 30).qualified, 25); assert.equal(totalsOn(h, "ad", it, last - 1, 30).qualified, 0);
  const later = hist(days("1", 90, { spend: 100, leads: 1 }), many("1", 25, 25, addDays(END, 1)));
  assert.equal(totalsOn(later, "ad", later.items.ad[0], last, 30).qualified, 25, "a stage changed this morning counts now"); assert.equal(totalsOn(later, "ad", later.items.ad[0], last - 1, 30).qualified, 0);
});
test("ready rules and suggestions use quality only with a CRM", () => {
  assert.ok(!starterRules(false).some((x) => x.key === "poor_leads")); assert.ok(starterRules(false, true).some((x) => x.key === "poor_leads")); assert.ok(!ruleIdeas(true, true, true).some((x) => /_leads/.test(x.key)));
  for (const x of ruleIdeas(false, true, true)) assert.ok(readRule(x.spec, g.metrics).spec, x.key);
  assert.ok(ruleIdeas(false, true, true).filter((x) => x.key === "winner").every((x) => x.spec.groups[0].some((c) => c.field === "qualRate")));
  const rows = [...days("1", 90, { spend: 200, leads: 4 }), ...days("2", 90, { spend: 200, leads: 4 })], keys = (l) => suggestRules(hist(rows, l), 60, g, [], false).map((s) => s.key);
  assert.ok(keys([...many("1", 60, 0), ...many("2", 40, 12)]).includes("poor_leads"));
  assert.ok(!keys([...many("1", 60, 0), ...many("2", 40, 2)]).includes("poor_leads"), "almost nothing qualified anywhere: the CRM isn't kept up to date");
});
