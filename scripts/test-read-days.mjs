/** Leads, orders, reviews and Shopping figures have no row for a day without any, so only the days they were read for can say "none" (lib/read-days-rules.ts, and for reviews lib/gbp-locations-rules.ts). */
import test from "node:test";
import assert from "node:assert/strict";
import { linkDays, linkStart, missingDays, missingLeads, unreadDays } from "../lib/read-days-rules.ts";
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

test("days in between that were not read", () => {
  const gaps = (from, to, gap, r = NOV) => { const x = unreadDays(r, { from, to, gap }, TODAY); return [x.early && "early", x.late && "late", x.gap && "gap", x.none && "none"].filter(Boolean).join(); }, MID = { from: "2026-11-10", to: "2026-11-20" };
  assert.equal(gaps(null, TODAY, MID), "gap");
  assert.equal(gaps("2026-11-05", "2026-11-25", MID), "early,late,gap");
  for (const [start, end, said] of [["2026-11-01", "2026-11-09", ""], ["2026-11-21", "2026-11-30", ""], ["2026-11-01", "2026-11-10", "gap"], ["2026-11-20", "2026-11-30", "gap"], ["2026-11-10", "2026-11-20", "gap,none"], ["2026-11-12", "2026-11-12", "gap,none"]]) assert.equal(gaps(null, TODAY, MID, { start, end }), said, `${start} to ${end}`);
  assert.equal(gaps("2026-11-10", TODAY, { from: "2026-11-01", to: "2026-11-20" }, { start: "2026-11-01", end: "2026-11-20" }), "early,gap,none", "every day that could be read lies in it");
  assert.equal(gaps(null, TODAY, { from: "2026-11-25", to: TODAY }, DEC), "gap,none", "days still to come are not read either");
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
  const MID = { from: "2026-11-10", to: "2026-11-20" };
  assert.equal(said({ from: null, to: TODAY, gap: MID }), "IndiaMART is not fully read from 10 Nov 2026 to 20 Nov 2026, so leads from then can be missing here.");
  assert.equal(said({ from: null, to: TODAY, gap: { from: "2026-11-10", to: "2026-11-10" } }, true), "IndiaMART is not fully read on 10 Nov 2026, so leads from then can be missing here. The latest try failed.");
  assert.equal(said({ from: "2026-11-08", to: TODAY, gap: MID }), "IndiaMART is read from 8 Nov 2026 on, so its earlier leads are missing here. Those from 10 Nov 2026 to 20 Nov 2026 can be missing too.");
  assert.equal(said({ from: null, to: TODAY, gap: { from: "2026-10-01", to: "2026-10-31" } }, true), null, "not in this range");
});

test("the same sentence about the figures of an account or page", () => {
  const said = (read, failed = false) => missingDays("LinkedIn", "figures", NOV, read, failed, TODAY);
  assert.equal(said(null), "LinkedIn has not been read yet, so its figures are missing here.");
  assert.equal(said(null, true), "LinkedIn could not be read, so its figures are missing here.");
  assert.equal(said({ from: "2026-11-08", to: "2026-12-09" }), "LinkedIn is read from 8 Nov 2026 on, so its earlier figures are missing here.");
  assert.equal(said({ from: null, to: "2026-11-20" }, true), "LinkedIn is read up to 20 Nov 2026, so its later figures are missing here. The latest try failed.");
  assert.equal(said({ from: "2026-11-01", to: "2026-12-09" }), null);
});

test("the days an account or page was read for: 90 before its first good read, and none before that read", () => {
  const on = (day, time = "02:00") => new Date(`${day}T${time}:00Z`), days = (createdAt, lastSyncAt) => linkDays({ createdAt, lastSyncAt });
  const after = (had, now) => days(linkStart(had, now), now);
  assert.equal(days(on("2026-12-10"), null), null, "linked, and not read since");
  const first = after(null, on("2026-12-10"));
  assert.deepEqual(first, { from: "2026-09-11", to: "2026-12-10" }, "a first link, or another account");
  const next = after(first, on("2026-12-11"));
  assert.deepEqual(next, { from: "2026-09-11", to: "2026-12-11" }, "read again the next day: nothing read before is lost");
  assert.deepEqual(after(next, on("2026-12-11", "15:30")), next, "and again that day");
  // Linked before, then another one, then the same again: what was read of it then, and where that ended
  const again = on("2027-06-30"), window = { from: "2027-04-01", to: "2027-06-30" };
  assert.deepEqual(after(null, again), window);
  assert.deepEqual(after({ from: "2026-09-11", to: "2027-06-28" }, again), { ...window, from: "2026-09-11" }, "away for a day: its history counts");
  assert.deepEqual(after({ from: "2026-09-11", to: "2027-04-01" }, again), { ...window, from: "2026-09-11" }, "both reads meet on that day");
  assert.deepEqual(after({ from: "2026-09-11", to: "2027-03-31" }, again), window, "nobody can say that the days between were read");
  assert.deepEqual(after({ from: "2027-06-20", to: "2027-06-28" }, again), window, "less than this read covers");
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
