import test from "node:test";
import assert from "node:assert/strict";
import { checkPhoto, checklist, cleanPost, cleanProduct, imageSize, keywordPlan, listingResult, photoKinds, photoPlan, postBody, weeklySlots, whenOf, words } from "../lib/gbp-items-rules.ts";
import { attributesFrom, attributesNow, categoriesOf, cleanOpening, cleanPhones, patchOf, sameValue, showValue, valuesOf } from "../lib/gbp-profile-rules.ts";
import { factsOf, mergeChanges, outsideChanges } from "../lib/gbp-check-rules.ts";

const T = "2026-12-27", text = "Laptop screens replaced the same day in Delhi.";
test("posts: Google's limits in plain words", () => {
  assert.deepEqual(cleanPost({ text, button: "CALL", url: "https://x.example/" }, T), { text, topic: "STANDARD", button: "CALL", url: "" });
  assert.throws(() => cleanPost({ text, button: "BOOK" }, T), /needs a link/);
  assert.throws(() => cleanPost({ text: `${text} Call 98765 43210` }, T), /phone number/);
  assert.throws(() => cleanPost({ text: `${text} [ADD: price]` }, T), /brackets/);
  assert.throws(() => cleanPost({ text: "x".repeat(1501) }, T), /1501 characters/);
  assert.throws(() => cleanPost({ text, topic: "EVENT", title: "Sale" }, T), /start date/);
  assert.throws(() => cleanPost({ text, topic: "OFFER", title: "Sale", start: "2026-12-01", end: "2026-12-20" }, T), /has passed/);
});
test("posts: what Google receives, with tracked links", () => {
  const b = postBody(cleanPost({ text, button: "LEARN_MORE", url: "https://x.example/repair" }, T), "Delhi", "https://hub.example/p");
  assert.equal(b.topicType, "STANDARD"); assert.equal(b.callToAction.actionType, "LEARN_MORE");
  assert.match(b.callToAction.url, /utm_campaign=business-profile-post&utm_content=delhi$/);
  assert.deepEqual(b.media, [{ mediaFormat: "PHOTO", sourceUrl: "https://hub.example/p" }]);
  const o = postBody(cleanPost({ text, topic: "OFFER", button: "SHOP", url: "https://x.example/", title: "New year", start: "2027-01-01", end: "2027-01-05", coupon: "NY27" }, T), null, null);
  assert.equal(o.callToAction, undefined); assert.equal(o.offer.couponCode, "NY27"); assert.deepEqual(o.event.schedule.endDate, { year: 2027, month: 1, day: 5 });
  assert.equal(postBody(cleanPost({ text: "लैपटॉप की स्क्रीन उसी दिन बदली जाती है।" }, T), null, null).languageCode, "hi");
});
test("times are India time; weekly slots carry on after the last one", () => {
  const now = new Date("2026-12-27T06:00:00Z");
  assert.equal(whenOf("2026-12-28T10:30", now).toISOString(), "2026-12-28T05:00:00.000Z"); assert.equal(whenOf("", now), null);
  assert.throws(() => whenOf("2026-12-27T09:00", now), /passed/);
  assert.deepEqual(weeklySlots(2, null, now).map((d) => d.toISOString()), ["2026-12-28T05:00:00.000Z", "2027-01-04T05:00:00.000Z"]);
  assert.equal(weeklySlots(1, new Date("2027-01-04T05:00:00Z"), now)[0].toISOString(), "2027-01-11T05:00:00.000Z");
});
test("photos: size read from the file, small ones refused, what is missing", () => {
  const png = (w, h, n = 20000) => { const b = Buffer.alloc(n); b.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc2, 0, 17, 8, 3, 0x84, 4, 0xb0, 3]), Buffer.alloc(20000)]);
  assert.deepEqual(imageSize(png(800, 600)), { w: 800, h: 600 }); assert.deepEqual(imageSize(jpg), { w: 1200, h: 900 });
  checkPhoto(jpg); assert.throws(() => checkPhoto(png(200, 900)), /too small/); assert.throws(() => checkPhoto(png(900, 900, 5000)), /too small/); assert.throws(() => checkPhoto(Buffer.from("GIF89a")), /JPG and PNG/);
  const p = photoPlan([{ category: "LOGO", at: "2026-10-01T00:00:00Z" }, ...[1, 2, 3].map(() => ({ category: "EXTERIOR", at: "2026-09-01T00:00:00Z" }))], new Date("2026-12-27"));
  assert.deepEqual(p.needs.map((n) => n.category), ["COVER", "INTERIOR", "AT_WORK", "PRODUCT", "TEAMS"]); assert.equal(p.stale, true);
});
test("products fit Google's form", () => {
  assert.equal(cleanProduct({ name: " 500 ml carton water " }).name, "500 ml carton water");
  assert.throws(() => cleanProduct({ name: "x".repeat(59) }), /58 characters/); assert.throws(() => cleanProduct({}), /needs a name/);
});
test("keywords: near-copies count once, best first, and only a whole match counts as used", () => {
  assert.deepEqual(words("Paper bottles for water near me"), ["paper", "bottle", "water"]);
  const plan = keywordPlan([{ keyword: "water in paper bottle", searches: 100, priority: "low" }, { keyword: "paper water bottles", searches: 2400, priority: "high" }, { keyword: "white label water", searches: 50, priority: "high" }, { keyword: "oil carton", searches: 10 }],
    [{ label: "Services", texts: ["White label water for hotels"] }, { label: "Description", texts: ["We use paper.", "Water in a bottle."] }]);
  assert.deepEqual(plan.map((k) => [k.keyword, k.usedIn]), [["paper water bottles", []], ["white label water", ["Services"]], ["oil carton", []]]);
});
test("checklist: says what is missing and stays quiet about what could not be read", () => {
  const values = valuesOf({ categories: { primaryCategory: { name: "categories/gcid:a", displayName: "A" } }, phoneNumbers: { primaryPhone: "+91 98765 43210" } }, T);
  const items = checklist({ values, tracked: false, keywords: [], attributes: null, photos: null, lastPost: undefined, products: { listed: 0, prepared: 2 } });
  assert.deepEqual(items.map((i) => [i.key, i.done]), [["categories", false], ["services", false], ["description", false], ["hours", false], ["phone", true], ["website", false], ["opening", false], ["products", false]]);
});
test("categories, phone and opening date", () => {
  const known = [{ name: "categories/gcid:a", displayName: "A" }, { name: "categories/gcid:b", displayName: "B" }];
  const v = categoriesOf("categories/gcid:a", ["categories/gcid:b", "categories/gcid:a"], known);
  assert.deepEqual(patchOf("categories", v), { mask: "categories", body: { categories: { primaryCategory: { name: "categories/gcid:a" }, additionalCategories: [{ name: "categories/gcid:b" }] } } });
  assert.deepEqual(showValue("categories", v), ["Main: A", "B"]); assert.throws(() => categoriesOf("categories/gcid:z", [], known), /Google's list/);
  assert.equal(sameValue("phone", cleanPhones("+91 98765 43210", []), { primary: "098765 43210", additional: [] }, T), true); assert.throws(() => cleanPhones("call me", []), /isn't a phone number/);
  assert.equal(cleanOpening("2015-04", T), "2015-04"); assert.throws(() => cleanOpening("2027-04-01", T), /future/);
  assert.deepEqual(patchOf("opening", "2015-04-01").body, { openInfo: { openingDate: { year: 2015, month: 4, day: 1 } } });
});
test("features: only what changed is drafted, and clearing one is possible", () => {
  const metas = [{ parent: "attributes/url_instagram", valueType: "URL", displayName: "Instagram" }, { parent: "attributes/lift", valueType: "BOOL", displayName: "Lift" }, { parent: "attributes/pay", valueType: "REPEATED_ENUM", displayName: "Cards", valueMetadata: [{ value: "visa", displayName: "Visa" }] }];
  const now = valuesOf({ attributes: [{ name: "attributes/lift", values: [false] }, { name: "attributes/url_instagram", uriValues: [{ uri: "https://instagram.com/x" }] }] }, T).attributes;
  const form = { "attributes/url_instagram": [""], "attributes/lift": ["no"], "attributes/pay": ["visa"] }, d = attributesFrom(metas, now, (n) => form[n] ?? null);
  assert.deepEqual(d.after.map((a) => [a.label, a.value, a.show]), [["Instagram", null, "Not set"], ["Cards", ["visa"], "Visa"]]);
  assert.deepEqual(patchOf("attributes", d.after), { mask: "attributes/url_instagram,attributes/pay", body: { attributes: [{ name: "attributes/pay", repeatedEnumValue: { setValues: ["visa"] } }] } });
  assert.equal(sameValue("attributes", d.before, attributesNow(now, d.after), T), true);
  assert.throws(() => attributesFrom(metas, now, (n) => (n === "attributes/pay" ? ["cash"] : null)), /choose from the list/);
});
test("edits made outside the Hub are noticed, the Hub's own are not, and a reversal clears itself", () => {
  const a = factsOf({ title: "Shop", phoneNumbers: { primaryPhone: "1" }, websiteUri: "https://a.example" }), b = factsOf({ title: "Shop Best Cheap", phoneNumbers: { primaryPhone: "2" }, websiteUri: "https://b.example" }), at = "2026-12-27T00:00:00Z", now = new Date(at);
  const c = outsideChanges(a, b, ["website"], at);
  assert.deepEqual(c.map((x) => x.what), ["Business name", "Phone number"]);
  assert.deepEqual(mergeChanges(c, outsideChanges(b, a, ["website"], at), now), []);
  assert.equal(mergeChanges(c, [], new Date("2027-02-15")).length, 0);
  const { watch: _w, ...old } = a; void _w; assert.deepEqual(outsideChanges(old, b, [], at), []);
});
test("other listing sites: same number, another number, or no answer", () => {
  assert.equal(listingResult("<p>Call +91 98765-43210</p>", "+91 98765 43210"), "same");
  assert.equal(listingResult('<a href="tel:+919999988888">', "+91 98765 43210"), "differs");
  assert.equal(listingResult("<p>Please enable JavaScript</p>", "+91 98765 43210"), "unread");
});

test("photo choices put what is missing first, and guess nothing without Google's answer", () => {
  const plan = photoPlan([{ category: "LOGO", at: "2026-10-01T00:00:00Z" }, ...[1, 2, 3].map(() => ({ category: "EXTERIOR", at: "2026-09-01T00:00:00Z" }))], new Date("2026-12-27"));
  const kinds = photoKinds(plan), at = (k) => kinds.findIndex((x) => x.key === k), of = (k) => kinds[at(k)];
  assert.ok(at("COVER") < at("EXTERIOR"));
  assert.equal(of("COVER").have, 0);
  assert.ok(of("EXTERIOR").have >= of("EXTERIOR").want);
  assert.equal(kinds.at(-1).key, "ADDITIONAL");
  assert.equal(of("ADDITIONAL").want, 0);
  assert.ok(photoKinds(null).every((k) => k.want === 0 && k.have === 0));
});
