import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db, seoOpenFacts } from "./db";
import { changesTo, cleanQuestion, isUnanswered, type Question, type QuestionEdit } from "./client-question-rules";

/** A client's questions, oldest first. */
export const clientQuestions = (clientId: string) => db.select().from(seoOpenFacts).where(eq(seoOpenFacts.clientId, clientId)).orderBy(asc(seoOpenFacts.createdAt), asc(seoOpenFacts.id));

/** Adds a question once: the same words are not asked twice. */
export async function addQuestion(clientId: string, question: string, pageId: string | null) {
  const q = cleanQuestion(question);
  if (q.length < 5) throw new Error("Write what you need to know as a question.");
  if ((await clientQuestions(clientId)).some((x) => x.question.toLowerCase() === q.toLowerCase())) throw new Error("This question is already on the list.");
  await db.insert(seoOpenFacts).values({ clientId, question: q, pageId });
}

/** Saves what really changed. Says whether anything did, and whether a new answer came in. */
export async function saveQuestion(clientId: string, q: Question, edit: QuestionEdit) {
  const set = changesTo(q, edit);
  if (!Object.keys(set).length) return { changed: false, answered: false };
  await db.update(seoOpenFacts).set(set).where(and(eq(seoOpenFacts.id, q.id), eq(seoOpenFacts.clientId, clientId)));
  return { changed: true, answered: !!set.answer };
}

/** The message with everything still open was sent: all of it is asked as of today. */
export async function markAsked(clientId: string) {
  const ids = (await clientQuestions(clientId)).filter(isUnanswered).map((q) => q.id);
  if (ids.length) await db.update(seoOpenFacts).set({ status: "asked", askedAt: new Date() }).where(and(eq(seoOpenFacts.clientId, clientId), inArray(seoOpenFacts.id, ids)));
  return ids.length;
}
