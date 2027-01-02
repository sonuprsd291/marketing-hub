import test from "node:test";
import assert from "node:assert/strict";
import { emptyTotals } from "../lib/metrics.ts";
import { crmByCampaign, crmByPlatform, crmFigures, keyClient, makeKey, parseKeyRecord, platformFigures } from "../lib/suite-ads-rules.ts";

const ID = "b11a0d23-b727-4065-9205-2b43731c8ddd";
/** What an ad account sent in a period. Nothing at all: every total is 0. */
const sent = (o = {}) => ({ ...emptyTotals(), ...o }), none = sent(), ads = sent({ spend: 1000.456, clicks: 120, impressions: 9000, leads: 12.345 }), shown = sent({ impressions: 500 });
const lead = (o) => ({ channel: "meta_ads", campaign: null, campaignId: null, createdAt: new Date(), stageType: "open", value: 0, invoiced: 0, ...o });

test("a key names its client, and anything else is not a key", () => {
  assert.equal(keyClient(makeKey(ID, "a".repeat(32))), ID);
  for (const bad of ["", "dbs_mh_abc", `dbs_ads_${ID}_${"a".repeat(32)}`, makeKey(ID, "short"), `${makeKey(ID, "a".repeat(32))} `]) assert.equal(keyClient(bad), null, bad);
});
test("a removed or damaged key record opens nothing, and approving is off unless saved as on", () => {
  for (const raw of ["", null, "{", "{}", '{"hash":"x"}']) assert.equal(parseKeyRecord(raw), null);
  assert.equal(parseKeyRecord(JSON.stringify({ hash: "a".repeat(64), approve: "yes" })).approve, false);
});
test("leads per platform: WhatsApp from ads is Meta, unpaid channels are left out, invoiced beats deal value", () => {
  const r = crmByPlatform([lead({}), lead({ channel: "whatsapp_ads", stageType: "won", value: 500, invoiced: 700 }), lead({ channel: "google_ads", stageType: "won", value: 90 }), lead({ channel: "seo" })]);
  assert.deepEqual(r, { meta: { leads: 2, won: 1, wonValue: 700 }, google_ads: { leads: 1, won: 1, wonValue: 90 } });
});
test("leads per campaign: id first, then a unique name on the same platform; a shared name is not guessed", () => {
  const c = [{ platform: "meta", campaignId: "1", name: "Water" }, { platform: "meta", campaignId: "2", name: "Twin" }, { platform: "meta", campaignId: "3", name: "Twin" }, { platform: "google_ads", campaignId: "9", name: "Water" }];
  const r = crmByCampaign(c, [lead({ campaignId: "1", campaign: "Old name" }), lead({ campaign: " water " }), lead({ campaign: "3" }), lead({ campaign: "Twin" }), lead({ channel: "google_ads", campaign: "Water" }), lead({})]);
  assert.deepEqual(r.map((x) => x.leads), [2, 0, 1, 1]);
});
test("data in both periods: the figures as they were, and both periods marked", () => {
  assert.deepEqual(platformFigures(ads, sent({ spend: 800 }), 1), { spend: 1000.46, prevSpend: 800, clicks: 120, impressions: 9000, leads: 12.35, hasData: true, hadData: true });
});
test("no data now: still numbers, but marked, with nothing to compare, so it is not a fall of 100%", () => {
  assert.deepEqual(platformFigures(none, ads, 0), { spend: 0, prevSpend: null, clicks: 0, impressions: 0, leads: 0, hasData: false, hadData: true });
});
test("no data before: marked, with nothing to compare, so it is not growth from 0", () => {
  assert.deepEqual(platformFigures(ads, none, 0), { spend: 1000.46, prevSpend: null, clicks: 120, impressions: 9000, leads: 12.35, hasData: true, hadData: false });
});
test("real zeros: ads that were shown without spend or leads are data, and stay in the answer without campaigns", () => {
  const zeros = { spend: 0, prevSpend: 0, clicks: 0, leads: 0 };
  assert.deepEqual(platformFigures(shown, shown, 0), { ...zeros, impressions: 500, hasData: true, hadData: true });
  assert.equal(platformFigures(shown, ads, 0).prevSpend, 1000.46, "a real fall to 0 is still compared");
  assert.deepEqual(platformFigures(shown, none, 0), { ...zeros, prevSpend: null, impressions: 500, hasData: true, hadData: false });
  assert.deepEqual(platformFigures(none, shown, 0), { ...zeros, prevSpend: null, impressions: 0, hasData: false, hadData: true });
});
test("no data in either period: left out, unless there are campaigns to show", () => {
  assert.equal(platformFigures(none, none, 0), null);
  // Not a gap, so the earlier spend stays 0: null would stop the Suite from comparing the other platform
  assert.deepEqual(platformFigures(none, none, 1), { spend: 0, prevSpend: 0, clicks: 0, impressions: 0, leads: 0, hasData: false, hadData: false });
});

// The client's CRM: read with leads, read without, not read, read for some of the days and not linked are five different answers.
const WEEK = { start: "2026-12-01", end: "2026-12-07" }, TODAY = "2026-12-20", FIRST = "2025-11-01";
const count = (leads = 0, won = 0, wonValue = 0) => ({ leads, won, wonValue }), readTo = (to, from = FIRST) => ({ days: { from, to } }), NEVER = { days: null };
const crm = (leads, link, range = WEEK) => crmFigures(leads, range, link, TODAY), readFor = (...args) => crm(...args).crmDays.read;

test("CRM read, with leads: the count is complete", () => {
  assert.deepEqual(crm(count(4, 1, 5000), readTo("2026-12-19")), { crm: count(4, 1, 5000), crmDays: { read: "all", from: FIRST, to: "2026-12-19" } });
});
test("CRM read, without leads: a real 0", () => {
  assert.deepEqual(crm(count(), readTo("2026-12-19")), { crm: count(), crmDays: { read: "all", from: FIRST, to: "2026-12-19" } });
  assert.equal(readFor(count(), readTo(WEEK.end, WEEK.start)), "all", "the first and the last day count");
  assert.equal(readFor(count(), readTo(TODAY), { start: "2026-12-14", end: "2026-12-31" }), "all", "days still to come are not missing");
});
test("CRM linked but never read: still a number, but marked as unknown", () => {
  assert.deepEqual(crm(count(), NEVER), { crm: count(), crmDays: { read: "none", from: null, to: null } });
});
test("CRM read up to a day inside the period: the later leads can be missing, also when there are none so far", () => {
  const crmDays = { read: "some", from: FIRST, to: "2026-12-04" };
  assert.deepEqual(crm(count(2), readTo("2026-12-04")), { crm: count(2), crmDays });
  assert.deepEqual(crm(count(), readTo("2026-12-04")), { crm: count(), crmDays });
  assert.equal(readFor(count(2), readTo("2026-12-19", "2026-12-03")), "some", "the same for days before the first one that was read");
});
test("CRM read, but not for one of these days: unknown, and the days it was read for are named", () => {
  assert.deepEqual(crm(count(), readTo("2026-11-30")), { crm: count(), crmDays: { read: "none", from: FIRST, to: "2026-11-30" } });
  assert.equal(readFor(count(), readTo("2026-12-19", "2026-12-08")), "none", "read from a later day on");
});
test("no CRM linked: null, whatever an earlier link left behind", () => {
  for (const leads of [count(), count(2)]) assert.deepEqual(crm(leads, null), { crm: null, crmDays: null });
});
test("a CRM that was linked again: leads stored before are known, and a 0 is not", () => {
  assert.deepEqual(crm(count(2, 1, 5000), NEVER), { crm: count(2, 1, 5000), crmDays: { read: "some", from: null, to: null } });
  assert.equal(readFor(count(1), readTo("2026-11-30")), "some");
  assert.equal(readFor(count(), NEVER), "none");
});
test("campaigns cover their own days, so the same CRM can give them another answer", () => {
  const link = readTo("2026-12-10"), asked = { start: "2026-11-20", end: "2026-12-19" };
  assert.equal(readFor(count(), link, asked), "some");
  assert.equal(readFor(count(), link, WEEK), "all", "campaigns synced before the CRM stopped answering");
  assert.equal(readFor(count(), link, { start: "2026-12-12", end: "2026-12-18" }), "none", "campaigns synced after it");
});
test("the same 0 leads never gives the same answer for two different reasons, and nothing else of the link goes out", () => {
  const answers = [readTo("2026-12-19"), readTo("2026-12-04"), readTo("2026-11-30"), NEVER, null].map((link) => JSON.stringify(crm(count(), link)));
  assert.equal(new Set(answers).size, answers.length);
  assert.deepEqual(Object.keys(crm(count(), { days: { from: FIRST, to: TODAY, link: { secret: "sealed" } } }).crmDays), ["read", "from", "to"]);
});
