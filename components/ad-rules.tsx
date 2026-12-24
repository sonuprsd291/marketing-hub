import { Suspense } from "react";
import Link from "@/components/client-link";
import type { AdRuleHit, Client } from "@/lib/db";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { goalsFor, recentHits, rulesOf, suggestionsFor, SUGGEST_DAYS } from "@/lib/ad-rules";
import { qualityLeads } from "@/lib/lead-quality";
import { daysAgo } from "@/lib/dates";
import { getPaidLimits } from "@/lib/ad-actions";
import { MODE_LABEL, readRule, sayIn, sayRule, saySimulation, starterRules, type Goals, type RuleMode, type RuleSpec } from "@/lib/ad-rules-math";
import { isEcommerce } from "@/lib/client-reporting";
import { deleteRuleAction, runRulesNowAction, saveRuleAction, setRuleModeAction } from "@/app/(app)/ads/rule-actions/actions";
import { AdStepCheck } from "./ad-workflow";
import { AdRuleBuilder } from "./ad-rule-builder";
import { SubmitButton } from "./client-widgets";
import { Badge, Card, Empty, Flash, PageHeader, Table } from "./ui";

const MODE_TONE = { off: "gray", watch: "blue", on: "green" } as const;
const OUTCOME: Record<AdRuleHit["outcome"], string> = { watched: "Noted only", drafted: "Change drafted", task: "Task created", alert: "Alert sent", skipped: "Not drafted" };
const CHANGE: Record<string, string> = { draft: "waiting for approval", approved: "approved, not applied", live: "applied", failed: "failed", rolled_back: "undone", rejected: "rejected" };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const specHref = (clientId: string, name: string, spec: RuleSpec) => `/ads/rules?${new URLSearchParams({ client: clientId, edit: "new", name, spec: JSON.stringify(spec) })}`;

/** Ads → Ad rules: write a rule, test it on past days, pick from rules the client's own results support, and see what each one caught. */
export async function AdRulesPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams, c = await findClient(await selectedClientId(sp)), edit = one(sp.edit);
  const header = (actions?: React.ReactNode) => <><PageHeader title="Ad rules" description="Rules that watch Meta Ads every morning. Test a rule on past days first. Nothing changes in the ad account until you approve it." actions={actions} /><Flash sp={sp} /></>;
  if (!c) return <>{header()}<Card><Empty title="Choose a client first">Rules are set per client.</Empty></Card></>;
  if (!c.metaAdAccountId) return <>{header()}<Card><Empty title="Meta Ads is not connected"><Link href={`/clients/${c.id}/edit`} className="link">Connect the ad account</Link></Empty></Card></>;
  const [rules, g, limits] = await Promise.all([rulesOf(c.id), goalsFor(c), getPaidLimits(c.id)]), currency = c.currency || "INR", say = sayIn(currency), home = `/ads/rules?client=${c.id}`;
  if (edit) {
    const rule = rules.find((r) => r.id === edit);
    const crm = (await qualityLeads(c, daysAgo(60), daysAgo(1), true)).length > 0;
    let raw: unknown = rule?.spec; if (!rule && one(sp.spec)) { try { raw = JSON.parse(one(sp.spec)); } catch { /* starts from the default */ } }
    return <>
      {header(<Link href={home} className="btn">Back to rules</Link>)}
      <AdRuleBuilder key={edit + one(sp.spec)} clientId={c.id} currency={currency} metrics={g.metrics.map(({ key, good, weak }) => ({ key, good, weak }))} costKey={g.costKey} maxPct={limits.budgetMaxPct} hasBudget={!!c.thresholds?.monthlyBudget} crm={crm}
        rule={{ id: rule?.id ?? "", name: rule?.name ?? one(sp.name), mode: rule?.mode ?? "off", spec: readRule(raw, g.metrics).spec ?? starterRules(isEcommerce(c))[0].spec }} />
    </>;
  }
  const active = rules.some((r) => r.mode !== "off");
  return <>
    {header(<><form action={runRulesNowAction}><input type="hidden" name="clientId" value={c.id} /><SubmitButton className="btn" pendingText="Checking…" blockedReason={active ? undefined : "Turn on a rule first."}>Check now</SubmitButton></form><Link href={`${home}&edit=new`} className="btn btn-primary">New rule</Link></>)}
    <AdStepCheck client={c} step="rules" />
    <Card title={`Rules for ${c.name}`} padded={false}>
      {rules.length ? <ul className="divide-y divide-gray-100">{rules.map((r) => {
        const { spec, problem } = readRule(r.spec, g.metrics);
        const go = (mode: RuleMode, label: string, primary = false) => <SubmitButton name="mode" value={mode} permission={mode === "on" ? "publish_content" : "edit_content"} className={`btn btn-sm${primary ? " btn-primary" : ""}`}>{label}</SubmitButton>;
        return <li key={r.id} className="flex flex-wrap items-start gap-3 px-5 py-4">
          <div className="min-w-0 flex-1 basis-72">
            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">{r.name}<Badge tone={MODE_TONE[r.mode]}>{MODE_LABEL[r.mode]}</Badge></p>
            <p className="mt-1 text-sm text-slate-600">{spec ? sayRule(spec, g, say) : problem}</p>
            <p className="mt-1 text-xs text-slate-500">{r.lastRunAt ? `${r.lastRunAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}: ${r.lastNote ?? ""}` : "Not checked yet"}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href={`${home}&edit=${r.id}`} className="btn btn-sm">Edit & simulate</Link>
            <form action={setRuleModeAction} className="flex flex-wrap gap-2"><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="id" value={r.id} />
              {r.mode === "off" && go("watch", "Watch only")}{r.mode !== "on" && go("on", "Turn on", true)}{r.mode !== "off" && go("off", "Turn off")}
              <SubmitButton formAction={deleteRuleAction} permission="delete_content" className="btn btn-sm" confirm={`Delete “${r.name}” and its history?`}>Delete</SubmitButton>
            </form>
          </div>
        </li>;
      })}</ul> : <div className="p-6"><Empty title="No rules yet">Write your own with New rule, or use a suggestion below.</Empty></div>}
    </Card>
    <Suspense fallback={<Card title="Suggested from this client's results" className="mt-6"><p role="status" className="text-sm text-gray-500">Testing rules on the last {SUGGEST_DAYS} days…</p></Card>}>
      <Suggestions client={c} existing={rules.flatMap((r) => readRule(r.spec, g.metrics).spec ?? [])} g={g} />
    </Suspense>
    <Activity client={c} g={g} />
  </>;
}

async function Suggestions({ client: c, existing, g }: { client: Client; existing: RuleSpec[]; g: Goals }) {
  const say = sayIn(c.currency || "INR"), list = await suggestionsFor(c, existing).catch(() => null);
  return <Card title="Suggested from this client's results" className="mt-6" padded={false}>
    {!list ? <p role="status" className="p-5 text-sm text-amber-700">Meta didn’t send the past results, so there are no suggestions right now. Your rules are not affected.</p>
      : !list.length ? <div className="p-6"><Empty title="Nothing to suggest">We tested the ready rules on the last {SUGGEST_DAYS} days. None would have clearly helped, or you already have a similar one.</Empty></div>
      : <><p className="px-5 pt-4 text-xs text-slate-500">Each was tested on the last {SUGGEST_DAYS} days against your goals. The figures are what really happened after the rule would have acted. They don’t prove what would have happened instead.</p>
        <ul className="divide-y divide-gray-100">{list.map((s) => <li key={s.key} className="flex flex-wrap items-start gap-3 px-5 py-4">
          <div className="min-w-0 flex-1 basis-72">
            <p className="text-sm font-semibold text-slate-900">{s.name}</p>
            <p className="mt-1 text-sm text-slate-600">{sayRule(s.spec, g, say)}</p>
            <p className="mt-1 text-sm text-slate-900">{saySimulation(s.spec, s.sim, g, say)}{s.waste > 0 && ["pause", "budget_down"].includes(s.spec.action.type) && s.key !== "over_budget" ? ` That is ${say({ fmt: "money", key: "spend" }, s.waste)} more than those results are worth at your goal cost.` : ""}</p>
            {s.sim.now > 0 && <p className="mt-1 text-xs text-slate-500">Matches {s.sim.now} right now.</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href={specHref(c.id, s.name, s.spec)} className="btn btn-sm">Edit & simulate</Link>
            <form action={saveRuleAction}><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="name" value={s.name} /><input type="hidden" name="mode" value="off" /><input type="hidden" name="spec" value={JSON.stringify(s.spec)} /><SubmitButton className="btn btn-sm btn-primary" pendingText="Adding…">Add rule</SubmitButton></form>
          </div>
        </li>)}</ul></>}
  </Card>;
}

async function Activity({ client: c, g }: { client: Client; g: Goals }) {
  const hits = await recentHits(c.id), say = sayIn(c.currency || "INR"), cash = (v: number) => say({ fmt: "money", key: "spend" }, v);
  const per = (x: { spend: number; results: number }) => (x.results ? `${cash(x.spend / x.results)} each` : "no results");
  if (!hits.length) return null;
  return <Card title="What the rules caught" className="mt-6" padded={false}>
    <Table head={["Day", "Item", "Rule", "Result"]}>{hits.map(({ hit: h, rule, change }) => <tr key={h.id}>
      <td className="whitespace-nowrap">{h.day}</td>
      <td><p className="font-medium">{h.objectName}</p><p className="text-xs text-gray-500">{h.note}</p></td>
      <td>{rule}</td>
      <td>{change ? <Link href={`/ads/changes?client=${c.id}`} className="link">{OUTCOME[h.outcome]}: {CHANGE[change] ?? change}</Link> : OUTCOME[h.outcome]}
        {h.result && <p className="text-xs text-gray-500">Its campaign, 7 days before and after: {per(h.result.before)} → {per(h.result.after)} (cost per {g.costKey === "cpa" ? "purchase" : "lead"})</p>}</td>
    </tr>)}</Table>
  </Card>;
}
