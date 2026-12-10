import Link from "@/components/client-link";
import { ChooseClient } from "@/components/choose-client";
import { PageHeader, Card, Empty, Flash, Badge } from "./ui";
import { SubmitButton } from "./client-widgets";
import { Select } from "./select";
import { KeywordTable } from "./keyword-research-table";
import { findClient, selectedClientId, one, type SP } from "@/lib/queries";
import { listResearch, getResearch, researchRows, researchSources } from "@/lib/keyword-research";
import { spentThisMonth } from "@/lib/keyword-data";
import { LOCATIONS, LANGUAGES, volumeLabel, usd } from "@/lib/keyword-data-math";
import { profileProgress, missingProfile } from "@/lib/business-profile";
import { INTENT_LABEL, INTENT_HELP, PAGE_TYPE_LABEL, MAX_SEEDS, IDEAS_PRICE_PER_REQUEST_USD, type Intent, type IdeaRow } from "@/lib/keyword-research-math";
import { searchKeywords, aiSeeds, aiStrategy, adoptCluster, deleteResearch } from "@/app/(app)/seo/keyword-actions/actions";
const dateTime = (d: Date) => d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const INTENTS: Intent[] = ["buy", "local", "compare", "learn", "general"];
const INTENT_TONE: Record<Intent, "green" | "blue" | "indigo" | "amber" | "gray"> = { buy: "green", local: "blue", compare: "indigo", learn: "amber", general: "gray" };
const PRIORITY = { 1: "Do this month", 2: "Next", 3: "Later" } as const;

function intentMix(rows: IdeaRow[]) {
  return INTENTS.map((i) => { const r = rows.filter((x) => x.intent === i); return { intent: i, count: r.length, searches: r.reduce((s, x) => s + (x.searches ?? 0), 0) }; });
}

/** SEO > Check > Keyword research: find keywords from seeds or a page, then let the AI turn them into an intent-wise plan for this business. */
export async function KeywordResearchPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const c = await findClient(await selectedClientId(sp));
  const title = "Keyword research";
  if (!c) return <><PageHeader title={title} description="Find what customers search for, with monthly searches and intent, and plan which page should win each topic." /><ChooseClient path="/seo/keywords" why="Keyword research is planned around one client's business." /></>;
  const [list, research, src, spent] = await Promise.all([listResearch(c.id), getResearch(c.id, one(sp.r) ?? null), researchSources(c), spentThisMonth()]);
  const rows = research ? await researchRows(c.id, research.ideas) : [];
  const view = one(sp.view) === "keywords" || !research?.strategy && one(sp.view) !== "strategy" ? "keywords" : "strategy";
  const progress = profileProgress(c.businessProfile), missing = missingProfile(c.businessProfile);
  const id = <input type="hidden" name="clientId" value={c.id} />;
  const goal = one(sp.goal) ?? research?.goal ?? "";
  const tab = (key: string, label: string) => <Link href={`/seo/keywords?${new URLSearchParams({ client: c.id, r: research!.id, view: key })}`} aria-current={view === key ? "page" : undefined} className={`btn btn-sm ${view === key ? "btn-primary" : ""}`}>{label}</Link>;

  return <>
    <PageHeader title={title} description={`${c.name} · Find what customers search for, then let the AI group it by intent into a page-by-page plan built on the business profile and your goal. Nothing changes on the website.`} />
    <Flash sp={sp} />

    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <Card title="Find keywords">
        <form action={searchKeywords} className="space-y-4">
          {id}
          <label className="block"><span className="label">Goal for this research <span className="font-normal text-slate-400">(optional, guides the AI)</span></span>
            <input name="goal" className="input" maxLength={300} defaultValue={goal} placeholder={c.goals ? `e.g. ${c.goals.slice(0, 90)}` : "e.g. More bulk-order enquiries from Delhi NCR"} /></label>
          <div className="grid gap-4 md:grid-cols-[1fr_1fr]">
            <label className="block"><span className="label">Seed keywords <span className="font-normal text-slate-400">(up to {MAX_SEEDS}, one per line)</span></span>
              <textarea name="seeds" rows={5} className="input" defaultValue={one(sp.seeds) ?? research?.seeds.join("\n") ?? ""} placeholder={"paper cups manufacturer\ncustom printed cups\npaper cup price"} /></label>
            <div className="space-y-4">
              <label className="block"><span className="label">And/or a website page <span className="font-normal text-slate-400">(yours or a competitor&apos;s)</span></span>
                <input name="url" className="input" defaultValue={one(sp.url) ?? research?.url ?? ""} placeholder={c.website ?? "https://example.com/page"} /></label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block"><span className="label">Country</span><Select name="locationCode" className="input" defaultValue={String(research?.locationCode ?? src.cfg.locationCode)}>{LOCATIONS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</Select></label>
                <label className="block"><span className="label">Language</span><Select name="languageCode" className="input" defaultValue={research?.languageCode ?? src.cfg.languageCode}>{Object.entries(LANGUAGES).map(([k, l]) => <option key={k} value={k}>{l.label}</option>)}</Select></label>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SubmitButton className="btn-primary" pendingText="Searching…" blockedReason={src.ready ? undefined : "Set up a keyword data source first"}>Find keywords</SubmitButton>
            <SubmitButton formAction={aiSeeds} className="btn" pendingText="Reading the profile…">✦ Suggest seeds with AI</SubmitButton>
            <span className="text-xs text-slate-500">{src.account ? "Free via Google Keyword Planner." : src.dfs ? `DataForSEO: about ${usd(IDEAS_PRICE_PER_REQUEST_USD)} per search · ${usd(spent.costUsd)} of ${usd(src.cfg.monthlyCapUsd)} used this month.` : null}</span>
          </div>
          {!src.ready && <p className="text-sm text-amber-800">No keyword data source yet. Link {c.name}&apos;s Google Ads account in <Link href={`/clients/${c.id}/edit#channels`} className="link">Client setup</Link>, or set one in <Link href="/settings?tab=connections#settings-keyword-data" className="link">Settings → Connections → Keyword data</Link>.</p>}
        </form>
      </Card>

      <div className="space-y-6">
        <Card title="What the AI knows">
          <p className="text-sm text-slate-600">Business profile: <strong>{progress.done} of {progress.total}</strong> essentials filled.</p>
          <div className="mt-2 h-1.5 rounded bg-slate-100"><div className={`h-1.5 rounded ${missing.length ? "bg-amber-400" : "bg-emerald-500"}`} style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} /></div>
          {c.goals ? <p className="mt-3 text-sm text-slate-600"><span className="font-medium text-slate-800">Goals:</span> {c.goals.slice(0, 220)}</p> : <p className="mt-3 text-sm text-slate-500">No marketing goals saved for {c.name}.</p>}
          {missing.length > 0 && <p className="mt-3 text-sm text-amber-800">Missing: {missing.map((f) => f.label).join(", ")}. The AI won&apos;t guess these, so its plan is broader without them.</p>}
          <Link href={`/clients/${c.id}/edit#business`} className="mt-3 inline-block text-sm font-medium text-blue-700">{missing.length || !c.goals ? "Complete the profile ↗" : "Edit the profile ↗"}</Link>
        </Card>
        {list.length > 0 && <Card title="Saved searches" padded={false}>
          <ul className="divide-y divide-slate-100 text-sm">
            {list.map((s) => <li key={s.id} className={`flex items-center gap-2 px-4 py-2 ${research?.id === s.id ? "bg-blue-50/60" : ""}`}>
              <Link href={`/seo/keywords?${new URLSearchParams({ client: c.id, r: s.id })}`} className="min-w-0 flex-1">
                <span className="block truncate font-medium text-slate-800">{s.seeds.join(", ") || s.url}</span>
                <span className="text-xs text-slate-500">{dateTime(s.createdAt)}{s.hasStrategy ? " · strategy ✓" : ""}</span>
              </Link>
              <form action={deleteResearch}>{id}<input type="hidden" name="researchId" value={s.id} /><SubmitButton className="text-xs text-slate-400 hover:text-rose-600" confirm="Remove this saved search?" pendingText="…">✕</SubmitButton></form>
            </li>)}
          </ul>
        </Card>}
      </div>
    </div>

    {research && <section className="mt-8">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold text-slate-900">{research.seeds.join(", ") || research.url}</h2>
        <span className="text-sm text-slate-500">{rows.length} ideas · {research.source.startsWith("dataforseo") ? "DataForSEO" : "Google Keyword Planner"} · {LOCATIONS.find((l) => l.code === research.locationCode)?.label ?? research.locationCode}</span>
        <div className="ml-auto flex gap-2">{tab("strategy", research.strategy ? "✦ Strategy" : "✦ Build strategy")}{tab("keywords", `All keywords (${rows.length})`)}</div>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-5">
        {intentMix(rows).map((m) => <div key={m.intent} className="stat-card" title={INTENT_HELP[m.intent]}>
          <div className="stat-label"><Badge tone={INTENT_TONE[m.intent]}>{INTENT_LABEL[m.intent]}</Badge></div>
          <div className="stat-value">{m.count}</div><div className="mt-1 text-xs text-slate-500">{volumeLabel(m.searches)} searches / mo</div>
        </div>)}
      </div>

      {view === "keywords"
        ? <KeywordTable rows={rows} clientId={c.id} researchId={research.id} seeds={research.seeds} currency={research.currency ?? ""} />
        : <Strategy c={c} research={research} rows={rows} goal={goal} />}
    </section>}
    {!research && list.length === 0 && <Card className="mt-8"><Empty title="Start with what the client sells">Type a few seed keywords, or click <strong>Suggest seeds with AI</strong> to start from {c.name}&apos;s business profile. Then build an intent-wise strategy from the results.</Empty></Card>}
  </>;
}

async function Strategy({ c, research, rows, goal }: { c: { id: string; name: string }; research: NonNullable<Awaited<ReturnType<typeof getResearch>>>; rows: IdeaRow[]; goal: string }) {
  const s = research.strategy;
  const vol = new Map(rows.map((r) => [r.keyword, r]));
  const build = <form action={aiStrategy} className="flex flex-wrap items-end gap-3">
    <input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="researchId" value={research.id} />
    <label className="block min-w-[280px] flex-1"><span className="label">Goal</span><input name="goal" className="input" maxLength={300} defaultValue={goal} placeholder="e.g. More enquiries for bulk orders" /></label>
    <SubmitButton className={s ? "btn" : "btn-primary"} pendingText="Planning… (up to a minute)">{s ? "↻ Rebuild strategy" : "✦ Build strategy with AI"}</SubmitButton>
  </form>;
  if (!s) return <Card title="Turn these keywords into a plan">
    <p className="mb-4 text-sm text-slate-600">The AI reads {c.name}&apos;s business profile and your goal, sets aside keywords the business can&apos;t serve, groups the rest into topics by search intent, and maps each topic to one page: a service, product or location page for buyers, a comparison page for people weighing options, an article for questions. It only uses keywords from this search, with their real search volumes.</p>
    {build}
  </Card>;
  const chip = (k: string) => { const r = vol.get(k); return <span key={k} className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-700">{k}<span className="text-slate-400">{volumeLabel(r?.searches)}</span>{r?.position ? <span className="text-blue-700">#{Math.round(r.position)}</span> : null}</span>; };
  return <div className="space-y-6">
    <Card title="Strategy" actions={<span className="text-xs text-slate-500">Built {dateTime(new Date(s.createdAt))}</span>}>
      <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700">{s.summary}</p>
      {s.profileMissing.length > 0 && <p className="mt-3 text-sm text-amber-800">Built without: {s.profileMissing.join(", ")}. <Link href={`/clients/${c.id}/edit#business`} className="link">Complete the profile</Link> and rebuild for a sharper plan.</p>}
      <div className="mt-4">{build}</div>
    </Card>

    {([1, 2, 3] as const).map((p) => { const list = s.clusters.map((cl, i) => ({ cl, i })).filter((x) => x.cl.priority === p); return list.length ? <Card key={p} title={`${PRIORITY[p]} · ${list.length} page${list.length === 1 ? "" : "s"}`} padded={false}>
      <ul className="divide-y divide-slate-100">{list.map(({ cl, i }) => <li key={i} className="px-5 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold text-slate-900">{cl.name}</h3>
          <Badge tone={INTENT_TONE[cl.intent]}>{INTENT_LABEL[cl.intent]}</Badge>
          <Badge>{PAGE_TYPE_LABEL[cl.pageType]}</Badge>
          <span className="text-xs text-slate-500">{cl.action === "improve" && cl.page ? <>Improve <a href={cl.page} target="_blank" rel="noreferrer" className="link">{cl.page.replace(/^https?:\/\/[^/]+/, "") || "/"}</a></> : "New page"} · {volumeLabel(cl.searches)} searches / mo</span>
          <form action={adoptCluster} className="ml-auto"><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="researchId" value={research.id} /><input type="hidden" name="index" value={i} />
            <SubmitButton className="btn btn-sm" pendingText="Adding…">Track + add to To-do</SubmitButton></form>
        </div>
        {cl.why && <p className="mt-1 text-sm text-slate-600">{cl.why}</p>}
        <div className="mt-2 flex flex-wrap gap-1.5">{cl.keywords.map(chip)}</div>
      </li>)}</ul>
    </Card> : null; })}

    <div className="grid gap-6 md:grid-cols-2">
      {s.quickWins.length > 0 && <Card title="Quick wins"><p className="mb-2 text-sm text-slate-600">Already on Google at positions 4–20. A better page or title can move these up fastest.</p><div className="flex flex-wrap gap-1.5">{s.quickWins.map(chip)}</div></Card>}
      {s.gaps.length > 0 && <Card title="Gaps"><ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">{s.gaps.map((g, i) => <li key={i}>{g}</li>)}</ul></Card>}
    </div>
    {s.skipped.length > 0 && <Card title={`Set aside · ${s.skipped.length}`}><details><summary className="cursor-pointer text-sm text-slate-600">Keywords the AI judged not a fit for {c.name}</summary>
      <ul className="mt-3 space-y-1 text-sm">{s.skipped.map((x) => <li key={x.keyword}><span className="font-medium text-slate-800">{x.keyword}</span> <span className="text-slate-500">— {x.why}</span></li>)}</ul></details></Card>}
  </div>;
}
