/** Leads, orders and reviews have no row for a day without any, so only the days they were read for can say "none" (lib/read-days-rules.ts, and for reviews lib/gbp-locations-rules.ts). */
import test from "node:test";
import assert from "node:assert/strict";
import { missingLeads, unreadDays } from "../lib/read-days-rules.ts";
import { daysAgo, prettyDate } from "../lib/dates.ts";
import { configOf, reviewsBehind, reviewsLate, reviewsMissing, reviewsUnread } from "../lib/gbp-locations-rules.ts";

const NOV = { start: "2026-11-01", end: "2026-11-30" }, DEC = { start: "2026-12-01", end: "2026-12-31" }, TODAY = "2026-12-10";

test("which days of a range were not read", () => {
  const gaps = (r, from, to) => Object.entries(unreadDays(r, { from, to }, TODAY)).flatMap(([name, yes]) => (yes ? name : [])).join();
  assert.equal(gaps(NOV, "2026-11-01", "2026-11-30"), "", "the first and the last day count");
  assert.equal(gaps(NOV, null, "2026-12-09"), "", "null: read for all of the past");
  assert.equal(gaps(NOV, "2026-11-02", "2026-12-09"), "early");
  assert.equal(gaps(NOV, null, "2026-11-29"), "late");
  assert.equal(gaps(NOV, "2026-11-10", "2026-11-20"), "early,late");
  assert.equal(gaps(NOV, null, "2026-10-31"), "late,none");
  assert.equal(gaps(NOV, "2026-12-01", "2026-12-09"), "early,none");
  assert.equal(gaps(DEC, null, TODAY), "", "days still to come are not missing");
  assert.equal(gaps(DEC, null, "2026-12-09"), "late");
});

test("the sentence about leads that are missing", () => {
  const said = (read, failed = false, r = NOV) => missingLeads("IndiaMART", r, read, failed, TODAY);
  assert.equal(said(null), "IndiaMART has not been read yet, so its leads are missing here.");
  assert.equal(said(null, true), "IndiaMART could not be read, so its leads are missing here.");
  assert.equal(said({ from: null, to: "2026-12-09" }), null);
  assert.equal(said({ from: null, to: "2026-12-09" }, true), null, "the latest try failed and no day of the range is missing");
  assert.equal(said({ from: "2026-11-08", to: "2026-12-09" }, true), "IndiaMART is read from 8 Nov 2026 on, so its earlier leads are missing here.");
  assert.equal(said({ from: null, to: "2026-11-20" }), "IndiaMART is read up to 20 Nov 2026, so its later leads are missing here.");
  assert.equal(said({ from: null, to: "2026-11-20" }, true), "IndiaMART is read up to 20 Nov 2026, so its later leads are missing here. The latest try failed.");
  assert.equal(said({ from: "2026-11-08", to: "2026-11-20" }, true), "IndiaMART is read from 8 Nov 2026 to 20 Nov 2026, so its leads on other days are missing here. The latest try failed.");
});

// The sync of that morning, by India's calendar like the rules, so the hour the tests run at makes no difference.
const at = (n) => new Date(`${daysAgo(n)}T02:00:00Z`), place = (n, o) => ({ location: `accounts/1/locations/${n}`, title: `Branch ${n}`, address: "", ...o });
const link = (places, lastSyncAt, lastError = null) => ({ config: configOf(places), lastSyncAt, lastError });
const READ = { reviewCount: "12", rating: "4.6" }, NONE = { reviewCount: "0" }, FAILED = { error: "No access." };
test("no reviews is a result only once every branch was read", () => {
  const unread = (...args) => reviewsUnread(link(...args));
  assert.equal(unread([place(1)], null), "Reviews have not been read yet");
  assert.equal(unread([place(1)], null, "Sign in again."), "Reviews could not be read");
  assert.equal(unread([place(1, FAILED)], null, "No access."), "Reviews could not be read");
  assert.equal(unread([place(1)], at(0)), null, "read, and Google gave no total");
  assert.equal(unread([place(1, NONE)], at(0)), null);
  assert.equal(unread([place(1, { ...NONE, ...FAILED })], at(9), "No access."), null, "read before, and only the latest try failed");
  assert.equal(unread([place(1, READ), place(2, NONE)], at(0)), null);
  for (const first of [READ, NONE]) assert.equal(unread([place(1, first), place(2, FAILED), place(3)], at(0)), "Reviews could not be read for 1 of 3 branches");
  assert.equal(unread([place(1, FAILED), place(2, FAILED)], null, "No access."), "Reviews could not be read");
  assert.equal(reviewsUnread({ config: { location: "no location" }, lastSyncAt: at(0), lastError: null }), "Reviews have not been read yet", "nothing in the link can be read");
});
test("newer reviews can be missing when the last full sync is old or a branch did not load", () => {
  const late = (...args) => reviewsLate(link(...args)), old = `Last full sync: ${prettyDate(daysAgo(6))}. Newer reviews can be missing`;
  assert.equal(late([place(1, READ)], at(0)), null);
  assert.equal(late([place(1, { ...READ, ...FAILED })], new Date(`${daysAgo(1)}T02:00:00Z`), "No access."), null, "yesterday's sync is the one from every morning");
  assert.equal(late([place(1, { ...READ, ...FAILED })], at(6), "No access."), old);
  assert.equal(late([place(1, READ), place(2, FAILED)], at(6)), old);
  assert.equal(late([place(1, READ), place(2, { ...READ, ...FAILED })], at(0)), "1 of 2 branches did not load fully. Newer reviews can be missing");
  assert.equal(late([place(1)], null), null, "never read: reviewsUnread says so");
  const behind = (to, r) => reviewsBehind({ lastSyncAt: to && new Date(`${to}T02:00:00Z`) }, r);
  assert.deepEqual([behind("2026-11-20", NOV), behind("2026-10-20", NOV), behind("2026-11-30", NOV), behind("2026-12-09", NOV), behind(null, NOV)], ["2026-11-20", "2026-10-20", null, null, null]);
  // 1:00 am on 30 November in India is still the 29th in UTC.
  assert.equal(reviewsBehind({ lastSyncAt: new Date("2026-11-29T19:30:00Z") }, NOV), null);
});
test("a client report names the reviews that can be missing, and only for its own days", () => {
  const missing = (places, to, lastError = null) => reviewsMissing(link(places, to && new Date(`${to}T02:00:00Z`), lastError), NOV), BROKEN = { ...READ, ...FAILED };
  assert.equal(missing([place(1, READ)], "2026-11-30"), null);
  assert.equal(missing([place(1, BROKEN)], "2026-12-20", "No access."), null, "the latest try failed, and all of November was read before");
  assert.equal(missing([place(1, BROKEN)], "2026-11-20", "No access."), "Reviews after 20 Nov 2026 can be missing");
  assert.equal(missing([place(1, FAILED)], null, "No access."), "Reviews could not be read");
  assert.equal(missing([place(1, READ), place(2, FAILED)], "2026-12-01"), "Reviews could not be read for 1 of 2 branches");
  assert.equal(missing([place(1, READ), place(2, BROKEN)], "2026-12-01"), "Newer reviews can be missing for 1 of 2 branches");
});
