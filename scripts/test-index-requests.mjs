import test from "node:test";
import assert from "node:assert/strict";
import { markRequest, requestList, isRequestMark } from "../lib/index-request-rules.ts";
import { buildQueue, todayList } from "../lib/seo-queue-rules.ts";

test("quota exceeded: tomorrow's list today, today's list from the next day in India", () => {
  const ix = markRequest({ indexnowAt: "x" }, "quota", "2026-12-30T18:00:00Z"); // 11:30 pm IST
  assert.equal(requestList(ix, "2026-12-30"), "tomorrow");
  assert.equal(requestList(ix, "2026-12-31"), "today");
  assert.equal(requestList(ix, "2027-01-04"), "today", "stays until somebody answers it");
  assert.equal(requestList(markRequest({}, "quota", "2026-12-30T19:00:00Z"), "2026-12-31"), "tomorrow", "00:30 IST counts as the new day");
  assert.equal(ix.indexnowAt, "x");
  assert.equal(ix.inspectedAt, undefined, "a refused request is not a request");
});

test("accepted takes the page off the list, and undo puts back what was there", () => {
  const waiting = markRequest({ publishedAt: "p" }, "quota", "2026-12-29T06:00:00Z");
  const accepted = markRequest(waiting, "accepted", "2026-12-30T06:00:00Z");
  assert.equal(requestList(accepted, "2026-12-30"), "accepted");
  const undone = markRequest(accepted, "undo", "2026-12-30T06:01:00Z");
  assert.equal(requestList(undone, "2026-12-30"), "today");
  assert.deepEqual(markRequest(markRequest({ publishedAt: "p" }, "accepted", "2026-12-30T06:00:00Z"), "undo", ""), { publishedAt: "p" });
});

test("pages marked before this change stay accepted and can be undone", () => {
  assert.equal(requestList({ inspectedAt: "2026-12-01T06:00:00Z" }, "2026-12-30"), "accepted");
  assert.deepEqual(markRequest({ inspectedAt: "2026-12-01T06:00:00Z" }, "undo", ""), {});
  assert.equal(isRequestMark("requested"), false);
});

test("the SEO to-do list says when to ask again", () => {
  const base = { clientId: "c1", pages: [], issues: [], ideas: [], busy: [], notIndexed: 0, articlesThisWeek: 1, searchConsole: true };
  assert.equal(buildQueue(base).length, 0);
  const [item] = buildQueue({ ...base, askAgain: 2 });
  assert.equal(item.title, "Ask Google again to index 2 pages");
  assert.match(item.action.href, /^\/seo\/indexing\?client=c1#sop-indexing$/);
  const busy = Array.from({ length: 8 }, (_, n) => ({ ...item, key: `page:${n}` }));
  assert.equal(todayList([...busy, item])[0].key, "ask-again", "promised for today, so it is on today's list however busy the client is");
});
