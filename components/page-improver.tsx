import { SEO_PAGE } from "@/lib/seo-pages";
import { adviceOf } from "@/lib/advice";
import { pageKeywords } from "@/lib/page-keywords";
import { mainKeywordLabel } from "@/lib/page-keyword-rules";
import { OutArrow } from "./move-arrow";
import { and, eq, inArray } from "drizzle-orm";
import { ChooseClient } from "@/components/choose-client";
import Link from "./client-link";
import { db, seoPages } from "@/lib/db";
import { FIELDS } from "@/lib/onpage/fields";
import { findClient, selectedClientId, one, type SP } from "@/lib/queries";
import { selectedRange, rangeQuery } from "@/lib/date-range";
import { prettyDate, prettyRange, today } from "@/lib/dates";
import { num } from "@/lib/format";
import { clientPage } from "@/lib/ctr-rewriter";
import { pageEvidence } from "@/lib/refresh-candidates";
import { savedPageAnalysis } from "@/lib/page-analysis";
import { coverageWord, type QueryCoverage } from "@/lib/page-analysis-rules";
import { ctrText, positionText } from "@/lib/seo-number-rules";
import { fairNote } from "@/lib/screen-number-rules";
import { checkedText, improvementPlan, type ImproveStep, type Waiting } from "@/lib/page-improve-rules";
import { pagePath, snippetChecks, usualRate } from "@/lib/page-workbench-rules";
import { knownAddress, pageWorkbench } from "@/lib/page-workbench";
import { newestDay, readBehind } from "@/lib/page-advice-rules";
import { pageDates } from "@/lib/page-dates";
import { linkPages } from "@/lib/internal-links";
import { frozenPages } from "@/lib/seo-safe";
import { freezeBlock, pageKeyOf, releaseWindows, urlVariants } from "@/lib/seo-safe-rules";
import { inspectUrl } from "@/lib/seo-sop";
import { analyseRefreshPage, createRefreshDraft } from "@/app/(app)/channels/actions";
import { PageHeader, Card, Empty, Flash, Badge, Fold, NextStepCard, Numbers, Table } from "./ui";
import { SubmitButton } from "./client-widgets";
import { DateToolbar } from "./date-toolbar";
import { PageAnalysisBody, analysisLine } from "./page-analysis-panel";
import { ChangesFold, ChecksFold, GoogleFold, LinksFold, ProblemsFold, TrackedFold } from "./page-workbench";
import { OpenFold } from "./open-fold";

const message = (e: unknown) => (e instanceof Error ? e.message : "Search Console could not be read.");
/** Why a step is there: three reasons, the rest behind a click. */
const Why = ({ list }: { list: string[] }) => <>
  {list.length === 1 ? <p className="why-one">{list[0]}</p> : <ul className="why">{list.slice(0, 3).map((w) => <li key={w}>{w}</li>)}</ul>}
  {list.length > 3 && <details className="why-more"><summary>{list.length - 3} more</summary><ul className="why">{list.slice(3).map((w) => <li key={w}>{w}</li>)}</ul></details>}
</>;

/** Search › Pages › Page workbench: one page, what to do for it next, and everything known about it behind a click. Every fix is saved as a draft for approval. */
export async function PageImprover({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams, c = await findClient(await selectedClientId(sp));
  const typed = one(sp.page) ?? "", keyword = (one(sp.keyword) ?? "").trim().slice(0, 200);
  const head = (actions?: React.ReactNode) => <PageHeader title={SEO_PAGE["page-improve"]} description={`${c ? `${c.name} · ` : ""}Nothing changes on the website until you approve it.`} actions={actions} />;
  if (!c) return <>{head()}<ChooseClient path="/seo/page-improve" why="Pick the client whose page you want to improve." /></>;
  let page = "";
  try { page = clientPage(c, typed); } catch (e) { return <>{head()}<Card><Empty title={typed ? "This address can't be opened here" : "Which page?"}>{typed && <p className="mb-3">{message(e)}</p>}<Link href={`/seo/pages?client=${c.id}`} className="btn-primary btn-sm">Choose a page</Link></Empty></Card></>; }
  page = await knownAddress(c.id, page);
  const { current, previous } = selectedRange(sp, 30), whole = `/seo/page-improve?${new URLSearchParams({ ...Object.fromEntries(rangeQuery(sp)), client: c.id, page })}`, here = keyword ? `${whole}&${new URLSearchParams({ keyword })}` : whole;
  const [read, analysis, w, advice, dates, pages, frozen, listed] = await Promise.all([
    c.gscSiteUrl ? pageEvidence(c, current, previous, page, keyword || undefined).then((e) => ({ e, error: null }), (err) => ({ e: null, error: message(err) })) : Promise.resolve({ e: null, error: null }),
    savedPageAnalysis(c.id, page), pageWorkbench(c, page), adviceOf(c.id), pageDates(c.id, page), linkPages(c), frozenPages(c.id),
    db.select({ id: seoPages.id }).from(seoPages).where(and(eq(seoPages.clientId, c.id), inArray(seoPages.url, urlVariants(page)))).limit(1),
  ]);
  const ev = read.e, own = (await pageKeywords(c.id, advice))(page), release = frozen.get(pageKeyOf(page));
  const same = (q: string) => q.toLowerCase() === keyword.toLowerCase(), rank = keyword ? w.ranks.find((r) => same(r.keyword)) : undefined, asked = keyword ? ev?.seen?.find((q) => same(q.query)) : undefined;
  const checks = snippetChecks(page, w.page), behind = readBehind(newestDay([dates.changed, analysis?.facts.changed]), dates.lastVisit);
  // An analysis from before the last change may name things that are solved by now.
  const outdated = analysis && dates.changed && dates.changed > analysis.at.slice(0, 10) ? dates.changed : null;
  const frozenFor = release && freezeBlock(release, "h1", "x", today()) ? { changed: release.changedOn, until: release.freezeUntil } : null;
  const label = (x: { field: keyof typeof FIELDS }) => ({ field: x.field, label: FIELDS[x.field].label });
  const at = (...status: string[]) => w.changes.filter((x) => status.includes(x.status)).map(label), waiting: Waiting = { approve: at("draft", "failed"), held: at("approved"), byHand: at("manual"), sent: at("queued"), draft: w.drafts.some((d) => d.waits) };
  const steps = improvementPlan({
    clientId: c.id, page, keyword: keyword || undefined, keywordPosition: rank?.current ?? asked?.position ?? null, keywordChange: rank?.change ?? null, keywordOut: !!keyword && !!advice.keyword(keyword),
    evidence: ev, analysis: outdated ? null : analysis, outdated, checks, openIssues: w.issues, linkIdeas: { in: w.linksIn.length, out: w.linksOut.length }, homepage: new URL(page).pathname.replace(/\/$/, "") === "",
    linkTo: ev?.linkTo?.filter((l) => !analysis?.coverage.some((q) => q.linked && q.owner === l.page)), here, behind, inspect: inspectUrl(c, page), frozen: frozenFor, schemaTool: listed.length > 0, waiting,
  });
  const fields = <><input type="hidden" name="channel" value="seo" /><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="returnTo" value={here} /><input type="hidden" name="range" value="custom" /><input type="hidden" name="start" value={current.start} /><input type="hidden" name="end" value={current.end} /><input type="hidden" name="page" value={page} /><input type="hidden" name="any" value="1" /><input type="hidden" name="keyword" value={keyword} /></>;
  const analyse = (text: string, className: string) => <form action={analyseRefreshPage}>{fields}<SubmitButton className={className} pendingText="Reading the page… (up to 2 min)">{text}</SubmitButton></form>;
  const refresh = (className: string, form?: string) => <form action={createRefreshDraft} id={form}>{fields}{form && <input type="hidden" name="choose" value="1" />}<input type="hidden" name="kind" value="refresh" /><SubmitButton className={className} pendingText="Writing the draft… (up to 2 min)">Write a refreshed draft</SubmitButton></form>;
  const go = (s: ImproveStep, className: string) => s.action === "analyse" ? analyse(analysis ? "Analyse again" : "Analyse page", className) : s.action === "refresh" ? (analysis ? <a href="#page-analysis" className={className}>Choose the edits</a> : refresh(className))
    : s.href!.startsWith("#") ? <a href={s.href} className={className}>{s.label}</a> : <Link href={s.href!} className={className} {...(s.href!.startsWith("https:") ? { target: "_blank", rel: "noreferrer" } : {})}>{s.label} <OutArrow /></Link>;
  const [first, ...rest] = steps, seen = ev ? ev.seen ?? ev.queries : [], answers = new Map<string, QueryCoverage>((analysis?.coverage ?? []).map((q) => [q.query.toLowerCase(), q])), usual = ev && usualRate(ev);
  const day = (d: Date | null | undefined) => (d ? prettyDate(d) : null), checked = checkedText({ page: day(w.index?.crawledAt), links: day(w.linkScanAt ? new Date(w.linkScanAt) : null), search: !!ev });
  const on = (q: { query: string; excluded?: boolean }) => { const a = answers.get(q.query.toLowerCase()); return q.excluded || a?.excluded ? <span className="text-slate-500">Left out in your keyword decisions</span> : !a ? <span className="text-slate-500">Not looked at</span> : a.owner ? <><Badge tone={a.linked ? "green" : "amber"}>{a.linked ? "Linked" : "Link to it"}</Badge><span className="block text-xs text-slate-500">Belongs to {pagePath(a.owner)}</span></> : <Badge tone={coverageWord(a).tone}>{coverageWord(a).text}</Badge>; };
  return <>
    {head(<div className="flex flex-wrap gap-2"><Link href={`/seo/pages?client=${c.id}`} className="btn btn-sm">All pages</Link>{ev && first?.id !== "analyse" && analyse(analysis ? "Analyse again" : "Analyse page", "btn btn-sm")}</div>)}
    <DateToolbar defaultDays={30} description="Searches and clicks" />
    <Flash sp={sp} />
    {!c.gscSiteUrl && <div role="note" className="setup-notice"><span><strong>Search Console isn&apos;t connected</strong>, so the searches and clicks of this page are unknown, not zero.</span><Link href={`/clients/${c.id}/edit#channels`}>Connect it</Link></div>}
    {read.error && <div role="note" className="setup-notice"><span><strong>Its searches and clicks can&apos;t be shown.</strong> {read.error}</span></div>}
    <Card className="mb-6">
      <a href={page} target="_blank" rel="noreferrer" className="link break-all font-semibold">{page.replace(/^https?:\/\//, "")}</a>
      <p className="mt-1 text-sm text-slate-600">{own ? <>{mainKeywordLabel(own)}: <strong>{own.keyword}</strong></> : <>No main keyword yet. <Link href={`/seo/review?client=${c.id}`} className="link">Choose it in Keyword Review</Link></>}</p>
      {keyword && !(own && same(own.keyword)) && <p className="mt-1 text-sm text-slate-600">Looking at: <strong>{keyword}</strong>{rank?.current != null ? ` · position ${rank.current.toFixed(1)} in the last 7 days` : asked ? ` · position ${positionText(asked.position, asked.impressions)}` : ""} · <Link href={whole} className="link">See the whole page</Link></p>}
      {ev && <div className="mt-5"><Numbers className="is-plain" cells={[
        { label: "Clicks", value: num(ev.clicks), cur: ev.prevClicks === null ? undefined : ev.clicks, prev: ev.prevClicks ?? undefined },
        { label: "Times shown", value: num(ev.impressions) },
        { label: "Click rate", value: ctrText(ev.ctr, ev.impressions), hint: usual ?? undefined },
        { label: "Average position", value: positionText(ev.position, ev.impressions) },
      ]} />{fairNote(ev.dates) && <p className="mt-3 text-xs text-slate-500">{fairNote(ev.dates)}</p>}</div>}
      {release && frozenFor && <p className="mt-4 text-sm text-slate-600">Changed on <strong>{prettyDate(release.changedOn)}</strong>. Its title, heading and text wait until {prettyDate(release.freezeUntil)}, so you can see what the change did. The result can be read from {prettyDate(releaseWindows(release.changedOn).readyOn)}.</p>}
    </Card>
    {first ? <NextStepCard title={first.title} action={go(first, "btn-primary")}><Why list={first.why} /></NextStepCard> : <Card className="mb-6"><p className="font-semibold">{checked.complete ? "Nothing to do for this page right now" : "Nothing found so far"}</p><p className="mt-1 text-sm text-slate-600">{checked.text}</p></Card>}
    {rest.length > 0 && <Card title="After that" className="mb-6" padded={false}><ol className="divide-y divide-slate-100">{rest.map((s) => <li key={s.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-4"><div className="min-w-0 grow basis-[20rem]"><p className="font-semibold">{s.title}</p><Why list={s.why} /></div><div className="shrink-0">{go(s, "btn btn-sm")}</div></li>)}</ol></Card>}
    <div className="fold-list mb-6">
      {seen.length > 0 && <Fold title="Searches it shows for" hint={`${seen.length} · first: “${seen[0].query}”`}>
        <div className="num-stack"><Table stack head={["Search", "Clicks", "Times shown", "Position", ...(analysis ? ["On the page"] : [])]} align={["left", "right", "right", "right", "left"]}>{seen.map((q) => <tr key={q.query}>
          <td><Link href={`${whole}&${new URLSearchParams({ keyword: q.query })}`} className="link">{q.query}</Link></td>
          <td data-label="Clicks" className="text-right tabular-nums">{num(q.clicks)}</td><td data-label="Times shown" className="text-right tabular-nums">{num(q.impressions)}</td><td data-label="Position" className="text-right tabular-nums">{positionText(q.position, q.impressions)}</td>
          {analysis && <td data-label="On the page">{on(q)}</td>}
        </tr>)}</Table></div>
        <p className="mt-3 text-xs text-slate-500">{prettyRange(ev!.dates.current)}. Choose a search to see what this page needs for it.</p>
      </Fold>}
      <ChecksFold c={c} page={page} here={here} w={w} checks={checks} pages={pages} />
      {analysis && <Fold id="page-analysis" title="Page analysis" hint={outdated ? `From before the change of ${prettyDate(outdated)}` : analysisLine(analysis)}><PageAnalysisBody a={analysis} form={ev ? "refresh-draft" : undefined} suggestions={ev?.suggestions} behind={!behind} searches={false}>{ev && refresh("btn-primary", "refresh-draft")}</PageAnalysisBody></Fold>}
      <LinksFold c={c} page={page} here={here} w={w} pages={pages} link={{ words: one(sp.words), target: one(sp.to) }} />
      <ProblemsFold c={c} page={page} here={here} w={w} />
      <GoogleFold c={c} page={page} here={here} w={w} />
      <TrackedFold c={c} page={page} here={here} w={w} />
      <ChangesFold c={c} page={page} here={here} w={w} />
    </div>
    <OpenFold />
  </>;
}
