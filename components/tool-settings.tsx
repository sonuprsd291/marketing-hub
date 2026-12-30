"use client";
import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import Link from "./client-link";
import { Select } from "./select";
import { Field } from "./ui";
import { SubmitButton } from "./client-widgets";
import { DAY_NAMES, EVERY_LABEL, type Every, type ToolSchedule } from "@/lib/tool-schedule-rules";
import { saveTool } from "@/app/(app)/settings/tools/actions";

export type ToolClient = { id: string; name: string; /** null = no switch here, only the link. */ on: boolean | null; note?: string; href?: string; link?: string };
export type ToolCardProps = {
  id: string; label: string; text: string; every: readonly Every[]; multi?: boolean; anyDay?: boolean;
  schedule: ToolSchedule; /** "Next: Mon, 4 Jan" */ next: string | null; warn?: { text: string; href: string; link: string } | null;
  clients?: ToolClient[]; clientsLabel?: string; links?: { href: string; label: string }[]; children?: React.ReactNode;
};
const MON_FIRST = [1, 2, 3, 4, 5, 6, 0];

/** "Every week, Mon" for the closed row. */
const planText = (s: ToolSchedule, every: readonly Every[]) => {
  if (!s.on) return "Off";
  if (!every.length) return "On";
  const byDay = s.every === "week" || s.every === "2weeks";
  return `${EVERY_LABEL[s.every]}${byDay && s.days.length ? `, ${s.days.map((d) => DAY_NAMES[d].slice(0, 3)).join(", ")}` : s.every === "month" ? `, date ${s.date}` : ""}`;
};

/** One tool as one line. Open it for the switch, how often, which day and its own settings. One Save per tool. */
export function ToolCard(p: ToolCardProps) {
  const box = useRef<HTMLDetailsElement>(null);
  // Links such as /settings/tools#rankings open the tool they point at.
  useEffect(() => {
    const show = () => { if (window.location.hash === `#${p.id}` && box.current) { box.current.open = true; box.current.scrollIntoView({ block: "start" }); } };
    show(); window.addEventListener("hashchange", show);
    return () => window.removeEventListener("hashchange", show);
  }, [p.id]);
  const [on, setOn] = useState(p.schedule.on), [every, setEvery] = useState<Every>(p.schedule.every);
  const [days, setDays] = useState<number[]>(p.schedule.days);
  const byDay = every === "week" || every === "2weeks", many = !!p.multi && every === "week";
  const pick = (d: number) => setDays((v) => (many ? (v.includes(d) ? v.filter((x) => x !== d) : [...v, d]) : p.anyDay && v[0] === d && v.length === 1 ? [] : [d]));
  const shownDays = many ? days : days.slice(0, 1);
  const missing = on && byDay && !p.anyDay && !shownDays.length;
  const ticked = p.clients?.filter((c) => c.on).length ?? 0, switches = p.clients?.some((c) => c.on !== null);
  return <details ref={box} id={p.id} className="tool-row"><summary><b>{p.label}</b>{p.warn && p.schedule.on && <span className="tool-warn">Needs setup</span>}<span className={p.schedule.on ? "tool-plan is-on" : "tool-plan"}>{planText(p.schedule, p.every)}</span><ChevronDown size={16} aria-hidden="true" /></summary>
  <form action={saveTool} className="tool-body" aria-label={p.label}>
    <input type="hidden" name="tool" value={p.id} />
    <label className="notify-row tool-head"><span className="min-w-0 flex-1"><b>{on ? "On" : "Off"}</b><span>{p.text}</span></span>
      <input type="checkbox" role="switch" className="switch" name="on" checked={on} onChange={(e) => setOn(e.target.checked)} /></label>
    {p.warn && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{p.warn.text} <Link href={p.warn.href} className="link">{p.warn.link}</Link></p>}
    {/* Hidden rather than removed while off, so switching a tool off never loses its settings. */}
    <div hidden={!on} className="space-y-4">
      {p.every.length > 0 && <div className="tool-when">
        <div className="tool-field"><span className="label">How often</span>{p.every.length > 1
          ? <Select name="every" aria-label={`${p.label}: how often`} value={every} onChange={(e) => { const v = e.target.value as Every; setEvery(v); if (v !== "day" && v !== "month" && !days.length && !p.anyDay) setDays([1]); }}>{p.every.map((e) => <option key={e} value={e}>{EVERY_LABEL[e]}</option>)}</Select>
          : <><input type="hidden" name="every" value={every} /><p className="py-2 text-sm text-slate-800">{EVERY_LABEL[every]}</p></>}</div>
        {byDay && <fieldset className="tool-field"><legend className="label">{many ? "On which days" : "On which day"}</legend>
          {shownDays.map((d) => <input key={d} type="hidden" name="day" value={d} />)}
          <div className="tool-days">
            {p.anyDay && <button type="button" aria-pressed={!shownDays.length} onClick={() => setDays([])}>Any day</button>}
            {MON_FIRST.map((d) => <button key={d} type="button" aria-label={DAY_NAMES[d]} aria-pressed={shownDays.includes(d)} onClick={() => pick(d)}>{DAY_NAMES[d].slice(0, 3)}</button>)}
          </div>
          {p.anyDay && !shownDays.length && <p className="mt-1 text-xs text-slate-500">Runs {every === "week" ? "7" : "14"} days after the last one.</p>}
          {missing && <p role="alert" className="mt-1 text-xs text-red-700">Pick at least one day.</p>}
        </fieldset>}
        {every === "month" && <div className="tool-field"><span className="label">On which date</span><Select name="date" aria-label={`${p.label}: date`} defaultValue={String(p.schedule.date)}>{Array.from({ length: 28 }, (_, i) => <option key={i + 1} value={String(i + 1)}>{i + 1}</option>)}</Select></div>}
      </div>}
      {p.children}
      {p.clients && p.clients.length > 0 && <details className="conn-more"><summary>Clients<span className="conn-more-hint">{p.clientsLabel ?? `on for ${ticked} of ${p.clients.length}`}</span></summary>
        <ul className="tool-clients">{p.clients.map((c) => <li key={c.id}>
          {c.on === null ? <span>{c.name}</span> : <label><input type="checkbox" name="client" value={c.id} defaultChecked={c.on} /><input type="hidden" name="shown" value={c.id} />{c.name}</label>}
          {c.note && <span className="text-xs text-slate-500">{c.note}</span>}
          {c.href && <Link href={c.href} className="link ml-auto text-xs">{c.link}</Link>}
        </li>)}</ul>
        {switches && <p className="mt-2 text-xs text-slate-500">Tick who it runs for, then save.</p>}
      </details>}
    </div>
    <div className="tool-foot"><SubmitButton permission="manage_settings" className="btn btn-sm btn-primary" pendingText="Saving…" blockedReason={missing ? "Pick at least one day." : undefined}>Save</SubmitButton>
      <span className="text-xs text-slate-500">{p.schedule.on ? p.next : "Off for all clients"}</span>
      {p.links?.map((l) => <Link key={l.href} href={l.href} className="link text-xs">{l.label}</Link>)}</div>
  </form></details>;
}

export type RankLimits = { monthlyCapUsd: number; clientCapUsd: number; depth: number; device: string; otherEveryDays: number; used: string | null };
/** Spending limits and what each check reads. */
export function RankLimitFields({ v }: { v: RankLimits }) {
  return <div className="grid gap-3 sm:grid-cols-2">
    <Field label="Monthly limit (US$)" hint={v.used ?? "Checks stop for the month at this amount. Shared with map ranking and paid search volumes."}><input name="monthlyCapUsd" type="number" min="0" max="1000" step="1" className="input" defaultValue={v.monthlyCapUsd} /></Field>
    <Field label="Limit per client (US$)" hint="Inside the monthly limit. 0 = no separate limit."><input name="clientCapUsd" type="number" min="0" max="1000" step="0.5" className="input" defaultValue={v.clientCapUsd} /></Field>
    <Field label="Results to read per keyword" hint="Deeper finds lower rankings but costs more."><Select name="depth" aria-label="Results per keyword" defaultValue={String(v.depth)}>{[...new Set([10, 20, 30, 50, 100, v.depth])].sort((a, b) => a - b).map((d) => <option key={d} value={String(d)}>Top {d}</option>)}</Select></Field>
    <Field label="Results page to check" hint="Phone and computer results differ."><Select name="device" aria-label="Results page to check" defaultValue={v.device}><option value="mobile">Phone</option><option value="desktop">Computer</option></Select></Field>
    <Field label="Keywords not marked priority" hint="Used with “Every day”: priority keywords are checked daily, the rest on this cycle or sooner when Search Console shows a move. Any other schedule checks every keyword."><Select name="otherEveryDays" aria-label="Check other keywords every" defaultValue={String(v.otherEveryDays)}>{[...new Set([1, 3, 7, 14, v.otherEveryDays])].sort((a, b) => a - b).map((d) => <option key={d} value={String(d)}>{d === 1 ? "Every day too" : `Every ${d} days`}</option>)}</Select></Field>
  </div>;
}
