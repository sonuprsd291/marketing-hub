import test from "node:test";
import assert from "node:assert/strict";
import { checkProfile, countLabel, factsOf, linkFacts, keywordRows, monthBack, tooOld, MAX_KEYWORDS } from "../lib/gbp-check-rules.ts";

const full = {
  title: "Laptop Care", websiteUri: "https://www.laptopcare.example/delhi/?utm_source=google", phoneNumbers: { primaryPhone: "+91 98765 43210" }, profile: { description: "x".repeat(400) }, openInfo: { status: "OPEN" },
  categories: { primaryCategory: { name: "categories/gcid:laptop_repair", displayName: "Laptop repair service" }, additionalCategories: [{ displayName: "Computer repair service" }] },
  regularHours: { periods: [{ openDay: "MONDAY" }, { openDay: "MONDAY" }, { openDay: "TUESDAY" }] }, storefrontAddress: { addressLines: ["12 Main Road"], locality: "Delhi" },
  serviceItems: [{ structuredServiceItem: { serviceTypeId: "job_type_id:screen_repair" } }, { freeFormServiceItem: { label: { displayName: "Data recovery" } } }],
  metadata: { hasVoiceOfMerchant: true, canModifyServiceList: true },
};
const ids = (raw, ctx) => checkProfile(factsOf(raw), ctx).findings.map((f) => f.id);
const site = "https://laptopcare.example";

test("a complete profile has nothing to fix", () => {
  const f = factsOf(full);
  assert.deepEqual(f.services, ["screen repair", "Data recovery"]);
  assert.equal(f.openDays, 2, "a split day counts once");
  assert.deepEqual(ids(full, { site, branches: 3, savedPhone: "098765 43210", activity: { days: 28, views: 3000, calls: 4 } }), []);
});
test("an empty answer from Google lists every gap, fixes first", () => {
  const r = checkProfile(factsOf({}));
  assert.deepEqual(r.findings.map((f) => f.id), ["verified", "category", "phone", "website", "hours", "address", "description"]);
  assert.deepEqual(r.passed, ["Marked open"]);
  assert.ok(!r.findings.some((f) => f.id === "services"), "not raised where Google has no service list");
  assert.deepEqual(ids({ ...full, serviceItems: [] }, { site }), ["services"]);
});
test("views without a single call are flagged only with enough data and a number to call", () => {
  const with_ = (activity, raw = full) => ids(raw, { site, activity });
  assert.deepEqual(with_({ days: 28, views: 2600, calls: 0 }), ["no_calls"]);
  assert.deepEqual(with_({ days: 28, views: 2600, calls: 1 }), []);
  assert.deepEqual(with_({ days: 28, views: 499, calls: 0 }), []);
  assert.deepEqual(with_({ days: 10, views: 2600, calls: 0 }), []);
  assert.deepEqual(with_({ days: 28, views: 2600, calls: 0 }, { ...full, phoneNumbers: {} }), ["phone"]);
});
test("website, phone and status problems", () => {
  assert.deepEqual(ids({ ...full, websiteUri: "https://other.example/?utm_source=google" }, { site }), ["website_other"]);
  assert.deepEqual(ids({ ...full, websiteUri: "https://delhi.laptopcare.example/x?utm_source=google" }, { site }), []);
  assert.deepEqual(ids({ ...full, websiteUri: "https://laptopcare.example/?utm_source=gbp" }, { site, branches: 2 }), ["website_home"]);
  assert.deepEqual(ids({ ...full, websiteUri: "https://laptopcare.example/" }, { site, branches: 1 }), ["website_untracked"]);
  assert.deepEqual(ids(full, { site, savedPhone: "+91 11111 11111" }), ["phone_differs"]);
  assert.deepEqual(ids({ ...full, openInfo: { status: "CLOSED_TEMPORARILY" }, metadata: { ...full.metadata, duplicateLocation: "locations/9", hasGoogleUpdated: true } }, { site }), ["status", "duplicate", "google_updated"]);
  assert.deepEqual(ids({ ...full, storefrontAddress: {}, serviceArea: { places: { placeInfos: [{}] } } }, { site }), []);
});
test("searches: counts and Google's 'under' figures stay apart, with the month before", () => {
  const rows = keywordRows(
    [{ searchKeyword: "rare one", insightsValue: { threshold: "15" } }, { searchKeyword: "laptop repair near me", insightsValue: { value: "240" } }, { searchKeyword: "Laptop Care", insightsValue: { value: "80" } }, { insightsValue: { value: "9" } }],
    [{ searchKeyword: "Laptop repair near me", insightsValue: { value: "200" } }, { searchKeyword: "laptop care", insightsValue: { threshold: "15" } }]);
  assert.deepEqual(rows.map((r) => r.keyword), ["laptop repair near me", "Laptop Care", "rare one"]);
  assert.deepEqual(rows.map(countLabel), ["240", "80", "under 15"]);
  assert.deepEqual(rows.map((r) => countLabel(r.before)), ["200", "under 15", "—"]);
  assert.equal(keywordRows(Array.from({ length: 400 }, (_, i) => ({ searchKeyword: `k${i}`, insightsValue: { value: "1" } })), []).length, MAX_KEYWORDS);
});
test("months cross the year, and old answers expire", () => {
  const now = new Date("2027-01-31T10:00:00Z");
  assert.deepEqual([1, 2, 3].map((n) => monthBack(now, n)), ["2026-12", "2026-11", "2026-10"]);
  assert.equal(tooOld(new Date("2027-01-02T10:00:00Z"), now), false);
  assert.equal(tooOld(new Date("2026-12-31T10:00:00Z"), now), true);
  assert.equal(tooOld(null, now), true);
});
test("few website clicks are flagged only with enough views and a figure for clicks", () => {
  const at = (clicks, views = 2600, days = 28) => ids(full, { site, activity: { days, views, calls: 9, clicks } });
  assert.deepEqual(at(12), ["few_clicks"]); assert.deepEqual(at(13), []); assert.deepEqual(at(0, 400), []); assert.deepEqual(at(0, 2600, 10), []); assert.deepEqual(at(undefined), []);
});
test("what the website link opens: missing page, homepage, and a page without the number", () => {
  const words = "word ".repeat(100), read = (status, html, url = "https://laptopcare.example/delhi/") => linkFacts({ status, url, html }, "+91 98765 43210");
  const on = (link) => checkProfile({ ...factsOf(full), link }, { site }).findings.map((f) => f.id);
  assert.deepEqual(on(read(200, `<p>${words}</p><a href="tel:+919876543210">Call</a>`)), []);
  assert.deepEqual(on(read(200, `${words} 98765 43210`)), []);
  assert.deepEqual(on(read(200, words)), ["website_phone"]);
  assert.deepEqual(on(read(200, "<div id=root></div><script>lots of code here</script>")), [], "a page drawn by script isn't judged");
  assert.deepEqual(on(read(404, "")), ["website_broken"]);
  assert.deepEqual(on(read(403, "")), [], "a site that blocks the Hub isn't broken"); assert.deepEqual(on(null), []);
  assert.deepEqual(on(read(200, `${words} 9876543210`, "https://laptopcare.example/")), ["website_redirect"]);
});
