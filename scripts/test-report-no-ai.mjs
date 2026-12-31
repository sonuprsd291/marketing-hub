/** Runs the real report job (lib/jobs/reports.ts) with the database, the channels and the AI replaced: AI off, AI failing and AI on. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { lagRange, lastNDays } = require("../lib/dates.ts");
const metrics = require("../lib/metrics.ts");

const business = (id, o = {}) => ({ id, name: id, currency: "INR", website: `https://${id.toLowerCase()}.example`, businessType: "lead_gen", reportEmails: "client@example.com", gscSiteUrl: "x", ga4PropertyId: "x", metaAdAccountId: "x", googleAdsCustomerId: "x", ...o });
const clinic = business("Clinic"), shop = business("Shop", { businessType: "ecommerce" });
/** Imported this period only, so nothing has a period before. The ad accounts are linked, but nothing arrived. */
const FIGURES = { gsc: { clicks: 84, impressions: 2800, positionSum: 25200 }, ga4: { sessions: 420, users: 350, conversions: 14, purchases: 3, purchaseRevenue: 4500 } };
const local = { period: {}, days: 7, wanted: 7, cur: { views: 90, calls: 4, websiteClicks: 3, directions: 2, days: 7 }, prev: null, newReviews: 0, prevReviews: 0, newAverage: null, rating: null, branches: [] };
const seoWork = { verified: 0, inProgress: 0, items: [], results: { pages: 0, compared: 0, clicks: 0, improved: 0, worse: 0, unclear: 0 }, health: { now: 100, before: 100, fixed: 0, open: 0, scanned: false } };

async function run(ai, businesses) {
  const asked = [], saved = [], since = lagRange(lastNDays(7).current).start, tables = Object.fromEntries(["clients", "reports", "keywordStats", "socialPosts", "alerts"].map((k) => [k, { name: k }]));
  const rows = (list) => { const q = { where: () => q, orderBy: () => q, limit: async () => list, then: (done) => done(list) }; return q; };
  const db = {
    query: { clients: { findFirst: async () => businesses[0] } },
    select: () => ({ from: (table) => rows(table.name === "alerts" ? [{ message: "Meta Ads stopped spending yesterday.", severity: "critical", note: "Paused for the holidays" }] : []) }),
    insert: () => ({ values: (v) => ({ returning: async () => { saved.push(v); return [v]; } }) }),
  };
  const stand = {
    "drizzle-orm": new Proxy({}, { get: () => () => ({}) }), "../db": { db, ...tables },
    "../metrics": { ...metrics, totalsFor: async (_id, source, range) => ({ ...metrics.emptyTotals(), ...(range.start >= since ? FIGURES[source] : {}) }) },
    "../integrations/meta": { metaCampaignInsights: async () => [] }, "./sync": { googleAdsCampaigns: async () => [] },
    "../ai": { brandContext: (c) => c.name, aiComplete: async (system, user) => { asked.push(`${system}\n${user}`); if (ai === "fails") throw new Error("AI is down"); return "### Summary\nWritten by the AI"; } },
    "../ai-features": { aiFeatureOn: async () => ai !== "off" }, "../ai-learning": { learnedContext: async () => "" },
    "../settings": {}, "../email": { parseEmails: () => [], sendEmail: async () => assert.fail("a report is only sent by a person") },
    "../report-seo-work": { seoWorkFor: async () => seoWork }, "../local-growth": { localReport: async () => local },
    "../page-leads": { pageLeadsFor: async () => undefined }, "../seo-insights": { reportKeywords: async () => undefined }, "../target-keywords": { reportTargets: async () => [] },
    "../tasks": { workDoneFor: async () => undefined }, "../report-work": { allWorkFor: async () => undefined },
    "../client-group-query": { clientGroupOf: async () => ({ name: businesses.length > 1 ? "Group" : businesses[0].name, lead: businesses[0], businesses }) },
  };
  const real = (id) => require(id.startsWith("../") ? `../lib/${id.slice(3)}.ts` : id), job = {};
  const code = ts.transpileModule(fs.readFileSync(new URL("../lib/jobs/reports.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { exports: job, require: (id) => stand[id] ?? real(id), Date, console: { error() {} } });
  await job.generateReport(businesses[0].id, "weekly");
  assert.equal(saved.length, 1); assert.ok(!("status" in saved[0]) && !("sentAt" in saved[0]), "saved as a draft that waits for a person");
  return { summary: saved[0].summary, asked };
}

const FOR_THE_AI = /do not|make no|give no|never|recommend|EXPLAINED BY|automated checks/i;
for (const [name, businesses] of [["one business", [clinic]], ["several businesses", [shop, clinic]]]) {
  test(`${name}: with the AI off or failing, the client gets the same plain sentences`, async () => {
    const off = await run("off", businesses), fails = await run("fails", businesses);
    assert.equal(off.asked.length, 0); assert.ok(fails.asked.length > 0);
    assert.equal(fails.summary, off.summary);
    assert.doesNotMatch(off.summary, FOR_THE_AI); assert.doesNotMatch(off.summary, /NO DATA/);
    const said = (s) => assert.equal(off.summary.split(s).length - 1, businesses.length, `${s}\n${off.summary}`);
    for (const s of ["- Meta Ads: no data available for this period.", "- Google Ads: no data available for this period.", "The website has not been scanned yet, so there is no site health score.", "Google has no full figures for the period before", "- Note from our team on Meta Ads: Paused for the holidays"]) said(s);
    for (const b of businesses) assert.equal(off.summary.includes(`**${b.name}**\n- `), businesses.length > 1);
  });

  test(`${name}: the AI is still told what it may not say`, async () => {
    const { summary, asked } = await run("on", businesses);
    assert.equal(summary, "### Summary\nWritten by the AI");
    for (const strict of [
      "Meta Ads: NO DATA imported for this period (account not connected, no delivery, or sync pending). Do not describe this as zero performance, a failure, or a new campaign, and do not recommend actions for it.",
      "The website has not been scanned yet, so give no site health score.",
      "Previous period: NO DATA, so make no comparison for calls, directions, clicks or views.",
      "Meta Ads stopped spending yesterday. — EXPLAINED BY OUR TEAM: Paused for the holidays",
      'Rules: a channel marked NO DATA is reported as "no data available this period", never as zero results or poor performance.',
    ]) assert.ok(asked[0].includes(strict), strict);
  });
}
