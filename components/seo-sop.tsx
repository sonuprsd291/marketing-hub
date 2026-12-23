import { Fragment } from "react";
import { OutArrow } from "./move-arrow";
import Link from "@/components/client-link";
import { ChooseClient } from "@/components/choose-client";
import { PageHeader, Card, Table, Empty, Badge, Flash, Tabs } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { Can } from "@/components/permissions";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { num, cn } from "@/lib/format";
import type { Client, SeoKeyword, SeoPage, SeoRelease } from "@/lib/db";
import { workbook, sopFacts, ownSeedsOf, plannerRunOf, leftoverSeeds, profileTerms, listRuns, skippedKeywords, blockedByRule, autoExcluded, lastClear, CLEAR_LABEL, verdictContext, suggestionFor, googleCheckOf, inspectUrl, indexRows, aiHistory, SHEET_TABS, type Workbook, type PageAudit, type Brief, type IndexingState, asHidden, profileState, profileClashes } from "@/lib/seo-sop";
import { fitQueue, fitRunOf, fitRunning } from "@/lib/seo-keyword-ai";
import { seedBatches } from "@/lib/seo-seed-rules";
import { SKIP_LABEL, canAdd, type SkipReason } from "@/lib/seo-rank-rules";
import { stepStates, currentStep, phaseStates, nextAction, BRIEF_TAB_STEP as TAB_STEP, type StepState, type StepKey, type SopStep, type Ticks } from "@/lib/seo-sop-steps";
import {
  SEED_GROUP_LABEL, SEED_GROUPS, seedKeywords, SERVICE_KIND_LABEL, kindOf, groupVariants, SOP_INTENT_LABEL, VERDICT_LABEL, PRIORITY_LABEL, EXCLUDE_REASON_LABEL, SERP_SHOWS_LABEL, SOURCE_LABEL, ACTION_LABEL, ACTION_HELP, PAGE_TYPE_LABEL, PAGE_STATUS_LABEL,
  googleSearchUrl, cannibalisation, reviewVerdict, workOrderKey, type SopIntent, type PageType, type PageAction, type SeedGroup, type KeywordSource,
} from "@/lib/seo-sop-keywords";
import { QUERY_TYPES, QUERY_TYPE_LABEL, QUERY_SOURCE_LABEL, PLACEMENT_LABEL, typeCoverage, passed, type Check, type QuerySource } from "@/lib/seo-sop-content";
import { redirectRisks, riskFor, pageNumbers, siteIndex, type PageNumbers, type ReleaseResult } from "@/lib/seo-safe";
import type { LiveEvidence } from "@/lib/seo-google-check-rules";
import { FREEZE_DAYS, isFrozen, matchExistingPage, pageKeyOf, releaseWindows } from "@/lib/seo-safe-rules";
import { daysAgo, today } from "@/lib/dates";
import { ASSISTANTS, ASSISTANT_LABEL, aiPrompts, afterPublishChecks, AI_CRAWLERS, type CrawlerAccess, type LlmsAudit } from "@/lib/seo-sop-site";
import { FIELDS } from "@/lib/onpage/fields";
import { PROFILE_FIELDS, missingProfile, type ProfileKey } from "@/lib/business-profile";
import { profileKey } from "@/lib/seo-profile-rules";
import { SEO_PAGE } from "@/lib/seo-pages";
import { SHEET_SORTS, nextSort, parseSort, sortParam, sortSheet, type SheetSort, type SheetSortKey } from "@/lib/seo-sheet-rules";
import { MoreMenu } from "@/components/seo-flow";
import { SheetForm, TickAll } from "@/components/sheet-form";
import { PageListNote, PageListProvider, PageSelect } from "@/components/page-select";
import { pageList } from "@/lib/page-list";
import * as A from "@/app/(app)/seo/sop-actions/actions";

type Sp = Record<string, string | string[] | undefined>;
const s1 = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const short = (u: string | null | undefined) => { if (!u) return ""; try { const x = new URL(u); return x.pathname === "/" ? x.hostname : decodeURIComponent(x.pathname); } catch { return u; } };
const opts = <T extends string>(labels: Record<T, string>, empty?: string) => <>{empty !== undefined && <option value="">{empty}</option>}{(Object.entries(labels) as [T, string][]).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</>;
const q = (c: Client, extra: Record<string, string> = {}) => `?${new URLSearchParams({ client: c.id, ...extra })}`;
const sel = "rounded-md border border-slate-300 bg-white px-1.5 py-1 text-xs";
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
function NextCard({ c, states }: { c: Client; states: StepState[] }) {
  const next = nextAction(states);
  if (!next) return <section className="mb-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-900">Every step is done for {c.name}. Send the monthly report, then start again with next month&apos;s pages.</section>;
  return <section className="mb-5 flex flex-wrap items-center gap-4 rounded-2xl border border-amber-200 bg-amber-50 p-5" aria-labelledby="sop-next">
    <div className="min-w-0 flex-1">
      <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">Do this next · {next.phase.n} {next.phase.title}</p>
      <h2 id="sop-next" className="text-lg font-semibold text-slate-900">{next.label}</h2>
      {next.item && <p className="text-sm text-slate-600">{next.item.label}. <span className="text-slate-500">{next.item.detail}</span></p>}
    </div>
    <Link href={stepHref(c, next.step)} className="btn-primary">Start →</Link>
  </section>;
}

/** One step's checklist: ticked by the Hub when it can see the answer, otherwise by a person. */
export function StepChecklist({ c, state, back, compact = false }: { c: Client; state: StepState; back: string; compact?: boolean }) {
  return <ul className={cn("space-y-1.5 text-sm", compact && "text-xs")}>
    {state.items.map((i) => <li key={i.key} className="flex items-start gap-2">
      <span aria-hidden="true" className={cn("mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold", i.done ? "bg-emerald-600 text-white" : "border border-slate-300 text-transparent")}>✓</span>
      <span className="min-w-0 flex-1"><span className={i.done ? "text-slate-500" : "text-slate-900"}>{i.label}</span>{!compact && <span className="block text-xs text-slate-500">{i.detail}</span>}</span>
      {(i.manual || !i.done) && <form action={A.tickItem}><Hidden c={c} back={back} /><input type="hidden" name="key" value={`${state.step.key}.${i.key}`} /><input type="hidden" name="on" value={i.done ? "0" : "1"} />
        <button className="text-xs text-blue-700 hover:underline">{i.done ? "Untick" : i.manual ? "Tick" : "Tick anyway"}</button></form>}
    </li>)}
  </ul>;
}

/** A step's page: its number and name, one line on what it produces, and the checklist folded into one row so the work starts high on the screen. */
function StepHeader({ c, states, k, back, title, actions, extra, note }: { c: Client; states: StepState[]; k: StepKey; back: string; /** For a page that belongs to a step but has its own name. */ title?: string; actions?: React.ReactNode; extra?: React.ReactNode; note?: React.ReactNode }) {
  const st = states.find((s) => s.step.key === k)!, open = st.items.find((i) => !i.done);
  return <>
    <header className="seo-head"><div className="min-w-0"><h1>{title ?? `${st.step.n}. ${st.step.title}`}</h1><p>{c.name} · {note ?? `${st.step.output}.`}</p></div>{actions && <div className="seo-head-actions">{actions}</div>}</header>
    <details className="seo-check">
      <summary>{st.status === "done" ? "✓ Step done" : `Checklist ${st.done}/${st.total}`}{open && <span> · next: {open.label}</span>}</summary>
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
      <h2 className="mb-1 text-base font-semibold text-slate-900">{p.phase.n}. {p.phase.title} <span className="text-sm font-normal text-slate-500">· {p.done}/{p.total}</span></h2>
      <p className="mb-3 text-sm text-slate-600">{p.phase.what}</p>
      <div className="grid items-start gap-3 md:grid-cols-2">
        {p.steps.map((s) => <details key={s.step.key} open={s.step.key === cur?.step.key} className="rounded-xl border border-slate-200 bg-white p-4">
          <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
            <Badge tone={s.status === "done" ? "green" : s.status === "doing" ? "amber" : "gray"}>{s.status === "done" ? "Done" : `${s.done}/${s.total}`}</Badge>{s.step.n}. {s.step.title}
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

/** The SEO overview for one client: what to do next, and the four phases. */
export async function SopOverview({ c }: { c: Client }) {
  const w = await workbook(c.id);
  const states = stepStates(await sopFacts(c, w), w.wf.ticks as Ticks);
  return <section className="mb-5" aria-label="SEO steps">
    <NextCard c={c} states={states} />
    <p className="-mt-2 mb-5 text-right text-sm"><Link href={`/seo/steps?client=${c.id}`} className="text-blue-700">All steps & checklists →</Link></p>
  </section>;
}

// ─── Step 1: services, seeds, sources, data ─────────────
function ServiceFields({ s }: { s?: { kind: string; name: string; segments: string[]; problems: string[]; alternatives: string[]; areas: string[]; pillarUrl: string | null } }) {
  const area = (name: string, label: string, hint: string, v?: string[]) => <label className="block"><span className="label">{label}</span><textarea name={name} rows={3} className={input} defaultValue={v?.join("\n")} placeholder={hint} /></label>;
  return <div className="grid gap-3 md:grid-cols-3">
    <label className="block"><span className="label">Service or product line</span><input name="name" required className={input} defaultValue={s?.name} placeholder="A short name buyers would type" /></label>
    <label className="block"><span className="label">Type (decides the seeds)</span><select name="kind" className={input} defaultValue={s?.kind ?? "auto"}>{opts(SERVICE_KIND_LABEL)}</select></label>
    <div><label className="block"><span className="label">Main page (pillar)</span><PageSelect name="pillarUrl" value={s?.pillarUrl} empty="No main page yet" label="Main page" className={input} /></label><PageListNote /></div>
    {area("segments", "Who buys it, one per line", "cafes\nhotels\noffices", s?.segments)}
    {area("problems", "Problems it solves (for briefs, not keywords)", "leaking cups\nlate deliveries", s?.problems)}
    {area("alternatives", "Alternatives buyers compare, one per line", "plastic cups\nglass cups", s?.alternatives)}
    {area("areas", "Areas served, one per line", "Delhi\nNoida", s?.areas)}
  </div>;
}

export async function SopServices({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const d = await load(sp);
  if (!d) return pick(SEO_PAGE.services, "/seo/services", "Keyword research starts from one client's services.");
  const { c, w, states } = d, back = "/seo/services";
  const bySource = new Map<string, number>(), own = ownSeedsOf(w.wf), planned = plannerRunOf(w.wf), old = leftoverSeeds(w.keywords).length, { batches } = seedBatches(w.services, own), terms = profileTerms(c, w.services); for (const k of w.keywords) for (const s of k.sources) if (s !== "seed") bySource.set(s, (bySource.get(s) ?? 0) + 1);
  const runs = await listRuns(c.id), kept = blockedByRule(c, w), skipSource = s1(sp.source), skipReason = s1(sp.reason) in SKIP_LABEL ? s1(sp.reason) : "", skipOpen = s1(sp.skipped) === "1", at = Math.max(1, Number(s1(sp.p)) || 1);
  const skipped = skipOpen ? await skippedKeywords(c.id, { source: skipSource || undefined, reason: skipReason || undefined }) : [], nSkipped = (r: { reasons: object }) => Object.values(r.reasons).reduce((n: number, x) => n + Number(x), 0);
  const skipHref = (x: Record<string, string>) => `/seo/services${q(c, { skipped: "1", ...x })}#skipped`, now = { ...(skipSource ? { source: skipSource } : {}), ...(skipReason ? { reason: skipReason } : {}) };
  const list = await pageList(c.id);
  return <PageListProvider key={c.id} clientId={c.id} list={list}>
    <StepHeader c={c} states={states} k="research" back={back} extra="Seeds go to Google Keyword Planner, which finds the keywords. Search Console, Google autocomplete and the business profile add to them. All free." />
    <Flash sp={sp} />
    <Card title="Services and segments" actions={<form action={A.servicesFromProfile}><Hidden c={c} back={back} /><SubmitButton className="btn btn-sm" pendingText="Adding…">Add from business profile</SubmitButton></form>}>
      {!w.services.length && <p className="mb-4 text-sm text-slate-600">List every service or product line, who buys it, the problems it solves and what buyers compare it with. Everything else is built from this.</p>}
      <div className="space-y-3">
        {w.services.map((s) => {
          const groups = new Set(seedKeywords(s).map((x) => x.group));
          return <details key={s.id} className="rounded-xl border border-slate-200 p-3">
            <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm"><strong>{s.name}</strong> <Badge tone="blue">{SERVICE_KIND_LABEL[kindOf(s)]}</Badge>
              <span className="text-xs text-slate-500">{s.segments.length} segments · {s.problems.length} problems · {s.alternatives.length} alternatives · {s.areas.length} areas</span>
              <Badge tone={groups.size >= SEED_GROUPS.length ? "green" : "amber"}>{groups.size}/{SEED_GROUPS.length} seed groups</Badge>{s.pillarUrl && <span className="text-xs text-slate-500">{short(s.pillarUrl)}</span>}</summary>
            <form action={A.saveService} className="mt-3 space-y-3"><Hidden c={c} back={back} /><input type="hidden" name="id" value={s.id} /><ServiceFields s={s} />
              <div className="flex gap-2"><SubmitButton className="btn-primary btn-sm">Save</SubmitButton><SubmitButton className="btn btn-sm" formAction={A.deleteService} confirm={`Remove ${s.name}? Its keywords stay.`}>Remove</SubmitButton></div></form>
          </details>;
        })}
      </div>
      <details className="mt-4" open={!w.services.length}><summary className="cursor-pointer text-sm font-medium text-blue-700">+ Add a service</summary>
        <form action={A.saveService} className="mt-3 space-y-3"><Hidden c={c} back={back} /><ServiceFields /><SubmitButton className="btn-primary btn-sm">Add service</SubmitButton></form></details>
    </Card>

    <Card title="Find keywords in Google Keyword Planner" className="mt-5">
      <p className="mb-3 text-sm text-slate-600">Seeds are only used to search Keyword Planner. They are not added to the sheet; the keywords Keyword Planner finds are, with their monthly searches. Each service makes its own seeds. It is free and changes nothing in Google Ads.</p>
      {batches.length > 0 && <details className="mb-3 text-sm"><summary className="cursor-pointer text-blue-700">See the {num(batches.reduce((n, b) => n + b.seeds.length, 0))} seeds that will be searched</summary>
        <ul className="mt-2 space-y-1.5 text-xs text-slate-600">{batches.map((b, i) => <li key={i}><strong>{b.label}:</strong> {b.seeds.join(", ")}</li>)}</ul></details>}
      <form action={A.findPlannerKeywords} className="space-y-3"><Hidden c={c} back={back} />
        <label className="block"><span className="label">Your own seeds, one per line (optional)</span><textarea name="seeds" rows={4} className={input} defaultValue={own.join("\n")} placeholder={w.services[0] ? `${w.services[0].name.toLowerCase()} near me` : "one short search per line"} /></label>
        <div className="flex flex-wrap items-center gap-2"><SubmitButton className="btn-primary btn-sm" pendingText="Searching Keyword Planner…">Find keywords in Keyword Planner</SubmitButton><SubmitButton className="btn btn-sm" formAction={A.suggestSeeds} pendingText="Asking the AI…">Suggest seeds with AI</SubmitButton><SubmitButton className="btn btn-sm" formAction={A.saveSeeds} pendingText="Saving…">Only save my seeds</SubmitButton>
          {planned && <span className="text-xs text-slate-500">Last search {niceDay(planned.at.slice(0, 10))}: {num(planned.found)} found, {num(planned.added)} new in the sheet.</span>}</div>
      </form>
      {old > 0 && <form action={A.removeOldSeeds} className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600"><Hidden c={c} back={back} />
        {num(old)} old seed{old === 1 ? " is" : "s are"} still in the sheet with no searches and no decision from your team.
        <SubmitButton className="btn btn-sm" pendingText="Removing…" confirm="Remove old seeds with no searches from the sheet? Keywords your team decided on, or that people search, stay.">Remove old seeds</SubmitButton></form>}
    </Card>

    {runs.length > 0 && <Card title="Last run of each source" className="mt-5" actions={<Link href={skipHref({})} className="btn btn-sm" scroll>Open the skipped list</Link>}>
      <Table head={["Source", "Found", "Added", "Already there", "Skipped", "Why skipped"]} align={["left", "right", "right", "right", "right", "left"]} stack>{runs.map((r) => <tr key={r.source}>
        <td className="px-4 py-2.5" data-label="Source"><strong className="font-medium">{SOURCE_LABEL[r.source as KeywordSource] ?? r.source}</strong><span className="block text-xs text-slate-500">{niceDay(r.at.toISOString().slice(0, 10))}</span></td>
        <td className="px-4 py-2.5 text-right tabular-nums" data-label="Found">{num(r.found)}</td>
        <td className="px-4 py-2.5 text-right tabular-nums" data-label="Added">{num(r.added)}{r.excluded > 0 && <span className="block text-xs text-slate-500">{num(r.excluded)} to Excluded</span>}</td>
        <td className="px-4 py-2.5 text-right tabular-nums" data-label="Already there">{num(r.already)}</td>
        <td className="px-4 py-2.5 text-right tabular-nums" data-label="Skipped">{num(nSkipped(r))}</td>
        <td className="px-4 py-2.5 text-xs text-slate-600" data-label="Why skipped">{(Object.entries(r.reasons) as [SkipReason, number][]).map(([k, n]) => <Link key={k} href={skipHref({ source: r.source, reason: k })} className="link block">{SKIP_LABEL[k]}: {num(n)}</Link>)}{r.note && <span className="block text-amber-800">{r.note}</span>}{!nSkipped(r) && !r.note && "—"}</td>
      </tr>)}</Table>
    </Card>}

    {skipOpen && <Card id="skipped" title="Skipped keywords" className="mt-5" actions={<Link href={`/seo/services?client=${c.id}`} className="btn btn-sm">Close</Link>}>
      <form action="/seo/services#skipped" className="mb-3 flex flex-wrap items-center gap-2"><input type="hidden" name="client" value={c.id} /><input type="hidden" name="skipped" value="1" />
        <select name="source" defaultValue={skipSource} aria-label="Source" className={sel}><option value="">Every source</option>{runs.filter(nSkipped).map((r) => <option key={r.source} value={r.source}>{SOURCE_LABEL[r.source as KeywordSource] ?? r.source}</option>)}</select>
        <select name="reason" defaultValue={skipReason} aria-label="Reason" className={sel}>{opts(SKIP_LABEL, "Every reason")}</select><button className="btn btn-sm">Filter</button></form>
      {!skipped.length ? <p className="text-sm text-slate-600">Nothing skipped here.</p> : <form action={A.addSkipped.bind(null, false)}><Hidden c={c} back={`/seo/services?${new URLSearchParams({ skipped: "1", ...now })}`} /><input type="hidden" name="hash" value="skipped" />{skipSource && <input type="hidden" name="source" value={skipSource} />}{skipReason && <input type="hidden" name="reason" value={skipReason} />}
        <div className="mb-3 flex flex-wrap items-center gap-2"><SubmitButton className="btn-primary btn-sm" pendingText="Adding…">Add ticked keywords</SubmitButton>
          {skipReason && canAdd(skipReason as SkipReason) && <SubmitButton className="btn btn-sm" formAction={A.addSkipped.bind(null, true)} pendingText="Adding…" confirm={`Add all ${num(skipped.length)} keywords in this list to the sheet?`}>Add all {num(skipped.length)}</SubmitButton>}
          <span className="text-xs text-slate-500">Best matches first. Keywords you add are never excluded by the profile.</span></div>
        <Table head={["", "Keyword", "Searches", "Found in", "Why skipped"]} align={["left", "left", "right"]}>{skipped.slice((at - 1) * PER, at * PER).map((k) => <tr key={k.keyword}>
          <td className="px-4 py-2">{canAdd(k.reason) && <input type="checkbox" name="skip" value={k.keyword} aria-label={`Tick ${k.keyword}`} />}</td>
          <td className="px-4 py-2 text-sm">{k.keyword}</td>
          <td className="px-4 py-2 text-right tabular-nums">{k.searches === null ? "—" : k.source === "gsc" ? `${num(k.searches)} impr.` : num(k.searches)}</td>
          <td className="px-4 py-2 text-xs text-slate-600">{SOURCE_LABEL[k.source] ?? k.source}</td>
          <td className="px-4 py-2 text-xs text-slate-600">{k.why ?? SKIP_LABEL[k.reason]}</td></tr>)}</Table>
        <div className="mt-3 flex items-center gap-3 text-sm">{at > 1 && <Link href={skipHref({ ...now, p: String(at - 1) })} className="link">← Previous</Link>}<span className="text-slate-500">{(at - 1) * PER + 1}–{Math.min(at * PER, skipped.length)} of {num(skipped.length)}</span>{at * PER < skipped.length && <Link href={skipHref({ ...now, p: String(at + 1) })} className="link">Next →</Link>}</div>
      </form>}
    </Card>}

    <Card title="What the client profile keeps out" className="mt-5" actions={<Link href={`/clients/${c.id}/edit`} className="btn btn-sm">Edit the profile</Link>}>
      {terms.active.length || terms.brands.length ? <><p className="text-sm text-slate-600">New keywords with these words, singular or plural and in any order, go straight to Excluded. “Allow” brings back what a rule excluded.</p>
        <ul className="mt-3 divide-y divide-slate-100 text-sm">{[...terms.active.map((t) => ({ rule: t.term, from: t.reason === "not_sold" ? "Never sell" : "Never say" })), ...terms.brands.map((b) => ({ rule: b, from: "Competitor" }))].map((t) => <li key={`${t.from}${t.rule}`} className="flex flex-wrap items-center gap-2 py-1.5"><strong className="font-medium text-slate-800">{t.rule}</strong><span className="text-xs text-slate-500">{t.from} · {num(kept.get(t.rule) ?? 0)} excluded</span>
          {(kept.get(t.rule) ?? 0) > 0 && <form action={A.allowRule} className="ml-auto"><Hidden c={c} back={back} /><input type="hidden" name="rule" value={t.rule} /><SubmitButton className="btn btn-sm" pendingText="Allowing…" confirm={`Bring back the ${num(kept.get(t.rule)!)} keywords “${t.rule}” excluded?`}>Allow these {num(kept.get(t.rule)!)}</SubmitButton></form>}</li>)}</ul></>
        : <p className="text-sm text-amber-800">Nothing yet. Fill in “What you never sell”, “Never say or do” and “Competitors” in the client profile, one short term each, such as “empty bottles”.</p>}
      {terms.tooCommon.length > 0 && <p className="mt-2 text-sm text-amber-800">Too common to use alone: {terms.tooCommon.join(", ")}. Add the product, as in “[product] {terms.tooCommon[0]}”.</p>}
      {terms.alsoSold.length > 0 && <p className="mt-2 text-sm text-amber-800">Not used, because the profile or services also list {terms.alsoSold.length === 1 ? "it" : "them"} as sold: {terms.alsoSold.join(", ")}. Correct one of the two.</p>}
    </Card>

    <Card id="add-keywords" title="Add from other free sources (at least three in all)" className="mt-5">
      <div className="mb-4 flex flex-wrap gap-2 text-xs">{(Object.entries(SOURCE_LABEL) as [KeywordSource, string][]).filter(([s]) => bySource.get(s)).map(([s, l]) => <Badge key={s}>{l}: {bySource.get(s)}</Badge>)}<Badge tone={bySource.size >= 3 ? "green" : "amber"}>{bySource.size} {bySource.size === 1 ? "source" : "sources"}</Badge></div>
      <div className="flex flex-wrap gap-2">
        {([["area", "Service + area phrases"], ["autocomplete", "Google autocomplete"], ["gsc", "Search Console queries"], ["rank", "Rank tracker keywords"], ["profile", "Profile keywords"]] as const).map(([k, l]) =>
          <form key={k} action={A.importKeywords}><Hidden c={c} back={back} /><input type="hidden" name="from" value={k} /><SubmitButton className="btn btn-sm" pendingText="Adding…">+ {l}</SubmitButton></form>)}
        <Link href={`/seo/keywords?client=${c.id}`} className="btn btn-sm">See saved Keyword Planner searches →</Link>
      </div>
      <form action={A.importKeywords} className="mt-4 space-y-2"><Hidden c={c} back={back} /><input type="hidden" name="from" value="manual" />
        <label className="block"><span className="label">Paste keywords (competitor pages, AI tools, sales team, forums)</span><textarea name="typed" rows={4} className={input} placeholder={"one per line\nlines with commas are not split"} /></label>
        <SubmitButton className="btn btn-sm">Add to the sheet</SubmitButton></form>
    </Card>

    <Card title="Volume and Search Console data" className="mt-5" actions={<form action={A.refreshData}><Hidden c={c} back={back} /><SubmitButton className="btn-primary btn-sm" pendingText="Pulling data…">Pull data for every keyword</SubmitButton></form>}>
      <p className="text-sm text-slate-600">Volume comes from Google Ads Keyword Planner (free with an Ads account) or a Keyword Planner file uploaded in <Link href={`/seo/search-data?client=${c.id}`} className="link">Search terms</Link>. Impressions, clicks, position and top page come from Search Console. DataForSEO stays off unless an owner turns it on in Settings.</p>
      <p className="mt-2 text-sm"><strong>{num(w.keywords.filter((k) => k.volumeKnown || k.impressions > 0).length)}</strong> of {num(w.keywords.length)} keywords have data. <Link href={`/seo/sheet?client=${c.id}`} className="link">Open the sheet →</Link></p>
    </Card>
  </PageListProvider>;
}

// ─── Step 2: the keyword sheet ────────────────────────
const PER = 150;
export async function SopSheet({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const d = await load(sp);
  if (!d) return pick("Keyword sheet", "/seo/sheet", "The keyword sheet is per client.");
  const { c, w, states } = d;
  const view = ["check", "ready", "kept", "excluded"].includes(s1(sp.view)) ? s1(sp.view) : "all", text = s1(sp.q).trim().toLowerCase(), svc = s1(sp.service), sort = parseSort(s1(sp.sort));
  const page = Math.max(1, Number(s1(sp.p)) || 1);
  const ctx = verdictContext(c, w.services);
  // Near-duplicates are one row, led by the most searched.
  const groups = groupVariants(w.keywords), heads = groups.map((g) => g.head), othersOf = new Map(groups.map((g) => [g.head.id, g.others]));
  const [cleared, ai] = [await lastClear(c.id), fitRunOf(w.wf)], unread = fitQueue(w.keywords, ctx.fitKey).length;
  const due = new Set(heads.filter((k) => googleCheckOf(k, ctx, w.live) === "due").map((k) => k.id)), isReady = (k: SeoKeyword) => k.verdict === "pending" && !due.has(k.id);
  const pageName = new Map(w.pages.map((p) => [p.id, p.primaryKeyword ?? short(p.url)])), svcName = new Map(w.services.map((s) => [s.id, s.name]));
  const inView = (k: SeoKeyword) => view === "check" ? due.has(k.id) : view === "ready" ? isReady(k) : view === "kept" ? k.verdict === "keep" : view === "excluded" ? k.verdict === "exclude" : true;
  const rows = sortSheet(heads.filter((k) => (!text || [k, ...othersOf.get(k.id)!].some((x) => x.keyword.includes(text))) && (!svc || k.serviceId === svc) && inView(k)).map((k) => ({ ...k, page: k.pageId ? pageName.get(k.pageId) ?? "" : "" })), sort);
  const shown = rows.slice((page - 1) * PER, page * PER);
  /** This list with something changed: another view, order or page. */
  const at = (x: { view?: string; sort?: SheetSort; p?: number }) => { const o = x.sort ?? sort, v = x.view ?? view; return { ...(v === "all" ? {} : { view: v }), ...(text ? { q: text } : {}), ...(svc ? { service: svc } : {}), ...(sortParam(o) === "volume-desc" ? {} : { sort: sortParam(o) }), ...(x.p && x.p > 1 ? { p: String(x.p) } : {}) } as Record<string, string>; };
  const back = `/seo/sheet?${new URLSearchParams(at({ p: page }))}`, checking = view === "check";
  const count = (v: string) => v === "all" ? heads.length : v === "check" ? due.size : v === "ready" ? heads.filter(isReady).length : heads.filter((k) => k.verdict === (v === "kept" ? "keep" : "exclude")).length;
  return <>
    <StepHeader c={c} states={states} k="filter" back={back}
      note={checking ? "Open Google (the arrow), look at the top 10 and say what it shows." : undefined}
      extra={checking ? "Only High and Medium keywords the Hub has no Google results for. Commercial pages → keep; articles or directories → informational; a different meaning → exclude. Claude in Chrome can tag them through the connector."
        : view === "ready" ? "These need no look at Google: the profile, stored live results, a page-one position or a low priority already gives a suggestion. Read them, change what is wrong, then accept." : undefined}
      actions={<><form action={A.checkFit}><Hidden c={c} back={back} /><SubmitButton className="btn btn-sm" pendingText="AI is reading…" blockedReason={fitRunning(ai) ? "The AI is already checking this sheet." : unread ? undefined : "Every keyword is checked against the current profile."}>{unread ? `Check ${num(unread)} with AI` : "Checked by AI"}</SubmitButton></form><a href={`/api/seo/sop-export${q(c, { tab: view === "excluded" ? "excluded" : view === "kept" ? "buyer" : "seed" })}`} className="btn btn-sm" download>Export CSV</a>
        <MoreMenu label="More actions" className="kw-actions">
          <form action={A.acceptAll}><Hidden c={c} back={back} /><SubmitButton className="" pendingText="Accepting…">Accept all suggestions</SubmitButton></form>
          {(Object.entries(CLEAR_LABEL) as [string, string][]).map(([k, l]) => <form key={k} action={A.clearSheet} className="kw-danger"><Hidden c={c} back={back} /><input type="hidden" name="scope" value={k} /><SubmitButton className="" permission="delete_content" pendingText="Clearing…" confirm={`Clear ${l} from ${c.name}'s sheet? You can undo the last clear from this menu.`}>Clear {l}</SubmitButton></form>)}
          {cleared && <form action={A.undoClear}><Hidden c={c} back={back} /><SubmitButton className="" permission="delete_content" pendingText="Putting back…">Undo the last clear<span>{num(cleared.count)} keywords</span></SubmitButton></form>}
          <form action={A.untrackNoVolume} className="kw-danger"><Hidden c={c} back={back} /><SubmitButton className="" pendingText="Removing…" confirm="Remove keywords nobody searches from Rankings? Their saved positions are deleted for good. Excluded keywords are already off and keep theirs.">Untrack zero-volume keywords<span>Deletes their saved positions. This can&apos;t be undone.</span></SubmitButton></form>
        </MoreMenu></>} />
    <Flash sp={sp} />
    <div className="kw-filter">
      <nav aria-label="Keyword lists">{[["all", "All"], ["check", "Check on Google"], ["ready", "Ready to decide"], ["kept", "Kept"], ["excluded", "Excluded"]].map(([k, l]) => <Link key={k} href={`/seo/sheet${q(c, at({ view: k }))}`} aria-current={k === view ? "page" : undefined}>{l} <span>{num(count(k))}</span></Link>)}</nav>
      <form action="/seo/sheet"><input type="hidden" name="client" value={c.id} /><input type="hidden" name="view" value={view} /><input type="hidden" name="sort" value={sortParam(sort)} />
        <input name="q" type="search" defaultValue={text} placeholder="Filter this list" aria-label="Filter this list" className={sel} />
        {w.services.length > 1 && <select name="service" defaultValue={svc} aria-label="Service" className={sel}><option value="">All services</option>{w.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
        <button className="btn btn-sm">Filter</button></form>
    </div>
    {!shown.length ? <Card><Empty title={text || svc ? "No keyword matches" : checking ? "Nothing left to check on Google" : view === "ready" ? "Nothing waiting" : "No keywords here"}>{text || svc ? <Link href={`/seo/sheet${q(c, view === "all" ? {} : { view })}`} className="link">Clear the filter</Link> : checking ? (count("ready") ? <><Link href={`/seo/sheet${q(c, { view: "ready" })}`} className="link">{num(count("ready"))} keywords</Link> have a suggestion to accept.</> : "Every keyword has a verdict.") : view === "ready" ? "Every keyword that needs no Google check has a verdict." : <>Start in <Link href={`/seo/services?client=${c.id}`} className="link">Keyword research</Link>.</>}</Empty></Card> :
      <SheetForm action={A.saveSheet} save={<SubmitButton className="btn-primary btn-sm" pendingText="Saving…">Save changes</SubmitButton>} bulk={<>
        <select name="bulk" className={sel} defaultValue="" aria-label="What to do with the ticked keywords"><option value="">Choose…</option><option value="accept">Accept the suggestion</option>
          <optgroup label="Verdict">{(Object.entries(VERDICT_LABEL)).map(([k, v]) => <option key={k} value={`verdict:${k}`}>{v}</option>)}</optgroup>
          <optgroup label="Priority">{(Object.entries(PRIORITY_LABEL)).map(([k, v]) => <option key={k} value={`priority:${k}`}>{v}</option>)}</optgroup>
          <optgroup label="Google shows">{(Object.entries(SERP_SHOWS_LABEL)).map(([k, v]) => <option key={k} value={`serp:${k}`}>{v}</option>)}</optgroup>
          <option value="delete">Delete…</option></select>
        <select name="reason" className={sel} defaultValue="" aria-label="Reason to exclude">{opts(EXCLUDE_REASON_LABEL, "Reason (to exclude)")}</select>
        <SubmitButton className="btn btn-sm" formAction={A.bulkKeywords}>Apply</SubmitButton></>}>
        <Hidden c={c} back={back} />
        <table className="kw-table">
          <thead><tr><th className="kw-tick"><TickAll /></th>
            {(["keyword", "volume", "position", ...(checking ? ["google"] : []), "verdict", "page", "priority"] as (SheetSortKey | "google")[]).map((k) => k === "google" ? <th key={k}>Google shows</th> :
              <th key={k} className={k === "volume" || k === "position" ? "kw-num" : undefined} aria-sort={sort.key === k ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
                <Link href={`/seo/sheet${q(c, at({ sort: nextSort(sort, k) }))}`} scroll={false}>{SHEET_SORTS[k]}<span aria-hidden="true">{sort.key === k ? (sort.dir === "asc" ? "↑" : "↓") : "↕"}</span></Link></th>)}
          </tr></thead>
          <tbody>{shown.map((k) => <SheetRow key={`${k.id}|${savedAs(k)}`} c={c} k={k} others={othersOf.get(k.id)!} svc={svcName.get(k.serviceId ?? "") ?? ""} hint={k.verdict === "pending" ? suggestionFor(k, ctx, w.live) : null} live={w.live.get(k.keyword)} due={due.has(k.id)} checking={checking} />)}</tbody>
        </table>
        <div className="mt-3 flex items-center gap-3 text-sm">
          {page > 1 && <Link href={`/seo/sheet${q(c, at({ p: page - 1 }))}`} className="link">← Previous</Link>}
          <span className="text-slate-500">{(page - 1) * PER + 1}–{(page - 1) * PER + shown.length} of {num(rows.length)}</span>
          {page * PER < rows.length && <Link href={`/seo/sheet${q(c, at({ p: page + 1 }))}`} className="link">Next →</Link>}
        </div>
      </SheetForm>}
  </>;
}
/** What is saved now, in the order saveSheet and SheetForm compare: verdict, reason, priority, Google shows, intent. */
const known = (labels: Record<string, string>, v: string | null) => (v && Object.hasOwn(labels, v) ? v : ""); // a value no list offers shows as empty, so it is not an edit
const savedAs = (k: SeoKeyword) => [k.verdict, known(EXCLUDE_REASON_LABEL, k.excludeReason), known(PRIORITY_LABEL, k.priority), known(SERP_SHOWS_LABEL, k.serpShows), k.intent].join("|");
/** One keyword: a table row on a computer, a small card on a phone. Everything that isn't needed to decide sits under "Details". */
function SheetRow({ c, k, others, svc, hint, live, due, checking }: { c: Client; k: SeoKeyword & { page: string }; others: SeoKeyword[]; svc: string; hint: ReturnType<typeof suggestionFor> | null; live?: LiveEvidence; due: boolean; checking: boolean }) {
  const google = <><select name={`s_${k.id}`} data-row={k.id} defaultValue={k.serpShows ?? ""} className={sel} aria-label={`What Google shows for ${k.keyword}`}>{opts(SERP_SHOWS_LABEL, "Not checked")}</select>
    {!k.serpShows && live?.shows && live.showsDate && <span className="kw-sub">Live {niceDay(live.showsDate)}: {SERP_SHOWS_LABEL[live.shows]}</span>}</>;
  return <tr data-kw={k.id} className={k.verdict === "exclude" ? "is-excluded" : undefined}>
    <td className="kw-tick"><input type="checkbox" name="ids" value={k.id} aria-label={`Tick ${k.keyword}`} /><input type="hidden" name="row" value={k.id} /><input type="hidden" name={`o_${k.id}`} value={savedAs(k)} /></td>
    <td className="kw-word"><a href={googleSearchUrl(k.keyword)} target="_blank" rel="noreferrer" title="Open Google in a new tab">{k.keyword} <OutArrow /></a>
      {others.length > 0 && <span className="kw-sub" title={others.map((o) => o.keyword).join("\n")}>Same search: {others.slice(0, 3).map((o) => o.keyword).join(", ")}{others.length > 3 ? ` and ${others.length - 3} more` : ""}</span>}
      {hint && <span className="kw-hint"><Badge tone={hint.verdict === "keep" ? "green" : hint.verdict === "exclude" ? "red" : "amber"}>{VERDICT_LABEL[hint.verdict]}{hint.priority ? ` · ${PRIORITY_LABEL[hint.priority]}` : ""}</Badge> {hint.why}</span>}
      {!hint && due && <span className="kw-hint is-warn">Kept without a look at Google</span>}
      <details className="kw-more"><summary>Details</summary><dl>
        <div><dt>Intent</dt><dd><select name={`i_${k.id}`} data-row={k.id} defaultValue={k.intent} className={sel} aria-label={`Intent of ${k.keyword}`}>{opts(SOP_INTENT_LABEL)}</select></dd></div>
        {!checking && <div><dt>Google shows</dt><dd>{google}</dd></div>}
        <div><dt>Service</dt><dd>{[svc, SEED_GROUP_LABEL[k.seedGroup as SeedGroup]].filter(Boolean).join(" · ") || "—"}</dd></div>
        <div><dt>Impressions</dt><dd>{num(k.impressions)}</dd></div>
        <div><dt>Found in</dt><dd>{k.sources.map((s) => SOURCE_LABEL[s as KeywordSource] ?? s).join(", ") || "—"}</dd></div>
      </dl></details></td>
    <td className="kw-num" data-label="Volume">{k.searches ? num(k.searches) : k.sources.includes("area") ? <span className="kw-sub">No search data</span> : k.volumeKnown ? num(0) : "—"}</td>
    <td className="kw-num" data-label="Position">{k.position ? k.position.toFixed(1) : "—"}</td>
    {checking && <td className="kw-google" data-label="Google shows">{google}</td>}
    <td className="kw-verdict" data-label="Verdict"><select name={`v_${k.id}`} data-row={k.id} defaultValue={k.verdict} className={cn(sel, k.verdict === "keep" && "border-emerald-400", k.verdict === "exclude" && "border-red-300")} aria-label={`Verdict for ${k.keyword}`}>{opts(VERDICT_LABEL)}</select>
      <select name={`r_${k.id}`} data-row={k.id} defaultValue={k.excludeReason ?? ""} className={cn(sel, "kw-reason")} aria-label={`Why ${k.keyword} is excluded`}>{opts(EXCLUDE_REASON_LABEL, "Pick a reason")}</select>
      {k.verdict === "exclude" && k.note && <span className="kw-sub">{k.note}</span>}
      {autoExcluded(k) && <SubmitButton className="btn btn-sm" formAction={A.allowKeyword.bind(null, k.id)} pendingText="Allowing…">Allow</SubmitButton>}</td>
    <td className="kw-page" data-label="Page">{k.page && k.pageId ? <Link href={`/seo/briefs${q(c, { page: k.pageId, tab: "brief" })}`}>{k.page}</Link> : k.verdict === "keep" ? <Link href={`/seo/review${q(c, { view: "map" })}#unmapped`} className="is-missing">Choose a page</Link> : <span className="text-slate-400">—</span>}</td>
    <td className="kw-priority" data-label="Priority"><select name={`p_${k.id}`} data-row={k.id} defaultValue={k.priority ?? ""} className={sel} aria-label={`Priority of ${k.keyword}`}>{opts(PRIORITY_LABEL, "—")}</select></td>
  </tr>;
}

// ─── Step 3: Keyword Review and Keyword Map ─────────────
export async function SopReview({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const d = await load(sp);
  if (!d) return pick("Keyword Review", "/seo/review", "The Keyword Review is per client.");
  const { c, w, states } = d, view = s1(sp.view) === "map" ? "map" : "review", back = `/seo/review?view=${view}`;
  const kwOf = (p: SeoPage) => w.keywords.filter((k) => k.pageId === p.id);
  const issues = cannibalisation(w.pages.map((p) => ({ id: p.id, url: p.url, primary: p.primaryKeyword, intent: p.intent as SopIntent, cluster: p.cluster })));
  const ordered = [...w.pages].sort((a, b) => workOrderKey({ pageType: a.pageType as PageType, action: a.action as PageAction, volume: kwOf(a).reduce((s, k) => s + (k.searches ?? 0), 0) }) - workOrderKey({ pageType: b.pageType as PageType, action: b.action as PageAction, volume: kwOf(b).reduce((s, k) => s + (k.searches ?? 0), 0) }));
  const unmapped = w.keywords.filter((k) => k.verdict === "keep" && !k.pageId);
  // Frozen pages go to the end: nothing to do there until their result can be read.
  const frozen = frozenOf(w), rows = [...ordered.filter((p) => !frozen(p)), ...ordered.filter((p) => frozen(p))];
  const merging = ordered.filter((p) => p.action === "merge" && p.mergeInto && p.url);
  const [list, risks, site] = await Promise.all([pageList(c.id), redirectRisks(c.id, merging.map((p) => p.url!)), ordered.some((p) => !p.url) ? siteIndex(c) : null]);
  const already = (p: SeoPage) => (!p.url && site && p.primaryKeyword ? matchExistingPage(p.primaryKeyword, p.intent as SopIntent, site) : null);
  return <PageListProvider key={c.id} clientId={c.id} list={list}>
    <StepHeader c={c} states={states} k="map" back={back} extra="One primary keyword per page, grouped by what the buyer wants. Existing pages first; new pages only for real gaps."
      actions={<><form action={A.buildMap}><Hidden c={c} back={back} /><SubmitButton className="btn-primary btn-sm" pendingText="Mapping…">{w.pages.length ? "Update the map" : "Build the map"}</SubmitButton></form>
        <form action={A.syncRanks}><Hidden c={c} back={back} /><SubmitButton className="btn btn-sm" pendingText="Syncing…">Track mapped keywords</SubmitButton></form>
        <a href={`/api/seo/sop-export${q(c, { tab: view === "map" ? "map" : "review" })}`} className="btn btn-sm" download>Export CSV</a></>} />
    <Flash sp={sp} />
    <Tabs active={view} items={[{ key: "review", label: `Keyword Review (${w.pages.length} pages)`, href: `/seo/review${q(c)}` }, { key: "map", label: "Keyword Map", href: `/seo/review${q(c, { view: "map" })}` }]} />
    {issues.length > 0 && <Card title="Pages competing with each other" className="mb-5"><ul className="list-disc space-y-1 pl-5 text-sm text-red-700">{issues.map((i, n) => <li key={n}>{i.text}</li>)}</ul></Card>}
    {!w.pages.length ? <Card><Empty title="No Keyword Review yet">Keep the buyer keywords in the <Link href={`/seo/sheet${q(c, { view: "check" })}`} className="link">sheet</Link>, then build the map.</Empty></Card> : view === "review" ?
      <Card padded={false}>
        <Table head={["Pillar", "Page", "Primary keyword", "Intent", "Supporting keywords", "Total vol.", "Action", "Status", ""]} align={["left", "left", "left", "left", "left", "right"]}>
          {rows.map((p) => {
            const ks = kwOf(p), sup = ks.filter((k) => k.keyword !== p.primaryKeyword), rv = reviewVerdict(p.action as PageAction);
            const vol = ks.reduce((s, k) => s + (k.searches ?? 0), 0), prim = ks.find((k) => k.keyword === p.primaryKeyword);
            const fz = frozen(p), have = already(p), risk = merging.includes(p) ? risks.get(pageKeyOf(p.url!)) : null;
            return <Fragment key={p.id}><tr id={`p-${p.id}`}>
              <td className="text-xs">{p.pillar}<span className="block text-slate-400">{p.cluster}</span></td>
              <td className="max-w-[220px]">{p.url ? <a href={p.url} target="_blank" rel="noreferrer" className="link break-all text-xs">{short(p.url)}</a> : <Badge tone="amber">New page</Badge>}
                {have && <form action={A.adoptExisting} className="mt-1 text-[11px] text-amber-800"><Hidden c={c} back={back} /><input type="hidden" name="id" value={p.id} /><input type="hidden" name="existing" value={have.url} />{have.how === "match" ? "Already on the site: " : "Check first: "}<a href={have.url} target="_blank" rel="noreferrer" className="link break-all">{short(have.url)}</a> <button className="block text-blue-700 hover:underline">Use this page</button></form>}
                <span className="block text-[11px] text-slate-400">{PAGE_TYPE_LABEL[p.pageType as PageType]}</span></td>
              <td className="font-medium">{p.primaryKeyword}<span className="block text-xs text-slate-400">{prim?.searches ? `${num(prim.searches)}/mo` : ""}</span></td>
              <td className="text-xs">{SOP_INTENT_LABEL[p.intent as SopIntent]}</td>
              <td className="max-w-[260px] text-xs text-slate-600">{sup.slice(0, 5).map((k) => k.keyword).join(", ")}{sup.length > 5 ? ` +${sup.length - 5}` : ""}</td>
              <td className="text-right tabular-nums">{num(vol)}</td>
              <td>{fz ? <Badge tone="blue">Frozen until {niceDay(fz.freezeUntil)}</Badge> : <Badge tone={rv.tone}>{ACTION_LABEL[p.action as PageAction]}</Badge>}<span className="block max-w-[200px] text-[11px] text-slate-500">{fz ? `Changed ${niceDay(fz.changedOn)}. Leave it until its result can be read.` : p.note || (rv.text === ACTION_LABEL[p.action as PageAction] ? "" : rv.text)}</span>
                {!fz && p.action === "merge" && !p.mergeInto && <span className="mt-1 block max-w-[200px] text-[11px] text-red-700">Don’t redirect this page yet. Set which page it merges into and the Hub checks what would be lost.</span>}
                {!fz && risk && risk.level !== "none" && <span className="mt-1 block max-w-[200px] text-[11px] text-red-700">{risk.text} Keep it and link it to {short(p.mergeInto)} instead.</span>}</td>
              <td className="text-xs">{PAGE_STATUS_LABEL[p.status as keyof typeof PAGE_STATUS_LABEL]}</td>
              <td className="whitespace-nowrap text-xs"><Link href={`/seo/briefs${q(c, { page: p.id })}`} className="link">Brief →</Link>
                <details key={p.updatedAt.toISOString()} className="kw-edit mt-1"><summary className="cursor-pointer text-blue-700" aria-label={`Edit ${p.primaryKeyword ?? short(p.url)}`}>Edit</summary></details></td>
            </tr>
            <tr className="kw-edit-row"><td colSpan={9}><EditPageForm key={p.updatedAt.toISOString()} c={c} back={back} p={p} /></td></tr></Fragment>;
          })}
        </Table>
      </Card> :
      <div className="space-y-4">
        {[...new Set(ordered.map((p) => p.pillar ?? "No pillar"))].map((pillar) => <Card key={pillar} title={pillar} padded={false}>
          <Table head={["Cluster · page", "Keyword", "Role", "Volume", "Intent", "Priority", "Move to"]} align={["left", "left", "left", "right"]}>
            {ordered.filter((p) => (p.pillar ?? "No pillar") === pillar).flatMap((p) => kwOf(p).map((k) => <tr key={k.id}>
              <td className="text-xs">{p.cluster}<span className="block text-slate-400">{p.url ? short(p.url) : "New page"}</span></td>
              <td className="font-medium">{k.keyword}</td><td className="text-xs">{k.role === "primary" ? <Badge tone="blue">Primary</Badge> : "Supporting"}</td>
              <td className="text-right tabular-nums">{k.volumeKnown ? num(k.searches ?? 0) : "—"}</td><td className="text-xs">{SOP_INTENT_LABEL[k.intent as SopIntent]}</td><td className="text-xs">{k.priority ? PRIORITY_LABEL[k.priority as keyof typeof PRIORITY_LABEL] : ""}</td>
              <td><MoveForm c={c} back={back} k={k} pages={ordered} /></td>
            </tr>))}
          </Table>
        </Card>)}
        {unmapped.length > 0 && <Card id="unmapped" title={`Buyer keywords not on a page (${unmapped.length})`} padded={false}>
          <Table head={["Keyword", "Volume", "Intent", "Move to"]} align={["left", "right"]}>{unmapped.slice(0, 200).map((k) => <tr key={k.id}><td className="font-medium">{k.keyword}</td><td className="text-right tabular-nums">{k.volumeKnown ? num(k.searches ?? 0) : "—"}</td><td className="text-xs">{SOP_INTENT_LABEL[k.intent as SopIntent]}</td><td><MoveForm c={c} back={back} k={k} pages={ordered} /></td></tr>)}</Table>
        </Card>}
      </div>}
    <Releases c={c} w={w} back={back} />
    <details className="mt-5 rounded-xl border border-slate-200 bg-white p-4"><summary className="cursor-pointer text-sm font-semibold">+ Add a page row by hand</summary>
      <form action={A.addPage} className="mt-3 grid gap-2 md:grid-cols-3"><Hidden c={c} back={back} />
        <input name="primaryKeyword" required placeholder="Primary keyword" className={input} /><PageSelect name="url" empty="New page (no address yet)" label="Page address" className={input} /><input name="pillar" placeholder="Pillar" className={input} />
        <select name="pageType" className={input} defaultValue="service">{opts(PAGE_TYPE_LABEL)}</select><select name="intent" className={input} defaultValue="commercial">{opts(SOP_INTENT_LABEL)}</select>
        <SubmitButton className="btn-primary btn-sm">Add page</SubmitButton></form></details>
  </PageListProvider>;
}
/** Edits one page of the review, in its own full-width row under the page (shown by .kw-edit in globals.css). */
function EditPageForm({ c, back, p }: { c: Client; back: string; p: SeoPage }) {
  const field = (label: string, el: React.ReactNode, cls = "") => <label className={`block ${cls}`}><span className="label">{label}</span>{el}</label>;
  return <form action={A.savePage} className="kw-edit-form"><Hidden c={c} back={back} hash={`p-${p.id}`} /><input type="hidden" name="id" value={p.id} />
    <div className="is-wide">{field("Page address", <PageSelect name="url" value={p.url} empty="New page (no address yet)" label="Page address" className={input} />)}<PageListNote /></div>
    {field("Primary keyword", <input name="primaryKeyword" defaultValue={p.primaryKeyword ?? ""} className={input} />)}
    {field("Pillar", <input name="pillar" defaultValue={p.pillar ?? ""} className={input} />)}
    {field("Page type", <select name="pageType" defaultValue={p.pageType} className={input}>{opts(PAGE_TYPE_LABEL)}</select>)}
    {field("Action", <select name="action" defaultValue={p.action} className={input} title={ACTION_HELP[p.action as PageAction]}>{opts(ACTION_LABEL)}</select>)}
    {field("Status", <select name="status" defaultValue={p.status} className={input}>{opts(PAGE_STATUS_LABEL)}</select>)}
    {field("Merge into (only for Merge)", <PageSelect name="mergeInto" value={p.mergeInto} empty="No page" label="Merge into" className={input} />)}
    {field("Note (why this action)", <textarea name="note" rows={2} defaultValue={p.note ?? ""} className={input} />, "is-wide")}
    <label className="is-wide flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" name="acceptRisk" value="1" />Merge even if rankings are lost</label>
    <div className="is-wide flex gap-2"><SubmitButton className="btn-primary btn-sm">Save</SubmitButton><SubmitButton className="btn btn-sm" formAction={A.deletePage} confirm="Remove this page row? Its keywords become unmapped.">Remove</SubmitButton></div>
  </form>;
}
/** Changed pages: frozen for four weeks, then before and after side by side. Work done outside the Hub is logged here. */
function Releases({ c, w, back }: { c: Client; w: Workbook; back: string }) {
  const rows = w.releases.filter((r) => r.result || !r.endedAt);
  const state = (r: SeoRelease) => {
    const x = r.result as ReleaseResult | null;
    if (x) return <><Badge tone={VERDICT_BADGE[x.verdict][0]}>{VERDICT_BADGE[x.verdict][1]}</Badge>{x.searches.map((s) => <span key={s.query} className="block text-[11px] text-slate-500">{s.query}: {s.before.toFixed(1)} → {s.after === null ? "not shown" : s.after.toFixed(1)}</span>)}</>;
    return isFrozen(r, today()) ? <Badge tone="blue">Frozen until {niceDay(r.freezeUntil)}</Badge> : <span className="text-xs text-slate-500">Comparing once Search Console has the data (from {niceDay(releaseWindows(r.changedOn).readyOn)})</span>;
  };
  return <Card title="Changed pages" padded={false} className="mt-5">
    <p className="px-5 py-4 text-xs text-slate-500">When a page changes, its numbers from the four weeks before are kept, it is frozen for four weeks, then the same length of time is compared.</p>
    {rows.length > 0 && <Table head={["Page", "Changed", "Clicks", "Position", "Result", ""]} align={["left", "left", "right", "right"]}>
      {rows.slice(0, 60).map((r) => { const b = r.baseline as PageNumbers | null, x = (r.result as ReleaseResult | null)?.after; return <tr key={r.id} className="align-top">
        <td className="max-w-[260px]"><a href={r.url} target="_blank" rel="noreferrer" className="link break-all text-xs">{short(r.url)}</a>{r.note && <span className="block text-[11px] text-slate-500">{r.note}</span>}</td>
        <td className="text-xs">{niceDay(r.changedOn)}<span className="block text-slate-400">{r.source === "outside" ? "Outside the Hub" : "Through the Hub"}{r.by ? ` · ${r.by}` : ""}</span></td>
        <td className="text-right tabular-nums">{b ? num(b.clicks) : "—"}{x ? ` → ${num(x.clicks)}` : ""}</td><td className="text-right tabular-nums">{b?.impressions ? b.position.toFixed(1) : "—"}{x ? ` → ${x.impressions ? x.position.toFixed(1) : "—"}` : ""}</td>
        <td>{state(r)}</td>
        <td>{isFrozen(r, today()) && <form action={A.endFreeze}><Hidden c={c} back={back} /><input type="hidden" name="id" value={r.id} /><SubmitButton className="btn btn-sm" confirm="End the freeze? This change can't be compared afterwards.">End freeze</SubmitButton></form>}</td>
      </tr>; })}
    </Table>}
    <details className="border-t border-slate-100 px-5 py-4" open={!rows.length}><summary className="cursor-pointer text-sm font-semibold">+ Log a change made outside the Hub</summary>
      <form action={A.logOutside} className="mt-3 grid gap-2 md:grid-cols-3"><Hidden c={c} back={back} />
        <textarea name="urls" required rows={3} placeholder="Page addresses, one per line" className={cn(input, "md:col-span-3")} />
        <label className="text-xs text-slate-600">Date it changed<input name="changedOn" type="date" required max={today()} min={daysAgo(365)} className={input} /></label>
        <label className="text-xs text-slate-600 md:col-span-2">What changed and why (the client sees this in their report)<input name="reason" required maxLength={600} className={input} /></label>
        <div><SubmitButton className="btn-primary btn-sm" pendingText="Saving…">Log the change</SubmitButton></div></form></details>
  </Card>;
}
function MoveForm({ c, back, k, pages }: { c: Client; back: string; k: SeoKeyword; pages: SeoPage[] }) {
  return <form action={A.moveKeyword} className="flex gap-1"><Hidden c={c} back={back} /><input type="hidden" name="keywordId" value={k.id} />
    <select name="pageId" defaultValue={k.pageId ?? ""} className={cn(sel, "max-w-[180px]")}><option value="">Not on a page</option>{pages.map((p) => <option key={p.id} value={p.id}>{p.primaryKeyword ?? short(p.url)}</option>)}</select>
    <select name="role" defaultValue={k.role ?? "supporting"} className={sel}><option value="supporting">Supporting</option><option value="primary">Primary</option></select>
    <button className="btn btn-sm">Move</button></form>;
}

// ─── Step 4: site health and security ───────────
export async function SopSiteCheck({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const d = await load(sp);
  if (!d) return pick("Site health check", "/seo/site-check", "The site check is per client.");
  const { c, w, states } = d, back = "/seo/site-check";
  const h = (w.wf.audits as Record<string, { at?: string; spam?: number; spamUrls?: string[]; spamQueries?: string[]; hiddenLinks?: number; hiddenPages?: string[]; pagesRead?: number } | undefined>).health;
  return <>
    <StepHeader c={c} states={states} k="health" back={back} extra="Clean up first: changing pages on a hacked or broken site wastes the work."
      actions={<><form action={A.healthCheck}><Hidden c={c} back={back} /><SubmitButton className="btn-primary btn-sm" pendingText="Checking…">Run the check</SubmitButton></form><Link href={`/seo/technical?client=${c.id}`} className="btn btn-sm">Site problems scan →</Link></>} />
    <Flash sp={sp} />
    {!h ? <Card><Empty title="Not checked yet">The check looks for spam pages and spam searches in Search Console and the index data, and hidden links on the pages in your Keyword Review (read them in Briefs first).</Empty></Card> : <div className="grid gap-5 lg:grid-cols-3">
      <Card title={`Spam URLs (${h.spam ?? 0})`}>{h.spamUrls?.length ? <ul className="space-y-1 text-xs">{h.spamUrls.slice(0, 40).map((u) => <li key={u} className="break-all text-red-700">{u}</li>)}</ul> : <p className="text-sm text-emerald-700">None found.</p>}
        <p className="mt-3 text-xs text-slate-500">Hack leftovers: return 410 for them, remove them from the sitemap and use Search Console → Removals if they still show.</p></Card>
      <Card title={`Spam searches (${h.spamQueries?.length ?? 0})`}>{h.spamQueries?.length ? <ul className="space-y-1 text-xs">{h.spamQueries.map((x) => <li key={x}>{x}</li>)}</ul> : <p className="text-sm text-emerald-700">None found.</p>}</Card>
      <Card title={`Hidden links (${h.hiddenLinks ?? 0} pages)`}>{h.hiddenPages?.length ? <ul className="space-y-1 text-xs">{h.hiddenPages.map((u) => <li key={u} className="break-all text-red-700">{u}</li>)}</ul> : <p className="text-sm text-emerald-700">None found on {h.pagesRead ?? 0} pages read.</p>}</Card>
      <p className="text-xs text-slate-500 lg:col-span-3">Checked {h.at?.slice(0, 16).replace("T", " ")} UTC. Also tick the manual items above: updates, admin users, backups and the security plugin.</p>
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
  const ordered = [...w.pages].sort((a, b) => workOrderKey({ pageType: a.pageType as PageType, action: a.action as PageAction, volume: kwOf(a).reduce((s, k) => s + (k.searches ?? 0), 0) }) - workOrderKey({ pageType: b.pageType as PageType, action: b.action as PageAction, volume: kwOf(b).reduce((s, k) => s + (k.searches ?? 0), 0) }));
  const frozen = frozenOf(w), todo = ordered.filter((x) => !frozen(x)), waiting = ordered.filter((x) => frozen(x));
  return <>
    <StepHeader c={c} states={states} k={TAB_STEP[tab]} back={back} extra="Work order: home, then service pages, location and category pages, then supporting articles."
      actions={<form action={A.readAllPages}><Hidden c={c} back={back} /><SubmitButton className="btn btn-sm" pendingText="Reading pages…">Read & check 15 pages</SubmitButton></form>} />
    <Flash sp={sp} />
    {tab === "brief" && ordered.length > 0 && <ProfileCheck c={c} w={w} back={back} />}
    {!ordered.length ? <Card><Empty title="No pages yet">Build the <Link href={`/seo/review?client=${c.id}`} className="link">Keyword Review</Link> first.</Empty></Card> :
      <Card padded={false}><Table head={["#", "Page", "Primary keyword", "Action", "Status", tab === "brief" ? "Brief" : tab === "queries" ? "Questions (types covered)" : tab === "content" ? "Page content" : "On-page SEO", "Quality", ""]}>
        {todo.map((x, i) => {
          const a = x.audit as PageAudit, qs = w.queries.filter((qq) => qq.pageId === x.id);
          const cov = typeCoverage(qs.map(asHidden)).filter((t) => t.status === "covered" || t.status === "not_relevant").length;
          return <tr key={x.id}>
            <td className="tabular-nums text-slate-400">{i + 1}</td>
            <td className="max-w-[240px] text-xs">{x.url ? short(x.url) : <Badge tone="amber">New page</Badge>}<span className="block text-slate-400">{PAGE_TYPE_LABEL[x.pageType as PageType]}</span></td>
            <td className="font-medium">{x.primaryKeyword}</td>
            <td><Badge tone={reviewVerdict(x.action as PageAction).tone}>{ACTION_LABEL[x.action as PageAction]}</Badge></td>
            <td className="text-xs">{PAGE_STATUS_LABEL[x.status as keyof typeof PAGE_STATUS_LABEL]}</td>
            <td className="text-xs">{tab === "brief" ? ((x.brief as Brief).writtenAt ? <Badge tone={staleBrief(c, x) ? "amber" : "green"}>{staleBrief(c, x) ? "Older profile" : "Written"}</Badge> : "—") : tab === "queries" ? `${qs.length} · ${cov}/${QUERY_TYPES.length} types` : score(tab === "content" ? a.rich : a.onpage)}</td>
            <td>{score(a.quality)}</td>
            <td><Link href={`/seo/briefs${q(c, { page: x.id, tab })}`} className="link text-xs">Open →</Link></td>
          </tr>;
        })}
      </Table></Card>}
    {waiting.length > 0 && <details className="mt-5 rounded-xl border border-slate-200 bg-white p-4"><summary className="cursor-pointer text-sm font-semibold">Frozen after a change ({waiting.length})</summary>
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
    ["Before", base ? `${num(base.clicks)} clicks, ${num(base.impressions)} impressions${base.impressions ? `, average position ${base.position.toFixed(1)}` : ""} (${niceDay(base.start)} to ${niceDay(base.end)}). ${open ? "Saved." : "Saved when the change goes live."}` : "Not enough Search Console data stored for these four weeks."],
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
    <PageHeader title={p.primaryKeyword ?? short(p.url)} description={<>{c.name} · {p.url ? <a href={p.url} target="_blank" rel="noreferrer" className="link">{p.url}</a> : "New page (write it from the brief, then add its URL in the Keyword Review)"} · {PAGE_TYPE_LABEL[p.pageType as PageType]} · {SOP_INTENT_LABEL[p.intent as SopIntent]} · <Badge tone={reviewVerdict(p.action as PageAction).tone}>{ACTION_LABEL[p.action as PageAction]}</Badge></>}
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
    <Tabs active={tab} items={[["brief", "Brief"], ["queries", `Buyer questions (${qs.length})`], ["content", "Page content"], ["onpage", "On-page SEO"]].map(([k, l]) => ({ key: k, label: l, href: `/seo/briefs${q(c, { page: p.id, tab: k })}` }))} />

    {tab === "brief" && !ready && <ProfileCheck c={c} w={w} back={back} />}
    {tab === "brief" && <div className="grid gap-5 lg:grid-cols-2">
      <Card title="Current page (read-only backup)">{a.snapshot ? <dl className="space-y-2 text-sm">
        <div><dt className="text-xs text-slate-500">Title</dt><dd>{a.snapshot.title || "—"}</dd></div><div><dt className="text-xs text-slate-500">Meta description</dt><dd>{a.snapshot.meta || "—"}</dd></div>
        <div><dt className="text-xs text-slate-500">H1</dt><dd>{a.snapshot.h1 || "—"}</dd></div><div><dt className="text-xs text-slate-500">First line</dt><dd>{a.snapshot.firstLine}</dd></div>
        <div><dt className="text-xs text-slate-500">Words · read</dt><dd>{num(a.snapshot.words)} · {a.readAt?.slice(0, 10)}</dd></div>
        <details><summary className="cursor-pointer text-xs text-blue-700">Headings ({a.snapshot.headings.length})</summary><ul className="mt-1 text-xs text-slate-600">{a.snapshot.headings.map((h, i) => <li key={i}>{h}</li>)}</ul></details>
      </dl> : <p className="text-sm text-slate-500">{a.error ? `Could not read: ${a.error}` : p.url ? "Read the live page first." : "New page: nothing live yet."}</p>}</Card>
      <Card title="Keywords on this page"><ul className="space-y-1 text-sm">{ks.map((k) => <li key={k.id} className="flex justify-between gap-2"><span>{k.role === "primary" ? <strong>{k.keyword}</strong> : k.keyword}</span><span className="text-xs tabular-nums text-slate-500">{k.volumeKnown ? `${num(k.searches ?? 0)}/mo` : ""}</span></li>)}</ul></Card>
      <Card title="Brief" className="lg:col-span-2">
        {staleBrief(c, p) && <p className="mb-3 text-sm text-amber-800">This brief was not written from the current client profile. Rewrite it before using it.</p>}
        {ready && <form action={A.writeBrief} className="mb-4 flex flex-wrap items-end gap-2"><Hidden c={c} back={back} /><input type="hidden" name="pageId" value={p.id} />
          <label className="min-w-72 flex-1"><span className="label">Top 3 ranking pages (from Google, one per line)</span><textarea name="competitors" rows={2} className={input} defaultValue={b.competitors?.map((x) => x.url).join("\n")} /></label>
          <SubmitButton className="btn btn-sm" pendingText="Writing…">{b.writtenAt ? "Rewrite the brief" : "Write the brief"}</SubmitButton></form>}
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
            <td><select name={`t_${x.id}`} defaultValue={x.type} className={sel}>{opts(QUERY_TYPE_LABEL)}</select></td>
            <td className="text-xs">{QUERY_SOURCE_LABEL[x.source as QuerySource] ?? x.source}</td>
            <td><select name={`pl_${x.id}`} defaultValue={x.placement} className={sel}>{opts(PLACEMENT_LABEL)}</select></td>
            <td>{x.answered ? <Badge tone="green">Answered</Badge> : <span className="text-xs text-slate-400">Not yet</span>}</td>
            <td><input type="checkbox" name="del" value={x.id} aria-label="Delete" /></td>
          </tr>)}
        </Table></Card></form>}
      <Card title="Add questions" className="mt-5"><form action={A.addQueries} className="space-y-2"><Hidden c={c} back={back} /><input type="hidden" name="pageId" value={p.id} />
        <textarea name="questions" rows={4} className={input} placeholder="One per line: People Also Ask, sales calls, WhatsApp chats, forums, AI answers" />
        <div className="flex gap-2"><select name="source" className={sel} defaultValue="paa">{opts({ paa: "People Also Ask", sales: "Sales & support", forum: "Forums", ai: "AI assistants", competitor: "Competitor pages", manual: "Other" })}</select><SubmitButton className="btn btn-sm">Add</SubmitButton></div></form></Card>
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
            <td colSpan={2}><form action={A.saveFact} className="flex flex-wrap gap-1"><Hidden c={c} back={back} /><input type="hidden" name="id" value={f.id} />
              <select name="status" defaultValue={f.status} className={sel}>{opts({ open: "Open", asked: "Asked", answered: "Answered", dropped: "Dropped" })}</select>
              <input name="answer" defaultValue={f.answer ?? ""} placeholder="Client's answer" className={cn(sel, "min-w-48 flex-1")} />
              <input name="sourceUrl" defaultValue={f.sourceUrl ?? ""} placeholder="Where it is published" className={cn(sel, "w-40")} />
              <button className="btn btn-sm">Save</button></form></td>
          </tr>)}</Table>}
      </Card>
      <div className="space-y-5">
        <Card title="Message to the client"><textarea readOnly rows={10} className={cn(input, "text-xs")} value={msg} />
          <form action={A.markAllAsked} className="mt-2"><Hidden c={c} back={back} /><SubmitButton className="btn btn-sm">Mark all as asked</SubmitButton></form></Card>
        <Card title="Add a fact"><form action={A.addFact} className="space-y-2"><Hidden c={c} back={back} /><input name="question" required placeholder="e.g. What is your minimum order quantity?" className={input} />
          <select name="pageId" className={input} defaultValue=""><option value="">All pages</option>{w.pages.map((p) => <option key={p.id} value={p.id}>{pageName.get(p.id)}</option>)}</select><SubmitButton className="btn btn-sm">Add</SubmitButton></form></Card>
      </div>
    </div>
  </>;
}

// ─── Step 5: AI search ──────────────────────────────────
type AiAudit = { at: string; robots: CrawlerAccess[]; robotsStatus: number; serverText: { ok: boolean; words?: number; note?: string }; homeStatus: number; llms: LlmsAudit; llmsBody: string; orgCount: number; sameAs: string[] };
export async function SopAiSearch({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const d = await load(sp);
  if (!d) return pick("AI search", "/seo/ai-search", "AI search checks are per client.");
  const { c, w, states } = d, tab = s1(sp.tab) === "visibility" ? "visibility" : "access", back = `/seo/ai-search?tab=${tab}`;
  const a = (w.wf.audits as { ai?: AiAudit }).ai;
  const tabs = <Tabs active={tab} items={[{ key: "access", label: "Access, llms.txt & entity", href: `/seo/ai-search${q(c)}` }, { key: "visibility", label: "Monthly AI test", href: `/seo/ai-search${q(c, { tab: "visibility" })}` }]} />;
  if (tab === "visibility") {
    const h = await aiHistory(c.id);
    const prompts = aiPrompts({ name: c.name, services: w.services.map((s) => s.name), area: w.services[0]?.areas[0] ?? null });
    return <>
      <StepHeader c={c} states={states} k="ai" back={back} extra="Ask the assistants the buyer's questions once a month and log whether the client appears and which sites they cite." />
      <Flash sp={sp} />{tabs}
      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Log a check" className="lg:col-span-1"><form action={A.logAiCheck} className="space-y-2"><Hidden c={c} back={back} />
          <input name="prompt" required list="sop-prompts" placeholder="The question you asked" className={input} /><datalist id="sop-prompts">{prompts.map((p) => <option key={p} value={p} />)}</datalist>
          <select name="assistant" className={input}>{ASSISTANTS.map((x) => <option key={x} value={x}>{ASSISTANT_LABEL[x]}</option>)}</select>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="present" value="1" /> {c.name} was mentioned</label>
          <textarea name="said" rows={2} placeholder="What it said about the client (short)" className={input} />
          <textarea name="sources" rows={2} placeholder="Sites it cited, one per line" className={input} />
          <SubmitButton className="btn-primary btn-sm">Log</SubmitButton></form>
          <p className="mt-3 text-xs text-slate-500">Suggested questions: {prompts.join(" · ")}</p></Card>
        <Card title="By month" className="lg:col-span-2" padded={false}>{!h.months.length ? <div className="p-5"><Empty title="No checks yet" /></div> :
          <Table head={["Month", "Checks", "Mentioned", "Share", "Most cited sites"]} align={["left", "right", "right", "right"]}>{h.months.map((m) => <tr key={m.month}><td>{m.month.slice(0, 7)}</td><td className="text-right">{m.checks}</td><td className="text-right">{m.present}</td><td className="text-right">{m.share}%</td><td className="text-xs">{m.topSources.map((s) => `${s.site} (${s.n})`).join(", ")}</td></tr>)}</Table>}</Card>
        {h.rows.length > 0 && <Card title="Latest checks" className="lg:col-span-3" padded={false}><Table head={["Date", "Assistant", "Question", "Mentioned", "Said", "Cited"]}>{h.rows.slice(0, 40).map((r) => <tr key={r.id}><td className="text-xs">{r.createdAt.toISOString().slice(0, 10)}</td><td className="text-xs">{ASSISTANT_LABEL[r.assistant as keyof typeof ASSISTANT_LABEL] ?? r.assistant}</td><td>{r.prompt}</td><td>{r.present ? <Badge tone="green">Yes</Badge> : <Badge tone="red">No</Badge>}</td><td className="max-w-xs text-xs">{r.said}</td><td className="max-w-xs text-xs">{r.sources.join(", ")}</td></tr>)}</Table></Card>}
      </div>
    </>;
  }
  return <>
    <StepHeader c={c} states={states} k="ai" back={back} extra="AI assistants must be able to read the site, find a clear entity and a hand-written /llms.txt."
      actions={<form action={A.auditAi}><Hidden c={c} back={back} /><SubmitButton className="btn-primary btn-sm" pendingText="Checking…">{a ? "Check again" : "Check AI access"}</SubmitButton></form>} />
    <Flash sp={sp} />{tabs}
    {!a ? <Card><Empty title="Not checked yet">Reads robots.txt, the home page as a crawler sees it, and /llms.txt. Changes nothing.</Empty></Card> : <div className="grid gap-5 lg:grid-cols-2">
      <Card title="AI crawlers in robots.txt">{a.robotsStatus !== 200 && <p className="mb-2 text-xs text-slate-500">No robots.txt (HTTP {a.robotsStatus}): everything is allowed.</p>}
        <ul className="space-y-1 text-sm">{(a.robots.length ? a.robots : AI_CRAWLERS.map((bot) => ({ bot, allowed: true, rule: "" }))).map((r) => <li key={r.bot} className="flex justify-between gap-2"><span>{r.bot}</span>{r.allowed ? <Badge tone="green">Allowed</Badge> : <Badge tone="red">Blocked {r.rule}</Badge>}</li>)}</ul></Card>
      <Card title="Home page without JavaScript"><p className="text-sm">{a.serverText.ok ? "✓ The text is in the server HTML." : "✗ Little or no text in the server HTML: AI crawlers may see an empty page."}</p><p className="mt-1 text-xs text-slate-500">{a.serverText.note}</p>
        <p className="mt-3 text-sm">Organization nodes on the home page: <strong>{a.orgCount}</strong> {a.orgCount === 1 ? <Badge tone="green">One entity</Badge> : <Badge tone="amber">{a.orgCount ? "More than one" : "None"}</Badge>}</p></Card>
      <Card title="/llms.txt" className="lg:col-span-2">
        <p className="text-sm">{a.llms.exists ? a.llms.handWritten ? "✓ A hand-written file is live." : `Exists but looks auto-made${a.llms.plugin ? ` (${a.llms.plugin})` : ""}.` : "Not found."} <span className="text-xs text-slate-500">{a.llms.note}</span></p>
        <form action={A.proposeLlms} className="mt-3 space-y-2"><Hidden c={c} back={back} />
          <textarea name="body" rows={8} className={cn(input, "font-mono text-xs")} placeholder="Leave empty to draft it from the Keyword Review: the business in one line, key facts, and every buyer page with one line each." />
          <SubmitButton className="btn-primary btn-sm" pendingText="Drafting…">Draft /llms.txt for approval</SubmitButton>
          <p className="text-xs text-slate-500">WordPress sites need the Hub plugin 1.7.0+; on other sites the approved file is uploaded by hand.</p></form></Card>
      <Card title="One entity: Organization schema" className="lg:col-span-2"><form action={A.proposeOrganization} className="space-y-2"><Hidden c={c} back={back} />
        <textarea name="sameAs" rows={4} className={input} defaultValue={a.sameAs.join("\n")} placeholder="Every official profile, one per line: Google Business Profile, LinkedIn, Facebook, Instagram, IndiaMART, YouTube" />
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
  const idx = await indexRows(c.id, live.map((p) => p.url!));
  return <section id="sop-indexing" className="mt-8 space-y-5">
    <Card title={`Get every changed page indexed · ${st.done}/${st.total}`}
      actions={w.wf.indexnowKey ? <Badge tone="green">IndexNow key ready</Badge> : <form action={A.setupIndexNow}><Hidden c={c} back={back} hash="sop-indexing" /><SubmitButton className="btn btn-sm">Set up IndexNow (free)</SubmitButton></form>}>
      <StepChecklist c={c} state={st} back={back} />
      <p className="mt-3 text-xs text-slate-500">Approved changes resubmit the sitemap to Google and Bing{w.wf.indexnowKey ? " and go to IndexNow" : ""} automatically. Google has no API to request indexing: open URL Inspection for each page and click “Request indexing”, then mark it here. Recheck after 3–7 days.</p>
    </Card>
    {live.length > 0 && <form action={A.submitIndexNow}><Hidden c={c} back={back} hash="sop-indexing" />
      <Card title="Pages in the Keyword Review" padded={false} actions={w.wf.indexnowKey ? <SubmitButton className="btn btn-sm" permission="publish_content" pendingText="Submitting…">Submit ticked to IndexNow</SubmitButton> : undefined}>
        <Table head={["", "Page", "Google", "After publishing", "URL Inspection"]}>{live.map((p) => {
          const ix = p.indexing as IndexingState, a = p.audit as PageAudit, g = idx.find((r) => r.url === p.url);
          const chk = afterPublishChecks({ http: a.http ?? null, noindex: false, selfCanonical: true, inSitemap: Boolean(g), linkedFromIndexed: true, indexNow: Boolean(ix.indexnowAt), inspected: Boolean(ix.inspectedAt), googleState: g?.state ?? null, publishedAt: ix.publishedAt ?? ix.indexnowAt ?? ix.inspectedAt ?? null });
          const link = inspectUrl(c, p.url!);
          return <tr key={p.id}><td><input type="checkbox" name="ids" value={p.id} aria-label="Tick" /></td><td className="max-w-[260px] break-all text-xs">{short(p.url)}</td>
            <td className="text-xs">{g?.state ?? "—"}</td>
            <td className="text-xs">{chk.items.filter((i) => ["indexnow", "inspect", "on_google"].includes(i.key)).map((i) => <span key={i.key} className={cn("mr-2", i.ok ? "text-emerald-700" : "text-slate-500")}>{i.ok ? "✓" : "○"} {i.key === "indexnow" ? "IndexNow" : i.key === "inspect" ? "Requested" : "On Google"}</span>)}{chk.recheckDue && <Badge tone="amber">Recheck now</Badge>}</td>
            <td className="whitespace-nowrap text-xs">{link && <a href={link} target="_blank" rel="noreferrer" className="link mr-2">Open <OutArrow /></a>}
              <button formAction={A.markInspected.bind(null, p.id, !ix.inspectedAt)} className="text-blue-700 hover:underline">{ix.inspectedAt ? "Requested ✓" : "Mark requested"}</button></td></tr>;
        })}</Table>
      </Card></form>}
  </section>;
}
