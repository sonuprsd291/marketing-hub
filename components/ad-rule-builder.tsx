"use client";
import { useMemo, useState, useTransition } from "react";
import { Loader2, Plus, X } from "lucide-react";
import { GROUP_LABEL, METRICS, type MetricGroup } from "@/lib/ad-metrics";
import {
  comparesFor, costGoal, EXTRA_FIELDS, fieldLabel, LEVEL_LABEL, MODE_LABEL, OP_LABEL, readRule, RULE_ACTION_LABEL, sayFound, sayIn, sayRule, saySimulation, starterRules, usesQuality,
  type CompareWith, type Goals, type RuleActionType, type RuleCondition, type RuleLevel, type RuleMode, type RuleOp, type RuleSpec, type Simulation,
} from "@/lib/ad-rules-math";
import { saveRuleAction, simulateRuleAction } from "@/app/(app)/ads/rule-actions/actions";
import { SubmitButton } from "./client-widgets";
import { Select } from "./select";
import { Card, Field, Table } from "./ui";

type Draft = Omit<RuleCondition, "v" | "days"> & { v: string; days: string };
const toDraft = (c: RuleCondition): Draft => ({ ...c, v: String(c.v), days: String(c.days) });
const toNumber = (s: string) => (s.trim() === "" ? NaN : Number(s));
const NEW: Draft = { field: "spend", days: "7", op: "gte", with: "value", v: "" };

/** Writes any rule from Meta metrics, tests it on past days and saves it. Used for new, suggested and saved rules. */
export function AdRuleBuilder({ clientId, currency, metrics, costKey, maxPct, hasBudget, crm, rule }: {
  clientId: string; currency: string; metrics: { key: string; good?: number; weak?: number }[]; costKey: Goals["costKey"]; maxPct: number; hasBudget: boolean; crm: boolean;
  rule: { id: string; name: string; mode: RuleMode; spec: RuleSpec };
}) {
  const g: Goals = useMemo(() => { const own = new Map(metrics.map((m) => [m.key, m])); return { metrics: METRICS.map((m) => ({ ...m, ...own.get(m.key) })), costKey }; }, [metrics, costKey]);
  const say = useMemo(() => sayIn(currency), [currency]), starters = useMemo(() => starterRules(costKey === "cpa", crm), [costKey, crm]);
  const [name, setName] = useState(rule.name), [mode, setMode] = useState<RuleMode>(rule.mode), [base, setBase] = useState(rule.spec);
  const [groups, setGroups] = useState<Draft[][]>(rule.spec.groups.map((x) => x.map(toDraft)));
  const [pct, setPct] = useState(String(rule.spec.action.pct)), [cooldown, setCooldown] = useState(String(rule.spec.cooldown));
  const [length, setLength] = useState("60"), [result, setResult] = useState<{ sim?: Simulation; error?: string; of: string } | null>(null), [busy, start] = useTransition();

  const draft = { ...base, groups: groups.map((x) => x.map((c) => ({ ...c, v: toNumber(c.v), days: toNumber(c.days) }))), action: { ...base.action, pct: toNumber(pct) }, cooldown: toNumber(cooldown) };
  const { spec, problem } = readRule(draft, g.metrics), now = JSON.stringify([spec, length]), shown = result?.of === now ? result : null;
  const setAt = (gi: number, ci: number, next: Partial<Draft>) => setGroups(groups.map((x, i) => (i !== gi ? x : x.map((c, k) => {
    if (k !== ci) return c;
    const n = { ...c, ...next }, allowed = comparesFor(n.field, g.metrics);
    if (!allowed.includes(n.with)) n.with = "value";
    if (n.with === "change" && !["gte", "lte"].includes(n.op)) n.op = n.op === "lt" ? "lte" : "gte";
    // A number typed for one unit means something else in another.
    if ((next.field && next.field !== c.field) || (next.with && next.with !== c.with)) n.v = n.with === "value" ? "" : n.with === "change" ? "25" : "100";
    return n;
  }))));
  const drop = (gi: number, ci: number) => setGroups(groups.map((x, i) => (i === gi ? x.filter((_, k) => k !== ci) : x)).filter((x) => x.length));
  const load = (key: string) => { const s = starters.find((x) => x.key === key); if (!s) return; setName(s.name); setBase(s.spec); setGroups(s.spec.groups.map((x) => x.map(toDraft))); setPct(String(s.spec.action.pct)); setCooldown(String(s.spec.cooldown)); };
  const unit = (c: Draft, by: CompareWith) => { const m = METRICS.find((x) => x.key === c.field); return by === "good" ? "% of its goal" : by === "weak" ? "% of its weak limit" : by === "cost_goal" ? `% of cost per ${costKey === "cpa" ? "purchase" : "lead"} goal` : by === "change" ? "% vs the days before" : c.field === "age" ? "days" : c.field === "pace" || m?.fmt === "pct" ? "%" : m?.fmt === "money" ? currency : m?.fmt === "x" ? "x" : m?.fmt === "sec" ? "seconds" : "number"; };
  const type = base.action.type, budget = type === "budget_up" || type === "budget_down", many = LEVEL_LABEL[base.level][1];
  const simulateNow = () => { if (!spec) return; const of = now; start(async () => { const r = await simulateRuleAction(clientId, spec, Number(length)).catch(() => ({ error: "Could not run the simulation. Try again." })); setResult({ ...r, of }); }); };

  return <div className="grid gap-6">
    <Card title={rule.id ? "Edit rule" : "New rule"}>
      <div className="grid gap-5">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Rule name" hint="What it does, so your team knows it."><input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className="input" placeholder="e.g. Stop ads with no sales" /></Field>
          <Field label="Check each"><Select aria-label="Check each" value={base.level} onChange={(e) => setBase({ ...base, level: e.target.value as RuleLevel })}>{(["campaign", "adset", "ad"] as const).map((l) => <option key={l} value={l}>{LEVEL_LABEL[l][0].replace(/^a/, "A").replace(/^c/, "C")}</option>)}</Select></Field>
          {!rule.id && <Field label="Start from a ready rule"><Select aria-label="Start from a ready rule" value="" onChange={(e) => load(e.target.value)}><option value="">Choose…</option>{starters.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}</Select></Field>}
        </div>

        <fieldset className="grid gap-3"><legend className="label">If</legend>
          {groups.map((group, gi) => <div key={gi} className="grid gap-3">
            {gi > 0 && <p className="text-xs font-semibold text-gray-500">or if</p>}
            <div className="rule-group">
              {group.map((c, ci) => {
                const extra = c.field in EXTRA_FIELDS, ops: [RuleOp, string][] = c.with === "change" ? [["gte", "is up by"], ["lte", "is down by"]] : (Object.entries(OP_LABEL) as [RuleOp, string][]), label = `condition ${gi + 1}.${ci + 1}`;
                return <div key={ci} className="rule-row">
                  <span className="rule-and">{ci ? "and" : ""}</span>
                  <Select aria-label={`Number, ${label}`} searchPlaceholder="Search numbers…" value={c.field} onChange={(e) => setAt(gi, ci, { field: e.target.value })}>
                    {(Object.keys(GROUP_LABEL) as MetricGroup[]).map((k) => <optgroup key={k} label={GROUP_LABEL[k]}>{METRICS.filter((m) => m.group === k).map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</optgroup>)}
                    <optgroup label="Other">{Object.keys(EXTRA_FIELDS).map((k) => <option key={k} value={k}>{fieldLabel(k)}</option>)}</optgroup>
                  </Select>
                  <Select aria-label={`Test, ${label}`} searchable={false} value={c.op} onChange={(e) => setAt(gi, ci, { op: e.target.value as RuleOp })}>{ops.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
                  <input aria-label={`Value, ${label}`} type="number" min="0" step="any" inputMode="decimal" value={c.v} onChange={(e) => setAt(gi, ci, { v: e.target.value })} className="input" />
                  <Select aria-label={`Unit, ${label}`} value={c.with} onChange={(e) => setAt(gi, ci, { with: e.target.value as CompareWith })}>{comparesFor(c.field, g.metrics).map((k) => <option key={k} value={k}>{unit(c, k)}</option>)}</Select>
                  {extra ? <span /> : <label className="rule-days">last<input aria-label={`Days, ${label}`} type="number" min="1" max="60" value={c.days} onChange={(e) => setAt(gi, ci, { days: e.target.value })} className="input" />days</label>}
                  <button type="button" className="rule-x" aria-label={`Remove ${label}`} disabled={groups.length === 1 && group.length === 1} onClick={() => drop(gi, ci)}><X size={15} /></button>
                </div>;
              })}
              <button type="button" className="link inline-flex items-center gap-1 text-xs" onClick={() => setGroups(groups.map((x, i) => (i === gi ? [...x, NEW] : x)))}><Plus size={13} />And…</button>
            </div>
          </div>)}
          <small className="field-note">Numbers only, without ₹ or %. Days can be 1 to 60.</small>
          <button type="button" className="link inline-flex items-center gap-1 justify-self-start text-xs" onClick={() => setGroups([...groups, [NEW]])}><Plus size={13} />Or if…</button>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Then"><Select aria-label="Then" searchable={false} value={type} onChange={(e) => setBase({ ...base, action: { ...base.action, type: e.target.value as RuleActionType } })}>{(Object.entries(RULE_ACTION_LABEL) as [RuleActionType, string][]).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          {budget && <Field label="By (%)" hint={`This client's limit is ${maxPct}% per change. Bigger changes are cut to that.`}><input type="number" min="1" max="100" value={pct} onChange={(e) => setPct(e.target.value)} className="input" /></Field>}
          {type === "task" && <Field label="Task title" hint="The item's name is added."><input value={base.action.text} maxLength={200} onChange={(e) => setBase({ ...base, action: { ...base.action, text: e.target.value } })} className="input" placeholder="e.g. Make a new creative" /></Field>}
          <Field label="Then leave it alone for (days)" hint="1 to 60 days, so the change has time to show."><input type="number" min="1" max="60" value={cooldown} onChange={(e) => setCooldown(e.target.value)} className="input" /></Field>
        </div>

        <details open={!!(rule.spec.campaign || rule.spec.name || rule.spec.exclude)}><summary>Limit to some {many}</summary>
          <div className="mt-3 grid gap-4 sm:grid-cols-3">
            {([["campaign", "Campaign name contains", "Part of a name. Empty: every campaign."], ["name", "Item name contains", "Part of a name. Empty: every one."], ["exclude", "Skip names containing", "Part of a name. Empty: skip none."]] as const).map(([k, l, h]) => <Field key={k} label={l} hint={h}><input value={base[k]} maxLength={120} onChange={(e) => setBase({ ...base, [k]: e.target.value })} className="input" /></Field>)}
          </div>
        </details>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={base.enough} onChange={(e) => setBase({ ...base, enough: e.target.checked })} /><span>Wait for enough data<span className="block text-xs text-gray-500">Ignores rates and costs built on a few clicks or results, for example a cost per lead from under 5 leads.</span></span></label>

        <div className="rounded-xl bg-slate-50 p-4 text-sm">{spec ? <p className="text-slate-900">{sayRule(spec, g, say)}</p> : <p role="status" className="text-amber-700">{problem}</p>}
          {costGoal(g) === null && <p className="mt-1 text-xs text-gray-500">There is no published cost goal for {currency}. Add yours in Set standards to use “% of goal”.</p>}
          {!crm && usesQuality(draft) && <p className="mt-1 text-xs text-gray-500">Lead quality needs recent Meta leads in the client’s Business Suite. Without them these conditions never match.</p>}
          {!hasBudget && groups.flat().some((c) => c.field === "pace") && <p className="mt-1 text-xs text-gray-500">Add a monthly budget in Client setup first.</p>}
        </div>

        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-end gap-2">
            <Field label="Test on the last"><Select aria-label="Test on the last" searchable={false} value={length} onChange={(e) => setLength(e.target.value)}>{[30, 60, 90].map((n) => <option key={n} value={n}>{n} days</option>)}</Select></Field>
            <button type="button" className="btn" disabled={!spec || busy} aria-busy={busy || undefined} onClick={simulateNow}>{busy && <Loader2 className="size-3.5 animate-spin" />}{busy ? "Testing…" : "Simulate"}</button>
          </div>
          <form action={saveRuleAction} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="clientId" value={clientId} /><input type="hidden" name="id" value={rule.id} /><input type="hidden" name="name" value={name} /><input type="hidden" name="mode" value={mode} /><input type="hidden" name="spec" value={JSON.stringify(spec)} />
            <Field label="Save as"><Select aria-label="Save as" searchable={false} value={mode} onChange={(e) => setMode(e.target.value as RuleMode)}>{(Object.entries(MODE_LABEL) as [RuleMode, string][]).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
            <SubmitButton className="btn btn-primary" pendingText="Saving…" blockedReason={problem ?? (name.trim() ? undefined : "Give the rule a name.")}>Save rule</SubmitButton>
          </form>
        </div>
      </div>
    </Card>
    {shown?.error && <p role="alert" className="text-sm text-red-700">{shown.error}</p>}
    {shown?.sim && spec && <Results spec={spec} sim={shown.sim} g={g} currency={currency} />}
  </div>;
}

function Results({ spec, sim, g, currency }: { spec: RuleSpec; sim: Simulation; g: Goals; currency: string }) {
  const say = sayIn(currency), cash = (v: number) => say({ fmt: "money", key: "spend" }, v), what = g.costKey === "cpa" ? "Purchases" : "Leads", goal = costGoal(g);
  return <Card title={`Simulation, ${sim.from} to ${sim.to}`} padded={false}>
    <div className="grid gap-2 p-5 text-sm">
      <p className="font-medium text-slate-900">{saySimulation(spec, sim, g, say)}</p>
      <p className="text-slate-600">All {LEVEL_LABEL[spec.level][1]} in this period: {cash(sim.all.spend)}, {say({ fmt: "int", key: "" }, sim.all.results)} {what.toLowerCase()}{sim.all.results ? `, ${cash(sim.all.spend / sim.all.results)} each` : ""}.{goal ? ` Goal: ${cash(goal)}.` : ""} The rule matches {sim.now} right now.</p>
      <p className="text-xs text-gray-500">These are real past results after each day the rule would have acted. They don’t show what would have happened if it had. Weekly limits are not applied.</p>
      {sim.notes.map((n) => <p key={n} className="text-xs text-amber-700">{n}</p>)}
    </div>
    {sim.events.length > 0 && <Table head={["Day", "Item", "Why", "Spent after", `${what} after`]} align={["left", "left", "left", "right", "right"]}>{sim.events.map((e) => <tr key={e.date + e.id}>
      <td className="whitespace-nowrap">{e.date}</td>
      <td><p className="font-medium">{e.name}</p>{e.campaign && <p className="text-xs text-gray-500">{e.campaign}</p>}</td>
      <td className="text-xs">{e.found.map((f) => sayFound(f, g, say)).join(", ")}</td>
      <td className="text-right tabular-nums">{cash(e.after.spend)}</td><td className="text-right tabular-nums">{say({ fmt: "int", key: "" }, e.after.results)}</td>
    </tr>)}</Table>}
  </Card>;
}
