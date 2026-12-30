import { test } from "node:test";
import assert from "node:assert/strict";
import { SERVICE_KEYS, TASK_CATEGORIES, taskCategory, groupTasks, dueText, guessService } from "../lib/task-rules.ts";

const today = "2026-12-09";
const t = (service, dueDate, priority = "normal") => ({ service, dueDate, priority });

test("every service has exactly one category, and an unknown one is Other", () => {
  assert.deepEqual(TASK_CATEGORIES.flatMap((c) => c.services).sort(), [...SERVICE_KEYS].sort());
  assert.equal(taskCategory("content"), "website"); assert.equal(taskCategory("meta_ads"), "ads"); assert.equal(taskCategory("gone"), "other");
});

test("tasks are listed by category, empty ones left out, soonest first, then priority", () => {
  const g = groupTasks([t("gbp", null), t("seo", "2026-12-20"), t("website", today, "low"), t("content", today, "urgent"), t("seo", "2026-12-01"), t("gbp", "2026-12-12")]);
  assert.deepEqual(g.map((x) => x.label), ["Website & SEO", "Google profile"]);
  assert.deepEqual(g[0].tasks.map((x) => [x.dueDate, x.priority]), [["2026-12-01", "normal"], [today, "urgent"], [today, "low"], ["2026-12-20", "normal"]]);
  assert.deepEqual(g[1].tasks.map((x) => x.dueDate), ["2026-12-12", null], "no date comes last");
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
