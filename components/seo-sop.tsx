import { Select } from "@/components/select";
import { Fragment } from "react";
import { mainKeywordLabel } from "@/lib/page-keyword-rules";
import { OutArrow } from "./move-arrow";
import Link from "@/components/client-link";
import { ChooseClient } from "@/components/choose-client";
import { PageHeader, Card, Table, Empty, Badge, Flash, Tabs, NextStepCard } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { ScrollHere } from "@/components/scroll-here";
import { Can } from "@/components/permissions";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { num, cn } from "@/lib/format";
import type { Client, SeoPage, SeoRelease } from "@/lib/db";
import { workbook, sopFacts, inspectUrl, indexRows, aiHistory, SHEET_TABS, type Workbook, type PageAudit, type Brief, type IndexingState, type HealthResult, savedLlms, asHidden, profileState, profileClashes } from "@/lib/seo-sop";
import { platformOf } from "@/lib/website-type";
import { REQUEST_LABEL, REQUEST_LISTS, requestList } from "@/lib/index-request-rules";
import { stepStates, currentStep, phaseStates, nextAction, countText, BRIEF_TAB_STEP as TAB_STEP, type StepState, type StepKey, type SopStep, type Ticks } from "@/lib/seo-sop-steps";
import {
  SOP_INTENT_LABEL, ACTION_LABEL, PAGE_TYPE_LABEL, PAGE_STATUS_LABEL,
  reviewVerdict, workOrderKey, type SopIntent, type PageType, type PageAction, 
} from "@/lib/seo-sop-keywords";
import { QUERY_TYPES, QUERY_TYPE_LABEL, QUERY_SOURCE_LABEL, PLACEMENT_LABEL, typeCoverage, passed, type Check, type QuerySource } from "@/lib/seo-sop-content";
import { riskFor, pageNumbers, type PageNumbers, type ReleaseResult } from "@/lib/seo-safe";
import { compareSearches, FREEZE_DAYS, isFrozen, moveText, pageKeyOf, releaseWindows } from "@/lib/seo-safe-rules";
import { daysAgo, today } from "@/lib/dates";
import { ownAreas } from "@/lib/area-rules";
import { ASSISTANTS, ASSISTANT_LABEL, aiPrompts, afterPublishChecks, AI_CRAWLERS, type CrawlerAccess, type LlmsAudit } from "@/lib/seo-sop-site";
import { FIELDS } from "@/lib/onpage/fields";
import { PROFILE_FIELDS, missingProfile, type ProfileKey } from "@/lib/business-profile";
import { profileKey } from "@/lib/seo-profile-rules";
import { SEO_PAGE } from "@/lib/seo-pages";
import { pageList } from "@/lib/page-list";
import { loadMap } from "@/lib/seo-map";
import { loadResearch } from "@/lib/seo-research";
import { KeywordResearch } from "@/components/research-screen";
import { requireUser } from "@/lib/auth";
import { isSpamResult, spamState, SPAM_SAYS, type SpamPageRow } from "@/lib/spam-rules";
import { KeywordMap } from "@/components/keyword-map";
import { enoughData, positionText, sumVolumes } from "@/lib/seo-number-rules";
import * as A from "@/app/(app)/seo/sop-actions/actions";

type Sp = Record<string, string | string[] | undefined>;
const s1 = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const short = (u: string | null | undefined) => { if (!u) return ""; try { const x = new URL(u); return x.pathname === "/" ? x.hostname : decodeURIComponent(x.pathname); } catch { return u; } };
const decoded = (u: string) => { try { return decodeURI(u); } catch { return u; } };
const opts = <T extends string>(labels: Record<T, string>, empty?: string) => <>{empty !== undefined && <option value="">{empty}</option>}{(Object.entries(labels) as [T, string][]).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</>;
const q = (c: Client, extra: Record<string, string> = {}) => `?${new URLSearchParams({ client: c.id, ...extra })}`;
const sel = "inline-select";
const input = "input";

/** Hidden fields every SOP form sends. */
function Hidden({ c, back, hash }: { c: Client; back: string; hash?: string }) {
  return <><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="back" value={back} />{hash && <input type="hidden" name="hash" value={hash} />}</>;
}

async function load(sp: Sp) {
  const c = await findClient(await selectedClientId(sp));
  if (!c) return null;
  const w = await workbook(c.id);
  const states = stepStates(await sopFacts(c, w), w.wf.ticks as Ticks);
  return { c, w, states };
}
function pick(title: string, path: string, why: string) {
  return <><PageHeader title={title} description={why} /><ChooseClient path={path} why={why} /></>;
}

const niceDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
/** The page's freeze, if it changed in the last four weeks. */
const frozenOf = (w: Workbook) => { const m = new Map(w.releases.filter((r) => isFrozen(r, today())).map((r) => [r.key, r])); return (p: SeoPage) => (p.url ? m.get(pageKeyOf(p.url)) ?? null : null); };
const VERDICT_BADGE: Record<string, ["green" | "red" | "gray", string]> = { improved: ["green", "Better"], worse: ["red", "Worse"], no_change: ["gray", "No clear change"], not_enough_data: ["gray", "Too little data"] };

const stepHref = (c: Client, st: SopStep) => `${st.href}${st.href.includes("?") ? "&" : "?"}client=${c.id}`;

/** The one thing to do next for this client. */
export function NextCard({ c, states }: { c: Client; states: StepState[] }) {
  // Without Search Console most steps have nothing to read, so connecting comes before step 1.
  if (!c.gscSiteUrl) return <NextStepCard label="Do this first" title={`Connect ${c.websiteType ? "Search Console" : "the website and Search Console"}`} action={<Can permission="manage_clients"><Link href={`/clients/${c.id}/edit#channels`} className="btn-primary">Connect →</Link></Can>}>Clicks, rankings, indexing and most of the to-do list need {c.websiteType ? "it" : "them"}.</NextStepCard>;
  const next = nextAction(states);
  if (!next) return <section className="mb-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-900">Every step is done for {c.name}. Send the monthly report, then start again with next month&apos;s pages.</section>;
  return <NextStepCard label={`Do this next · ${next.phase.title}`} title={next.label} action={<Link href={stepHref(c, next.step)} className="btn-primary">Start →</Link>}>
    {next.item && <>{next.item.label}. <span className="text-slate-500">{next.item.detail}</span></>}
  </NextStepCard>;
}

/** One step's checklist: ticked by the Hub when it can see the answer, otherwise by a person. */
export function StepChecklist({ c, state, back, compact = false }: { c: Client; state: StepState; back: string; compact?: boolean }) {
  return <ul className={cn("space-y-1.5 text-sm", compact && "text-xs")}>
    {state.items.map((i) => <li key={i.key} className="flex items-start gap-2">
      <span aria-hidden="true" className={cn("mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold", i.done ? "bg-emerald-600 text-white" : "border border-slate-300 text-transparent")}>✓</span>
      <span className="min-w-0 flex-1"><span className={i.done ? "text-slate-500" : "text-slate-900"}>{i.label}</span>{!compact && <span className="block text-xs text-slate-500">{i.detail}</span>}{!compact && i.left && i.left.names.length > 0 && <details className="text-xs text-slate-600"><summary>{num(i.left.n)} left{i.done ? ", when you have time" : ""}</summary><ul className="mt-1 list-disc space-y-0.5 pl-4">{i.left.names.map((x) => <li key={x} className="break-all">{x}</li>)}{i.left.n > i.left.names.length && <li>and {num(i.left.n - i.left.names.length)} more</li>}</ul></details>}</span>
      {!i.counted && (i.manual || !i.done) && <form action={A.tickItem}><Hidden c={c} back={back} /><input type="hidden" name="key" value={`${state.step.key}.${i.key}`} /><input type="hidden" name="on" value={i.done ? "0" : "1"} />
        <button className="text-xs text-blue-700 hover:underline">{i.done ? "Untick" : i.manual ? "Tick" : "Tick anyway"}</button></form>}
    </li>)}
  </ul>;
}

/** A step's page: its name, one line on what it produces, and the checklist folded into one row so the work starts high on the screen. */
function StepHeader({ c, states, k, back, title, actions, extra, note }: { c: Client; states: StepState[]; k: StepKey; back: string; /** For a page that belongs to a step but has its own name. */ title?: string; actions?: React.ReactNode; extra?: React.ReactNode; note?: React.ReactNode }) {
  const st = states.find((s) => s.step.key === k)!, open = st.items.find((i) => !i.done);
  return <>
    <PageHeader title={title ?? st.step.title} description={<>{c.name} · {note ?? `${st.step.output}.`}</>} actions={actions} />
    <details className="seo-check">
      <summary>{st.status === "done" ? "✓ Step done" : st.unchecked ? "Checklist: not checked yet" : `Checklist ${st.done}/${st.total}`}{open && <span> · next: {open.label}</span>}</summary>
      {extra && <p className="mb-3 mt-2 text-sm text-slate-600">{extra}</p>}
      <StepChecklist c={c} state={st} back={back} />
    </details>
  </>;
}

// ─── All steps, by phase ────────────────────────────────
export async function SopBoard({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const d = await load(sp);
  if (!d) return pick("SEO steps", "/seo/steps", "The SEO steps run per client: keywords, site setup, pages, go live.");
  const { c, w, states } = d, cur = currentStep(states), back = "/seo/steps";
  return <>
    <PageHeader title={SEO_PAGE.steps} description={`${c.name} · The Hub ticks what it can see; the team ticks the rest. Nothing changes on the website until someone approves it.`} />
    <Flash sp={sp} />
    <NextCard c={c} states={states} />
    {phaseStates(states).map((p) => <section key={p.phase.key} className="mb-6">
      <h2 className="mb-1 text-base font-semibold text-slate-900">{p.phase.title} <span className="text-sm font-normal text-slate-500">· {countText(p)}</span></h2>
      <p className="mb-3 text-sm text-slate-600">{p.phase.what}</p>
      <div className="grid items-start gap-3 md:grid-cols-2">
        {p.steps.map((s) => <details key={s.step.key} open={s.step.key === cur?.step.key} className="rounded-xl border border-slate-200 bg-white p-4">
          <summary>
            <Badge tone={s.status === "done" ? "green" : s.status === "doing" ? "amber" : "gray"}>{s.status === "done" ? "Done" : countText(s)}</Badge>{s.step.title}
            <Link href={stepHref(c, s.step)} className="ml-auto text-xs font-normal text-blue-700">{s.step.act} →</Link>
          </summary>
          <p className="mb-3 mt-2 text-xs text-slate-500">{s.step.output}</p>
          <StepChecklist c={c} state={s} back={back} compact />
        </details>)}
      </div>
    </section>)}
    <Card title="The SEO sheet" className="mt-6">
      <p className="mb-3 text-sm text-slate-600">{num(w.keywords.length)} keywords · {num(w.keywords.filter((k) => k.verdict === "keep").length)} kept · {num(w.pages.length)} pages in the Keyword Review · {num(w.facts.filter((f) => f.status !== "answered" && f.status !== "dropped").length)} client questions open. Download a tab and paste it into the client&apos;s Google Sheet.</p>
      <div className="flex flex-wrap gap-2">{(Object.entries(SHEET_TABS) as [string, string][]).map(([k, v]) => <a key={k} href={`/api/seo/sop-export${q(c, { tab: k })}`} className="btn btn-sm" download>{v}</a>)}</div>
    </Card>
  </>;
}


// ─── Steps 1 and 2: keyword research, on one screen ─────
/** Links from before the two steps became one screen. */
const OLD_VIEW: Record<string, { stage?: "decide" | "google"; tab?: "needs" | "done"; sub?: string }> = { check: { stage: "google" }, ready: { stage: "decide", tab: "needs" }, kept: { stage: "decide", tab: "done", sub: "keep" }, excluded: { stage: "decide", tab: "done", sub: "exclude" } };
export async function SopResearch({ searchParams, section }: { searchParams: SP; section: "services" | "sheet" }) {
  const sp = await searchParams, d = await load(sp), user = await requireUser(), back = `/seo/${section}`;
  if (!d) return pick(SEO_PAGE.services, back, "Keyword research starts from one client's services.");
  const { c, states } = d, view = await loadResearch(c.id, user.userId), old = OLD_VIEW[s1(sp.view)] ?? {}, first = !view.confirmed || !Object.keys(view.state.kws).length;
  return <>
    <StepHeader c={c} states={states} k={first ? "research" : "filter"} back={back} title={SEO_PAGE.services} note="Find what buyers search for, keep what this client can sell, then go to the page map." />
    <KeywordResearch key={c.id} clientId={c.id} name={c.name} me={user.name} view={view} start={{ ...old, q: s1(sp.q).trim().toLowerCase(), add: s1(sp.add) === "1", stage: old.stage ?? (section === "sheet" && !view.place && !first ? "decide" : undefined) }} />
  </>;
}

// ─── Step 3: Keyword Review and Keyword Map ─────────────
export async function SopReview({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const d = await load(sp);
  if (!d) return pick("Keyword Review", "/seo/review", "The Keyword Review is per client.");
  const { c, w, states } = d, back = "/seo/review", [list, view] = await Promise.all([pageList(c.id), loadMap(c)]);
  const kept = w.keywords.some((k) => k.verdict === "keep");
  return <>
    <StepHeader c={c} states={states} k="map" back={back} extra="One main keyword per page, grouped by what the buyer wants. Live pages first; new pages only for real gaps."
      actions={<form action={A.syncRanks}><Hidden c={c} back={back} /><SubmitButton className="btn btn-sm" pendingText="Syncing…">Track mapped keywords</SubmitButton></form>} />
    <Flash sp={sp} />
    {!kept && !w.pages.length ? <Card><Empty title="No keywords to group yet">Keep the buyer keywords in the <Link href={`/seo/sheet${q(c, { view: "check" })}`} className="link">sheet</Link>, then come back here.</Empty></Card>
      : <KeywordMap key={c.id} clientId={c.id} name={c.name} view={view} list={list} start={s1(sp.page)} />}
    <Releases c={c} w={w} back={back} />
  </>;
}
/** Changed pages: frozen for four weeks, then before and after side by side. Work done outside the Hub is logged here. */
function Releases({ c, w, back }: { c: Client; w: Workbook; back: string }) {
  const rows = w.releases.filter((r) => r.result || !r.endedAt);
  const state = (r: SeoRelease) => {
    const x = r.result as ReleaseResult | null;
    if (x) return <><Badge tone={VERDICT_BADGE[x.verdict][0]}>{VERDICT_BADGE[x.verdict][1]}</Badge>{compareSearches((r.baseline as PageNumbers).searches, x.after.searches).map((s) => <span key={s.query} className="block text-[11px] text-slate-500">{s.query}: {s.move}</span>)}</>;
    return isFrozen(r, today()) ? <Badge tone="blue">Frozen until {niceDay(r.freezeUntil)}</Badge> : <span className="text-xs text-slate-500">Comparing once Search Console has the data (from {niceDay(releaseWindows(r.changedOn).readyOn)})</span>;
  };
  return <Card title="Changed pages" padded={false} className="mt-5">
    <p className="px-5 py-4 text-xs text-slate-500">When a page changes, its numbers from the four weeks before are kept, it is frozen for four weeks, then the same length of time is compared.</p>
    {rows.length > 0 && <Table head={["Page", "Changed", "Clicks", "Position", "Result", ""]} align={["left", "left", "right", "right"]}>
      {rows.slice(0, 60).map((r) => { const b = r.baseline as PageNumbers | null, x = (r.result as ReleaseResult | null)?.after; return <tr key={r.id} className="align-top">
        <td className="max-w-[260px]"><a href={r.url} target="_blank" rel="noreferrer" className="link break-all text-xs">{short(r.url)}</a>{r.note && <span className="block text-[11px] text-slate-500">{r.note}</span>}</td>
        <td className="text-xs">{niceDay(r.changedOn)}<span className="block text-slate-400">{r.source === "outside" ? "Outside the Hub" : "Through the Hub"}{r.by ? ` · ${r.by}` : ""}</span></td>
        <td className="text-right tabular-nums">{b ? num(b.clicks) : "—"}{x ? ` → ${num(x.clicks)}` : ""}</td><td className="text-right tabular-nums">{x ? moveText(positionText(b?.position, b?.impressions), positionText(x.position, x.impressions)) : positionText(b?.position, b?.impressions)}</td>
        <td>{state(r)}</td>
        <td>{isFrozen(r, today()) && <form action={A.endFreeze}><Hidden c={c} back={back} /><input type="hidden" name="id" value={r.id} /><SubmitButton className="btn btn-sm" confirm="End the freeze? This change can't be compared afterwards.">End freeze</SubmitButton></form>}</td>
      </tr>; })}
    </Table>}
    <details className="border-t border-slate-100 px-5 py-4" open={!rows.length}><summary>Log a change made outside the Hub</summary>
      <form action={A.logOutside} className="mt-3 grid gap-2 md:grid-cols-3"><Hidden c={c} back={back} />
        <label className="text-xs text-slate-600 md:col-span-3">Pages that changed<textarea name="urls" required rows={3} placeholder={"https://example.com/page-one\nhttps://example.com/page-two"} className={input} /><small className="field-note">One full page address per line.</small></label>
        <label className="text-xs text-slate-600">Date it changed<input name="changedOn" type="date" required max={today()} min={daysAgo(365)} className={input} /></label>
        <label className="text-xs text-slate-600 md:col-span-2">What changed and why (the client sees this in their report)<input name="reason" required maxLength={600} className={input} /><small className="field-note">One or two sentences, up to 600 characters.</small></label>
        <div><SubmitButton className="btn-primary btn-sm" pendingText="Saving…">Log the change</SubmitButton></div></form></details>
  </Card>;
}

// ─── Step 4: site health and security ───────────
export async function SopSiteCheck({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const d = await load(sp);
  if (!d) return pick("Site health check", "/seo/site-check", "The site check is per client.");
  const { c, w, states } = d, back = "/seo/site-check";
  const h = (w.wf.audits as Record<string, Partial<HealthResult> | undefined>).health, r = isSpamResult(h?.spam) ? h.spam : null, state = spamState(r);
  const pages = (list: SpamPageRow[]) => <ul className="space-y-2.5 text-xs">{list.slice(0, 40).map((p) => <li key={p.url}><a href={p.url} target="_blank" rel="noreferrer nofollow" className="break-all font-medium text-slate-800 hover:underline">{decoded(p.url)}</a><span className="mt-0.5 block text-slate-500">{p.why}{p.impressions ? ` Seen ${num(p.impressions)} times in Google in 28 days.` : ""}</span></li>)}{list.length > 40 && <li className="text-slate-500">And {num(list.length - 40)} more.</li>}</ul>;
  const source = r && [
    `Looked at ${num(r.pages)} page${r.pages === 1 ? "" : "s"}${r.opened ? ` and opened ${num(r.opened)}` : ""}.`,
    r.notOpened ? `${num(r.notOpened)} more look unusual but were not opened this time.` : "",
    r.sources.search === "off" ? "Search Console is not connected, so pages only Google knows can't be seen." : r.sources.search === "none" ? "Search Console has no data yet." : "",
    r.sources.newest === "failed" ? "Google's newest 3 days could not be read." : "",
    r.sources.sitemap === "none" ? "No sitemap pages are known." : "",
  ].filter(Boolean).join(" ");
  return <>
    <StepHeader c={c} states={states} k="health" back={back} extra="Clean up first: changing pages on a hacked or broken site wastes the work."
      actions={<><form action={A.healthCheck}><Hidden c={c} back={back} /><SubmitButton className="btn-primary btn-sm" pendingText="Checking…">Run the check</SubmitButton></form><Link href={`/seo/technical?client=${c.id}`} className="btn btn-sm">Site problems scan →</Link></>} />
    <Flash sp={sp} />
    {!r ? <Card><Empty title="Not checked yet">The check runs every day by itself. It looks at each page&apos;s own address, title and text for spam, and at hidden links on the pages in your Keyword Review.</Empty></Card>
      : <div className="space-y-5">
        <div className={cn("rounded-xl border px-4 py-3 text-sm", state === "spam" ? "border-red-200 bg-red-50 text-red-900" : state === "clear" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900")}>
          <p className="font-semibold">{SPAM_SAYS[state]}</p><p className="mt-0.5 text-xs opacity-80">{source} Checked {r.at.slice(0, 16).replace("T", " ")} UTC.</p>
        </div>
        {r.pages > 0 && <div className="grid gap-5 lg:grid-cols-2">
          {r.live.length > 0 && <Card title={`Spam pages still live (${r.live.length})`}>{pages(r.live)}<p className="mt-3 text-xs text-slate-500">Open one to be sure. Then remove them so they answer 410, take them out of the sitemap, and check admin users and recently added plugins or apps.</p></Card>}
          {r.cleanWords.length > 0 && <Card title={`Your pages with spam words in them (${r.cleanWords.length})`}>{pages(r.cleanWords)}<p className="mt-3 text-xs text-slate-500">Keep these pages. Clean the title or heading, then look for how the words got in.</p></Card>}
          {r.check.length > 0 && <Card title={`Please check (${r.check.length})`}>{pages(r.check)}<p className="mt-3 text-xs text-slate-500">The Hub isn&apos;t sure about these. They may be genuine, so look before changing anything.</p></Card>}
          {r.removed.length > 0 && <Card title={`Removed, waiting for Google (${r.removed.length})`}>{pages(r.removed)}<p className="mt-3 text-xs text-slate-500">Nothing left to fix on the site. Google drops removed pages by itself, usually within weeks.</p></Card>}
          <Card title="Hidden links">{h?.hiddenPages?.length ? <ul className="space-y-1 text-xs">{h.hiddenPages.map((u) => <li key={u} className="break-all text-red-700">{u}</li>)}</ul> : h?.pagesRead ? <p className="text-sm text-emerald-700">None found on {h.pagesRead} page{h.pagesRead === 1 ? "" : "s"} read.</p> : <p className="text-sm text-slate-500">Not checked: no Keyword Review page has been read yet. Read them in Pages first.</p>}</Card>
          {r.searches.length > 0 && <Card title={`Searches with spam words (${r.searches.length})`}><ul className="space-y-1 text-xs text-slate-700">{r.searches.map((x) => <li key={x}>{x}</li>)}</ul><p className="mt-3 text-xs text-slate-500">For information. Google showed the site for these; that alone doesn&apos;t make a page spam.</p></Card>}
        </div>}
        <p className="text-xs text-slate-500">Also tick the manual items above: updates, admin users, backups and the security plugin or app.</p>
      </div>}
  </>;
}

// ─── Steps 6–9: briefs, buyer questions, page content, on-page ───
function Checks({ list, empty = "Read the live page to run the checks." }: { list?: Check[]; empty?: string }) {
  if (!list?.length) return <p className="text-sm text-slate-500">{empty}</p>;
  return <ul className="space-y-1.5 text-sm">{list.map((x) => <li key={x.key} className="flex gap-2"><span className={x.ok ? "text-emerald-600" : x.level === "must" ? "text-red-600" : "text-amber-600"}>{x.ok ? "✓" : x.level === "must" ? "✗" : "!"}</span>
    <span><span className={x.ok ? "text-slate-600" : "text-slate-900"}>{x.label}</span><span className="block text-xs text-slate-500">{x.detail}</span></span></li>)}</ul>;
}
const score = (list?: Check[]) => { if (!list?.length) return <span className="text-slate-400">—</span>; const p = passed(list); return <Badge tone={p.mustFail ? "red" : p.ok === p.total ? "green" : "amber"}>{p.ok}/{p.total}</Badge>; };

const BRIEF_TABS = [["brief", "Brief"], ["queries", "Buyer questions"], ["content", "Page content"], ["onpage", "On-page SEO"]] as const;
export async function SopBriefs({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const d = await load(sp);
  if (!d) return pick("Pages", "/seo/briefs", "Page briefs are per client.");
  const { c, w, states } = d;
  const tab = s1(sp.tab) in TAB_STEP ? s1(sp.tab) : "brief", pageId = s1(sp.page);
  const p = w.pages.find((x) => x.id === pageId);
  if (p) return <PageDetail c={c} w={w} p={p} tab={tab} sp={sp} />;
  const back = `/seo/briefs?tab=${tab}`;
  const kwOf = (x: SeoPage) => w.keywords.filter((k) => k.pageId === x.id);
  const ordered = [...w.pages].sort((a, b) => workOrderKey({ pageType: a.pageType as PageType, action: a.action as PageAction, volume: sumVolumes(kwOf(a)) }) - workOrderKey({ pageType: b.pageType as PageType, action: b.action as PageAction, volume: sumVolumes(kwOf(b)) }));
  const frozen = frozenOf(w), todo = ordered.filter((x) => !frozen(x)), waiting = ordered.filter((x) => frozen(x));
  return <>
    <StepHeader c={c} states={states} k={TAB_STEP[tab]} back={back} extra="Work order: home, then service pages, location and category pages, then supporting articles."
      actions={<form action={A.readAllPages}><Hidden c={c} back={back} /><SubmitButton className="btn btn-sm" pendingText="Reading pages…">Read & check 15 pages</SubmitButton></form>} />
    <Flash sp={sp} />
    <Tabs active={tab} items={BRIEF_TABS.map(([k, l]) => ({ key: k, label: l, href: `/seo/briefs${q(c, { tab: k })}` }))} />
    {tab === "brief" && ordered.length > 0 && <ProfileCheck c={c} w={w} back={back} />}
    {!ordered.length ? <Card><Empty title="No pages yet">Build the <Link href={`/seo/review?client=${c.id}`} className="link">Keyword Review</Link> first.</Empty></Card> :
      <Card padded={false}><Table head={["#", "Page", "Main keyword", "Action", "Status", tab === "brief" ? "Brief" : tab === "queries" ? "Questions (types covered)" : tab === "content" ? "Page content" : "On-page SEO", "Quality", ""]}>
        {todo.map((x, i) => {
          const a = x.audit as PageAudit, qs = w.queries.filter((qq) => qq.pageId === x.id);
          const cov = typeCoverage(qs.map(asHidden)).filter((t) => t.status === "covered" || t.status === "not_relevant").length;
          return <tr key={x.id}>
            <td className="tabular-nums text-slate-400">{i + 1}</td>
            <td className="max-w-[240px] text-xs">{x.url ? short(x.url) : <Badge tone="amber">New page</Badge>}<span className="block text-slate-400">{PAGE_TYPE_LABEL[x.pageType as PageType]}</span></td>
            <td className="font-medium">{x.primaryKeyword}{x.primaryKeyword && !x.approvedAt && <span className="block text-xs font-normal text-slate-500">Suggested, page not approved yet</span>}</td>
            <td><Badge tone={reviewVerdict(x.action as PageAction).tone}>{ACTION_LABEL[x.action as PageAction]}</Badge></td>
            <td className="text-xs">{PAGE_STATUS_LABEL[x.status as keyof typeof PAGE_STATUS_LABEL]}</td>
            <td className="text-xs">{tab === "brief" ? ((x.brief as Brief).writtenAt ? <Badge tone={staleBrief(c, x) ? "amber" : "green"}>{staleBrief(c, x) ? "Older profile" : "Written"}</Badge> : "—") : tab === "queries" ? `${qs.length} · ${cov}/${QUERY_TYPES.length} types` : score(tab === "content" ? a.rich : a.onpage)}</td>
            <td>{score(a.quality)}</td>
            <td><Link href={`/seo/briefs${q(c, { page: x.id, tab })}`} className="link text-xs">Open →</Link></td>
          </tr>;
        })}
      </Table></Card>}
    {waiting.length > 0 && <details className="mt-5 rounded-xl border border-slate-200 bg-white p-4"><summary>Frozen after a change ({waiting.length})</summary>
      <ul className="mt-3 space-y-1 text-sm">{waiting.map((x) => <li key={x.id} className="flex flex-wrap justify-between gap-2"><Link href={`/seo/briefs${q(c, { page: x.id, tab })}`} className="link break-all">{short(x.url)}</Link><span className="text-xs text-slate-500">changed {niceDay(frozen(x)!.changedOn)} · leave until {niceDay(frozen(x)!.freezeUntil)}</span></li>)}</ul></details>}
  </>;
}

/** Written from a different version of the client profile (or before the version was kept). */
const staleBrief = (c: Client, p: SeoPage) => { const b = p.brief as Brief; return Boolean(b.writtenAt) && b.profileKey !== profileKey(c.businessProfile); };
const REVIEW_FIELDS: ProfileKey[] = ["offerings", "antiOffer", "avoid", "compliance", "competitors", "keyFacts", "markets", "conversion"];
/** The parts of the client profile briefs are written from, for a person to confirm first. */
function ProfileCheck({ c, w, back }: { c: Client; w: Workbook; back: string }) {
  const state = profileState(c, w.wf), clashes = profileClashes(c, w), missing = missingProfile(c.businessProfile);
  const clash = clashes.length > 0 && <div className="mt-4 text-sm"><p className="font-medium text-amber-900">{clashes.length} kept keyword{clashes.length === 1 ? "" : "s"} the profile rules out. Nothing was changed; <Link href={`/seo/sheet${q(c, { view: "kept" })}`} className="link">check them in the sheet</Link>.</p>
    <ul className="mt-1 text-xs text-slate-600">{clashes.slice(0, 8).map((k) => <li key={k.keyword}><strong>{k.keyword}</strong> · {k.why}</li>)}{clashes.length > 8 && <li>and {clashes.length - 8} more</li>}</ul></div>;
  if (state.ok) return clash ? <Card title="Client profile" className="mb-5">{clash}</Card> : null;
  return <Card title="Check the client profile before writing briefs" className="mb-5" actions={<div className="flex gap-2"><Can permission="manage_clients"><Link href={`/clients/${c.id}/edit`} className="btn btn-sm">Edit profile</Link></Can>
    <form action={A.confirmProfile}><Hidden c={c} back={back} /><input type="hidden" name="key" value={profileKey(c.businessProfile)} /><SubmitButton className="btn-primary btn-sm" pendingText="Saving…">The profile is right</SubmitButton></form></div>}>
    <p className="mb-3 text-sm text-slate-600">{state.why} Briefs use these answers, and keywords they rule out are excluded.{missing.length > 0 && <> Still empty: {missing.map((f) => f.label.toLowerCase()).join(", ")}.</>}</p>
    <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[14rem_1fr]">{PROFILE_FIELDS.filter((x) => REVIEW_FIELDS.includes(x.key)).map((x) => <div key={x.key} className="contents"><dt className="font-medium text-slate-900">{x.label}</dt><dd className="whitespace-pre-line text-slate-600">{c.businessProfile?.[x.key] || <span className="text-amber-800">Empty</span>}</dd></div>)}</dl>{clash}
  </Card>;
}

/** One page's change, in order: numbers before, what is at stake, preview, publish, freeze, compare. */
async function SafeChange({ c, p, w, drafts }: { c: Client; p: SeoPage; w: Workbook; drafts: Workbook["changes"] }) {
  const last = w.releases.find((r) => r.key === pageKeyOf(p.url!) && (r.result || !r.endedAt)), open = last && !last.result ? last : null, done = last?.result as ReleaseResult | null | undefined;
  const win = releaseWindows(open?.changedOn ?? today()).before;
  const [base, risk] = await Promise.all([open ? open.baseline as PageNumbers | null : pageNumbers(c.id, p.url!, win), riskFor(c.id, p.url!)]);
  const waiting = drafts.filter((d) => d.status === "draft").length;
  const rows: [string, React.ReactNode][] = [
    ["Before", base ? `${num(base.clicks)} clicks, ${num(base.impressions)} impressions${base.impressions ? `, ${enoughData(base.impressions) ? `average position ${base.position.toFixed(1)}` : "too little data for a position"}` : ""} (${niceDay(base.start)} to ${niceDay(base.end)}). ${open ? "Saved." : "Saved when the change goes live."}` : "Not enough Search Console data stored for these four weeks."],
    ["At stake", risk.level === "loses" ? <>{num(risk.clicks)} clicks in 90 days{risk.searches.length ? <> and these rankings: {risk.searches.slice(0, 5).map((s) => `${s.query} (${s.position.toFixed(1)})`).join(", ")}{risk.searches.length > 5 ? ` and ${risk.searches.length - 5} more` : ""}. Keep these words in the title, H1 and text.</> : "."}</> : risk.level === "none" ? "Nothing: no clicks and no top-20 rankings in 90 days." : risk.text],
    ["Preview", waiting ? `${waiting} draft${waiting === 1 ? "" : "s"} below, now and new side by side.` : "No drafts waiting."],
    ["Publish", <Link key="a" href={`/inbox?tab=website&client=${c.id}`} className="link">Approve in Approvals</Link>],
    ["Freeze", open && isFrozen(open, today()) ? `Until ${niceDay(open.freezeUntil)}.` : `${FREEZE_DAYS / 7} weeks from the day it goes live.`],
    ["Compare", done ? <><Badge tone={VERDICT_BADGE[done.verdict][0]}>{VERDICT_BADGE[done.verdict][1]}</Badge> Change of {niceDay(last!.changedOn)}: {num((last!.baseline as PageNumbers).clicks)} → {num(done.after.clicks)} clicks</> : open ? `From ${niceDay(releaseWindows(open.changedOn).readyOn)}, the same four weeks before and after.` : "Four weeks after it goes live."],
  ];
  return <Card title="Safe change" className="lg:col-span-2"><dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[6rem_1fr]">{rows.map(([k, v]) => <div key={k} className="contents"><dt className="font-medium text-slate-900">{k}</dt><dd className="text-slate-600">{v}</dd></div>)}</dl></Card>;
}

function PageDetail({ c, w, p, tab, sp }: { c: Client; w: Workbook; p: SeoPage; tab: string; sp: Sp }) {
  const back = `/seo/briefs?page=${p.id}&tab=${tab}`;
  const a = p.audit as PageAudit, b = p.brief as Brief, ks = w.keywords.filter((k) => k.pageId === p.id);
  const qs = w.queries.filter((x) => x.pageId === p.id), cov = typeCoverage(qs.map(asHidden));
  const facts = w.facts.filter((f) => (f.pageId === p.id || !f.pageId) && (f.status === "open" || f.status === "asked"));
  const drafts = w.changes.filter((ch) => ch.sourceId === p.id);
  const fz = frozenOf(w)(p), ready = profileState(c, w.wf).ok;
  const act = (action: (fd: FormData) => Promise<void>, label: string, pending: string, primary = false) => <form action={action}><Hidden c={c} back={back} /><input type="hidden" name="pageId" value={p.id} /><SubmitButton className={primary ? "btn-primary btn-sm" : "btn btn-sm"} pendingText={pending}>{label}</SubmitButton></form>;
  return <>
    <PageHeader title={p.primaryKeyword ?? short(p.url)} description={<>{c.name} · {p.primaryKeyword && <>{mainKeywordLabel({ approved: !!p.approvedAt })} · </>}{p.url ? <a href={p.url} target="_blank" rel="noreferrer" className="link">{p.url}</a> : "New page (write it from the brief, then add its URL in the Keyword Review)"} · {PAGE_TYPE_LABEL[p.pageType as PageType]} · {SOP_INTENT_LABEL[p.intent as SopIntent]} · <Badge tone={reviewVerdict(p.action as PageAction).tone}>{ACTION_LABEL[p.action as PageAction]}</Badge></>}
      actions={<Link href={`/seo/briefs${q(c, { tab })}`} className="btn btn-sm">← All pages</Link>} />
    <Flash sp={sp} />
    <div className="mb-5 flex flex-wrap gap-2">
      {p.url && act(A.readPage, "Read the live page", "Reading…", !a.readAt)}
      {ready && act(A.writeBrief, "Write the brief", "Writing…", !!a.readAt && !b.writtenAt)}
      {act(A.collectQueries, "Collect questions (free sources)", "Collecting…")}
      {p.url && !fz && act(A.proposeOnPage, "Draft title, meta & H1", "Drafting…")}
      {fz && <Badge tone="blue">Frozen until {niceDay(fz.freezeUntil)}: changed {niceDay(fz.changedOn)}</Badge>}
      {p.url && act(A.proposeSchema, "Draft schema", "Drafting…")}
      {drafts.length > 0 && <Link href={`/inbox?tab=website&client=${c.id}`} className="btn btn-sm">{drafts.filter((d) => d.status === "draft").length} drafts waiting approval →</Link>}
    </div>
    <Tabs active={tab} items={BRIEF_TABS.map(([k, l]) => ({ key: k, label: k === "queries" ? `${l} (${qs.length})` : l, href: `/seo/briefs${q(c, { page: p.id, tab: k })}` }))} />

    {tab === "brief" && !ready && <ProfileCheck c={c} w={w} back={back} />}
    {tab === "brief" && <div className="grid gap-5 lg:grid-cols-2">
      <Card title="Current page (read-only backup)">{a.snapshot ? <dl className="space-y-2 text-sm">
        <div><dt className="text-xs text-slate-500">Title</dt><dd>{a.snapshot.title || "—"}</dd></div><div><dt className="text-xs text-slate-500">Meta description</dt><dd>{a.snapshot.meta || "—"}</dd></div>
        <div><dt className="text-xs text-slate-500">H1</dt><dd>{a.snapshot.h1 || "—"}</dd></div><div><dt className="text-xs text-slate-500">First line</dt><dd>{a.snapshot.firstLine}</dd></div>
        <div><dt className="text-xs text-slate-500">Words · read</dt><dd>{num(a.snapshot.words)} · {a.readAt?.slice(0, 10)}</dd></div>
        <details><summary>Headings ({a.snapshot.headings.length})</summary><ul className="mt-1 text-xs text-slate-600">{a.snapshot.headings.map((h, i) => <li key={i}>{h}</li>)}</ul></details>
      </dl> : <p className="text-sm text-slate-500">{a.error ? `Could not read: ${a.error}` : p.url ? "Read the live page first." : "New page: nothing live yet."}</p>}</Card>
      <Card title="Keywords on this page"><ul className="space-y-1 text-sm">{ks.map((k) => <li key={k.id} className="flex justify-between gap-2"><span>{k.role === "primary" ? <strong>{k.keyword}</strong> : k.keyword}</span><span className="text-xs tabular-nums text-slate-500">{k.volumeKnown ? `${num(k.searches ?? 0)}/mo` : ""}</span></li>)}</ul></Card>
      <Card title="Brief" className="lg:col-span-2">
        {staleBrief(c, p) && <p className="mb-3 text-sm text-amber-800">This brief was not written from the current client profile. Rewrite it before using it.</p>}
        {ready && <form action={A.writeBrief} className="mb-4 flex flex-wrap items-end gap-2"><Hidden c={c} back={back} /><input type="hidden" name="pageId" value={p.id} />
          <label className="min-w-72 flex-1"><span className="label">Top 3 ranking pages from Google</span><textarea name="competitors" rows={2} className={input} placeholder={"https://example.com/page-one\nhttps://example.org/page-two"} defaultValue={b.competitors?.map((x) => x.url).join("\n")} /><small className="field-note">One full page address per line. The first three are read.</small></label>
          <SubmitButton className="btn btn-sm self-start mt-[26px] max-sm:mt-0" pendingText="Writing…">{b.writtenAt ? "Rewrite the brief" : "Write the brief"}</SubmitButton></form>}
        {!b.writtenAt ? <p className="text-sm text-slate-500">No brief yet.</p> : <div className="grid gap-4 text-sm md:grid-cols-2">
          {b.coverage && <div className="md:col-span-2"><h3 className="text-xs font-semibold uppercase text-slate-500">What the top pages cover</h3><p>{b.coverage}</p></div>}
          {!!b.gaps?.length && <div><h3 className="text-xs font-semibold uppercase text-slate-500">What they miss (our angle)</h3><ul className="list-disc pl-5">{b.gaps.map((g, i) => <li key={i}>{g}</li>)}</ul></div>}
          {!!b.outline?.length && <div><h3 className="text-xs font-semibold uppercase text-slate-500">Outline</h3><ol className="list-decimal pl-5">{b.outline.map((g, i) => <li key={i}>{g}</li>)}</ol></div>}
          {b.competitors?.map((x) => <div key={x.url}><h3 className="break-all text-xs font-semibold text-slate-500">{short(x.url)}</h3>{x.error ? <p className="text-xs text-red-600">{x.error}</p> : <ul className="list-disc pl-5 text-xs text-slate-600">{x.headings.slice(0, 12).map((h, i) => <li key={i}>{h}</li>)}</ul>}</div>)}
          <div><h3 className="text-xs font-semibold uppercase text-slate-500">Facts we have</h3><ul className="list-disc pl-5 text-xs">{b.factsAvailable?.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
          <div><h3 className="text-xs font-semibold uppercase text-slate-500">Facts missing (ask the client)</h3>{b.factsMissing?.length ? <ul className="list-disc pl-5 text-xs text-amber-800">{b.factsMissing.map((x, i) => <li key={i}>{x}</li>)}</ul> : <p className="text-xs text-slate-500">None open.</p>}<Link href={`/seo/facts?client=${c.id}`} className="link text-xs">Open facts →</Link></div>
          <div><h3 className="text-xs font-semibold uppercase text-slate-500">Link to</h3><ul className="text-xs">{b.linksTo?.map((x) => <li key={x}>{short(x)}</li>)}</ul></div>
          <div><h3 className="text-xs font-semibold uppercase text-slate-500">Get links from</h3><ul className="text-xs">{b.linksFrom?.map((x) => <li key={x}>{short(x)}</li>)}</ul></div>
          <div><h3 className="text-xs font-semibold uppercase text-slate-500">Call to action</h3><p className="text-xs">{b.cta}</p></div>
          {b.notes && <p className="text-xs text-slate-500 md:col-span-2">{b.notes}</p>}
        </div>}
      </Card>
    </div>}

    {tab === "queries" && <>
      <Card title="Question types covered" className="mb-5"><div className="flex flex-wrap gap-2">{cov.map((t) => <Badge key={t.type} tone={t.status === "covered" ? "green" : t.status === "partial" ? "amber" : t.status === "not_relevant" ? "gray" : "red"}>{t.label}: {t.placed}/{t.total}</Badge>)}</div>
        <p className="mt-2 text-xs text-slate-500">Cover every type a buyer asks: {QUERY_TYPES.map((t) => t.label).join(", ")}. Mark a type “not relevant” by placing its questions that way.</p></Card>
      {qs.length > 0 && <form action={A.saveQueries}><Hidden c={c} back={back} /><Card padded={false} title="Questions" actions={<SubmitButton className="btn-primary btn-sm">Save</SubmitButton>}>
        <Table head={["Question", "Type", "Source", "Place it as", "On the page", "Delete"]}>
          {qs.map((x) => <tr key={x.id}>
            <td className="font-medium">{x.question}<input type="hidden" name="row" value={x.id} /><input type="hidden" name={`o_${x.id}`} value={`${x.placement}|${x.type}`} /></td>
            <td><Select name={`t_${x.id}`} aria-label="Question type" defaultValue={x.type} className={sel}>{opts(QUERY_TYPE_LABEL)}</Select></td>
            <td className="text-xs">{QUERY_SOURCE_LABEL[x.source as QuerySource] ?? x.source}</td>
            <td><Select name={`pl_${x.id}`} aria-label="Place it as" defaultValue={x.placement} className={sel}>{opts(PLACEMENT_LABEL)}</Select></td>
            <td>{x.answered ? <Badge tone="green">Answered</Badge> : <span className="text-xs text-slate-400">Not yet</span>}</td>
            <td><input type="checkbox" name="del" value={x.id} aria-label="Delete" /></td>
          </tr>)}
        </Table></Card></form>}
      <Card title="Add questions" className="mt-5"><form action={A.addQueries} className="space-y-2"><Hidden c={c} back={back} /><input type="hidden" name="pageId" value={p.id} />
        <textarea name="questions" rows={4} aria-label="Questions" className={input} placeholder={"How long does it take?\nWhat does it cost?"} /><small className="field-note is-row">One question per line. Look in People Also Ask, sales calls, WhatsApp chats, forums and AI answers.</small>
        <div className="flex gap-2"><Select name="source" aria-label="Where the questions come from" className="input" defaultValue="paa">{opts({ paa: "People Also Ask", sales: "Sales & support", forum: "Forums", ai: "AI assistants", competitor: "Competitor pages", manual: "Other" })}</Select><SubmitButton className="btn btn-sm">Add</SubmitButton></div></form></Card>
    </>}

    {tab === "content" && <div className="grid gap-5 lg:grid-cols-2">
      <Card title="Page content checks">{<Checks list={a.rich} />}</Card>
      <Card title="Quality check before publishing">{<Checks list={a.quality} />}</Card>
      {!!a.wording?.length && <Card title="Wording to fix" className="lg:col-span-2"><ul className="space-y-1 text-sm">{a.wording.map((x, i) => <li key={i}><Badge tone={x.kind === "claim" ? "amber" : "red"}>{x.kind === "off_offer" ? "Not sold" : x.kind === "banned" ? "Never say" : "Needs proof"}</Badge> <strong>{x.word}</strong> <span className="text-xs text-slate-500">…{x.excerpt}…</span></li>)}</ul></Card>}
      {facts.length > 0 && <Card title="Questions for the client" className="lg:col-span-2"><ul className="list-disc pl-5 text-sm text-amber-800">{facts.map((f) => <li key={f.id}>{f.question}</li>)}</ul><p className="mt-2 text-xs text-slate-500">Never fill these in yourself. Ask the client once, in bulk, from <Link href={`/seo/facts?client=${c.id}`} className="link">Open facts</Link>.</p></Card>}
    </div>}

    {tab === "onpage" && <div className="grid gap-5 lg:grid-cols-2">
      {p.url && <SafeChange c={c} p={p} w={w} drafts={drafts} />}
      <Card title="On-page SEO checks">{<Checks list={a.onpage} />}</Card>
      <Card title="Current → Proposed">{drafts.length ? <ul className="space-y-3 text-sm">{drafts.map((d) => <li key={d.id}><Badge tone={d.status === "draft" ? "amber" : ["live", "verified"].includes(d.status) ? "green" : "gray"}>{d.status}</Badge> <span className="text-xs text-slate-500">{FIELDS[d.field].label}</span><span className="block text-xs text-slate-500">Now: {d.field === "schema" ? (d.before ? "earlier schema" : "—") : d.before.slice(0, 200) || "—"}</span><span className="block text-xs text-slate-900">New: {d.field === "schema" ? "new schema" : d.after.slice(0, 200)}</span></li>)}</ul> : <p className="text-sm text-slate-500">No drafts yet. “Draft title, meta & H1” writes them from the live page; they wait in Approvals → Website with before → after.</p>}
        <Link href={`/inbox?tab=website&client=${c.id}`} className="link mt-3 inline-block text-sm">Approvals →</Link></Card>
    </div>}
  </>;
}

// ─── Open facts ─────────────────────────────────────────
export async function SopFacts({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const d = await load(sp);
  if (!d) return pick("Client questions", "/seo/facts", "Facts only the client can confirm, per client.");
  const { c, w, states } = d, back = "/seo/facts";
  const open = w.facts.filter((f) => f.status === "open" || f.status === "asked");
  const pageName = new Map(w.pages.map((p) => [p.id, p.primaryKeyword ?? short(p.url)]));
  const msg = [`Hi ${c.contactName || c.name} team,`, "", "To finish the website pages we are working on, we need a few facts from you. We only publish what you confirm, so please answer what you can:", "", ...open.map((f, i) => `${i + 1}. ${f.question}`), "", "Thank you!"].join("\n");
  return <>
    <StepHeader c={c} states={states} k="queries" title={SEO_PAGE.facts} back={back} note="Facts only the client can confirm." extra="Facts only the client can confirm. Never fill them in yourself; ask once, in bulk." />
    <Flash sp={sp} />
    <div className="grid gap-5 lg:grid-cols-3">
      <Card title={`Client questions (${open.length})`} className="lg:col-span-2" padded={false}>
        {!w.facts.length ? <div className="p-5"><Empty title="No client questions">Place hidden queries as “Open fact” or add one below.</Empty></div> :
          <Table head={["Question", "Page", "Status", "Answer"]}>{w.facts.map((f) => <tr key={f.id} className={f.status === "dropped" ? "text-slate-400" : undefined}>
            <td className="font-medium">{f.question}</td><td className="text-xs">{f.pageId ? pageName.get(f.pageId) : "All pages"}</td>
            <td colSpan={2}><form action={A.saveFact} className="grid min-w-60 gap-2"><Hidden c={c} back={back} /><input type="hidden" name="id" value={f.id} />
              <div className="flex items-center justify-between gap-2"><Select name="status" aria-label="Status" defaultValue={f.status} className={sel}>{opts({ open: "Open", asked: "Asked", answered: "Answered", dropped: "Dropped" })}</Select><button className="btn btn-sm">Save</button></div>
              <input name="answer" defaultValue={f.answer ?? ""} placeholder="The answer, in their words" aria-label="Client's answer" className="input" />
              <input name="sourceUrl" type="url" defaultValue={f.sourceUrl ?? ""} placeholder="https:// proof page (optional)" aria-label="Page that shows it" className="input" /></form></td>
          </tr>)}</Table>}
      </Card>
      <div className="space-y-5">
        <Card title="Message to the client"><textarea readOnly rows={10} className={cn(input, "text-xs")} value={msg} />
          <form action={A.markAllAsked} className="mt-2"><Hidden c={c} back={back} /><SubmitButton className="btn btn-sm">Mark all as asked</SubmitButton></form></Card>
        <Card title="Add a fact"><form action={A.addFact} className="space-y-2"><Hidden c={c} back={back} /><label className="block"><span className="label">Question for the client</span><input name="question" required placeholder="e.g. How long is one lesson?" className={input} /><small className="field-note">One question they can answer with a fact.</small></label>
          <Select name="pageId" aria-label="Page" className={input} defaultValue=""><option value="">All pages</option>{w.pages.map((p) => <option key={p.id} value={p.id}>{pageName.get(p.id)}</option>)}</Select><SubmitButton className="btn btn-sm">Add</SubmitButton></form></Card>
      </div>
    </div>
  </>;
}

// ─── Step 5: AI search ──────────────────────────────────
type AiAudit = { at: string; robots: CrawlerAccess[]; robotsStatus: number; serverText: { ok: boolean; words?: number; note?: string }; homeStatus: number; llms: LlmsAudit; llmsBody: string; orgCount: number; sameAs: string[]; llmsStatus?: number };
export async function SopAiSearch({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const d = await load(sp);
  if (!d) return pick("AI search", "/seo/ai-search", "AI search checks are per client.");
  const { c, w, states } = d, tab = s1(sp.tab) === "visibility" ? "visibility" : "access", back = `/seo/ai-search?tab=${tab}`;
  const a = (w.wf.audits as { ai?: AiAudit }).ai, llms = a ? savedLlms(a, c.website ? new URL(c.website).origin : null) : null, platform = platformOf(c.websiteType);
  const robotsRead = a ? a.robotsStatus >= 200 && a.robotsStatus < 500 : false, homeRead = a?.homeStatus === 200;
  const tabs = <Tabs active={tab} items={[{ key: "access", label: "Access, llms.txt & entity", href: `/seo/ai-search${q(c)}` }, { key: "visibility", label: "Monthly AI test", href: `/seo/ai-search${q(c, { tab: "visibility" })}` }]} />;
  if (tab === "visibility") {
    const h = await aiHistory(c.id);
    const prompts = aiPrompts({ name: c.name, services: w.services.map((s) => s.name), area: ownAreas(w.services[0]?.areas ?? [])[0] ?? null });
    return <>
      <StepHeader c={c} states={states} k="ai" back={back} extra="Ask the assistants the buyer's questions once a month and log whether the client appears and which sites they cite." />
      <Flash sp={sp} />{tabs}
      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Log a check" className="lg:col-span-1"><form action={A.logAiCheck} className="space-y-2"><Hidden c={c} back={back} />
          <label className="block"><span className="label">The question you asked</span><input name="prompt" required maxLength={300} list="sop-prompts" className={input} /><small className="field-note">Word for word. Suggestions are listed below.</small></label><datalist id="sop-prompts">{prompts.map((p) => <option key={p} value={p} />)}</datalist>
          <Select name="assistant" aria-label="Assistant" className={input}>{ASSISTANTS.map((x) => <option key={x} value={x}>{ASSISTANT_LABEL[x]}</option>)}</Select>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="present" value="1" /> {c.name} was mentioned</label>
          <label className="block"><span className="label">What it said about the client</span><textarea name="said" rows={2} maxLength={1000} className={input} /><small className="field-note">A line or two, copied from the answer.</small></label>
          <label className="block"><span className="label">Websites it cited</span><textarea name="sources" rows={2} placeholder={"example.com\nexample.org"} className={input} /><small className="field-note">One per line, up to 15.</small></label>
          <SubmitButton className="btn-primary btn-sm">Log</SubmitButton></form>
          <p className="mt-3 text-xs text-slate-500">Suggested questions: {prompts.join(" · ")}</p></Card>
        <Card title="By month" className="lg:col-span-2" padded={false}>{!h.months.length ? <div className="p-5"><Empty title="No checks yet" /></div> :
          <Table head={["Month", "Checks", "Mentioned", "Share", "Most cited sites"]} align={["left", "right", "right", "right"]}>{h.months.map((m) => <tr key={m.month}><td>{m.month.slice(0, 7)}</td><td className="text-right">{m.checks}</td><td className="text-right">{m.present}</td><td className="text-right">{m.share}%</td><td className="text-xs">{m.topSources.map((s) => `${s.site} (${s.n})`).join(", ")}</td></tr>)}</Table>}</Card>
        {h.rows.length > 0 && <Card title="Latest checks" className="lg:col-span-3" padded={false}><Table head={["Date", "Assistant", "Question", "Mentioned", "Said", "Cited"]}>{h.rows.slice(0, 40).map((r) => <tr key={r.id}><td className="text-xs">{r.createdAt.toISOString().slice(0, 10)}</td><td className="text-xs">{ASSISTANT_LABEL[r.assistant as keyof typeof ASSISTANT_LABEL] ?? r.assistant}</td><td>{r.prompt}</td><td>{r.present ? <Badge tone="green">Yes</Badge> : <Badge tone="red">No</Badge>}</td><td className="max-w-xs text-xs">{r.said}</td><td className="max-w-xs text-xs">{r.sources.join(", ")}</td></tr>)}</Table></Card>}
      </div>
    </>;
  }
  return <>
    <StepHeader c={c} states={states} k="ai" back={back} extra="AI assistants must be able to read the site, see who the business is and find its key pages in /llms.txt."
      actions={<form action={A.auditAi}><Hidden c={c} back={back} /><SubmitButton className="btn-primary btn-sm" pendingText="Checking…">{a ? "Check again" : "Check AI access"}</SubmitButton></form>} />
    <Flash sp={sp} />{tabs}
    {!a ? <Card><Empty title="Not checked yet">Reads robots.txt, the home page as a crawler sees it, and /llms.txt. Changes nothing.</Empty></Card> : <div className="grid gap-5 lg:grid-cols-2">
      <p className="text-sm text-slate-600 lg:col-span-2">Read from the live site on <strong>{a.at.slice(0, 16).replace("T", " ")} UTC</strong>. Anything changed since then shows after you press Check again.</p>
      <Card title="AI crawlers in robots.txt">{!robotsRead ? <p className="text-sm text-amber-800">Couldn&apos;t read robots.txt ({a.robotsStatus ? `HTTP ${a.robotsStatus}` : "the site didn't answer"}), so it isn&apos;t known which crawlers are allowed.</p> : <>{a.robotsStatus !== 200 && <p className="mb-2 text-xs text-slate-500">No robots.txt (HTTP {a.robotsStatus}): everything is allowed.</p>}
        <ul className="space-y-1 text-sm">{(a.robots.length ? a.robots : AI_CRAWLERS.map((bot) => ({ bot, allowed: true, rule: "" }))).map((r) => <li key={r.bot} className="flex justify-between gap-2"><span>{r.bot}</span>{r.allowed ? <Badge tone="green">Allowed</Badge> : <Badge tone="red">Blocked {r.rule}</Badge>}</li>)}</ul></>}</Card>
      <Card title="Home page without JavaScript">{!homeRead ? <p className="text-sm text-amber-800">Couldn&apos;t open the home page ({a.homeStatus ? `HTTP ${a.homeStatus}` : "the site didn't answer"}), so this isn&apos;t known.</p> : <><p className="text-sm">{a.serverText.ok ? "✓ The text is in the server HTML." : "✗ Little or no text in the server HTML: AI crawlers may see an empty page."}</p><p className="mt-1 text-xs text-slate-500">{a.serverText.note}</p>
        <p className="mt-3 text-sm">Organization nodes on the home page: <strong>{a.orgCount}</strong> {a.orgCount === 1 ? <Badge tone="green">One entity</Badge> : <Badge tone="amber">{a.orgCount ? "More than one" : "None"}</Badge>}</p></>}</Card>
      <Card title="/llms.txt" className="lg:col-span-2">
        <p className="text-sm">{!llms!.read ? "Not known." : llms!.ok ? "✓ The live file describes the business and its pages." : llms!.exists ? "The live file could say more." : "Not found."} <span className="text-xs text-slate-500">{llms!.note}</span></p>
        <form action={A.proposeLlms} className="mt-3 space-y-2"><Hidden c={c} back={back} />
          <textarea name="body" rows={8} className={cn(input, "font-mono text-xs")} aria-label="Text of /llms.txt" placeholder={"# Business name\n> The business in one line"} /><small className="field-note is-row">Leave it empty and the Hub drafts it from the Keyword Review: the business in one line, key facts, and every buyer page with one line each. Or paste the whole file.</small>
          <SubmitButton className="btn-primary btn-sm" pendingText="Drafting…">Draft /llms.txt for approval</SubmitButton>
          <p className="text-xs text-slate-500">{platform === "wordpress" ? "After approval it goes live through the DBS WordPress plugin (1.7.0 or later)." : platform === null ? "After approval it goes live through the website connection, or is listed as a file to upload by hand." : "After approval the file is listed as a manual task: upload it as /llms.txt."}</p></form></Card>
      <Card title="One entity: Organization schema" className="lg:col-span-2"><form action={A.proposeOrganization} className="space-y-2"><Hidden c={c} back={back} />
        <textarea name="sameAs" rows={4} className={input} defaultValue={a.sameAs.join("\n")} aria-label="Official profiles" placeholder={"https://www.linkedin.com/company/example\nhttps://www.instagram.com/example"} /><small className="field-note is-row">One full web address per line, for every official profile: Google Business Profile, LinkedIn, Facebook, Instagram, IndiaMART, YouTube.</small>
        <SubmitButton className="btn btn-sm" pendingText="Drafting…">Draft Organization schema</SubmitButton></form></Card>
    </div>}
  </>;
}

// ─── Step 10: schema ─────────────────────────────────────
export async function SopSchema({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const d = await load(sp);
  if (!d) return pick("Schema", "/seo/schema", "Schema checks are per client.");
  const { c, w, states } = d, back = "/seo/schema";
  const live = w.pages.filter((p) => p.url);
  return <>
    <StepHeader c={c} states={states} k="schema" back={back} extra="Only mark up what is visible on the page: no ratings, prices or awards that aren't there. FAQ schema must match the visible FAQ word for word."
      actions={<form action={A.readAllPages}><Hidden c={c} back={back} /><SubmitButton className="btn btn-sm" pendingText="Reading pages…">Check 15 pages</SubmitButton></form>} />
    <Flash sp={sp} />
    <Card padded={false}>{!live.length ? <div className="p-5"><Empty title="No live pages in the Keyword Review yet" /></div> :
      <Table head={["Page", "Type", "Schema found", "Findings", ""]}>{live.map((p) => {
        const s = (p.audit as PageAudit).schema;
        return <tr key={p.id}><td className="max-w-[240px] break-all text-xs">{short(p.url)}</td><td className="text-xs">{PAGE_TYPE_LABEL[p.pageType as PageType]}</td>
          <td className="text-xs">{s ? s.types.join(", ") || "None" : <span className="text-slate-400">Not read</span>}</td>
          <td className="text-xs">{s?.findings.length ? <ul className="space-y-0.5">{s.findings.map((f, i) => <li key={i} className={f.severity === "high" ? "text-red-700" : f.severity === "medium" ? "text-amber-700" : "text-slate-500"}>{f.text}</li>)}</ul> : s ? <span className="text-emerald-700">OK</span> : ""}</td>
          <td className="whitespace-nowrap"><form action={A.proposeSchema}><Hidden c={c} back={back} /><input type="hidden" name="pageId" value={p.id} /><SubmitButton className="btn btn-sm" pendingText="Drafting…">Draft schema</SubmitButton></form></td></tr>;
      })}</Table>}</Card>
    <p className="mt-3 text-xs text-slate-500">After approval, test each page in Google&apos;s Rich Results Test and the Schema Markup Validator, then tick the checklist.</p>
  </>;
}

// ─── Step 11: indexing (shown under the page list) ─────
export async function SopIndexing({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const d = await load(sp);
  if (!d) return null;
  const { c, w, states } = d, back = "/seo/indexing";
  const st = states.find((s) => s.step.key === "indexing")!;
  const live = w.pages.filter((p) => p.url);
  const idx = await indexRows(c.id, live.map((p) => p.url!)), day = today(), prettyDay = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
  return <section id="sop-indexing" className="section-anchor mt-8 space-y-5"><ScrollHere id="sop-indexing" />
    <Card title={`Get every changed page indexed · ${st.done}/${st.total}`}
      actions={w.wf.indexnowKey ? <Badge tone="green">IndexNow key ready</Badge> : <form action={A.setupIndexNow}><Hidden c={c} back={back} hash="sop-indexing" /><SubmitButton className="btn btn-sm">Set up IndexNow (free)</SubmitButton></form>}>
      <StepChecklist c={c} state={st} back={back} />
      <p className="mt-3 text-xs text-slate-500">Approved changes resubmit the sitemap to Google and Bing{w.wf.indexnowKey ? " and go to IndexNow" : ""} automatically. Google has no API to request indexing: open URL Inspection for each page and click “Request indexing”, then mark here what Google answered. Recheck after 3–7 days.</p>
    </Card>
    {live.length > 0 && <form action={A.submitIndexNow}><Hidden c={c} back={back} hash="sop-indexing" />
      <Card title="Pages in the Keyword Review" className="index-requests" padded={false} actions={w.wf.indexnowKey ? <SubmitButton className="btn btn-sm" permission="publish_content" pendingText="Submitting…">Submit ticked to IndexNow</SubmitButton> : undefined}>
        <Table stack head={["", "Page", "Google", "IndexNow", "Ask Google (URL Inspection)"]}>{REQUEST_LISTS.map((list) => ({ list, pages: live.filter((p) => requestList(p.indexing as IndexingState, day) === list) })).filter((g) => g.pages.length).map(({ list, pages }) => <Fragment key={list}><tr className="bg-slate-50"><th colSpan={5} scope="colgroup" className="px-4 py-2 text-left text-xs font-semibold text-slate-700">{REQUEST_LABEL[list]} · {pages.length}{list === "today" && <span className="ml-2 font-normal text-slate-500">Google&apos;s daily limit was used up last time.</span>}</th></tr>{pages.map((p) => {
          const ix = p.indexing as IndexingState, a = p.audit as PageAudit, g = idx.find((r) => r.url === p.url);
          const chk = afterPublishChecks({ http: a.http ?? null, noindex: false, selfCanonical: true, inSitemap: Boolean(g), linkedFromIndexed: true, indexNow: Boolean(ix.indexnowAt), inspected: Boolean(ix.inspectedAt), googleState: g?.state ?? null, publishedAt: ix.publishedAt ?? ix.indexnowAt ?? ix.inspectedAt ?? null });
          const link = inspectUrl(c, p.url!);
          return <tr key={p.id}><td><input type="checkbox" name="ids" value={p.id} aria-label="Tick" /></td><td className="max-w-[260px] break-all text-xs">{short(p.url)}</td>
            <td className="text-xs first-letter:uppercase">{g?.state.replace(/_/g, " ") ?? "—"}</td>
            <td className="text-xs"><span className={cn("mr-2", ix.indexnowAt ? "text-emerald-700" : "text-slate-500")}>{ix.indexnowAt ? "✓ Sent" : "Not sent"}<span className="sm:hidden"> to IndexNow</span></span>{chk.recheckDue && <Badge tone="amber">Recheck now</Badge>}</td>
            <td className="whitespace-nowrap text-xs">{link && <a href={link} target="_blank" rel="noreferrer" className="link mr-2">Open <OutArrow /></a>}
              {list === "accepted" || list === "tomorrow"
                ? <><span className={list === "accepted" ? "text-emerald-700" : "text-amber-700"}>{list === "accepted" ? `Google accepted · ${prettyDay(ix.inspectedAt!)}` : "Quota exceeded, try tomorrow"}</span> <button formAction={A.markIndexRequest.bind(null, p.id, "undo")} className="btn btn-sm ml-2" aria-label={`Undo the mark on ${short(p.url)}`}>Undo</button></>
                : <span className="inline-flex flex-wrap gap-1.5"><button formAction={A.markIndexRequest.bind(null, p.id, "accepted")} className="btn btn-sm">Google accepted</button><button formAction={A.markIndexRequest.bind(null, p.id, "quota")} className="btn btn-sm">Quota exceeded, try tomorrow</button></span>}</td></tr>;
        })}</Fragment>)}</Table>
      </Card></form>}
  </section>;
}
