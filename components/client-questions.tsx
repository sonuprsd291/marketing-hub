import Link from "./client-link";
import { asc, eq } from "drizzle-orm";
import { db, seoPages, type Client } from "@/lib/db";
import { clientQuestions } from "@/lib/client-questions";
import { answersSince, isUnanswered, questionsMessage, questionState, type Question } from "@/lib/client-question-rules";
import { indiaDay, prettyDate } from "@/lib/dates";
import { pagePath } from "@/lib/page-workbench-rules";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { SEO_PAGE } from "@/lib/seo-pages";
import { addQuestion, markQuestionsAsked, saveQuestions } from "@/app/(app)/seo/sop-actions/actions";
import { CopyText } from "./channel-tools";
import { ChooseClient } from "./choose-client";
import { SubmitButton } from "./client-widgets";
import { OpenFold } from "./open-fold";
import { Can } from "./permissions";
import { Select } from "./select";
import { Card, Empty, Field, Flash, Fold, NextStepCard, PageHeader } from "./ui";

const here = "/seo/facts", day = (d: Date) => prettyDate(indiaDay(d)), some = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
type Pages = { id: string; name: string }[];

/** Everything about a question that is rarely changed: its words, its page and where the website already says it. */
function More({ q, pages }: { q: Question; pages: Pages }) {
  return <>
    <Field label="Question" hint="As the client reads it in the message."><input name={`q_${q.id}`} defaultValue={q.question} maxLength={300} className="input" /></Field>
    <label className="block"><span className="label">For</span><Select name={`p_${q.id}`} defaultValue={q.pageId ?? ""} className="input"><option value="">All pages</option>{pages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></label>
    <Field label="Already on the website" hint="Optional. Full web address of a page that shows the answer."><input name={`u_${q.id}`} type="url" defaultValue={q.sourceUrl ?? ""} placeholder="https://" className="input" /></Field>
  </>;
}

/** The questions still open, page by page. All answers are typed in one go, the way they come back from the client. */
function Unanswered({ c, open, pages }: { c: Client; open: Question[]; pages: Pages }) {
  const groups = [{ id: null as string | null, name: "All pages" }, ...pages].map((p) => ({ ...p, qs: open.filter((q) => q.pageId === p.id) })).filter((g) => g.qs.length);
  return <Card title="Type in the answers" id="answers"><form action={saveQuestions} className="space-y-6"><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="back" value={here} />
    <p className="field-note is-row">In the client&apos;s own words. Leave a box empty while you wait for its answer.</p>
    {groups.map((g) => <section key={g.id ?? "all"} className="space-y-4">
      <h3 className="flex flex-wrap items-baseline gap-x-3 text-sm font-semibold">{g.name}{g.id && <Link href={`/seo/briefs?client=${c.id}&page=${g.id}`} className="link text-sm font-normal">Page brief</Link>}</h3>
      {g.qs.map((q) => <div key={q.id} className="grid items-start gap-x-6 gap-y-2 text-sm md:grid-cols-2"><input type="hidden" name="row" value={q.id} />
        <div><label htmlFor={`a_${q.id}`}>{q.question}</label><p className="text-slate-500">{q.askedAt ? `Asked on ${day(q.askedAt)}` : "Not asked yet"}</p></div>
        <div><textarea id={`a_${q.id}`} name={`a_${q.id}`} rows={1} maxLength={1000} className="input w-full [field-sizing:content]" />
          <details className="mt-1"><summary>Change or leave out</summary><div className="space-y-3 py-2"><More q={q} pages={pages} /><SubmitButton name="drop" value={q.id} className="btn btn-sm" pendingText="Saving…">Leave this question out</SubmitButton></div></details></div>
      </div>)}
    </section>)}
    <SubmitButton className="btn-primary" pendingText="Saving…">Save</SubmitButton>
  </form></Card>;
}

/** Facts only the client can confirm: one message to send, one place for the answers, and where the answers go next. */
export async function ClientQuestions({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams, c = await findClient(await selectedClientId(sp)), what = "Facts only the client can confirm, asked in one message. Their answers go into the page briefs, so nothing on the website is a guess.";
  if (!c) return <><PageHeader title={SEO_PAGE.facts} description={what} /><ChooseClient path={here} why="The questions are kept per client." /></>;
  const [all, rows] = await Promise.all([clientQuestions(c.id), db.select({ id: seoPages.id, url: seoPages.url, keyword: seoPages.primaryKeyword, title: seoPages.title, brief: seoPages.brief }).from(seoPages).where(eq(seoPages.clientId, c.id)).orderBy(asc(seoPages.sort))]);
  const pages: Pages = rows.map((p) => ({ id: p.id, name: p.url ? pagePath(p.url) : `New page: ${p.keyword ?? p.title ?? "no keyword yet"}` })), nameOf = new Map(pages.map((p) => [p.id, p.name]));
  const open = all.filter(isUnanswered), asked = open.filter((q) => questionState(q) === "asked"), answered = all.filter((q) => questionState(q) === "answered").reverse(), dropped = all.filter((q) => questionState(q) === "dropped");
  const reminder = asked.length > 0 && asked.length === open.length, last = asked.map((q) => q.askedAt).filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0];
  const message = questionsMessage(c, open, reminder), behind = rows.filter((p) => answersSince(all, p).length);
  const hidden = <><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="back" value={here} /></>;
  return <><OpenFold />
    <PageHeader title={SEO_PAGE.facts} description={<>{c.name} · {what}</>} actions={all.length > 0 && <Can permission="edit_content"><a href="#add-question" className="btn btn-sm">Add a question</a></Can>} />
    <Flash sp={sp} />
    {open.length > 0 ? <NextStepCard title={reminder ? `Waiting for ${some(open.length, "answer")}` : `Ask the client ${some(open.length, "question")}`} action={<div className="flex flex-wrap gap-2"><CopyText text={message} label={reminder ? "Copy a reminder" : "Copy the message"} className="btn-primary" />
        <form action={markQuestionsAsked}>{hidden}<SubmitButton className="btn" pendingText="Saving…">{reminder ? "I asked again" : "I sent it"}</SubmitButton></form></div>}>
        {reminder ? `Asked on ${last ? day(last) : "an earlier day"}. Type the answers in below, or send a reminder.` : `One message with everything you need to know. Send it by WhatsApp or e-mail.${asked.length ? ` ${some(asked.length, "question")} in it ${asked.length === 1 ? "was" : "were"} asked before.` : ""}`}
      </NextStepCard>
      : behind.length > 0 ? <NextStepCard title={`Put the answers into ${behind.length === 1 ? "the page brief" : `${behind.length} page briefs`}`} action={<Link href={`/seo/briefs?client=${c.id}&page=${behind[0].id}`} className="btn-primary">Open the brief →</Link>}>
        The client answered after {behind.length === 1 ? "this brief was" : "these briefs were"} written: {behind.slice(0, 5).map((p) => nameOf.get(p.id)).join(", ")}{behind.length > 5 ? ` and ${behind.length - 5} more` : ""}. Write {behind.length === 1 ? "it" : "them"} again to use the answers.
      </NextStepCard>
      : all.length > 0 && <p className="mb-5 text-sm text-slate-600">Nothing to ask right now: {answered.length ? "every question is answered." : "every question was left out."}</p>}
    {!all.length && <Card><Empty title="No questions yet">Add what only the client knows, such as prices, minimum order, delivery times or certificates. A buyer question you place as “Ask the client” in <Link href={`/seo/briefs?client=${c.id}&tab=queries`} className="link">{SEO_PAGE.briefs}</Link> lands here too.</Empty></Card>}
    {open.length > 0 && <Unanswered c={c} open={open} pages={pages} />}
    <div className="fold-list">
      {open.length > 0 && <Fold title="Read the message" hint="What the client gets"><p className="whitespace-pre-wrap text-sm">{message}</p></Fold>}
      {answered.length > 0 && <Fold title={`Answered · ${answered.length}`} hint="Used in the page briefs"><ul className="divide-y divide-slate-100">{answered.map((q) => <li key={q.id} className="py-3 text-sm first:pt-0 last:pb-0">
        <p className="font-medium">{q.question}</p><p className="mt-1 whitespace-pre-wrap">{q.answer}</p>
        <p className="mt-1 text-slate-500">{[q.answeredAt && `Answered on ${day(q.answeredAt)}`, q.pageId ? nameOf.get(q.pageId) : "All pages"].filter(Boolean).join(" · ")}{q.sourceUrl && <> · <a href={q.sourceUrl} target="_blank" rel="noreferrer" className="link">Shown on the website</a></>}</p>
        <Can permission="edit_content"><details className="mt-1"><summary>Change</summary><form action={saveQuestions} className="space-y-3 py-2">{hidden}<input type="hidden" name="row" value={q.id} />
          <Field label="Answer" hint="Empty the box to ask it again."><textarea name={`a_${q.id}`} rows={2} maxLength={1000} defaultValue={q.answer ?? ""} className="input w-full [field-sizing:content]" /></Field><More q={q} pages={pages} />
          <SubmitButton className="btn btn-sm" pendingText="Saving…">Save</SubmitButton></form></details></Can>
      </li>)}</ul></Fold>}
      {dropped.length > 0 && <Fold title={`Left out · ${dropped.length}`} hint="Nobody has to answer these"><form action={saveQuestions}>{hidden}<ul className="divide-y divide-slate-100">{dropped.map((q) => <li key={q.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm first:pt-0 last:pb-0"><span className="min-w-0 flex-1">{q.question}</span><SubmitButton name="restore" value={q.id} className="btn btn-sm" pendingText="…">Ask it after all</SubmitButton></li>)}</ul></form></Fold>}
      <Can permission="edit_content"><Fold id="add-question" title="Add a question" open={!all.length}><form action={addQuestion} className="max-w-2xl space-y-4">{hidden}
        <Field label="Question" hint="One question they can answer with a fact."><input name="question" required minLength={5} maxLength={300} placeholder="For example: How long does delivery take?" className="input" /></Field>
        <label className="block"><span className="label">For</span><Select name="pageId" defaultValue="" className="input"><option value="">All pages</option>{pages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></label>
        <SubmitButton className="btn-primary" pendingText="Adding…">Add question</SubmitButton></form></Fold></Can>
    </div>
  </>;
}
