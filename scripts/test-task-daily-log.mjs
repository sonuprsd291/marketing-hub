import test from "node:test";
import assert from "node:assert/strict";
import { dailyLog, splitQuantity, parseTarget, statusError, statusChoices, workDateFor, isOverdue, repeatEnded, countLabel, worked, outcomeLabel, REPEAT_NO_DONE } from "../lib/task-rules.ts";

const links = (n) => Array.from({ length: n }, (_, i) => ({ url: `https://site${i}.example/post`, label: null }));

test("repeating work never offers Done and refuses it", () => {
  assert.ok(!statusChoices({ recurrence: "daily" }).some((s) => s.key === "done"));
  assert.ok(statusChoices({ recurrence: "none" }).some((s) => s.key === "done"));
  assert.equal(statusError({ recurrence: "weekly" }, "done"), REPEAT_NO_DONE);
  assert.equal(statusError({ recurrence: "daily" }, "cancelled"), null);
  assert.equal(statusError({ recurrence: "none" }, "done"), null);
});

test("a day of work needs one link per item; short of the target is partly done", () => {
  assert.deepEqual(dailyLog({ choice: "work", target: 3, links: links(3) }), { outcome: "done", target: 3, doneCount: 3, reason: null });
  assert.deepEqual(dailyLog({ choice: "work", target: 3, links: links(2) }), { outcome: "partial", target: 3, doneCount: 2, reason: null });
  assert.equal(dailyLog({ choice: "work", target: 3, links: links(5) }).outcome, "done");
  assert.equal(dailyLog({ choice: "work", target: null, links: links(1) }).outcome, "done");
  assert.match(dailyLog({ choice: "work", target: 3, links: [] }).error, /link for each item/);
});

test("skipped or blocked days need a reason and count nothing", () => {
  assert.match(dailyLog({ choice: "skipped", target: 2, links: [], reason: "  " }).error, /why the day was skipped/);
  assert.deepEqual(dailyLog({ choice: "blocked", target: 2, links: links(1), reason: "No login yet" }), { outcome: "blocked", target: 2, doneCount: 0, reason: "No login yet" });
  assert.equal(worked("skipped"), false);
  assert.equal(worked("blocked"), false);
  assert.equal(worked("partial"), true);
  assert.equal(worked(null), true); // older entries
  assert.equal(outcomeLabel("partial"), "Partly done");
});

test("count labels", () => {
  assert.equal(countLabel({ doneCount: 2, target: 3 }), "2 of 3");
  assert.equal(countLabel({ doneCount: 4, target: null }), "4");
  assert.equal(countLabel({ doneCount: null, target: 3 }), null);
});

test("quantities in titles become targets", () => {
  assert.deepEqual(splitQuantity("Article Submission (2)"), { title: "Article Submission", target: 2 });
  assert.deepEqual(splitQuantity("Article Missing Images (5) "), { title: "Article Missing Images", target: 5 });
  assert.deepEqual(splitQuantity("QnA Submission"), { title: "QnA Submission", target: null });
  assert.deepEqual(splitQuantity("Blog (draft)"), { title: "Blog (draft)", target: null });
  assert.deepEqual(splitQuantity("(3)"), { title: "(3)", target: null });
  assert.deepEqual(splitQuantity("Posts (0)"), { title: "Posts (0)", target: null });
});

test("targets typed in a form", () => {
  assert.equal(parseTarget(""), null);
  assert.equal(parseTarget(" 15 "), 15);
  assert.throws(() => parseTarget("0"), /1 to 1000/);
  assert.throws(() => parseTarget("2.5"), /whole number/);
  assert.throws(() => parseTarget("1001"), /1 to 1000/);
});

test("work date: the due date when closed late, otherwise the day it was closed", () => {
  // NSS Laptop Parts: due 16 Nov, closed 5 Dec → counts in November.
  assert.equal(workDateFor("2026-11-16", "2026-12-05"), "2026-11-16");
  assert.equal(workDateFor("2026-12-20", "2026-12-05"), "2026-12-05");
  assert.equal(workDateFor(null, "2026-12-05"), "2026-12-05");
});

test("repeating work with an end date", () => {
  const t = { recurrence: "daily", status: "in_progress", dueDate: "2026-12-04", endDate: "2026-12-10" };
  assert.equal(isOverdue(t, "2026-12-05"), true);
  // Next day falls after the end date: finishing, not late.
  assert.equal(isOverdue({ ...t, dueDate: "2026-12-11" }, "2026-12-12"), false);
  assert.equal(repeatEnded(t, "2026-12-10"), false);
  assert.equal(repeatEnded(t, "2026-12-11"), true);
  assert.equal(repeatEnded({ ...t, endDate: null }, "2027-01-01"), false);
  assert.equal(repeatEnded({ ...t, recurrence: "none" }, "2027-01-01"), false);
});
