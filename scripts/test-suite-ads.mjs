import test from "node:test";
import assert from "node:assert/strict";
import { crmByCampaign, crmByPlatform, keyClient, makeKey, parseKeyRecord } from "../lib/suite-ads-rules.ts";

const ID = "b11a0d23-b727-4065-9205-2b43731c8ddd";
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
