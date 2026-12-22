import test from "node:test";
import assert from "node:assert/strict";
import { avoidTerms, readAvoid, competitorBrands, profileFilter, profileKey, reviewState, PROFILE_REVIEW_DAYS } from "../lib/seo-profile-rules.ts";

const profile = {
  offerings: "Custom-printed (white-label) carton water in 250, 330, 500 and 750 ml.\nEdible-oil cartons in 500 ml.",
  keywords: "box water\ncustom branded water",
  avoid: "Absolute eco claims; calling the product Tetra Pak; empty carton / bottle offers.",
  compliance: "Never claim plastic-free, biodegradable, compostable or carbon-neutral. Planting trees is fine. FSSAI licence held.",
  competitors: "Rivalo Water / Waterbox (Rajkot); private-label bottlers on a marketplace; https://www.zed-pack.com/",
};
const filter = (p = {}, services = ["Carton water"]) => profileFilter({ name: "Acme Carton Co", website: "https://acmecarton.com", profile: { ...profile, ...p }, services });
const reason = (kw, f = filter()) => f(kw)?.reason ?? null;

test("reads short terms out of the profile's own sentences", () => {
  const terms = avoidTerms(profile).map((t) => t.term);
  for (const t of ["empty carton", "empty bottle", "plastic free", "biodegradable", "compostable", "carbon neutral"]) assert.ok(terms.includes(t), `${t} in ${terms}`);
  assert.ok(!terms.some((t) => t.includes("tetra")), "a rule on what to call the product is not a banned search");
  assert.ok(!terms.includes("bottle"), "“empty carton / bottle” never rules out every bottle");
  assert.ok(!terms.some((t) => /fssai|tree/.test(t)), "only the “never” sentences of the certifications field count");
  assert.deepEqual(avoidTerms({ antiOffer: "never sell wholesale\nDIY kits; 250, 330 ml" }).map((t) => [t.term, t.reason]), [["wholesale", "not_sold"], ["diy kit", "not_sold"]]);
  assert.deepEqual(avoidTerms({ avoid: "Never publish prices; no quality claims; never mention competitor names" }).filter((t) => ["price", "quality", "name"].includes(t.term)), []);
  assert.deepEqual(avoidTerms(null), []);
});

test("excludes searches for what is never sold or never claimed", () => {
  for (const kw of ["empty bottles wholesale", "empty gable top cartons", "biodegradable water bottle", "carbon neutral packaging", "plastic-free water"]) assert.equal(reason(kw), "avoid_list", kw);
  for (const kw of ["water bottles for hotels", "carton water supplier", "branded water price", "oil carton packaging", "water in tetra pack", "gable top vs tetra pak", "difference between paper and biodegradable bottles"]) assert.equal(reason(kw), null, kw);
  const f = filter({ antiOffer: "plastic cups or bowls\nwholesale" });
  assert.equal(reason("plastic bowls supplier", f), "not_sold");
  assert.equal(reason("carton water vs plastic cups", f), null, "a buyer comparing is still choosing");
  const p = filter({ avoid: "", compliance: "", antiOffer: "plastic" });
  assert.equal(reason("plastic water bottle", p), "not_sold");
  for (const kw of ["plastic free water", "non plastic bottle", "water without plastic"]) assert.equal(reason(kw, p), null, kw);
});

test("never sell: any order, singular or plural, joined or split; one common word alone never blocks", () => {
  const f = filter({ antiOffer: "note books\nscreen repairs\nused chairs\nwholesale\nservice", avoid: "", compliance: "", competitors: "" }, ["Office desk", "Paper bottle"]);
  for (const kw of ["notebook price", "note book", "notebooks online", "repair of screen", "screen repairing shop", "chair used in office", "used office chairs"]) assert.equal(reason(kw, f), "not_sold", kw);
  for (const kw of ["office desk wholesale", "office desk service", "office chairs", "screen protector", "book shelf"]) assert.equal(reason(kw, f), null, kw);
  assert.equal(f("notebooks online").rule, "note book"); assert.match(f("notebooks online").why, /“note book” is on the profile's never-sell list/);
  const r = readAvoid({ profile: { antiOffer: "wholesale\nused chairs" }, services: ["Office desk"] });
  assert.deepEqual([r.active.map((t) => t.term), r.tooCommon], [["used chair"], ["wholesale"]]);
  const own = filter({ antiOffer: "bottle manufacturers\nwholesale bottles", avoid: "", compliance: "", competitors: "" }, ["Paper bottle"]);
  assert.equal(reason("bottle maker", own), "not_sold"); assert.equal(reason("paper bottle manufacturer", own), null, "the client's own product"); assert.equal(reason("paper bottles wholesale", own), "not_sold");
});

test("a term the client also lists as sold is left to a person", () => {
  assert.equal(reason("carton water delhi", filter({ antiOffer: "carton water" })), null);
});

test("competitor brands are excluded, product words are not", () => {
  assert.deepEqual(competitorBrands(profile), ["rivalo water", "waterbox", "zedpack"]);
  for (const kw of ["rivalo water price", "waterbox dealers", "zed pack cartons", "zedpack"]) assert.equal(reason(kw), "competitor", kw);
  for (const kw of ["water box", "water box packaging", "box water", "acme carton water"]) assert.equal(reason(kw), null, kw);
  assert.equal(reason("acme carton", filter({ competitors: "acmecarton.com" })), null, "never the client's own name");
  assert.equal(reason("ice resort water", filter({ competitors: "Ceres" })), null, "whole words only");
});

test("briefs wait until a person has checked this version of the profile", () => {
  const now = Date.parse("2026-12-22T10:00:00Z"), key = profileKey(profile), ok = { at: "2026-12-20T10:00:00Z", by: "Asha", key };
  assert.equal(reviewState(null, profile, now).ok, false);
  assert.equal(reviewState(ok, profile, now).ok, true);
  assert.equal(reviewState(ok, { ...profile, offerings: "Carton water, liquid soap" }, now).ok, false);
  assert.equal(reviewState({ ...ok, at: new Date(now - (PROFILE_REVIEW_DAYS + 1) * 864e5).toISOString() }, profile, now).ok, false);
  assert.equal(profileKey({ ...profile, avoid: profile.avoid + "  " }), key, "spaces alone don't count as a change");
});
