"use client";
import { useMemo, useState } from "react";
import { canHaveStandard, GROUP_LABEL, metricsFor, readStandards, type Metric, type MetricGroup, type Standards } from "@/lib/ad-metrics";
import { saveAdStandardsAction } from "@/app/(app)/ads/standards-actions/actions";
import { SubmitButton } from "./client-widgets";
import { Badge, Card } from "./ui";

const UNIT: Partial<Record<Metric["fmt"], string>> = { pct: "%", x: "x", sec: "seconds", dec: "times" };

export function AdStandardsForm({ clientId, scope, who, currency, agency, saved }: { clientId: string; scope: "client" | "agency"; who: string; currency: string; agency: Standards; saved: Standards }) {
  const [problem, setProblem] = useState<string | null>(null);
  const base = useMemo(() => metricsFor(currency, agency), [currency, agency]);
  const list = base.filter(canHaveStandard), groups = [...new Set(list.map((m) => m.group))] as MetricGroup[];
  const from = (m: Metric) => m.good === undefined ? "No published value" : `${m.custom ? "Your agency value" : m.suggested ? "Suggested" : "Published"}: ${m.good} / ${m.weak}`;
  const hidden = <><input type="hidden" name="clientId" value={clientId} /><input type="hidden" name="scope" value={scope} /></>;
  return <>
    <form action={saveAdStandardsAction} onSubmit={(e) => {
      const fd = new FormData(e.currentTarget), p = readStandards((k) => String(fd.get(k) ?? ""), base).problem;
      setProblem(p); if (p) e.preventDefault();
    }}>
      {hidden}
      <small className="field-note mb-4">Numbers only, in the unit shown beside each name.</small>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        {groups.map((g) => <Card key={g} title={GROUP_LABEL[g]}>
          <div className="divide-y divide-gray-100">
            {list.filter((m) => m.group === g).map((m) => {
              const own = saved[m.key], unit = m.fmt === "money" ? currency : UNIT[m.fmt] ?? "";
              return <div key={m.key} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 flex-1 basis-52">
                  <p className="text-sm font-medium">{m.label} <span className="font-normal text-gray-500">({unit})</span> {own && <Badge tone="indigo">Changed</Badge>}</p>
                  <p className="text-xs text-gray-500">{m.help}</p>
                  <p className="text-xs text-gray-500">{from(m)}</p>
                </div>
                <div className="flex gap-2">
                  {(["good", "weak"] as const).map((k) => <label key={k} className="grid gap-1 text-xs text-gray-500">{k === "good" ? (m.lower ? "Good, up to" : "Good, from") : (m.lower ? "Weak, from" : "Weak, below")}
                    <input name={`${k}_${m.key}`} aria-label={`${m.label}: ${k}`} type="number" min="0" step="any" inputMode="decimal" defaultValue={own?.[k] ?? m[k] ?? ""} className="input !w-24 !py-1.5" />
                  </label>)}
                </div>
              </div>;
            })}
          </div>
        </Card>)}
      </div>
      {problem && <p role="alert" className="mt-4 text-sm text-red-700">{problem}</p>}
      <div className="mt-5"><SubmitButton permission="manage_clients" className="btn-primary">Save for {who}</SubmitButton></div>
      <p className="mt-2 text-xs text-gray-500">{scope === "client" ? "These values apply to this client only and win over the agency values." : `These values apply to every ${currency} client that has no value of its own.`} Empty both boxes to go back to the starting value.</p>
    </form>
    {Object.keys(saved).length > 0 && <form action={saveAdStandardsAction} className="mt-4">{hidden}<input type="hidden" name="reset" value="1" /><SubmitButton permission="manage_clients" className="btn btn-sm" confirm={`Reset every changed standard for ${who}?`} pendingText="Resetting…">Reset all to starting values</SubmitButton></form>}
  </>;
}
