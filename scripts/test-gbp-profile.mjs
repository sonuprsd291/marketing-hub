import test from "node:test";
import assert from "node:assert/strict";
import { cleanDescription, holidayRows, hoursText, mergeHolidays, parseSpans, patchOf, periodsOf, sameValue, servicesOf, servicesText, showValue, specialsOf, trackedLink, valuesOf } from "../lib/gbp-profile-rules.ts";

const today = "2026-12-27";

test("hours go to Google and back unchanged: breaks, late nights and midnight", () => {
  const typed = { MONDAY: "10:00-14:00, 16:00-20:00", FRIDAY: "18:00-02:00", SATURDAY: "09:30 - 24:00", SUNDAY: "closed" };
  const p = periodsOf(typed), t = hoursText(p);
  assert.deepEqual(p[0], { openDay: "MONDAY", openTime: { hours: 10, minutes: 0 }, closeDay: "MONDAY", closeTime: { hours: 14, minutes: 0 } });
  assert.equal(p.find((x) => x.openDay === "FRIDAY").closeDay, "SATURDAY");
  assert.equal(t.MONDAY, "10:00-14:00, 16:00-20:00"); assert.equal(t.FRIDAY, "18:00-02:00"); assert.equal(t.SATURDAY, "09:30-24:00"); assert.equal(t.SUNDAY, "");
  assert.deepEqual(periodsOf(t), p);
  // Google leaves zeros out, and may write midnight as the next day.
  assert.equal(hoursText([{ openDay: "SUNDAY", openTime: {}, closeDay: "MONDAY", closeTime: {} }]).SUNDAY, "00:00-24:00");
  assert.equal(hoursText([{ openDay: "MONDAY", closeDay: "WEDNESDAY" }]), null);
});
test("hours that make no sense are refused in plain words", () => {
  assert.throws(() => periodsOf({ TUESDAY: "10 to 7" }), /^Error: Tuesday: “10 to 7” isn't a time range/);
  for (const bad of ["10:00-14:00, 13:00-18:00", "25:00-26:00", "10:00-10:00", "10:75-12:00", "20:00-02:00, 21:00-23:00"]) assert.throws(() => parseSpans(bad), undefined, bad);
});
test("holidays: closed days, own hours, past dates and repeats", () => {
  const s = specialsOf([{ date: "2027-01-26", hours: "" }, { date: "2027-01-14", hours: "11:00-15:00" }, { date: "", hours: "" }], today);
  assert.deepEqual(s[1], { startDate: { year: 2027, month: 1, day: 26 }, closed: true });
  assert.deepEqual(holidayRows(s), [{ date: "2027-01-14", hours: "11:00-15:00" }, { date: "2027-01-26", hours: "" }]);
  assert.throws(() => specialsOf([{ date: "2026-12-25", hours: "" }], today), /in the past/);
  assert.throws(() => specialsOf([{ date: "2027-02-30", hours: "" }], today), /valid date/);
  assert.throws(() => specialsOf([{ date: "2027-01-26", hours: "" }, { date: "2027-01-26", hours: "" }], today), /twice/);
  const own = specialsOf([{ date: "2027-01-26", hours: "10:00-12:00" }, { date: "2027-03-01", hours: "" }], today);
  assert.deepEqual(holidayRows(mergeHolidays(own, s)), [{ date: "2027-01-14", hours: "11:00-15:00" }, { date: "2027-01-26", hours: "" }, { date: "2027-03-01", hours: "" }]);
  assert.equal(valuesOf({ specialHours: { specialHourPeriods: [{ startDate: { year: 2026, month: 12, day: 25 }, closed: true }, ...s] } }, today).holidays.length, 2);
});
test("saving services keeps Google's own ones, prices and the category", () => {
  const now = [
    { structuredServiceItem: { serviceTypeId: "job_type_id:screen_repair", description: "x" } },
    { price: { units: "500" }, freeFormServiceItem: { category: "categories/gcid:laptop_repair", label: { displayName: "Data recovery", description: "Old", languageCode: "en" } } },
    { freeFormServiceItem: { category: "categories/gcid:laptop_repair", label: { displayName: "Old service" } } },
  ];
  assert.equal(servicesText(now), "Data recovery | Old\nOld service");
  const out = servicesOf("data recovery | From dead drives\nKeyboard change\nKeyboard  change", now, null);
  assert.deepEqual(out[0], now[0]);
  assert.deepEqual(out[1], { price: { units: "500" }, freeFormServiceItem: { category: "categories/gcid:laptop_repair", label: { displayName: "data recovery", description: "From dead drives", languageCode: "en" } } });
  assert.equal(out.length, 3); assert.equal(out[2].freeFormServiceItem.category, "categories/gcid:laptop_repair");
  assert.deepEqual(servicesOf(servicesText(now), now, null), now);
  assert.throws(() => servicesOf("New one", [], null), /main category/);
  assert.throws(() => servicesOf(`A | ${"x".repeat(251)}`, now, null), /limit is 250/);
});
test("a description Google would reject is caught first", () => {
  assert.equal(cleanDescription("  Laptop repair in Delhi.  "), "Laptop repair in Delhi.");
  for (const bad of ["", "x".repeat(751), "See www.example.com", "Visit laptopcare.in today", "Call +91 98765 43210"]) assert.throws(() => cleanDescription(bad), undefined, bad);
});
test("tracking keeps the address and names the branch", () => {
  const u = new URL(trackedLink("https://a.example/delhi/?x=1#top", "Dadar, Mumbai"));
  assert.equal(u.pathname, "/delhi/"); assert.equal(u.searchParams.get("x"), "1"); assert.equal(u.hash, "#top");
  assert.equal(u.searchParams.get("utm_source"), "google"); assert.equal(u.searchParams.get("utm_medium"), "organic"); assert.equal(u.searchParams.get("utm_content"), "dadar-mumbai");
  assert.equal(trackedLink(u.toString(), "Dadar, Mumbai"), u.toString());
  assert.throws(() => trackedLink("javascript:alert(1)", null));
});
test("the same value in another order or with zeros left out is the same", () => {
  const a = periodsOf({ MONDAY: "10:00-19:00", TUESDAY: "10:00-19:00" }), b = [{ closeTime: { hours: 19 }, openTime: { hours: 10 }, closeDay: "TUESDAY", openDay: "TUESDAY" }, { openDay: "MONDAY", openTime: { hours: 10 }, closeDay: "MONDAY", closeTime: { hours: 19 } }];
  assert.ok(sameValue("hours", a, b, today)); assert.ok(!sameValue("hours", a, b.slice(1), today));
  assert.ok(sameValue("holidays", [{ startDate: { year: 2020, month: 1, day: 1 }, closed: true }], [], today));
});
test("each edit replaces only its own part", () => {
  assert.deepEqual(patchOf("description", "Hi"), { mask: "profile", body: { profile: { description: "Hi" } } });
  assert.deepEqual(["website", "services", "hours", "holidays"].map((e) => patchOf(e, []).mask), ["websiteUri", "serviceItems", "regularHours", "specialHours"]);
  assert.deepEqual(showValue("hours", periodsOf({ MONDAY: "10:00-19:00" })).slice(0, 2), ["Monday: 10:00-19:00", "Tuesday: Closed"]);
});
