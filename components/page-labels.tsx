import Link from "./client-link";
import type { Client } from "@/lib/db";
import { indiaDay, prettyDate } from "@/lib/dates";
import { count, num } from "@/lib/format";
import { pagePath } from "@/lib/page-workbench-rules";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { inWords, labelNext, nodesIn, toDraft, type LabelRow } from "@/lib/schema-plan";
import { SEO_PAGE } from "@/lib/seo-pages";
import { pageLabels, workbook } from "@/lib/seo-sop";
import { PAGE_TYPE_LABEL, type PageType } from "@/lib/seo-sop-keywords";
import { HUB, types } from "@/lib/seo-sop-site";
import type { Ticks } from "@/lib/seo-sop-steps";
import { platformOf } from "@/lib/website-type";
import * as A from "@/app/(app)/seo/sop-actions/actions";
import { ChooseClient } from "./choose-client";
import { SubmitButton } from "./client-widgets";
import { OpenFold } from "./open-fold";
import { Can } from "./permissions";
import { Card, Flash, Fold, NextStepCard, PageHeader } from "./ui";

const here = "/seo/schema", day = (d: string | Date) => prettyDate(indiaDay(new Date(d)));
const row = "flex flex-wrap items-start justify-between gap-x-6 gap-y-2 py-3 first:pt-0 last:pb-0";
const Out = ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href} target="_blank" rel="noreferrer" className="link break-all">{children} ↗</a>;
const Ids = ({ c }: { c: Client }) => <><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="back" value={here} /></>;
const first = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
/** Labels the Hub never writes itself, and where they come from instead. */
const ONLY_THERE: Record<string, string> = { Product: "The product needs its real price and stock, so the shop has to print it: switch product data on in the theme or the SEO plugin.", Organization: "The business: draft it under “One entity” on the AI search page, with the links to its official profiles." };

function PageButton({ c, r, action, label, pending }: { c: Client; r: LabelRow; action: (fd: FormData) => Promise<void>; label: string; pending: string }) {
  return <Can permission="edit_content"><form action={action}><Ids c={c} /><input type="hidden" name="pageId" value={r.page.id} /><SubmitButton className="btn btn-sm" pendingText={pending}>{label}</SubmitButton></form></Can>;
}
/** One line per page: its address, what is said about it and one button. The rest of a long list waits behind a click. */
function Rows({ rows, say, button }: { rows: LabelRow[]; say: (r: LabelRow) => React.ReactNode; button?: (r: LabelRow) => React.ReactNode }) {
  const SHOWN = 20, line = (r: LabelRow) => <li key={r.page.id} className={row}><div className="min-w-0 flex-1 basis-64"><p><Out href={r.page.url}>{pagePath(r.page.url)}</Out> <span className="text-slate-500">{PAGE_TYPE_LABEL[r.page.pageType as PageType]}</span></p><div className="mt-0.5 text-slate-600">{say(r)}</div></div>{button?.(r)}</li>;
  return <><ul className="divide-y divide-slate-100 text-sm">{rows.slice(0, SHOWN).map(line)}</ul>{rows.length > SHOWN && <details className="mt-3"><summary>{num(rows.length - SHOWN)} more</summary><ul className="divide-y divide-slate-100 pt-3 text-sm">{rows.slice(SHOWN).map(line)}</ul></details>}</>;
}

/** What each page tells Google about itself: what is wrong with it, what is missing, and what the Hub can add. */
export async function PageLabels({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams, c = await findClient(await selectedClientId(sp)), what = "Hidden labels that tell Google what a page is: a service, an article, questions and answers.";
  if (!c) return <><PageHeader title={SEO_PAGE.schema} description={what} /><ChooseClient path={here} why="The pages of each client are checked on their own." /></>;
  const w = await workbook(c.id), rows = await pageLabels(c, w), tested = (w.wf.ticks as Ticks)["schema.rich_results"], real = w.wf.audits.realReviews as { at: string; by: string } | null | undefined;
  const wrong = rows.filter((r) => r.wrong.length), add = rows.filter(toDraft), only = rows.filter((r) => r.byHand.length), waiting = rows.filter((r) => r.waiting), unread = rows.filter((r) => r.read === "no"), failed = rows.filter((r) => r.read === "failed");
  const good = rows.filter((r) => r.read === "yes" && !r.wrong.length && !r.adds.length && !r.byHand.length && !r.waiting), read = rows.filter((r) => r.read === "yes"), oldest = read.map((r) => r.page.audit.readAt!).sort()[0];
  const next = labelNext(rows, !!tested), rated = wrong.some((r) => r.wrong.some((f) => f.kind === "rating")), shop = platformOf(c.websiteType) === "shopify";
  const readAll = (primary: boolean, label: string) => <Can permission="edit_content"><form action={A.readAllPages}><Ids c={c} /><SubmitButton className={primary ? "btn-primary" : "btn"} pendingText="Reading pages…">{label}</SubmitButton></form></Can>;
  const draftAll = (primary: boolean, label: string) => <Can permission="edit_content"><form action={A.proposeAllSchema}><Ids c={c} /><SubmitButton className={primary ? "btn-primary" : "btn btn-sm"} pendingText="Reading and drafting…">{label}</SubmitButton></form></Can>;
  const byHand = (r: LabelRow) => r.waiting?.status === "manual" || r.waiting?.status === "queued";
  const approvals = `/inbox?tab=website&client=${c.id}`, kinds = [...new Map(rows.filter((r) => r.have.length).map((r) => [r.page.pageType, r])).values()].slice(0, 3);
  return <><OpenFold />
    <PageHeader title={SEO_PAGE.schema} description={<>{c.name} · {what}</>} actions={rows.length && next?.kind !== "read" ? readAll(false, "Read the pages again") : undefined} />
    <Flash sp={sp} />
    {next && <NextStepCard title={next.title} action={next.kind === "pages" ? <Link href={`/seo/review?client=${c.id}`} className="btn-primary">Open {SEO_PAGE.review} →</Link> : next.kind === "read" ? readAll(true, "Read the pages")
      : next.kind === "add" ? draftAll(true, add.length === 1 ? "Draft it" : "Draft them")
      : next.kind === "approve" ? <Link href={approvals} className="btn-primary">Open Approvals →</Link> : <a href={next.kind === "test" ? "#test" : "#wrong"} className="btn-primary">Show me</a>}>{next.text}</NextStepCard>}
    {read.length > 0 && <p className="text-sm text-slate-600">{!next && `Every label is in place on ${count(good.length, "page")}. `}{count(read.length, "page")} of your Keyword Review read{oldest ? `, the oldest reading is from ${day(oldest)}` : ""}.</p>}
    {rows.length > 0 && unread.length < rows.length && <div className="fold-list is-close">
      {wrong.length > 0 && <Fold id="wrong" title="Wrong on the page" open hint={count(wrong.length, "page")}>
        <p className="mb-4 text-sm text-slate-600">The Hub can&apos;t change these: {shop ? "the shop's theme or an app prints them" : "the website's theme or a plugin prints them"}. Correct them there, then read the page again.</p>
        {rated && <div className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-y border-slate-100 py-3 text-sm"><p className="min-w-0 flex-1 basis-64 text-slate-600">Ratings nobody can see can cost the site its stars in Google. Did real customers write them, and can visitors see them on the page?</p><Can permission="edit_content"><form action={A.markReviewsReal}><Ids c={c} /><input type="hidden" name="on" value="1" /><SubmitButton className="btn btn-sm" confirm={`Ratings won't be listed as wrong for ${c.name} any more. Are they from real customers, and shown on the page?`} pendingText="Saving…">Yes, they are real</SubmitButton></form></Can></div>}
        <Rows rows={wrong} say={(r) => <ul className="space-y-0.5">{r.wrong.map((f, i) => <li key={i} className={f.severity === "high" ? "text-red-700" : ""}>{f.text}{f.from && f.from !== HUB ? ` Printed by ${f.from}.` : f.from === HUB ? " The Hub added this one: undo it in History & results." : ""}</li>)}</ul>} button={(r) => <PageButton c={c} r={r} action={A.readPage} label="Read again" pending="Reading…" />} /></Fold>}
      {add.length > 0 && <Fold id="missing" title="Missing, and the Hub can add it" open hint={count(add.length, "page")}>{add.length > 1 && next?.kind !== "add" && <div className="mb-4">{draftAll(false, `Draft all ${add.length}`)}</div>}<Rows rows={add} say={(r) => `${first(inWords(r.adds))}.`} button={(r) => <PageButton c={c} r={r} action={A.proposeSchema} label="Draft it" pending="Drafting…" />} /></Fold>}
      {waiting.length > 0 && <Fold title="On the way" hint={count(waiting.length, "page")}><Rows rows={waiting} say={(r) => ({ draft: "Waits for your approval.", failed: "Did not reach the website. Try again in Approvals.", manual: "Approved. Someone has to put it on the website by hand." } as Partial<Record<string, string>>)[r.waiting!.status] ?? "Approved, not live yet."} />
        <p className="mt-4 flex flex-wrap gap-x-5 gap-y-1 border-t border-slate-100 pt-4 text-sm">{waiting.some((r) => !byHand(r)) && next?.kind !== "approve" && <Link href={approvals} className="link">Open Approvals →</Link>}{waiting.some(byHand) && <Link href={`/seo/changes?client=${c.id}`} className="link">See the code to put in →</Link>}</p></Fold>}
      {only.length > 0 && <Fold title="Missing, and only the website can add it" hint={count(only.length, "page")}><Rows rows={only} say={(r) => r.byHand.map((t) => ONLY_THERE[t] ?? `${first(inWords([t]))}.`).join(" ")} button={(r) => (r.byHand.includes("Organization") ? <Link href={`/seo/ai-search?client=${c.id}`} className="btn btn-sm">{SEO_PAGE["ai-search"]} →</Link> : undefined)} /></Fold>}
      {failed.length > 0 && <Fold title="Couldn't be read" hint={count(failed.length, "page")}><Rows rows={failed} say={(r) => `${r.page.audit.error ?? `The page answered HTTP ${r.page.audit.http ?? "nothing"}`}`.replace(/\.?$/, ".")} button={(r) => <PageButton c={c} r={r} action={A.readPage} label="Read again" pending="Reading…" />} /></Fold>}
      {unread.length > 0 && <Fold title="Not read yet" hint={count(unread.length, "page")}><Rows rows={unread} say={() => "New in the Keyword Review."} button={(r) => <PageButton c={c} r={r} action={A.readPage} label="Read it" pending="Reading…" />} /></Fold>}
      {good.length > 0 && <Fold title="In order" hint={count(good.length, "page")}><Rows rows={good} say={(r) => <>{r.have.length ? `${r.have.join(", ")}.` : "Nothing is needed on this kind of page."}{r.added && ` The Hub added ${inWords(nodesIn(r.added.after).flatMap(types))} on ${day(r.added.appliedAt ?? r.added.verifiedAt!)}.`}</>} /></Fold>}
    </div>}
    {kinds.length > 0 && <Card id="test" className="mt-6" title="Test it with Google"><div className={`${row} text-sm`}><div className="min-w-0 flex-1 basis-72 space-y-1"><p className="text-slate-600">Google&apos;s own test shows whether it can use the labels. Try one page of each kind after a change.</p>
      <p className="flex flex-wrap gap-x-4">{kinds.map((r) => <Out key={r.page.id} href={`https://search.google.com/test/rich-results?url=${encodeURIComponent(r.page.url)}`}>{pagePath(r.page.url)}</Out>)}</p>{tested && <p className="text-emerald-700">✓ Tested by {tested.by} on {day(tested.at)}</p>}</div>
      <Can permission="edit_content"><form action={A.tickItem}><Ids c={c} /><input type="hidden" name="key" value="schema.rich_results" /><input type="hidden" name="on" value={tested ? "0" : "1"} /><SubmitButton className="btn btn-sm" pendingText="Saving…">{tested ? "Test again" : "I tested, all fine"}</SubmitButton></form></Can></div>
      {real && <div className={`${row} mt-3 border-t border-slate-100 text-sm`}><p className="min-w-0 flex-1 basis-72 text-slate-600">Ratings are not checked: {real.by} said on {day(real.at)} that the reviews are real.</p><Can permission="edit_content"><form action={A.markReviewsReal}><Ids c={c} /><input type="hidden" name="on" value="0" /><SubmitButton className="btn btn-sm" pendingText="Saving…">Check ratings again</SubmitButton></form></Can></div>}</Card>}
  </>;
}
