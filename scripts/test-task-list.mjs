import { test } from "node:test";
import assert from "node:assert/strict";
import { listGroup, groupTasks, dueText, guessService } from "../lib/task-rules.ts";

const today = "2026-12-09";
const t = (dueDate, priority = "normal", status = "todo") => ({ dueDate, priority, status });

test("each open task lands in one list section", () => {
  assert.equal(listGroup(t("2026-12-01"), today), "overdue");
  assert.equal(listGroup(t(today), today), "today");
  assert.equal(listGroup(t("2026-12-10"), today), "upcoming");
  assert.equal(listGroup(t(null), today), "nodate");
});

test("groupTasks keeps section order, drops empty sections and sorts by date then priority", () => {
  const g = groupTasks([t("2026-12-20"), t(today, "low"), t(today, "urgent"), t(null), t("2026-12-12")], today);
  assert.deepEqual(g.map((x) => x.key), ["today", "upcoming", "nodate"]);
  assert.deepEqual(g[0].tasks.map((x) => x.priority), ["urgent", "low"]);
  assert.deepEqual(g[1].tasks.map((x) => x.dueDate), ["2026-12-12", "2026-12-20"]);
});

test("dueText reads like a person would say it", () => {
  assert.equal(dueText(today, today), "Today");
  assert.equal(dueText("2026-12-10", today), "Tomorrow");
  assert.equal(dueText("2026-12-08", today), "Yesterday");
  assert.equal(dueText("2026-12-25", today), "25 Dec");
  assert.equal(dueText("2027-01-03", today), "3 Jan 2027");
  assert.equal(dueText(null, today), "");
});

test("guessService picks the service from the title", () => {
  assert.equal(guessService("Link building for NSS"), "seo");
  assert.equal(guessService("Article Submission (2)"), "seo");
  assert.equal(guessService("Design 6 Diwali posts"), "social");
  assert.equal(guessService("Facebook ads budget check"), "meta_ads");
  assert.equal(guessService("Google Ads negatives"), "google_ads");
  assert.equal(guessService("LinkedIn company post"), "linkedin");
  assert.equal(guessService("Reply to GMB reviews"), "gbp");
  assert.equal(guessService("Write blog on laptop batteries"), "content");
  assert.equal(guessService("Monthly report"), "reporting");
  assert.equal(guessService("Fix website contact form"), "website");
  assert.equal(guessService("New logo"), "design");
  assert.equal(guessService("Update IndiaMART listing"), "marketplace");
  assert.equal(guessService("Pay rent"), "other");
});
