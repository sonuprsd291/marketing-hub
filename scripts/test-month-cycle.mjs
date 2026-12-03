import test from "node:test";
import assert from "node:assert/strict";
import { monthCycle, cycleProgress, packsForServices, withoutDuplicates, notBefore } from "../lib/month-cycle.ts";
import { TASK_PACKS, expandPack } from "../lib/task-rules.ts";

const base = { month: "December", reportMonth: "November", planned: 0, done: 0, overdue: 0, waiting: 0, report: null };

test("an unplanned month asks for a plan first", () => {
  const steps = monthCycle(base);
  assert.deepEqual(steps.map((s) => s.state), ["now", "todo", "done", "now"]);
  assert.equal(steps[0].text, "No work planned for December yet");
  assert.equal(steps[3].text, "November report not created yet");
  assert.equal(cycleProgress(steps), 25);
});

test("work in progress shows done, total and overdue", () => {
  const steps = monthCycle({ ...base, planned: 12, done: 4, overdue: 2, waiting: 3, report: "draft" });
  assert.equal(steps[0].text, "12 tasks planned for December");
  assert.equal(steps[1].text, "4 of 12 done · 2 overdue");
  assert.equal(steps[1].late, true);
  assert.equal(steps[2].text, "3 waiting for a yes or no");
  assert.equal(steps[3].text, "November report ready to check and send");
  assert.equal(cycleProgress(steps), 25);
});

test("a finished month is all done", () => {
  const steps = monthCycle({ ...base, planned: 1, done: 1, report: "sent" });
  assert.deepEqual(steps.map((s) => s.state), ["done", "done", "done", "done"]);
  assert.equal(steps[0].text, "1 task planned for December");
  assert.equal(cycleProgress(steps), 100);
  assert.equal(monthCycle({ ...base, planned: 2, report: "failed" })[3].late, true);
});

test("templates follow the client's services", () => {
  assert.deepEqual(packsForServices(["seo"], false), ["seo_monthly", "reporting_monthly"]);
  assert.deepEqual(packsForServices(["seo", "social", "google_ads", "meta_ads"], true), ["onboarding", "seo_monthly", "social_monthly", "google_ads_monthly", "meta_ads_monthly", "reporting_monthly"]);
  for (const k of packsForServices(["seo", "social", "google_ads", "meta_ads"], true)) assert.ok(TASK_PACKS.some((p) => p.key === k), k);
});

test("planning twice never doubles the work", () => {
  const rows = expandPack("reporting_monthly", "2026-12");
  assert.equal(withoutDuplicates(rows, []).length, rows.length);
  assert.equal(withoutDuplicates(rows, rows).length, 0);
  assert.equal(withoutDuplicates(rows, [{ title: " prepare MONTHLY report ", service: "reporting" }]).length, rows.length - 1);
  assert.equal(withoutDuplicates(rows, [{ title: "Prepare monthly report", service: "seo" }]).length, rows.length, "same title, other service is different work");
  const both = [...expandPack("google_ads_monthly", "2026-12"), ...expandPack("meta_ads_monthly", "2026-12")];
  assert.equal(withoutDuplicates(both, []).length, both.length, "Google and Meta each keep their own performance review");
  assert.equal(withoutDuplicates([...rows, ...rows], []).length, rows.length, "the same row twice in one plan is kept once");
});

test("planning mid-month never creates overdue work", () => {
  const rows = notBefore(expandPack("seo_monthly", "2026-12"), "2026-12-15");
  assert.ok(rows.every((r) => r.dueDate >= "2026-12-15"));
  assert.ok(rows.some((r) => r.dueDate === "2026-12-20"), "later dates are kept");
});

test("the board uses short labels", () => {
  assert.deepEqual(monthCycle(base).map((s) => s.short), ["Not planned", "—", "Clear", "Not created"]);
  assert.deepEqual(monthCycle({ ...base, planned: 12, done: 4, overdue: 2, waiting: 3, report: "draft" }).map((s) => s.short), ["12 tasks planned", "2 overdue", "3 waiting", "Ready to send"]);
});
