import { SEO_PAGE } from "@/lib/seo-pages";
import Link from "@/components/client-link";
import { ChooseClient } from "@/components/choose-client";
import { PageHeader, Card, Empty, Flash, Badge } from "./ui";
import { SubmitButton } from "./client-widgets";
import { Select } from "./select";
import { KeywordTable } from "./keyword-research-table";
import { findClient, selectedClientId, one, type SP } from "@/lib/queries";
import { listResearch, getResearch, researchRows, researchSources, gscOn, aiReady, shortGoal } from "@/lib/keyword-research";
import { spentThisMonth } from "@/lib/keyword-data";
import { LOCATIONS, LANGUAGES, volumeLabel, usd } from "@/lib/keyword-data-math";
import { profileProgress, missingProfile } from "@/lib/business-profile";
import {
  INTENT_LABEL, PAGE_TYPE_LABEL, COMMERCIAL_INTENTS, MAX_SEEDS, IDEAS_PRICE_PER_REQUEST_USD, GSC_DAYS, GSC_HELP, SEED_ORIGIN_LABEL, pageMap,
  type Intent, type IdeaRow,
} from "@/lib/keyword-research-math";
import type { KeywordResearch } from "@/lib/db";
import { sumVolumes } from "@/lib/seo-number-rules";
import { startResearch, rebuildPlan, adoptCluster, deleteResearch } from "@/app/(app)/seo/keyword-actions/actions";

const dateTime = (d: Date) => d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const path = (u: string) => u.replace(/^https?:\/\/[^/]+/, "") || "/";
const INTENT_TONE: Record<Intent, "green" | "blue" | "indigo" | "amber" | "gray"> = { buy: "green", local: "blue", compare: "indigo", learn: "amber", general: "gray" };
const PRIORITY = { 1: "Do this month", 2: "Next", 3: "Later" } as const;
const sum = (rows: IdeaRow[]) => volumeLabel(sumVolumes(rows));

/**
 * SEO > Check > Keyword research. One goal-led run: seeds from the site's Search Console queries and the business profile,
 * keyword ideas merged with the site's own searches and pages, then a plan with commercial pages first, each mapped to a page.
 */
export async function KeywordResearchPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const c = await findClient(await selectedClientId(sp));
  const title = SEO_PAGE.keywords;
  if (!c) return <><PageHeader title={title} description="Goal-led keyword research: the site's real searches plus new keyword ideas, commercial first, with a page for every topic." /><ChooseClient path="/seo/keywords" why="Keyword research is planned around one client's business and goal." /></>;
  const [list, research, src, spent, ai] = await Promise.all([listResearch(c.id), getResearch(c.id, one(sp.r) ?? null), researchSources(c), spentThisMonth(), aiReady()]);
  // Older searches saved the full profile goals: show (and match keywords against) the short version. One AI call per distinct goal, then cached.
  const short = new Map<string, string | null>();
  for (const g of [research?.goal, ...list.map((s) => s.goal)]) if (g && !short.has(g)) short.set(g, await shortGoal(c, g));
  if (research?.goal) research.goal = short.get(research.goal) ?? research.goal;
  for (const s of list) if (s.goal) s.goal = short.get(s.goal) ?? s.goal;
  const rows = research ? await researchRows(c, research) : [];
  const v = one(sp.view);
  const view = v === "keywords" || v === "pages" ? v : "plan";
  const progress = profileProgress(c.businessProfile), missing = missingProfile(c.businessProfile);
  const gsc = gscOn(c), canRun = src.ready || gsc;
  const goal = one(sp.goal) ?? research?.goal ?? (await shortGoal(c, c.goals)) ?? "";
  const id = <input type="hidden" name="clientId" value={c.id} />;
  const typedSeeds = one(sp.seeds) ?? "", typedUrl = one(sp.url) ?? "";

  const uses: { ok: boolean | "partial"; label: string; text: React.ReactNode }[] = [
    { ok: gsc, label: "Search Console", text: gsc ? `the site's real searches, positions and pages (last ${GSC_DAYS} days)` : <>not connected, so no page mapping. <Link href={`/clients/${c.id}/edit#channels`} className="link">Connect</Link></> },
    { ok: src.ready, label: "Keyword ideas", text: src.account ? "Google Keyword Planner (free)" : src.dfs ? `DataForSEO, about ${usd(IDEAS_PRICE_PER_REQUEST_USD)} a run (${usd(spent.costUsd)} of ${usd(src.cfg.monthlyCapUsd)} used)` : <>none, so only the site&apos;s own searches. <Link href="/settings?tab=connections#settings-keyword-data" className="link">Set up</Link></> },
    { ok: missing.length ? "partial" : true, label: "Business profile", text: <>{progress.done} of {progress.total} essentials{missing.length ? <>, missing {missing.slice(0, 3).map((f) => f.label.toLowerCase()).join(", ")}. <Link href={`/clients/${c.id}/edit#business`} className="link">Complete</Link></> : ""}</> },
    { ok: ai, label: "AI planner", text: ai ? "picks seeds and builds the plan" : <>not set up, so no plan. <Link href="/settings?tab=connections" className="link">Add AI</Link></> },
  ];

  return <>
    <PageHeader title={title} description={`${c.name} · Goal-led research: the site's real Search Console searches plus new keyword ideas, commercial keywords first, and a plan that gives every topic one page. Nothing changes on the website.`} />
    <Flash sp={sp} />

    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <Card title="Research brief">
        <form action={startResearch} className="space-y-4">
          {id}
          <label className="block"><span className="label">Goal</span>
            <input name="goal" className="input" maxLength={300} defaultValue={goal} placeholder="e.g. More piano lesson bookings" />
            <small className="field-note">One line: the product, service, market or customer to grow. Long profile goals are shortened by AI; the full goals still guide the plan.</small></label>
          <ul className="grid gap-2 sm:grid-cols-2">{uses.map((u) => <li key={u.label} className="flex gap-2 text-sm">
            <span aria-hidden="true" className={u.ok === true ? "text-emerald-600" : u.ok === "partial" ? "text-amber-600" : "text-slate-300"}>{u.ok === true ? "✓" : u.ok === "partial" ? "!" : "○"}</span>
            <span><span className="font-medium text-slate-800">{u.label}</span> <span className="text-slate-500">· {u.text}</span></span>
          </li>)}</ul>
          <details className="rounded-lg border border-slate-200 px-3 py-2" open={Boolean(typedSeeds || typedUrl) || undefined}>
            <summary>Choose seeds yourself <span className="font-normal text-slate-400">(optional)</span></summary>
            <p className="mt-2 text-xs text-slate-500">Leave empty and the Hub picks up to {MAX_SEEDS} seeds: the site&apos;s best commercial Search Console queries that fit the goal, plus what the business profile says it sells.</p>
            <div className="mt-3 grid gap-4 md:grid-cols-2">
              <label className="block"><span className="label">Seed keywords <span className="font-normal text-slate-400">(one per line)</span></span>
                <textarea name="seeds" rows={4} className="input" defaultValue={typedSeeds} placeholder={"piano lessons near me\npiano lesson price"} /><small className="field-note">Short searches, the way a customer types them.</small></label>
              <div className="space-y-3">
                <label className="block"><span className="label">Or a page to read <span className="font-normal text-slate-400">(yours or a competitor&apos;s)</span></span>
                  <input name="url" className="input" defaultValue={typedUrl} placeholder={c.website ?? "https://example.com/page"} /><small className="field-note">One full page address.</small></label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block"><span className="label">Country</span><Select name="locationCode" className="input" defaultValue={String(research?.locationCode ?? src.cfg.locationCode)}>{LOCATIONS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</Select></label>
                  <label className="block"><span className="label">Language</span><Select name="languageCode" className="input" defaultValue={research?.languageCode ?? src.cfg.languageCode}>{Object.entries(LANGUAGES).map(([k, l]) => <option key={k} value={k}>{l.label}</option>)}</Select></label>
                </div>
              </div>
            </div>
          </details>
          <div className="flex flex-wrap items-center gap-3">
            <SubmitButton className="btn-primary" pendingText="Researching… about a minute" blockedReason={canRun ? undefined : "Connect Search Console or a keyword source first"}>Start research</SubmitButton>
            <span className="text-xs text-slate-500">Seeds → keywords + Search Console → plan, in one run.</span>
          </div>
        </form>
      </Card>

      <Card title="Saved research" padded={false}>
        {list.length ? <ul className="divide-y divide-slate-100 text-sm">
          {list.map((s) => <li key={s.id} className={`flex items-center gap-2 px-4 py-2 ${research?.id === s.id ? "bg-blue-50/60" : ""}`}>
            <Link href={`/seo/keywords?${new URLSearchParams({ client: c.id, r: s.id })}`} className="min-w-0 flex-1">
              <span className="block truncate font-medium text-slate-800">{s.goal || s.seeds.join(", ") || s.url}</span>
              <span className="text-xs text-slate-500">{dateTime(s.createdAt)}{s.hasStrategy ? " · plan ✓" : ""}</span>
            </Link>
            <form action={deleteResearch}>{id}<input type="hidden" name="researchId" value={s.id} /><SubmitButton className="text-xs text-slate-400 hover:text-rose-600" confirm="Remove this saved research?" pendingText="…">✕</SubmitButton></form>
          </li>)}
        </ul> : <p className="px-5 py-4 text-sm text-slate-500">Each run is saved here, so it is never paid for twice.</p>}
      </Card>
    </div>

    {research ? <Report c={c} research={research} rows={rows} view={view} ai={ai} /> :
      <Card className="mt-8"><Empty title="Set the goal and start">The Hub picks seeds from {c.name}&apos;s real Search Console searches and business profile, finds keywords, sorts them by intent with commercial keywords first, and plans one page per topic: improve the page that already ranks, or create a new one.</Empty></Card>}
  </>;
}

function Report({ c, research, rows, view, ai }: { c: { id: string; name: string }; research: KeywordResearch; rows: IdeaRow[]; view: "plan" | "keywords" | "pages"; ai: boolean }) {
  const com = rows.filter((r) => r.commercial), hasGsc = rows.some((r) => r.gsc);
  const pages = pageMap(rows); // empty for research saved without pages (a keyword pull): which page ranks is then not known
  const tiles: { label: string; value: number; sub: string; tone?: string }[] = [
    { label: "Commercial keywords", value: com.length, sub: `${sum(com)} searches / mo · the priority`, tone: "border-emerald-200 bg-emerald-50/40" },
    ...(research.goal ? [{ label: "Match the goal", value: rows.filter((r) => r.goalFit).length, sub: `${rows.filter((r) => r.goalFit && r.commercial).length} commercial` }] : []),
    ...(hasGsc ? [
      { label: "Already ranking", value: rows.filter((r) => r.gsc).length, sub: pages.length ? `on ${pages.length} page${pages.length === 1 ? "" : "s"} (Search Console)` : "in Search Console" },
      { label: "Quick wins", value: rows.filter((r) => r.gscStatus === "quick_win" || r.gscStatus === "low_ctr").length, sub: "positions 4–20 or low CTR" },
      ...(pages.length ? [{ label: "Split across pages", value: rows.filter((r) => r.gscStatus === "split").length, sub: "pages competing with each other" }] : []),
    ] : []),
    { label: "Commercial, no page yet", value: com.filter((r) => !r.gsc).length, sub: "need a new or better page" },
  ];
  const tab = (key: string, label: string) => <Link href={`/seo/keywords?${new URLSearchParams({ client: c.id, r: research.id, view: key })}`} aria-current={view === key ? "page" : undefined} className={`btn btn-sm ${view === key ? "btn-primary" : ""}`}>{label}</Link>;
  const origins: [string, keyof typeof SEED_ORIGIN_LABEL][] = Object.keys(research.seedOrigin ?? {}).length ? Object.entries(research.seedOrigin) : research.seeds.map((k) => [k, "you"]);
  return <section className="mt-8">
    <div className="mb-2 flex flex-wrap items-center gap-3">
      <h2 className="text-lg font-semibold text-slate-900">{research.goal || research.seeds.join(", ") || research.url}</h2>
      <div className="ml-auto flex gap-2">{tab("plan", research.strategy ? "Plan" : "Plan (not built)")}{tab("keywords", `Keywords (${rows.length})`)}{hasGsc && tab("pages", pages.length ? `Pages (${pages.length})` : "Pages")}</div>
    </div>
    <p className="mb-4 text-sm text-slate-500">
      {rows.length} keywords · {research.source === "search_console" ? "Search Console" : research.source.startsWith("dataforseo") ? "DataForSEO" : "Google Keyword Planner"}{research.gsc && research.source !== "search_console" ? " + Search Console" : ""} · {LOCATIONS.find((l) => l.code === research.locationCode)?.label ?? research.locationCode} · {dateTime(research.createdAt)}
      {origins.length > 0 && <> · Seeds: {origins.map(([k, from], i) => <span key={k}>{i ? ", " : ""}<span title={`From ${SEED_ORIGIN_LABEL[from]}`} className="text-slate-700">{k}</span>{from === "search_console" ? <sup className="text-blue-600"> SC</sup> : from === "ai" ? <sup className="text-violet-600"> AI</sup> : null}</span>)}</>}
    </p>
    <div className={`mb-6 grid grid-cols-2 gap-3 ${tiles.length >= 6 ? "md:grid-cols-6" : tiles.length === 5 ? "md:grid-cols-5" : "md:grid-cols-4"}`}>
      {tiles.map((t) => <div key={t.label} className={`stat-card ${t.tone ?? ""}`}><div className="stat-label">{t.label}</div><div className="stat-value">{t.value}</div><div className="mt-1 text-xs text-slate-500">{t.sub}</div></div>)}
    </div>
    {view === "keywords" ? <KeywordTable rows={rows} clientId={c.id} researchId={research.id} seeds={research.seeds} currency={research.currency ?? ""} goal={Boolean(research.goal)} />
      : view === "pages" ? <PageMapView rows={rows} />
      : <Plan c={c} research={research} rows={rows} ai={ai} />}
  </section>;
}

/** Which page Google shows for which keywords (Search Console), plus commercial keywords with no page yet. */
function PageMapView({ rows }: { rows: IdeaRow[] }) {
  const groups = pageMap(rows), byKey = new Map(rows.map((r) => [r.keyword, r]));
  const gaps = rows.filter((r) => r.commercial && !r.gsc && (r.searches ?? 0) > 0).sort((a, b) => b.score - a.score).slice(0, 40);
  return <div className="space-y-6">
    <Card title="Page map" padded={false}>
      <p className="px-5 pt-4 text-sm text-slate-600">From Search Console, last {GSC_DAYS} days: the page Google shows most for each keyword. Green = commercial, amber = split with another page. One page should own one topic.</p>
      {!groups.length && rows.some((r) => r.gsc) && <p className="px-5 py-4 text-sm text-slate-600">This research was saved without pages. Start a new one to see which page ranks for which keyword.</p>}
      <ul className="divide-y divide-slate-100">{groups.map((g) => <li key={g.page} className="px-5 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <a href={g.page} target="_blank" rel="noreferrer" className="font-medium text-blue-700">{path(g.page)}</a>
          <span className="text-xs text-slate-500">{g.keywords.length} keyword{g.keywords.length === 1 ? "" : "s"} · {g.clicks} clicks · {g.impressions} impressions · {g.commercial} commercial</span>
          {g.split > 0 && <Badge tone="amber">{g.split} split</Badge>}
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">{g.keywords.slice(0, 40).map((k) => { const r = byKey.get(k)!; return <span key={k} title={GSC_HELP[r.gscStatus]} className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs ${r.gscStatus === "split" ? "bg-amber-50 text-amber-900" : r.commercial ? "bg-emerald-50 text-emerald-900" : "bg-slate-100 text-slate-700"}`}>{k}<span className="opacity-60">{r.position === null ? "too little data" : `#${Math.round(r.position)}`}</span></span>; })}</div>
      </li>)}</ul>
    </Card>
    {gaps.length > 0 && <Card title={`Commercial keywords with no page · ${gaps.length}`}>
      <p className="mb-2 text-sm text-slate-600">The site doesn&apos;t show for these yet. The plan groups them into new pages.</p>
      <div className="flex flex-wrap gap-1.5">{gaps.map((r) => <span key={r.keyword} className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-700">{r.keyword}<span className="text-slate-400">{volumeLabel(r.searches)}</span></span>)}</div>
    </Card>}
  </div>;
}

function Plan({ c, research, rows, ai }: { c: { id: string; name: string }; research: KeywordResearch; rows: IdeaRow[]; ai: boolean }) {
  const s = research.strategy;
  const byKey = new Map(rows.map((r) => [r.keyword, r]));
  const rebuild = <form action={rebuildPlan} className="flex flex-wrap items-end gap-3">
    <input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="researchId" value={research.id} />
    <label className="block min-w-[260px] flex-1"><span className="label">Goal</span><input name="goal" className="input" maxLength={300} defaultValue={research.goal ?? ""} /><small className="field-note">One line: the product, service, market or customer to grow.</small></label>
    <SubmitButton className={`${s ? "btn" : "btn-primary"} self-start mt-[26px] max-sm:mt-0`} pendingText="Planning… up to a minute" blockedReason={ai ? undefined : "Add an AI provider in Settings first"}>{s ? "↻ Rebuild plan" : "Build the plan"}</SubmitButton>
  </form>;
  if (!s) return <Card title="Plan">
    <p className="mb-4 text-sm text-slate-600">{ai ? "The plan wasn't built for this research. Build it now." : "The plan needs an AI provider (Settings → Connections). Meanwhile, the Keywords and Pages tabs show everything found."} The AI sets aside keywords {c.name} can&apos;t serve, groups the rest by intent, gives each group one page (the page that already ranks in Search Console, or a new one) and puts commercial pages first.</p>
    {rebuild}
  </Card>;
  const chip = (k: string) => { const r = byKey.get(k); return <span key={k} title={r ? GSC_HELP[r.gscStatus] : undefined} className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs ${r?.goalFit ? "bg-blue-50 text-blue-900" : "bg-slate-100 text-slate-700"}`}>{k}<span className="text-slate-400">{volumeLabel(r?.searches)}</span>{r?.position ? <span className="text-blue-700">#{Math.round(r.position)}</span> : r?.gsc ? <span className="text-slate-400">position: too little data</span> : null}</span>; };
  return <div className="space-y-6">
    <Card title="Strategy" actions={<span className="text-xs text-slate-500">Built {dateTime(new Date(s.createdAt))}</span>}>
      <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700">{s.summary}</p>
      {s.profileMissing.length > 0 && <p className="mt-3 text-sm text-amber-800">Built without: {s.profileMissing.join(", ")}. <Link href={`/clients/${c.id}/edit#business`} className="link">Complete the profile</Link> and rebuild for a sharper plan.</p>}
      <div className="mt-4">{rebuild}</div>
    </Card>

    {([1, 2, 3] as const).map((p) => { const list = s.clusters.map((cl, i) => ({ cl, i })).filter((x) => x.cl.priority === p); return list.length ? <Card key={p} title={`${PRIORITY[p]} · ${list.length} page${list.length === 1 ? "" : "s"}`} padded={false}>
      <ul className="divide-y divide-slate-100">{list.map(({ cl, i }) => { const commercial = cl.commercial ?? COMMERCIAL_INTENTS.includes(cl.intent); return <li key={i} className="px-5 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold text-slate-900">{cl.name}</h3>
          {commercial ? <Badge tone="green">Commercial</Badge> : <Badge>Supporting content</Badge>}
          <Badge tone={INTENT_TONE[cl.intent]}>{INTENT_LABEL[cl.intent]}</Badge>
          <Badge>{PAGE_TYPE_LABEL[cl.pageType]}</Badge>
          <form action={adoptCluster} className="ml-auto"><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="researchId" value={research.id} /><input type="hidden" name="index" value={i} />
            <SubmitButton className="btn btn-sm" pendingText="Adding…">Track + add to To-do</SubmitButton></form>
        </div>
        <p className="mt-1 text-sm text-slate-700">{cl.page ? <>Improve <a href={cl.page} target="_blank" rel="noreferrer" className="link">{path(cl.page)}</a>{cl.mappedBy === "search_console" ? <span className="text-slate-500"> · already ranks for these (Search Console)</span> : null}</> : <>Create a new {PAGE_TYPE_LABEL[cl.pageType].toLowerCase()}</>}<span className="text-slate-500"> · {volumeLabel(cl.searches)} searches / mo</span></p>
        {cl.why && <p className="mt-1 text-sm text-slate-600">{cl.why}</p>}
        {(cl.split?.length ?? 0) > 1 && <p className="mt-1 text-sm text-amber-800">Split across {cl.split!.map(path).join(", ")} with no clear main page. If they answer the same search, combine them into one; if not, make each clearly about its own search and link them.</p>}
        <div className="mt-2 flex flex-wrap gap-1.5">{cl.keywords.map(chip)}</div>
      </li>; })}</ul>
    </Card> : null; })}

    <div className="grid gap-6 md:grid-cols-2">
      {s.quickWins.length > 0 && <Card title="Quick wins"><p className="mb-2 text-sm text-slate-600">Commercial keywords already at positions 4–20. A better page or title moves these fastest.</p><div className="flex flex-wrap gap-1.5">{s.quickWins.map(chip)}</div></Card>}
      {s.gaps.length > 0 && <Card title="Gaps"><ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">{s.gaps.map((g, i) => <li key={i}>{g}</li>)}</ul></Card>}
    </div>
    {s.skipped.length > 0 && <Card title={`Set aside · ${s.skipped.length}`}><details><summary>Keywords the AI judged not a fit for {c.name}</summary>
      <ul className="mt-3 space-y-1 text-sm">{s.skipped.map((x) => <li key={x.keyword}><span className="font-medium text-slate-800">{x.keyword}</span> <span className="text-slate-500">— {x.why}</span></li>)}</ul></details></Card>}
  </div>;
}
