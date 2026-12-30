import test from "node:test";
import assert from "node:assert/strict";
import { adLoss, lossAlert, worstCampaign } from "../lib/ad-loss-rules.ts";

const t = (spend, purchases, purchaseRevenue) => ({ spend, purchases, purchaseRevenue }), money = (n) => `₹${n.toFixed(2)}`;

test("a loss is less sold than spent, on enough spend", () => {
  assert.equal(adLoss(t(41855, 108, 38792), 5000), "loss");
  assert.equal(adLoss(t(41855, 108, 41855), 5000), "ok");
  assert.equal(adLoss(t(4000, 1, 200), 5000), "unknown", "too little spend to judge");
  assert.equal(adLoss(t(41855, 0, 0), 5000), "loss", "no sale at all");
  assert.equal(adLoss(t(41855, 108, 0), 5000), "unknown", "sales without a value: a tracking gap");
});
test("the campaign that loses most is named, not a tiny one or one that earns", () => {
  const list = [{ name: "Winner", ...t(9000, 40, 20000) }, { name: "Soap", ...t(9998, 24, 9607) }, { name: "New", ...t(3468, 9, 2891) }, { name: "Post", ...t(429, 0, 0) }];
  assert.equal(worstCampaign(list).name, "New");
  assert.equal(worstCampaign([list[0]]), null); assert.equal(worstCampaign([]), null);
});
test("the alert gives the figures and says whose count it is", () => {
  const a = lossAlert("meta", t(41855, 108, 38792), { name: "Soap", ...t(9998, 24, 9607) }, money);
  assert.equal(a.type, "meta_losing_money"); assert.equal(a.severity, "critical");
  assert.match(a.message, /spent ₹41855\.00 and sold ₹38792\.00, by its own count: ₹0\.93 back for every ₹1\.00/); assert.match(a.message, /“Soap”: ₹9998\.00 spent and ₹9607\.00 sold/);
  const none = lossAlert("google_ads", t(9000, 0, 0), null, money); assert.equal(none.type, "gads_losing_money"); assert.match(none.message, /without one recorded sale\. Make a test order/); assert.doesNotMatch(none.message, /cost more than they sold/);
});
