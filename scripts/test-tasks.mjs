import test from "node:test";
import assert from "node:assert/strict";
import { parseMinutes, fmtMinutes, nextDue, isOverdue, onTime, monthRange, expandPack, TASK_PACKS, summarizeWork, taskOrder, SERVICE_KEYS, isOpen, deliverableError } from "../lib/task-rules.ts";

test("time entries accept the ways people type durations", () => {
  assert.equal(parseMinutes("45m"), 45);
  assert.equal(parseMinutes("1h 30m"), 90);
  assert.equal(parseMinutes("1.5h"), 90);
  assert.equal(parseMinutes("2 hrs"), 120);
  assert.equal(parseMinutes("1:15"), 75);
  assert.equal(parseMinutes("90"), 90);
  for (const bad of ["", "abc", "0", "25h", "-5", "1:75"]) assert.equal(parseMinutes(bad), null, bad);
  assert.equal(fmtMinutes(90), "1h 30m");
  assert.equal(fmtMinutes(120), "2h");
  assert.equal(fmtMinutes(0), "0h");
});

test("repeating tasks move on to the next scheduled day once work is logged", () => {
  // 2026-11-03 is a Tuesday
  assert.equal(nextDue({ dueDate: "2026-11-03", recurrence: "weekly", repeatDays: [] }, "2026-11-05"), "2026-11-10");
  assert.equal(nextDue({ dueDate: "2026-01-31", recurrence: "monthly", repeatDays: [] }, "2026-02-01"), "2026-02-28");
  assert.equal(nextDue({ dueDate: null, recurrence: "monthly", repeatDays: [] }, "2026-11-05"), "2026-12-05");
  assert.equal(nextDue({ dueDate: "2026-11-03", recurrence: "none", repeatDays: [] }, "2026-11-05"), null);
});

test("overdue and on-time rules", () => {
  assert.ok(isOverdue({ status: "todo", dueDate: "2026-11-01" }, "2026-11-02"));
  assert.ok(!isOverdue({ status: "todo", dueDate: "2026-11-02" }, "2026-11-02"));
  assert.ok(!isOverdue({ status: "done", dueDate: "2026-11-01" }, "2026-11-02"));
  assert.ok(!isOverdue({ status: "in_progress", dueDate: null }, "2026-11-02"));
  assert.ok(!isOpen("cancelled") && isOpen("client_review"));
  assert.ok(onTime({ dueDate: "2026-11-05", completedAt: "2026-11-05T10:00:00Z" }));
  assert.ok(!onTime({ dueDate: "2026-11-05", completedAt: "2026-11-06T10:00:00Z" }));
  assert.ok(onTime({ dueDate: null, completedAt: "2026-11-06T10:00:00Z" }));
});

test("month ranges fall back on bad input", () => {
  const m = monthRange("2026-02", "2026-11");
  assert.deepEqual([m.start, m.end, m.prev, m.next, m.label], ["2026-02-01", "2026-02-28", "2026-01", "2026-03", "February 2026"]);
  assert.equal(monthRange("2026-13", "2026-11").month, "2026-11");
  assert.equal(monthRange("x'; drop", "2026-11").start, "2026-11-01");
});

test("templates expand into the chosen month with valid services", () => {
  for (const p of TASK_PACKS) {
    const rows = expandPack(p.key, "2026-02");
    assert.equal(rows.length, p.items.length);
    for (const r of rows) { assert.ok(SERVICE_KEYS.includes(r.service), r.service); assert.ok(r.dueDate >= "2026-02-01" && r.dueDate <= "2026-02-28", r.dueDate); }
  }
  assert.throws(() => expandPack("nope", "2026-02"));
});

test("monthly summary counts finished work, open work and time by client, service and member", () => {
  const t = (id, o) => ({ id, clientId: "c1", service: "seo", status: "done", assigneeId: "u1", dueDate: "2026-11-10", completedAt: "2026-11-09T05:00:00Z", ...o });
  const done = [t("a"), t("b", { completedAt: "2026-11-12T05:00:00Z", service: "social", assigneeId: "u2" }), t("c", { clientId: null })];
  const open = [t("d", { status: "todo", completedAt: null, dueDate: "2026-11-01" }), t("e", { status: "review", completedAt: null, dueDate: null })];
  const byId = new Map([...done, ...open].map((x) => [x.id, x]));
  const logs = [{ taskId: "a", userId: "u1", minutes: 60 }, { taskId: "d", userId: "u2", minutes: 30 }, { taskId: "zzz", userId: "u1", minutes: 999 }];
  const s = summarizeWork(done, open, logs, byId, "2026-11-20");
  assert.deepEqual(s.total, { done: 3, onTime: 2, minutes: 90, open: 2, overdue: 1 });
  assert.equal(s.byClient.get("c1").done, 2);
  assert.equal(s.byClient.get("").done, 1);
  assert.equal(s.byService.get("social").done, 1);
  assert.equal(s.byMember.get("u2").minutes, 30);
  assert.equal(s.byMember.get("u1").overdue, 1);
  assert.equal(s.onTimeRate(s.total), 67);
});

test("open work sorts overdue/nearest first, then by priority", () => {
  const list = [{ dueDate: null, priority: "urgent" }, { dueDate: "2026-11-05", priority: "low" }, { dueDate: "2026-11-05", priority: "urgent" }, { dueDate: "2026-11-01", priority: "normal" }];
  assert.deepEqual(list.sort(taskOrder).map((x) => `${x.dueDate}:${x.priority}`), ["2026-11-01:normal", "2026-11-05:urgent", "2026-11-05:low", "null:urgent"]);
});

test("quick due filters match the stat cards", async () => {
  const { matchesDue, dueFilterOf, nextStep } = await import("../lib/task-rules.ts");
  const today = "2026-12-01", weekEnd = "2026-12-08";
  const t = (dueDate, status = "todo") => ({ status, dueDate });
  assert.ok(matchesDue(t("2026-11-30"), "overdue", today, weekEnd));
  assert.ok(!matchesDue(t("2026-11-30", "done"), "overdue", today, weekEnd));
  assert.ok(matchesDue(t(today), "today", today, weekEnd) && matchesDue(t(today), "week", today, weekEnd));
  assert.ok(matchesDue(t(weekEnd), "week", today, weekEnd) && !matchesDue(t("2026-12-09"), "week", today, weekEnd));
  assert.ok(matchesDue(t(null), "nodate", today, weekEnd) && !matchesDue(t(null), "week", today, weekEnd));
  assert.ok(matchesDue(t(null), "", today, weekEnd));
  assert.equal(dueFilterOf("week"), "week");
  assert.equal(dueFilterOf("bogus"), "");
  assert.equal(nextStep("todo").status, "in_progress");
  assert.equal(nextStep("client_review").status, "done");
  assert.equal(nextStep("done"), null);
});

test("a deliverable link is optional, but must be a real link when given", () => {
  assert.equal(deliverableError("done", null), null);
  assert.equal(deliverableError("done", ""), null);
  assert.equal(deliverableError("done", "   "), null);
  assert.ok(deliverableError("done", "not a link"));
  assert.ok(deliverableError("todo", "javascript:alert(1)"));
  assert.equal(deliverableError("done", "https://example.com/post"), null);
  for (const s of ["todo", "in_progress", "review", "client_review", "cancelled"]) assert.equal(deliverableError(s, null), null, s);
});

test("tasks hold several labelled deliverable links", async () => {
  const { taskLinks, parseLinks, withMainLink, deliverableError, MAX_TASK_LINKS } = await import("../lib/task-rules.ts");
  const links = parseLinks(["https://a.com/1", "  ", "https://b.com/2 "], ["Article 1", "ignored", ""]);
  assert.deepEqual(links, [{ url: "https://a.com/1", label: "Article 1" }, { url: "https://b.com/2", label: null }]);
  assert.throws(() => parseLinks(["not a link"], []), /Link 1/);
  assert.throws(() => parseLinks(["javascript:alert(1)"], []), /Link 1/);
  assert.throws(() => parseLinks(Array.from({ length: MAX_TASK_LINKS + 1 }, (_, i) => `https://x.com/${i}`), []), /up to/);
  assert.deepEqual(parseLinks(["", ""], ["a", "b"]), []);
  // Old tasks only have deliverableUrl
  assert.deepEqual(taskLinks({ links: [], deliverableUrl: "https://old.com" }), [{ url: "https://old.com", label: null }]);
  assert.deepEqual(taskLinks({ links: null, deliverableUrl: null }), []);
  assert.equal(taskLinks({ links, deliverableUrl: "https://a.com/1" }).length, 2);
  assert.deepEqual(withMainLink(links, "https://c.com"), [{ url: "https://c.com", label: "Article 1" }, { url: "https://b.com/2", label: null }]);
  assert.deepEqual(withMainLink(links, ""), [{ url: "https://b.com/2", label: null }]);
  assert.equal(deliverableError("done", links[0]?.url), null);
  assert.equal(deliverableError("done", parseLinks([""], [])[0]?.url), null);
});

test("taskTypeOptions: built-in types first, then saved custom ones A–Z, no case duplicates", async () => {
  const { taskTypeOptions } = await import("../lib/task-rules.ts");
  const out = taskTypeOptions("seo", { seo: ["  Schema markup ", "keyword research", "Audit", ""], social: ["Reel edit"] });
  assert.equal(out[0], "Keyword research");
  assert.deepEqual(out.slice(-2), ["Audit", "Schema markup"]);
  assert.equal(out.filter((t) => t.toLowerCase() === "keyword research").length, 1);
  assert.ok(!out.includes("Reel edit"));
  assert.deepEqual(taskTypeOptions("unknown"), []);
});
