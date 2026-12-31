import { SEO_PAGE } from "@/lib/seo-pages";
import { adviceOf } from "@/lib/advice";
import { pageKeywords } from "@/lib/page-keywords";
import { mainKeywordLabel } from "@/lib/page-keyword-rules";
import { OutArrow } from "./move-arrow";
import { and, desc, eq, sql } from "drizzle-orm";
import { ChooseClient } from "@/components/choose-client";
import Link from "./client-link";
import { db, contentIdeas, seoChanges, seoIssues } from "@/lib/db";
import { FIELDS } from "@/lib/onpage/fields";
import { findClient, selectedClientId, one, type SP } from "@/lib/queries";
import { selectedRange, rangeQuery } from "@/lib/date-range";
import { prettyDate, prettyRange } from "@/lib/dates";
import { clientPage } from "@/lib/ctr-rewriter";
import { pageEvidence } from "@/lib/refresh-candidates";
import { savedPageAnalysis } from "@/lib/page-analysis";
import { rankTable } from "@/lib/rank-tracker";
import { NOT_SHOWING, TOO_LITTLE, ctrText, positionText } from "@/lib/seo-number-rules";
import { improvementPlan } from "@/lib/page-improve-rules";
import { newestDay, readBehind } from "@/lib/page-advice-rules";
import { pageDates } from "@/lib/page-dates";
import { linkPages } from "@/lib/internal-links";
import { inspectUrl } from "@/lib/seo-sop";
import { analyseRefreshPage, createRefreshDraft } from "@/app/(app)/channels/actions";
import { PageHeader, Card, Empty, Flash, Badge } from "./ui";
import { SubmitButton } from "./client-widgets";
import { DateToolbar } from "./date-toolbar";
import { PageAnalysisPanel } from "./page-analysis-panel";
import { PageWorkbench } from "./page-workbench";

const TONE = { high: "red", medium: "amber", low: "gray" } as const;
const CHANGE_LABEL: Record<string, string> = { draft: "Waiting approval", approved: "Approved", queued: "Going live", live: "Live", manual: "To do by hand", failed: "Failed", verified: "Verified live", rejected: "Rejected", rolled_back: "Undone" };
const CHANGE_TONE: Record<string, "red" | "amber" | "gray" | "green" | "blue"> = { draft: "amber", approved: "blue", queued: "blue", live: "green", manual: "amber", failed: "red", verified: "green" };

/** Search › Pages › Page workbench: one page, everything about it (searches, rank, CTR, snippet, index status, links, problems, refresh), with every fix saved as a draft for approval. */
export async function PageImprover({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const c = await findClient(await selectedClientId(sp));
  const rawPage = one(sp.page) ?? "", keyword = (one(sp.keyword) ?? "").trim().slice(0, 200);
  const head = <PageHeader title={SEO_PAGE["page-improve"]} description="Everything about one page and what to do for it. Nothing changes on the website until you approve it." />;
  if (!c) return <>{head}<ChooseClient path="/seo/page-improve" why="Pick the client whose page you want to improve." /></>;
  let page = "";
  try { page = clientPage(c, rawPage); } catch { return <>{head}<Card><Empty title="Pick a page on this client's website"><Link href={`/seo/pages?client=${c.id}`} className="link">Open All pages</Link> and choose one.</Empty></Card></>; }
  const { current, previous } = selectedRange(sp, 30);
  const here = `/seo/page-improve?${new URLSearchParams({ ...Object.fromEntries(rangeQuery(sp)), client: c.id, page, ...(keyword ? { keyword } : {}) })}`;
  const [evidence, analysis, issues, ranks, drafts, changes, own, dates, pages] = await Promise.all([
    pageEvidence(c, current, previous, page, keyword || undefined).then((e) => ({ e, error: null as string | null }), (err) => ({ e: null, error: err instanceof Error ? err.message : "Search Console data is unavailable." })),
    savedPageAnalysis(c.id, page),
    db.select({ title: seoIssues.title, severity: seoIssues.severity }).from(seoIssues).where(and(eq(seoIssues.clientId, c.id), eq(seoIssues.url, page), eq(seoIssues.status, "open"))).limit(20),
    keyword ? rankTable(c.id) : Promise.resolve([]),
    db.select({ id: contentIdeas.id, title: contentIdeas.title, status: contentIdeas.status, createdAt: contentIdeas.createdAt }).from(contentIdeas).where(and(eq(contentIdeas.clientId, c.id), eq(contentIdeas.type, "refresh"), sql`${contentIdeas.data}->>'sourceUrl' = ${page}`)).orderBy(desc(contentIdeas.createdAt)).limit(5),
    db.select({ id: seoChanges.id, field: seoChanges.field, after: seoChanges.after, status: seoChanges.status, createdAt: seoChanges.createdAt }).from(seoChanges).where(and(eq(seoChanges.clientId, c.id), eq(seoChanges.url, page))).orderBy(desc(seoChanges.createdAt)).limit(10),
    adviceOf(c.id).then((a) => pageKeywords(c.id, a)).then((of) => of(page)),
    pageDates(c.id, page), linkPages(c),
  ]);
  const ev = evidence.e;
  const rank = ranks.find((r) => r.keyword.toLowerCase() === keyword.toLowerCase());
  const homepage = new URL(page).pathname.replace(/\/$/, "") === "";
  const behind = readBehind(newestDay([dates.changed, analysis?.facts.changed]), dates.lastVisit), linkTo = ev?.linkTo?.filter((l) => !analysis?.coverage.some((q) => q.linked && q.owner === l.page));
  const steps = ev ? improvementPlan({ clientId: c.id, page, keyword: keyword || undefined, keywordPosition: rank?.current ?? null, keywordChange: rank?.change ?? null, evidence: ev, analysis, openIssues: issues, homepage, linkTo, here, behind, inspect: inspectUrl(c, page) }) : [];
  const fields = <><input type="hidden" name="channel" value="seo" /><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="returnTo" value={here} /><input type="hidden" name="range" value="custom" /><input type="hidden" name="start" value={current.start} /><input type="hidden" name="end" value={current.end} /><input type="hidden" name="page" value={page} /><input type="hidden" name="any" value="1" /><input type="hidden" name="keyword" value={keyword} /></>;
  const analyseBtn = (primary: boolean) => <form action={analyseRefreshPage}>{fields}<SubmitButton className={primary ? "btn-primary btn-sm" : "btn btn-sm"} pendingText="Analysing page… (up to 2 min)">{analysis ? "Analyse again" : "Analyse page"}</SubmitButton></form>;
  const refreshBtn = (form?: string) => <form action={createRefreshDraft} id={form}>{fields}{analysis && <input type="hidden" name="choose" value="1" />}<input type="hidden" name="kind" value="refresh" /><SubmitButton className="btn-primary btn-sm" pendingText="Writing refreshed draft… (up to 2 min)">Create refresh draft</SubmitButton></form>;
  return <>
    <PageHeader title={SEO_PAGE["page-improve"]} description={`${c.name} · Searches, rank, click-through, snippet, index status, links and problems for one page, with fixes saved as drafts. Nothing goes live until it is approved.`} actions={<div className="flex flex-wrap gap-2"><Link href={`/seo/pages?client=${c.id}`} className="btn btn-sm">All pages</Link>{analyseBtn(!analysis)}</div>} />
    <DateToolbar defaultDays={30} compare={false} description="Search Console period used for this page" />
    <Flash sp={sp} />
    <Card className="mb-6">
      <a href={page} target="_blank" rel="noreferrer" className="link break-all font-semibold">{page.replace(/^https?:\/\//, "")}</a>
      <p className="mt-1 text-sm">{own ? <>{mainKeywordLabel(own)}: <strong>{own.keyword}</strong></> : <>No main keyword chosen yet</>}</p>
      {keyword && keyword.toLowerCase() !== own?.keyword.toLowerCase() && <p className="mt-1 text-sm">Search looked at: <strong>{keyword}</strong>{rank && (rank.current != null ? <> · position {rank.current.toFixed(1)}{rank.best != null && <> · best {rank.best}</>}</> : <> · {rank.state === "few" ? TOO_LITTLE : NOT_SHOWING}</>)}</p>}
      {ev ? <p className="mt-1 text-xs text-slate-500">{prettyRange(current)}: {ev.clicks} clicks{ev.prevClicks !== null && ` (was ${ev.prevClicks})`} · {ev.impressions} impressions · CTR {ctrText(ev.ctr, ev.impressions)} · position {positionText(ev.position, ev.impressions)}</p> : <p className="mt-1 text-xs text-amber-700">{evidence.error}</p>}
    </Card>
    {ev && (ev.seen ?? ev.queries).length > 0 && <Card title={`Searches this page shows for · ${(ev.seen ?? ev.queries).length}`} className="mb-6"><ul className="space-y-0.5 text-sm">{(ev.seen ?? ev.queries).map((q) => <li key={q.query}>{q.query} · position {positionText(q.position, q.impressions)} · {q.impressions} impressions · {q.clicks} clicks</li>)}</ul></Card>}
    <PageWorkbench c={c} page={page} here={here} pages={pages} link={{ words: one(sp.words), target: one(sp.to) }} evidence={ev ? { clicks: ev.clicks, impressions: ev.impressions, position: ev.position } : null} />
    {steps.length > 0 && <Card title="What to do" className="mb-6" padded={false}>
      <ol className="divide-y divide-slate-100">{steps.map((s, n) => <li key={s.id} className="flex flex-wrap items-start justify-between gap-3 p-5">
        <div className="min-w-0 grow basis-[20rem]"><p className="font-semibold">{n + 1}. {s.title} <Badge tone={TONE[s.priority]}>{s.priority}</Badge></p><ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-slate-600">{s.why.map((w) => <li key={w}>{w}</li>)}</ul></div>
        <div className="shrink-0">{s.action === "analyse" ? analyseBtn(true) : s.action === "refresh" ? analysis ? <a href="#page-analysis" className="btn btn-sm">Choose the edits</a> : refreshBtn() : <Link href={`${s.href}`} className="btn btn-sm" {...(s.href?.startsWith("https:") ? { target: "_blank", rel: "noreferrer" } : {})}>{s.label} <OutArrow /></Link>}</div>
      </li>)}</ol>
    </Card>}
    {changes.length > 0 && <Card title="Changes on this page" className="mb-6" actions={<Link href={`/seo/changes?client=${c.id}`} className="link text-sm">All changes →</Link>}><ul className="space-y-1.5 text-sm">{changes.map((x) => <li key={x.id} className="flex flex-wrap items-baseline gap-2"><Badge tone={CHANGE_TONE[x.status] ?? "gray"}>{CHANGE_LABEL[x.status] ?? x.status}</Badge><strong>{FIELDS[x.field]?.label ?? x.field}</strong><span className="min-w-0 flex-1 truncate text-slate-600">{x.field === "content" || x.field === "schema" ? "" : x.after}</span><span className="text-xs text-slate-500">{prettyDate(x.createdAt)}</span></li>)}</ul>{changes.some((x) => x.status === "draft") && <p className="mt-3 text-sm"><Link href="/inbox?tab=website" className="link">Approve waiting changes →</Link></p>}</Card>}
    {analysis && <div id="page-analysis" className="mb-6"><PageAnalysisPanel a={analysis} form={ev ? "refresh-draft" : undefined} suggestions={ev?.suggestions} behind={!behind} />{ev && <div className="mt-3">{refreshBtn("refresh-draft")}</div>}</div>}
    {drafts.length > 0 && <Card title="Refresh drafts for this page" className="mb-6"><ul className="space-y-1 text-sm">{drafts.map((d) => <li key={d.id}>{d.title} · <Badge tone={d.status === "done" ? "green" : "blue"}>{d.status === "done" ? "sent" : "draft"}</Badge> · {prettyDate(d.createdAt)} · <Link href={`/seo/content-refresh?client=${c.id}#refresh-drafts`} className="link">Review in Content refresh <OutArrow /></Link></li>)}</ul></Card>}
  </>;
}
