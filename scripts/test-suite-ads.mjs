import test from "node:test";
import assert from "node:assert/strict";
import { emptyTotals } from "../lib/metrics.ts";
import { crmByCampaign, crmByPlatform, keyClient, makeKey, parseKeyRecord, platformFigures } from "../lib/suite-ads-rules.ts";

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
