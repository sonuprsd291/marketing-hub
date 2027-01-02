import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as dates from "../lib/dates.ts";
import * as queueRules from "../lib/report-queue-rules.ts";
import { hasPermission } from "../lib/permissions.ts";

const { madeEarly, placeLabel, placeReports, reportSections, reportTab, sendBlock } = queueRules;
const r = (id, periodEnd, status = "draft", o = {}) => ({ id, client: "Shop", type: "weekly", periodEnd, createdAt: new Date(`${periodEnd}T09:00:00Z`), status, ...o });
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("only the latest unsent report per client and type waits; older ones are Not sent", () => {
  const p = placeReports([r("w1", "2026-12-06"), r("w3", "2026-12-20"), r("w2", "2026-12-13", "failed"), r("m1", "2026-11-30", "draft", { type: "monthly" }), r("b1", "2026-12-06", "draft", { client: "Clinic" })]);
  assert.deepEqual(Object.fromEntries(p), { w3: "queue", w2: "not_sent", w1: "not_sent", m1: "queue", b1: "queue" });
});
test("when the newest was sent, an older unsent one doesn't come back into the queue", () => {
  assert.deepEqual(Object.fromEntries(placeReports([r("old", "2026-12-06"), r("new", "2026-12-13", "sent")])), { new: "sent", old: "not_sent" });
});
test("a second report for the same dates replaces the first; a failed one stays in the queue and says so", () => {
  const p = placeReports([r("a", "2026-12-20"), r("b", "2026-12-20", "failed", { createdAt: new Date("2026-12-22T09:00:00Z") })]);
  assert.equal(p.get("a"), "not_sent"); assert.equal(p.get("b"), "queue");
  assert.equal(placeLabel("queue", "failed"), "Didn't send"); assert.equal(placeLabel("not_sent", "failed"), "Not sent");
});
test("businesses of one client share a queue whatever the spelling", () => {
  const p = placeReports([r("a", "2026-12-13", "draft", { client: "Acme " }), r("b", "2026-12-20", "draft", { client: "acme" })]);
  assert.equal(p.get("a"), "not_sent");
});
test("sending needs a named person, and never sends twice by accident", () => {
  assert.match(sendBlock({ status: "draft" }, { by: " ", resend: false }), /person approves/);
  assert.equal(sendBlock({ status: "draft" }, { by: "Asha", resend: false }), null);
  assert.match(sendBlock({ status: "sent", sentBy: "Asha" }, { by: "Ravi", resend: false }), /already sent by Asha/);
  assert.equal(sendBlock({ status: "sent" }, { by: "Ravi", resend: true }), null);
  for (const role of ["owner", "admin"]) assert.ok(hasPermission(role, "send_reports"));
  for (const role of ["editor", "viewer"]) assert.ok(!hasPermission(role, "send_reports"));
});
test("no job, connector tool or setting can send a report on its own", () => {
  for (const f of ["lib/jobs/index.ts", "lib/mcp-tools.ts", "lib/mcp-write.ts", "lib/mcp-reports.ts", "app/api/mcp/route.ts"]) assert.doesNotMatch(read(f), /\bsendReport\b/, f);
  const code = read("lib/jobs/reports.ts");
  assert.equal(code.match(/\bsendReport\(/g).length, 1, "only its own definition");
  for (const f of ["lib/jobs/reports.ts", "app/(app)/actions.ts", "components/client-onboarding.tsx", "lib/weekly-flow.ts"]) assert.doesNotMatch(read(f), /autoSendReports/, f);
  assert.match(read("app/(app)/actions.ts"), /requirePermission\("send_reports"\);[\s\S]{0,200}sendReport\(id, \{ by:/);
});
test("old report links open the queue", () => { assert.deepEqual([undefined, "draft", "failed", "all", "sent", "not_sent"].map(reportTab), ["queue", "queue", "queue", "queue", "sent", "not_sent"]); });
test("the queue is split into monthly and weekly; other lists go by month", () => {
  const rows = [r("w", "2026-12-27"), r("m", "2026-11-30", "draft", { type: "monthly" }), r("w0", "2026-11-22")];
  const show = (tab) => reportSections(rows, tab).map((s) => [s.label, s.rows.map((x) => x.id)]);
  assert.deepEqual(show("queue"), [["Monthly reports", ["m"]], ["Weekly reports", ["w", "w0"]]]);
  assert.deepEqual(show("sent"), [["December 2026", ["w"]], ["November 2026", ["m", "w0"]]]);
  assert.deepEqual(reportSections([], "queue"), []);
});

test("a monthly report made before Google had sent the whole month is known, in old reports too", () => {
  const early = (madeOn, until, type = "monthly") => madeEarly({ type, periodEnd: "2026-12-31", madeOn, until });
  assert.deepEqual(["2027-01-01", "2027-01-02", "2027-01-03", "2027-01-20"].map((d) => early(d)), [true, true, false, false], "older reports: by the day they were made");
  assert.deepEqual([early("2027-01-20", ["2026-12-30"]), early("2027-01-01", [null])], [true, false], "newer ones know how far Google had come");
  assert.equal(early("2027-01-20", [undefined, null, "2026-12-29"]), true, "one business of the client is enough");
  assert.equal(early("2027-01-01", ["2026-12-30"], "weekly"), false, "a weekly report uses days that are complete");
});
test("“Make it again” is offered only for last month's unsent report, once Google has sent every day of every site", async () => {
  const { current } = dates.lastMonth(), exports = {}, sent = {};
  const code = ts.transpileModule(read("lib/report-queue.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { exports, Date, Map, require: (id) => ({ "./dates": dates, "./report-queue-rules": queueRules, "./client-groups": {}, "./search-dates": { sentDays: async (ids) => new Map(ids.flatMap((i) => (sent[i] ? [[i, sent[i]]] : []))) } })[id] ?? {} });
  const site = (id, on = true) => ({ id, gscSiteUrl: on ? `https://${id}.example/` : null }), early = { seoDates: { current, previous: current, until: "2026-01-01" } };
  const made = (o) => ({ type: "monthly", status: "draft", periodStart: current.start, periodEnd: current.end, createdAt: new Date(), data: early, ...o }), ask = (o, sites = [site("a")]) => exports.completeNow(made(o), sites);
  sent.a = current.end.slice(0, 8) + "15";
  assert.equal(await ask(), false, "Google has not sent the rest yet");
  sent.a = current.end;
  assert.equal(await ask(), true);
  assert.equal(await ask({ data: { seoDates: { ...early.seoDates, until: null } } }), false, "made with the whole month");
  assert.equal(await ask({ status: "sent" }), false, "what a client received stays as it was");
  assert.equal(await ask({ periodStart: "2026-01-01", periodEnd: "2026-01-31" }), false, "an older month can't be made again");
  assert.equal(await ask({}, [site("a", false)]), false, "no Search Console");
  sent.b = current.end.slice(0, 8) + "15";
  assert.equal(await ask({ data: { businesses: [{ data: early }, { data: early }] } }, [site("a"), site("b")]), false, "the second business is not complete yet");
  sent.b = current.end;
  assert.equal(await ask({ data: { businesses: [{ data: early }, { data: early }] } }, [site("a"), site("b")]), true);
});
