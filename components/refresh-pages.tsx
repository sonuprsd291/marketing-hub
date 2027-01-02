import Link from "./client-link";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { db, contentIdeas, seoChanges, type Client, type ContentIdea, type SeoChange } from "@/lib/db";
import { ideaProblems } from "@/lib/advice";
import type { AdviceHit } from "@/lib/advice-rules";
import { channelCondition } from "@/lib/channel-data";
import { selectedRange, rangeQuery } from "@/lib/date-range";
import { indiaDay, prettyDate } from "@/lib/dates";
import { num } from "@/lib/format";
import { linkPages } from "@/lib/internal-links";
import { analysisEdits, savedPageAnalysis, type PageAnalysis } from "@/lib/page-analysis";
import { pageDates } from "@/lib/page-dates";
import { pagePath } from "@/lib/page-workbench-rules";
import { activeClients, findClient, one, selectedClientId, type SP } from "@/lib/queries";
import { refreshCandidates, type RefreshCandidate } from "@/lib/refresh-candidates";
import { dismissedPages } from "@/lib/refresh-dismissed";
import { askedFor, askedWhere, canSend, hasText, nothingToRefresh, pageAnchor, sortTexts, textEdits, textPage, whyShort, worthRefreshing } from "@/lib/refresh-list-rules";
import { isFinished } from "@/lib/idea-queue-rules";
import { fairNote } from "@/lib/screen-number-rules";
import { ctrText, enoughData, positionText } from "@/lib/seo-number-rules";
import { measuredResult } from "@/lib/seo-outcome-math";
import { SEO_PAGE } from "@/lib/seo-pages";
import { pageKeyOf } from "@/lib/seo-safe-rules";
import { isConfigured } from "@/lib/settings";
import { parsePlan } from "@/lib/onpage/blocks";
import { analyseRefreshPage, createRefreshDraft, deleteChannelDraft, dismissRefreshPages, draftChannelArticle, saveChannelArticle, updateChannelWork } from "@/app/(app)/channels/actions";
import { sendRefreshToApprovals } from "@/app/(app)/onpage/actions";
import { ChooseClient } from "./choose-client";
import { CopyText } from "./channel-tools";
import { DateToolbar } from "./date-toolbar";
import { IdeaOpened } from "./idea-opened";
import { OutArrow } from "./move-arrow";
import { EditTicks, PageAnalysisBody } from "./page-analysis-panel";
import { Can } from "./permissions";
import { RefreshBlocksDraft } from "./refresh-blocks";
import { RuleProblems } from "./rule-problems";
import { Select } from "./select";
import { SubmitButton } from "./client-widgets";
import { OpenFold } from "./open-fold";
import { STATUS } from "./onpage";
import { Badge, Card, Field, Flash, Fold, NextStepCard, PageHeader, Table } from "./ui";

/** How many pages are listed. The next ones move up when these are done or dismissed. */
const SHOWN = 10;
const READING = "Reading the page… (up to 2 min)", WRITING = "Writing the new text… (up to 2 min)";
/** A text sent on that still has to go live: its page isn't listed for a second one. */
const ON_ITS_WAY: SeoChange["status"][] = ["draft", "approved", "queued", "manual", "failed"];
/** A text sent on that can still be changed here and sent again. */
const CHANGEABLE: SeoChange["status"][] = ["draft", "failed", "manual", "rejected", "rolled_back"];
type Forms = { c: Client; here: string; hidden: React.ReactNode };
type Job = { page: string; item?: RefreshCandidate; note?: ContentIdea; analysis?: PageAnalysis; outdated?: string };

/** The day alone, in India. */
const day = (d: Date | string) => prettyDate(indiaDay(new Date(d)));
const figures = (i: RefreshCandidate) => [`${num(i.clicks)} ${i.clicks === 1 ? "click" : "clicks"}${i.prevClicks === null ? "" : ` (was ${num(i.prevClicks)})`}`, `shown ${num(i.impressions)} times`, ...(enoughData(i.impressions) ? [`click rate ${ctrText(i.ctr, i.impressions)}`, `position ${positionText(i.position, i.impressions)}`] : ["too little data for a click rate or a position"])].join(" · ");
const workbench = (c: Client, page: string) => `/seo/page-improve?${new URLSearchParams({ client: c.id, page })}`;

/** What somebody asked for and what the numbers suggest; with an analysis, its edits too. */
const wishes = ({ note, item }: Job) => [...(note ? [askedFor(note)] : []), ...textEdits(item?.suggestions ?? [])];
const edits = (j: Job) => (j.analysis ? analysisEdits(j.analysis, wishes(j)) : wishes(j));
/** Read in full, and nothing in its text has to change. */
const isFine = (j: Job) => !!j.analysis?.ai && !edits(j).length;

/** One page: why it is listed, the edits to choose from, then the button that writes the new text. */
function PageJob({ c, here, hidden, job }: Forms & { job: Job }) {
  const { page, item, note, analysis } = job, id = pageAnchor(page), form = `write-${id}`, own = wishes(job), fine = isFine(job);
  const about = analysis?.findings.filter((f) => f.area === "search").map((f) => f.text) ?? [], shut = about.find((t) => /noindex/.test(t)), snippet = about.filter((t) => t !== shut);
  const fields = <>{hidden}<input type="hidden" name="returnTo" value={`${here}#${id}`} /><input type="hidden" name="page" value={page} />{note && <input type="hidden" name="note" value={note.id} />}{!item && <input type="hidden" name="any" value="1" />}</>;
  const write = <form action={createRefreshDraft} id={form}>{fields}{(analysis || own.length > 0) && <input type="hidden" name="choose" value="1" />}<input type="hidden" name="kind" value="refresh" /><SubmitButton className={analysis ? "btn-primary" : "btn"} pendingText={WRITING}>Write the new text</SubmitButton></form>;
  const body = <div className="space-y-4 text-sm">
    <p className="text-slate-600">{item ? `${figures(item)} · ` : ""}<a href={page} target="_blank" rel="noreferrer" className="link">Open the page</a> · <Link href={workbench(c, page)} className="link">Everything about it</Link></p>
    {note && <p>{askedWhere(note)}. What was asked for is the first edit below.</p>}
    {note && item && <p>{whyShort(item)}.</p>}
    {item?.target && <p>It holds {item.target.main ? "a main" : "a tracked"} keyword: “{item.target.keyword}”.</p>}
    {(item?.lowRate || snippet.length > 0) && <p>{[item?.lowRate, ...snippet].filter(Boolean).join(" ")} <Link href={`/seo/ctr-rewriter?${new URLSearchParams({ client: c.id, page })}`} className="link">Write a new title and description</Link></p>}
    {shut && <p className="text-amber-700">{shut} New text won&apos;t help until that is solved.</p>}
    {job.outdated && <p className="text-amber-700">The last analysis is from before the change of {prettyDate(job.outdated)}, so analyse it again.</p>}
    {analysis ? <PageAnalysisBody a={analysis} form={form} suggestions={own}>{write}</PageAnalysisBody> : own.length > 0 && <div><h4 className="mb-2 font-semibold">Edits for the new text. Untick what you don&apos;t want.</h4><EditTicks form={form} edits={own} /></div>}
    {!analysis?.coverage.length && !!item?.queries.length && <details><summary>Its searches · {item.queries.length}</summary><div className="num-stack"><Table stack head={["Search", "Clicks", "Times shown", "Position"]} align={["left", "right", "right", "right"]}>{item.queries.map((q) => <tr key={q.query}>
      <td>{q.query}</td><td data-label="Clicks" className="text-right tabular-nums">{num(q.clicks)}</td><td data-label="Times shown" className="text-right tabular-nums">{num(q.impressions)}</td><td data-label="Position" className="text-right tabular-nums">{positionText(q.position, q.impressions)}</td>
    </tr>)}</Table></div></details>}
    <Can permission="edit_content"><div className="flex flex-wrap items-center gap-2">
      <form action={analyseRefreshPage}>{fields}<input type="hidden" name="stay" value="1" /><SubmitButton className={analysis ? "btn btn-sm" : "btn-primary"} pendingText={READING}>{analysis ? "Analyse again" : "Analyse page"}</SubmitButton></form>
      {!analysis && write}
      <form action={dismissRefreshPages}>{fields}<input type="hidden" name="action" value="one" /><SubmitButton className={analysis ? "btn btn-sm" : "btn"}>Dismiss</SubmitButton></form>
    </div></Can>
  </div>;
  return <Fold id={id} title={pagePath(page)} hint={fine ? `Read on ${day(analysis!.at)}: its text needs no change` : note ? "Asked for" : item && whyShort(item)}>{note ? <IdeaOpened id={note.id}>{body}</IdeaOpened> : body}</Fold>;
}

/** A new text in full: read it, change it, send it to Approvals. `sent`: it was sent before, so sending replaces that one. */
function TextEditor({ c, here, hidden, idea, hits, sent = false }: Forms & { idea: ContentIdea; hits?: AdviceHit[]; sent?: boolean }) {
  const back = `${here}#refresh-${idea.id}`, article = typeof idea.data.article === "string" ? idea.data.article : "", blocks = idea.data.blocks as Parameters<typeof RefreshBlocksDraft>[0]["data"] | undefined, page = textPage(idea);
  const fields = <>{hidden}<input type="hidden" name="id" value={idea.id} /><input type="hidden" name="returnTo" value={here} /></>;
  return <div className="space-y-4 text-sm">
    {page && <p className="text-slate-600"><a href={page} target="_blank" rel="noreferrer" className="link">Open the page</a> · <Link href={workbench(c, page)} className="link">Everything about it</Link></p>}
    <RuleProblems hits={hits} />
    {parsePlan(blocks?.plan) ? <RefreshBlocksDraft id={idea.id} clientId={c.id} data={blocks!} back={back} article={article} sent={sent} /> : <>
      {typeof idea.data.blockNote === "string" && <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">{idea.data.blockNote} Once approved, this becomes a task to copy the text into the page by hand, so its design stays as it is.</p>}
      {!canSend(idea) && <p className="text-amber-700">This text is not finished, so it can&apos;t be sent yet.</p>}
      <form action={saveChannelArticle} className="space-y-3">{hidden}<input type="hidden" name="id" value={idea.id} /><input type="hidden" name="returnTo" value={back} /><input type="hidden" name="back" value={back} /><input type="hidden" name="stay" value="1" />
        <Field label="Title" hint="Up to 180 characters."><input name="title" required maxLength={180} className="input" defaultValue={idea.title} /></Field>
        <Field label="New text" hint="Plain text. ## starts a heading, - a bullet, and ** goes on both sides of a bold word."><textarea name="article" required className="input article-editor" rows={14} defaultValue={article} /></Field>
        <div className="flex flex-wrap gap-2"><SubmitButton className="btn-primary" formAction={sendRefreshToApprovals} pendingText="Saving…">{sent ? "Send again" : "Send to Approvals"}</SubmitButton><SubmitButton className="btn" pendingText="Saving…">Save only</SubmitButton><CopyText text={article} label="Copy text" /></div>
      </form>
    </>}
    {!sent && <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
      <form action={updateChannelWork}>{fields}<input type="hidden" name="status" value="dismissed" /><SubmitButton className="btn btn-sm">Dismiss</SubmitButton></form>
      <form action={deleteChannelDraft}>{fields}<SubmitButton permission="delete_content" className="btn-danger btn-sm" confirm="Delete this text permanently?">Delete</SubmitButton></form>
    </div>}
  </div>;
}

/** One text that was sent on or marked done: where it stands, and what it brought once that is measured. */
function SentText({ idea, change, name, ...f }: Forms & { idea: ContentIdea; change?: Pick<SeoChange, "status" | "appliedAt" | "applied">; name: string }) {
  const s = change?.status, again = !!s && CHANGEABLE.includes(s) && hasText(idea), result = measuredResult(change?.applied ?? {}) ?? measuredResult(idea.data), draft = (idea.data.sentTo as { url?: unknown } | undefined)?.url, at = (k: string) => (typeof idea.data[k] === "string" ? String(idea.data[k]) : null);
  const live = change?.appliedAt && (s === "live" || s === "verified") ? change.appliedAt : null, when = live ? `live since ${day(live)}` : s ? `sent on ${day(at("sentToApprovalsAt") ?? idea.createdAt)}` : at("doneAt") ? `on ${day(at("doneAt")!)}` : "";
  return <li id={again ? undefined : `refresh-${idea.id}`} className="py-3 first:pt-0 last:pb-0">
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm"><strong>{name}</strong><Badge tone={s ? STATUS[s].tone : "gray"}>{s ? STATUS[s].label : draft ? "Draft on the website" : "Done"}</Badge>{when && <span className="text-slate-500">{when}</span>}
      {s === "draft" ? <Link href={`/inbox?tab=website&client=${f.c.id}`} className="link">Open Approvals</Link> : s && <Link href={`/seo/changes?client=${f.c.id}&status=all`} className="link">Open History</Link>}{typeof draft === "string" && <a href={draft} target="_blank" rel="noreferrer" className="link">Open the website draft <OutArrow /></a>}</div>
    {result && <p className="mt-1 text-sm"><span className={result.verdict === "improved" ? "trend-good" : result.verdict === "worse" ? "trend-bad" : ""}>{result.label}</span>: {result.text}.</p>}
    {again && <details id={`refresh-${idea.id}`} className="mt-1"><summary>Change the text and send it again</summary><TextEditor {...f} idea={idea} sent /></details>}
  </li>;
}

/** Any other page: the Hub reads it, or a person pastes its text. `note`: what was asked for, when that has no page of its own. */
function AnotherPage({ c, here, hidden, pages, note, only }: Forms & { pages: string[]; note?: ContentIdea; /** There is nothing else to do on this screen. */ only?: boolean }) {
  const choose = (id: string, name: string, value = "") => <Select id={id} name={name} required searchable allowCustom searchPlaceholder="Search pages or paste an address" defaultValue={value} menuLabel="Page" className="input w-full"><option value="">Choose a page</option>{value && !pages.includes(value) && <option value={value}>{pagePath(value)}</option>}{pages.map((p) => <option key={p} value={p}>{pagePath(p)}</option>)}</Select>;
  const asked = note ? textPage(note) : "";
  return <Can permission="edit_content"><Fold id="another-page" title={c.gscSiteUrl ? "Refresh another page" : "Refresh a page"} hint={c.gscSiteUrl ? "Choose any page, or paste its text yourself" : "Paste its text and say what to improve"} open={!!note || only}><div className={c.gscSiteUrl ? "grid gap-8 lg:grid-cols-2" : ""}>
    {c.gscSiteUrl && <form action={analyseRefreshPage} className="space-y-4">{hidden}<input type="hidden" name="returnTo" value={`${here}#another-page`} /><input type="hidden" name="any" value="1" /><input type="hidden" name="toWorkbench" value="1" />
      <h3 className="text-sm font-semibold">Choose a page</h3>
      <div><label htmlFor="any-page" className="label">Page</label>{choose("any-page", "page", asked)}</div>
      <Field label="Main search" hint="Optional. The search this page should win."><input name="keyword" maxLength={200} className="input" /></Field>
      <div className="flex flex-wrap gap-2"><SubmitButton className="btn-primary" pendingText={READING}>Analyse page</SubmitButton><SubmitButton className="btn" formAction={createRefreshDraft} pendingText={WRITING}>Write the new text</SubmitButton></div>
    </form>}
    <form action={draftChannelArticle} className="space-y-4">{hidden}<input type="hidden" name="returnTo" value={`${here}#another-page`} /><input type="hidden" name="kind" value="refresh" />{note && <input type="hidden" name="note" value={note.id} />}
      <h3 className="text-sm font-semibold">{c.gscSiteUrl ? "Or paste its text, when the Hub can't read the page" : "Paste the text of the page"}</h3>
      <div><label htmlFor="hand-page" className="label">Page</label>{choose("hand-page", "sourceUrl", asked)}</div>
      <Field label="Title" hint="What the page is about. Up to 180 characters."><input name="title" required maxLength={180} defaultValue={note?.title} className="input" /></Field>
      <Field label="Searches it should win" hint="Up to 12, separated by commas. The first one matters most."><input name="keywords" defaultValue={note?.keywords.join(", ")} className="input" /></Field>
      <Field label="Its text now, and what to improve" hint="Add facts the AI may use. It must not invent any."><textarea name="brief" rows={6} required minLength={10} defaultValue={note?.brief ?? ""} className="input" /></Field>
      <SubmitButton className={c.gscSiteUrl ? "btn" : "btn-primary"} pendingText={WRITING}>Write the new text</SubmitButton>
    </form>
  </div></Fold></Can>;
}

/** Without a client: where a new text waits to be read. */
async function AllClients() {
  const rows = await db.select().from(contentIdeas).where(and(eq(contentIdeas.type, "refresh"), channelCondition("seo"), inArray(contentIdeas.status, ["new", "approved"]))).orderBy(desc(contentIdeas.createdAt)).limit(500);
  const waiting = (await activeClients()).map((c) => ({ c, read: sortTexts(rows.filter((i) => i.clientId === c.id)).read })).filter((x) => x.read.length);
  return <><ChooseClient path="/seo/content-refresh" why="Pages that could do better are found for one client at a time." />
    {waiting.length > 0 && <Card title="New texts to read" className="mt-5" padded={false}><Table head={["Client", "To read", "Waiting since"]}>{waiting.map(({ c, read }) => <tr key={c.id}><td><Link href={`/seo/content-refresh?client=${c.id}`} className="link">{c.name}</Link></td><td>{read.length}</td><td>{day(read.reduce((a, i) => (i.createdAt < a ? i.createdAt : a), read[0].createdAt))}</td></tr>)}</Table></Card>}</>;
}

/** Search › Pages › Pages to refresh: pages that already rank and could do better with new text. Every text is a draft until it is approved. */
export async function RefreshPages({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams, c = await findClient(await selectedClientId(sp));
  const head = <PageHeader title={SEO_PAGE["content-refresh"]} description={`${c ? `${c.name} · ` : ""}Pages that already rank and could do better with new text. Nothing changes on the website until you approve it.`} />;
  if (!c) return <>{head}<AllClients /></>;
  const { current, previous } = selectedRange(sp, 30), here = `/seo/content-refresh?${new URLSearchParams({ ...Object.fromEntries(rangeQuery(sp)), client: c.id })}`, asked = one(sp.brief) ?? "", wanted = /^[0-9a-f-]{36}$/i.test(asked) ? asked : null;
  const gone = await dismissedPages(c.id);
  const [ready, pages, r, rows] = await Promise.all([
    isConfigured.ai(), linkPages(c), c.gscSiteUrl ? refreshCandidates(c, current, previous, 50, gone) : null,
    db.select().from(contentIdeas).where(and(eq(contentIdeas.clientId, c.id), channelCondition("seo"), or(eq(contentIdeas.type, "refresh"), and(eq(contentIdeas.status, "approved"), sql`${contentIdeas.data}->>'tool' = 'refresh'`), wanted ? eq(contentIdeas.id, wanted) : undefined))).orderBy(desc(contentIdeas.createdAt)).limit(200),
  ]);
  const texts = sortTexts(rows), idOf = (i: ContentIdea) => (typeof i.data.changeId === "string" ? i.data.changeId : ""), ids = texts.sent.map(idOf).filter(Boolean);
  const [hits, changes] = await Promise.all([ideaProblems(texts.read), ids.length ? db.select({ id: seoChanges.id, status: seoChanges.status, appliedAt: seoChanges.appliedAt, applied: seoChanges.applied }).from(seoChanges).where(inArray(seoChanges.id, ids)) : []]);
  const byId = new Map(changes.map((x) => [x.id, x])), changeOf = (i: ContentIdea) => byId.get(idOf(i));
  // The idea or note somebody opened this page for comes first, also one that isn't on the list by itself.
  const opened = rows.find((i) => i.id === wanted && !hasText(i) && !isFinished(i)), notes = opened ? [opened, ...texts.asked.filter((i) => i !== opened)] : texts.asked;
  const onTheWay = new Set([...texts.read, ...texts.sent.filter((i) => { const ch = changeOf(i); return !!ch && ON_ITS_WAY.includes(ch.status); })].map((i) => pageKeyOf(textPage(i))));
  const all = r?.items ?? [], found = all.filter((i) => !onTheWay.has(pageKeyOf(i.page))), worth = found.filter(worthRefreshing), titles = found.filter((i) => i.why === "ctr"), wide = found.filter((i) => i.why === "site");
  const named = c.gscSiteUrl ? notes.filter((n) => textPage(n)) : [], keys = new Set(named.map((n) => pageKeyOf(textPage(n)))), listed = worth.filter((i) => !keys.has(pageKeyOf(i.page)));
  const jobs: Job[] = await Promise.all([...named.map((note) => ({ page: textPage(note), note, item: found.find((i) => pageKeyOf(i.page) === pageKeyOf(textPage(note))) })), ...listed.slice(0, SHOWN).map((item) => ({ page: item.page, item }))].map(async (j): Promise<Job> => {
    const analysis = await savedPageAnalysis(c.id, j.page), { changed } = analysis ? await pageDates(c.id, j.page) : { changed: null };
    return analysis && changed && changed > analysis.at.slice(0, 10) ? { ...j, outdated: changed } : { ...j, analysis: analysis ?? undefined };
  }));
  const hidden = <><input type="hidden" name="channel" value="seo" /><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="range" value="custom" /><input type="hidden" name="start" value={current.start} /><input type="hidden" name="end" value={current.end} /></>;
  const forms: Forms = { c, here, hidden }, text = texts.read.find(canSend), first = jobs.find((j) => !isFine(j)), name = (i: ContentIdea) => (textPage(i) ? pagePath(textPage(i)) : i.title), written = (i: ContentIdea) => `Written on ${day(i.createdAt)}${i.data.automation === true ? " by the autopilot" : ""}`;
  const loose = opened && !jobs.some((j) => j.note === opened) ? opened : c.gscSiteUrl ? undefined : notes[0], ticks = first?.analysis ? edits(first).length : 0;
  const empty = r && !r.error ? nothingToRefresh({ noData: r.noData, judged: r.judged, dismissed: r.dismissed, resting: r.resting, titles: titles.length, wide: wide.length, waiting: all.length - found.length }) : null, more = listed.length - SHOWN, note = r?.dates ? fairNote(r.dates) : null;
  return <>
    {head}
    {c.gscSiteUrl && <DateToolbar defaultDays={30} description="Searches and clicks" />}
    <Flash sp={sp} />
    {!c.gscSiteUrl && <div role="note" className="setup-notice"><span><strong>Search Console isn&apos;t connected</strong>, so the Hub can&apos;t see which pages could do better.</span><Link href={`/clients/${c.id}/edit#channels`}>Connect it</Link></div>}
    {r?.error && <div role="note" className="setup-notice"><span><strong>The list can&apos;t be made.</strong> {r.error}</span></div>}
    {r?.notice && <div role="note" className="setup-notice"><span><strong>Low click rates are not judged now.</strong> {r.notice}</span></div>}
    {!ready && <div role="note" className="setup-notice"><span><strong>The AI isn&apos;t set up</strong>, so it can&apos;t write a new text.</span><Link href="/settings?tab=ai">Set it up</Link></div>}
    {text ? <NextStepCard title={`Read the new text for ${name(text)}`} action={<a href={`#refresh-${text.id}`} className="btn-primary">Read it</a>}>{written(text)}. Change what you like, then send it to Approvals.</NextStepCard>
      : first ? <NextStepCard title={`Refresh ${pagePath(first.page)}`} action={<a href={`#${pageAnchor(first.page)}`} className="btn-primary">{ticks ? "Choose the edits" : "Start with this page"}</a>}>{first.note ? `${askedWhere(first.note)}.` : `${whyShort(first.item!)}.`} {ticks ? `${ticks} ${ticks === 1 ? "edit is" : "edits are"} ready to choose from.` : `Analyse it ${first.analysis ? "again, because the AI hasn't read it yet" : "first: the Hub reads the page and says what is missing"}.`}</NextStepCard>
      : jobs.length ? <Card className="mb-6"><p className="font-semibold">The listed pages need no new text</p><p className="mt-1 text-sm text-slate-600">The Hub read them and found nothing to change. Dismiss them{more > 0 ? ", and the next ones move up" : " to clear the list"}.</p></Card>
      : empty && <Card className="mb-6"><p className="font-semibold">{empty.title}</p><p className="mt-1 text-sm text-slate-600">{empty.text}</p></Card>}
    {texts.read.length > 0 && <section id="refresh-drafts" aria-labelledby="refresh-read" className="mb-8"><h2 id="refresh-read" className="text-base font-semibold">New texts to read</h2>
      <div className="fold-list is-close">{texts.read.map((i) => <Fold key={i.id} id={`refresh-${i.id}`} title={name(i)} hint={`${canSend(i) ? written(i) : "Not finished"}${hits.has(i.id) ? " · breaks a rule of this client" : ""}`}><TextEditor {...forms} idea={i} hits={hits.get(i.id)} /></Fold>)}</div></section>}
    {jobs.length > 0 && <section aria-labelledby="refresh-list" className="mb-8"><div className="flex flex-wrap items-end justify-between gap-2">
      <div><h2 id="refresh-list" className="text-base font-semibold">Pages worth a new text</h2><p className="text-sm text-slate-500">{note ?? "The most to gain comes first."}</p></div>
      {listed.length > 1 && <form action={dismissRefreshPages}>{hidden}<input type="hidden" name="returnTo" value={here} /><input type="hidden" name="action" value="all" />{listed.map((i) => <input key={i.page} type="hidden" name="listed" value={i.page} />)}<SubmitButton className="btn btn-sm" confirm={`Dismiss all ${listed.length} pages${more > 0 ? `, also the ${more} not shown` : ""}? They are hidden here, and the weekly autopilot skips them, until you bring them back.`}>Dismiss all {listed.length}</SubmitButton></form>}</div>
      <div className="fold-list is-close">{jobs.map((j) => <PageJob key={j.page} {...forms} job={j} />)}</div>
      {more > 0 && <p className="mt-3 text-sm text-slate-500">{more} more {more === 1 ? "page moves" : "pages move"} up when these are done or dismissed.</p>}</section>}
    {(titles.length > 0 || (wide.length > 0 && jobs.length > 0)) && <div className="mb-6 space-y-1 text-sm text-slate-600">
      {titles.length > 0 && <p>{titles.length} {titles.length === 1 ? "page is" : "pages are"} shown often but clicked rarely. {titles.length === 1 ? "It needs" : "They need"} a new title, not new text. <Link href={`/seo/ctr-rewriter?client=${c.id}`} className="link">Write {titles.length === 1 ? "it" : "them"} in Titles &amp; descriptions</Link></p>}
      {wide.length > 0 && jobs.length > 0 && <p>{wide.length} {wide.length === 1 ? "page" : "pages"} fell by about as much as the whole site, so new text won&apos;t bring those clicks back. <Link href={`/seo/performance?client=${c.id}`} className="link">See what happened</Link></p>}
    </div>}
    <div className="fold-list mb-6">
      <AnotherPage {...forms} pages={pages} note={loose} only={!c.gscSiteUrl && !texts.read.length} />
      {texts.sent.length > 0 && <Fold title="Sent or finished" hint={`${texts.sent.length} · what happened to each text, and what it brought`}>
        <ul className="divide-y divide-slate-100">{texts.sent.slice(0, 30).map((i) => <SentText key={i.id} {...forms} idea={i} change={changeOf(i)} name={name(i)} />)}</ul>
        {texts.sent.length > 30 && <p className="mt-3 text-sm text-slate-500">The newest 30 are shown. Older ones are in <Link href={`/seo/changes?client=${c.id}&status=all`} className="link">History &amp; results</Link>.</p>}
      </Fold>}
      {gone.size + texts.dismissed.length > 0 && <Fold title="Dismissed" hint={`${gone.size + texts.dismissed.length} · hidden here and skipped by the weekly autopilot`}>
        {texts.dismissed.length > 0 && <ul className="mb-4 space-y-2 text-sm">{texts.dismissed.map((i) => <li key={i.id} className="flex flex-wrap items-center justify-between gap-2"><span>{hasText(i) ? "New text for" : "Request for"} {name(i)}</span><form action={updateChannelWork}>{hidden}<input type="hidden" name="id" value={i.id} /><input type="hidden" name="returnTo" value={here} /><SubmitButton name="status" value="new" className="btn btn-sm">Bring back</SubmitButton></form></li>)}</ul>}
        {gone.size > 0 && <><ul className="space-y-2 text-sm">{[...gone].slice(-50).reverse().map((p) => <li key={p} className="flex flex-wrap items-center justify-between gap-2"><span className="break-all">{pagePath(p)}</span><form action={dismissRefreshPages}>{hidden}<input type="hidden" name="returnTo" value={here} /><input type="hidden" name="page" value={p} /><SubmitButton name="action" value="restore" className="btn btn-sm">Bring back</SubmitButton></form></li>)}</ul>
          {gone.size > 1 && <form action={dismissRefreshPages} className="mt-4">{hidden}<input type="hidden" name="returnTo" value={here} /><SubmitButton name="action" value="restore" className="btn">Bring back all {gone.size} pages</SubmitButton></form>}</>}
      </Fold>}
    </div>
    <OpenFold />
  </>;
}
