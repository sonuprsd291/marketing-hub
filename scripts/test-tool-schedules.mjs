import test from "node:test";
import assert from "node:assert/strict";
import { platformOn, sharedRunner, withPlatform } from "../lib/paid-platforms.ts";
import { TOOLS, TOOL_GROUPS, changedSchedule, cleanSchedule, cycleOf, dueSince, nextRun, parseSchedules, runDue, runsPerMonth, scheduleText } from "../lib/tool-schedule-rules.ts";

// 2026-12-28 is a Monday.
const s = (id, v, since = null) => ({ ...cleanSchedule(id, v), since });

test("with nothing saved every tool keeps the schedule it always had", () => {
  const all = parseSchedules(null);
  assert.deepEqual(parseSchedules("not json"), all);
  assert.ok(TOOLS.every((t) => all[t.id].on && all[t.id].since === null));
  assert.equal(all.rankings.every, "day");
  assert.deepEqual([all.seo_autopilot.every, all.seo_autopilot.days], ["week", [1]]);
  assert.equal(scheduleText("map_ranking", all.map_ranking), "every 7 days");
  assert.equal(scheduleText("monthly_reports", all.monthly_reports), "on the 1st of each month from 9:00");
});
test("the default autopilot waits for Monday 9:00 and may catch up until Sunday", () => {
  const p = parseSchedules(null).seo_autopilot;
  assert.equal(runDue("seo_autopilot", p, "2026-12-28", 8), null);
  assert.equal(runDue("seo_autopilot", p, "2026-12-28", 9), "2026-12-28");
  assert.equal(runDue("seo_autopilot", p, "2027-01-03", 2), "2026-12-28");
});
test("a chosen day runs that day, and a late week still gets two more days", () => {
  const p = s("seo_autopilot", { every: "week", days: [0] });
  assert.equal(runDue("seo_autopilot", p, "2027-01-03", 9), "2027-01-03");
  assert.equal(runDue("seo_autopilot", p, "2027-01-05", 1), "2027-01-03");
  assert.equal(runDue("seo_autopilot", p, "2027-01-06", 12), null);
});
test("changing the day never catches up a day that already passed", () => {
  const before = parseSchedules(null).google_ads;
  const p = changedSchedule("google_ads", before, { on: true, every: "week", days: [3] }, "2026-12-31");
  assert.equal(p.since, "2026-12-31");
  assert.equal(runDue("google_ads", p, "2026-12-31", 12), null);
  assert.equal(runDue("google_ads", p, "2027-01-06", 9), "2027-01-06");
  assert.equal(changedSchedule("google_ads", p, { on: true, every: "week", days: [3] }, "2027-01-02").since, "2026-12-31", "saving without a change keeps the date");
});
test("every 2 weeks counts from the first chosen day", () => {
  const p = s("social_ideas", { every: "2weeks", days: [5] }, "2026-12-30");
  assert.deepEqual(["2027-01-01", "2027-01-08", "2027-01-15"].map((d) => cycleOf(p, d)), ["2027-01-01", "2027-01-01", "2027-01-15"]);
  assert.equal(runDue("social_ideas", p, "2027-01-08", 12), null);
  assert.equal(nextRun("social_ideas", p, "2027-01-02", 10), "2027-01-15");
});
test("monthly runs on its date, also across months", () => {
  const p = s("monthly_reports", { date: 28 });
  assert.equal(runDue("monthly_reports", p, "2027-02-28", 9), "2027-02-28");
  assert.equal(runDue("monthly_reports", p, "2027-03-02", 9), "2027-02-28");
  assert.equal(cleanSchedule("monthly_reports", { date: 31 }).date, 1, "dates every month has only");
});
test("rankings can run on several days; the last check decides if one is due", () => {
  const p = s("rankings", { every: "week", days: [4, 1, 1, 9] });
  assert.deepEqual(p.days, [1, 4]);
  assert.equal(scheduleText("rankings", p), "every Monday and Thursday from 7:00");
  assert.equal(dueSince("rankings", p, "2026-12-28", "2026-12-30"), false);
  assert.equal(dueSince("rankings", p, "2026-12-28", "2026-12-31"), true);
  assert.equal(dueSince("rankings", parseSchedules(null).rankings, "2026-12-30", "2026-12-31"), true);
  assert.equal(dueSince("rankings", { ...p, on: false }, null, "2026-12-31"), false);
  assert.ok(runsPerMonth(p) < runsPerMonth(parseSchedules(null).rankings));
});
test("any day counts from the last run; a fixed day waits for it", () => {
  const any = parseSchedules(null).site_scan, wed = s("site_scan", { every: "week", days: [3] });
  assert.equal(dueSince("site_scan", any, "2026-12-24", "2026-12-30"), false);
  assert.equal(dueSince("site_scan", any, "2026-12-24", "2026-12-31"), true);
  assert.equal(dueSince("site_scan", any, null, "2026-12-31"), true);
  assert.equal(dueSince("site_scan", wed, "2026-12-24", "2026-12-29"), false);
  assert.equal(dueSince("site_scan", wed, "2026-12-24", "2026-12-30"), true);
});
test("a tool only takes what it supports", () => {
  assert.equal(cleanSchedule("weekly_reports", { every: "day" }).every, "week");
  assert.deepEqual(cleanSchedule("seo_autopilot", { every: "week", days: [2, 4] }).days, [2]);
  assert.deepEqual(cleanSchedule("seo_autopilot", { every: "week", days: [] }).days, [1]);
});
test("tools are grouped by service, with Local SEO inside SEO", () => {
  assert.deepEqual(TOOL_GROUPS.map((g) => g.label), ["SEO", "Meta Ads", "Google Ads", "Website", "Social", "Content", "Reports & emails"]);
  assert.ok(TOOLS.every((t) => TOOL_GROUPS.some((g) => g.id === t.group)));
  assert.equal(TOOLS.find((t) => t.id === "map_ranking").sub, "Local SEO");
});
test("Meta and Google checks switch separately for a client", () => {
  const both = ["meta", "google_ads"], off = { on: false, meta: true, google: true };
  const google = withPlatform(off, "google_ads", true, both);
  assert.deepEqual(google, { on: true, meta: false, google: true }, "turning Google on never turns Meta on");
  assert.deepEqual(withPlatform(google, "google_ads", false, both), off);
  assert.equal(withPlatform({ on: true, meta: true, google: true }, "meta", false, ["meta"]).on, false, "nothing left to run");
  assert.equal(platformOn(withPlatform({ on: true, meta: true, google: true }, "meta", false, both), "google_ads"), true);
});
test("budget pacing and AI ideas run once, with the first platform that is running", () => {
  assert.equal(sharedRunner(["google_ads", "meta"]), "meta"); assert.equal(sharedRunner(["google_ads"]), "google_ads"); assert.equal(sharedRunner([]), null);
});
