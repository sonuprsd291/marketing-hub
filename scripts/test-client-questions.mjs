/** Client questions: an answer closes its question, one message asks for everything open, and nothing typed is lost. */
import test from "node:test";
import assert from "node:assert/strict";
import * as rules from "../lib/client-question-rules.ts";
import { memoryDb } from "./fixtures/memory-db.mjs";
import { all, anything, draw, load, parts, real, words } from "./fixtures/screen.mjs";

const { answersFor, answersSince, changesTo, questionState, questionsMessage } = rules;
const C = "11111111-1111-4111-8111-111111111111", OTHER = "22222222-2222-4222-8222-222222222222", PAGE = "33333333-3333-4333-8333-333333333333", PAGE2 = "44444444-4444-4444-8444-444444444444", NOW = new Date("2026-12-20T10:00:00Z"), BEFORE = new Date("2026-12-10T10:00:00Z");
let n = 0;
const question = (more = {}) => ({ id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(++n).padStart(12, "0")}`, clientId: C, pageId: null, question: "How long does delivery take?", status: "open", answer: null, sourceUrl: null, askedAt: null, answeredAt: null, createdAt: new Date(BEFORE.getTime() + n * 1000), ...more });

test("an answer closes the question, whatever was saved beside it, and taking it away opens the question again", () => {
  assert.deepEqual([question(), question({ status: "asked" }), question({ status: "open", answer: "Two days" }), question({ status: "asked", answer: "Two days" }), question({ status: "dropped", answer: "Two days" }), question({ status: "answered", answer: " " }), question({ status: "open", askedAt: BEFORE })].map(questionState), ["open", "asked", "answered", "answered", "dropped", "open", "asked"]);
  assert.deepEqual(changesTo(question(), { answer: " Two days " }, NOW), { answer: "Two days", answeredAt: NOW, status: "answered" });
  assert.deepEqual(changesTo(question({ status: "answered", answer: "Two days", askedAt: BEFORE, answeredAt: BEFORE }), { answer: "" }, NOW), { answer: null, answeredAt: null, status: "asked" });
  assert.deepEqual(changesTo(question({ status: "answered", answer: "Two days", answeredAt: BEFORE }), { answer: "Two days" }, NOW), {}, "nothing changed, so the day of the answer stays");
});
test("leaving a question out keeps its answer, and asking it after all brings it back where it was", () => {
  const q = question({ status: "asked", askedAt: BEFORE }); assert.deepEqual(changesTo(q, { drop: true }), { status: "dropped" });
  const out = { ...q, status: "dropped" }; assert.deepEqual(changesTo(out, { question: "How long does delivery really take?" }), { question: "How long does delivery really take?" }); assert.deepEqual(changesTo(out, { restore: true }), { status: "asked" });
});
test("a change too short to be a question, or an address that is none, is not saved", () => {
  assert.deepEqual(changesTo(question(), { question: "How", sourceUrl: "our website" }), {});
  assert.deepEqual(changesTo(question(), { sourceUrl: "https://shop.example/delivery", pageId: PAGE }), { pageId: PAGE, sourceUrl: "https://shop.example/delivery" });
});
test("the message greets the person by name, lists every open question and says what to do with secrets", () => {
  const m = questionsMessage({ name: "Garden & Co", contactName: "Asha Rao" }, [question(), question({ question: "What is the smallest order?" })]);
  assert.match(m, /^Hi Asha Rao,\n/); assert.match(m, /1\. How long does delivery take\?\n2\. What is the smallest order\?/); assert.match(m, /should not be published/); assert.match(questionsMessage({ name: "Garden & Co", contactName: "" }, [question()]), /^Hi Garden & Co team,\n/);
  assert.match(questionsMessage({ name: "Garden & Co" }, [question()], true), /A short reminder/);
});
test("a page's brief gets its own answers first; what was asked about another page says so", () => {
  const qs = [question({ pageId: PAGE2, answer: "One hour", question: "How long is a visit?" }), question({ answer: "Since 2010", question: "How old is the business?" }), question({ pageId: PAGE, answer: "Two days" }), question({ pageId: PAGE })];
  assert.deepEqual(answersFor(qs, PAGE, () => "/visits/"), { own: ["How long does delivery take? Two days", "How old is the business? Since 2010"], others: ["(About /visits/) How long is a visit? One hour"] });
  const written = { id: PAGE, brief: { writtenAt: "2026-12-15T00:00:00.000Z" } }, late = question({ pageId: PAGE, answer: "Two days", answeredAt: NOW });
  assert.deepEqual(answersSince([late, question({ pageId: PAGE, answer: "x", answeredAt: BEFORE }), question({ answer: "All pages", answeredAt: NOW })], written), [late]); assert.deepEqual(answersSince([late], { id: PAGE, brief: {} }), [], "no brief yet, so none is out of date");
});

// ─── Saving ─────────────────────────────────────────────
async function server(given) {
  const m = memoryDb({ seoOpenFacts: given, seoPages: [{ id: PAGE, clientId: C, sort: 1 }, { id: PAGE2, clientId: OTHER, sort: 1 }], clients: [{ id: C, name: "Garden & Co" }, { id: OTHER, name: "Somebody else" }] });
  const store = load("lib/client-questions.ts", { "./db": { db: m.db, ...m.columns }, "drizzle-orm": m.orm, "./client-question-rules": rules });
  const went = [], actions = load("app/(app)/seo/sop-actions/actions.ts", {
    "@/lib/db": { db: m.db, ...m.columns }, "drizzle-orm": m.orm, "@/lib/auth": { requirePermission: async () => ({ userId: "u", name: "Asha" }) }, "@/lib/client-questions": store, "@/lib/client-question-rules": rules,
    "next/navigation": { redirect: (u) => { went.push(u); throw new Error("went"); } }, "next/cache": { revalidatePath: () => {} },
  }, { loose: true });
  const send = async (name, fields) => { const fd = new FormData(); fd.set("clientId", C); fd.set("back", "/seo/facts"); for (const [k, v] of Object.entries(fields)) for (const x of [v].flat()) fd.append(k, x); await actions[name](fd).catch((e) => { if (e.message !== "went") throw e; }); return new URL(went.at(-1), "http://x").searchParams; };
  return { m, send, rows: () => m.rows.seoOpenFacts };
}
test("all answers are saved in one go, and a button on one row doesn't lose what was typed in the others", async () => {
  const a = question(), b = question({ status: "asked", askedAt: BEFORE }), c = question(), s = await server([a, b, c]);
  const said = await s.send("saveQuestions", { row: [a.id, b.id, c.id], [`a_${a.id}`]: "Two days", [`a_${b.id}`]: "", [`a_${c.id}`]: "", drop: c.id });
  assert.equal(said.get("ok"), "1 answer saved. Question left out. 1 question still needs an answer.");
  assert.deepEqual(s.rows().map((r) => [r.status, r.answer]), [["answered", "Two days"], ["asked", null], ["dropped", null]]);
  assert.equal((await s.send("saveQuestions", { restore: c.id })).get("ok"), "The question is back on the list. 2 questions still need an answer.");
  assert.equal((await s.send("saveQuestions", { row: [b.id], [`a_${b.id}`]: "" })).get("ok"), "Nothing changed.");
});
test("sent marks what is still open and nothing else; a question of another client or page is never touched", async () => {
  const a = question(), b = question({ answer: "Two days", status: "open" }), theirs = question({ clientId: OTHER }), s = await server([a, b, theirs]);
  assert.equal((await s.send("markQuestionsAsked", {})).get("ok"), "1 question marked as asked today."); assert.ok(s.rows()[0].askedAt); assert.deepEqual(s.rows().map((r) => r.status), ["asked", "open", "open"]);
  await s.send("saveQuestions", { row: [theirs.id, a.id], [`a_${theirs.id}`]: "Not mine", [`p_${a.id}`]: PAGE2 }); assert.deepEqual([s.rows()[2].answer, s.rows()[0].pageId], [null, null]);
  await s.send("saveQuestions", { row: [a.id], [`p_${a.id}`]: PAGE }); assert.equal(s.rows()[0].pageId, PAGE);
});
test("the same question is added once", async () => {
  const s = await server([question()]); assert.match((await s.send("addQuestion", { question: "how long does delivery  take?" })).get("error"), /already on the list/); assert.match((await s.send("addQuestion", { question: "Why" })).get("error"), /as a question/);
  assert.equal((await s.send("addQuestion", { question: "What is the smallest order?", pageId: PAGE })).get("ok"), "Question added."); assert.deepEqual([s.rows().length, s.rows()[1].pageId], [2, PAGE]);
});

// ─── The screen ─────────────────────────────────────────
const client = { id: C, name: "Garden & Co", contactName: "Asha" };
async function screen(facts, pages = [{ id: PAGE, url: "https://garden.example/hedges/", keyword: "hedges", title: null, brief: {} }], c = client) {
  const m = memoryDb({ seoPages: pages.map((p, i) => ({ primaryKeyword: p.keyword, clientId: C, sort: i, ...p })) });
  const s = load("components/client-questions.tsx", {
    ...parts, "@/lib/db": { db: m.db, ...m.columns }, "drizzle-orm": m.orm, "@/lib/client-questions": { clientQuestions: async () => facts }, "@/lib/client-question-rules": rules, "@/lib/dates": real("lib/dates.ts"), "@/lib/page-workbench-rules": real("lib/page-workbench-rules.ts"),
    "@/lib/queries": { findClient: async () => c, selectedClientId: async () => c?.id }, "@/lib/seo-pages": real("lib/seo-pages.ts"), "@/app/(app)/seo/sop-actions/actions": anything,
  }, { loose: true });
  return draw(await s.ClientQuestions({ searchParams: Promise.resolve({}) }));
}
test("one thing to do next: ask, then wait, then put the answers into the brief", async () => {
  const ask = words(await screen([question(), question({ status: "asked", askedAt: BEFORE })])); assert.match(ask, /Ask the client 2 questions/); assert.match(ask, /1 question in it was asked before/); assert.match(ask, /I sent it/);
  const wait = words(await screen([question({ status: "asked", askedAt: BEFORE })])); assert.match(wait, /Waiting for 1 answer/); assert.match(wait, /Asked on 10 Dec 2026/); assert.match(wait, /I asked again/);
  const brief = words(await screen([question({ pageId: PAGE, answer: "Two days", answeredAt: NOW })], [{ id: PAGE, url: "https://garden.example/hedges/", keyword: "hedges", title: null, brief: { writtenAt: "2026-12-15T00:00:00.000Z" } }])); assert.match(brief, /Put the answers into the page brief/); assert.match(brief, /\/hedges\//);
  assert.match(words(await screen([question({ answer: "Two days", answeredAt: NOW })])), /every question is answered/); assert.match(words(await screen([])), /No questions yet/);
});
test("each open question has one box, sorted by page; answered and left-out ones are behind a click", async () => {
  const t = await screen([question({ pageId: PAGE, question: "What does a visit cost?" }), question({ question: "How old is the business?" }), question({ answer: "Two days", answeredAt: NOW }), question({ status: "dropped", question: "Who is the owner?" })]);
  const boxes = all(t, (e) => e.type === "textarea" && !e.props.defaultValue); assert.equal(boxes.length, 2);
  const w = words(t); assert.ok(w.indexOf("How old is the business?") < w.indexOf("What does a visit cost?"), "first what is asked for all pages"); assert.match(w, /Answered · 1/); assert.match(w, /Left out · 1/); assert.ok(!/open fact|hidden quer/i.test(w));
});
