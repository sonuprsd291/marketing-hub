/** Client questions: facts only the client can confirm. One message asks them all, and an answer closes its question. No server imports. */
export type QuestionState = "open" | "asked" | "answered" | "dropped";
type Saved = { status: string; answer: string | null; askedAt: Date | null };
export type Question = Saved & { id: string; question: string; pageId: string | null; sourceUrl: string | null; answeredAt: Date | null };

/** The state a question is really in. Answers saved earlier under "Open" or "Asked" are answers all the same. */
export const questionState = (q: Saved): QuestionState => (q.status === "dropped" ? "dropped" : q.answer?.trim() ? "answered" : q.status === "asked" || q.askedAt ? "asked" : "open");
export const isUnanswered = (q: Saved) => ["open", "asked"].includes(questionState(q));

export type QuestionEdit = { question?: string; pageId?: string | null; answer?: string; sourceUrl?: string; /** Left out: nobody needs to answer it. */ drop?: boolean; /** Asked after all. */ restore?: boolean };
export const cleanQuestion = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 300);
/** What a save changes. An answer closes the question, and taking the answer away opens it again. */
export function changesTo(q: Question, e: QuestionEdit, now = new Date()) {
  const out: Partial<Omit<Question, "id">> = {}, text = e.question === undefined ? q.question : cleanQuestion(e.question), page = e.sourceUrl?.trim().slice(0, 500), answer = e.answer === undefined ? q.answer : e.answer.trim().slice(0, 1000) || null;
  if (text.length >= 5 && text !== q.question) out.question = text;
  if (e.pageId !== undefined && e.pageId !== q.pageId) out.pageId = e.pageId;
  if (page !== undefined && (page || null) !== q.sourceUrl && (!page || /^https?:\/\/\S+$/.test(page))) out.sourceUrl = page || null;
  if (answer !== q.answer) { out.answer = answer; out.answeredAt = answer ? now : null; }
  const status = e.drop || (q.status === "dropped" && !e.restore) ? "dropped" : questionState({ status: "open", answer, askedAt: q.askedAt });
  if (status !== q.status) out.status = status;
  return out;
}

/** The one message that asks for everything still open. */
export function questionsMessage(c: { name: string; contactName?: string | null }, open: { question: string }[], reminder = false) {
  return [`Hi ${c.contactName?.trim() || `${c.name} team`},`, "", reminder ? "A short reminder: to finish the website pages we are working on, we still need a few facts from you. Please answer what you can:" : "To finish the website pages we are working on, we need a few facts from you. We only publish what you confirm, so please answer what you can:", "", ...open.map((q, i) => `${i + 1}. ${q.question}`), "", "If something should not be published (for example prices), just say so.", "", "Thank you!"].join("\n");
}

/** Answers for a page's brief: its own first, then those for every page. What was asked about another page comes last and says so. */
export function answersFor(qs: Question[], pageId: string, nameOf: (pageId: string) => string) {
  const done = qs.filter((q) => questionState(q) === "answered"), say = (q: Question) => `${q.question} ${q.answer!.trim()}`;
  return { own: [...done.filter((q) => q.pageId === pageId), ...done.filter((q) => !q.pageId)].map(say), others: done.filter((q) => q.pageId && q.pageId !== pageId).map((q) => `(About ${nameOf(q.pageId!)}) ${say(q)}`) };
}
/** Answers that came in after the page's brief was written, so the brief doesn't use them yet. */
export const answersSince = (qs: Question[], page: { id: string; brief: unknown }) => {
  const written = Date.parse(String((page.brief as { writtenAt?: string } | null)?.writtenAt ?? ""));
  return Number.isNaN(written) ? [] : qs.filter((q) => q.pageId === page.id && questionState(q) === "answered" && !!q.answeredAt && q.answeredAt.getTime() > written);
};
