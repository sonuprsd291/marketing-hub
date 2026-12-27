import test from "node:test";
import assert from "node:assert/strict";
import { mondayIdeaPlan, weeklyFlow } from "../lib/weekly-flow-policy.ts";

const off = { technical: false, refresh: false, links: false, products: false, ideas: false, gmb: false };
const base = { seo: true, social: false, searchConsole: true, reports: { weekly: true, monthly: true, recipients: true }, autopilot: { ...off }, metaAds: null, googleAds: null, socialIdeas: false, articles: false, ctr: false };

test("Monday ideas run fully when no automation covers them", () => assert.deepEqual(mondayIdeaPlan(base), { run: true, ctr: true, refresh: true, articles: true }));
test("autopilot SEO ideas replace the Monday ideas", () => assert.equal(mondayIdeaPlan({ ...base, autopilot: { ...off, ideas: true } }).run, false));
test("CTR automation owns title and description rewrites", () => assert.equal(mondayIdeaPlan({ ...base, ctr: true }).ctr, false));
test("autopilot page refresh owns pages losing traffic", () => assert.equal(mondayIdeaPlan({ ...base, autopilot: { ...off, refresh: true } }).refresh, false));
test("no ideas without SEO service or Search Console", () => {
  assert.equal(mondayIdeaPlan({ ...base, seo: false }).run, false);
  assert.equal(mondayIdeaPlan({ ...base, searchConsole: false }).run, false);
});

test("flow lists only the services the client gets", () => {
  const makers = weeklyFlow(base, "c1").map((r) => r.maker);
  assert.ok(makers.includes("Autopilot: technical scan + fixes"));
  assert.ok(!makers.includes("Meta Ads checks") && !makers.includes("Weekly social ideas"));
  const all = weeklyFlow({ ...base, metaAds: true, googleAds: false, social: true }, "c1").map((r) => r.maker);
  assert.ok(all.includes("Meta Ads checks") && all.includes("Weekly social ideas"));
});
test("switched-on items are marked on and link to where the work lands", () => {
  const r = weeklyFlow({ ...base, autopilot: { ...off, links: true } }, "c1").find((x) => x.maker === "Autopilot: internal links");
  assert.equal(r.on, true); assert.equal(r.href, "/inbox?tab=website&client=c1");
});
test("Monday ideas row explains when autopilot replaces it", () => {
  const r = weeklyFlow({ ...base, autopilot: { ...off, ideas: true } }, "c1").find((x) => x.maker === "SEO ideas from Search Console");
  assert.equal(r.on, false); assert.match(r.makes, /Replaced by autopilot/);
});
test("reports say plainly when they can't be sent", () => {
  const r = weeklyFlow({ ...base, reports: { ...base.reports, recipients: false } }, "c1").find((x) => x.maker === "Weekly report");
  assert.match(r.warn, /No report recipients/);
  assert.equal(weeklyFlow(base, "c1").find((x) => x.maker === "Weekly report").warn, undefined);
  const off2 = weeklyFlow({ ...base, reports: { ...base.reports, weekly: false } }, "c1").find((x) => x.maker === "Weekly report");
  assert.equal(off2.on, false);
});
test("every row belongs to a time group", () => {
  const rows = weeklyFlow({ ...base, metaAds: true, googleAds: false, social: true }, "c1");
  assert.ok(rows.every((r) => ["monday", "autopilot", "custom", "monthly"].includes(r.group)));
  assert.equal(rows.find((r) => r.maker === "Monthly report").group, "monthly");
});
test("a tool switched off for the agency shows as off and links to its switch", () => {
  const r = weeklyFlow({ ...base, autopilot: { ...off, links: true }, stopped: ["seo_autopilot"], when: { weekly_reports: "Every Friday from 9:00" } }, "c1");
  const links = r.find((x) => x.maker === "Autopilot: internal links");
  assert.equal(links.on, false); assert.equal(links.changeHref, "/settings/tools#seo_autopilot");
  assert.equal(r.find((x) => x.maker === "Weekly report").when, "Every Friday from 9:00");
});
