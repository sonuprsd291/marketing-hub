import Link from "./client-link";
import { Card, Badge } from "./ui";
import type { AiProvider } from "@/lib/service-config";
import { usageSummary, providerBalance, monthSpend, fillMissingCosts, monthStart } from "@/lib/ai-usage";
import { usd, tokens, isBilled } from "@/lib/ai-usage-shared";
import { effectivePrices } from "@/lib/ai-prices";

const PERIODS = { today: "Last 24 hours", "7d": "Last 7 days", month: "This month", "30d": "Last 30 days" } as const;
type Period = keyof typeof PERIODS;
const since = (p: Period) => p === "today" ? new Date(Date.now() - 86400000) : p === "7d" ? new Date(Date.now() - 7 * 86400000) : p === "30d" ? new Date(Date.now() - 30 * 86400000) : monthStart();

/** Settings → AI provider: tokens used, estimated cost, live balances and monthly caps. */
export async function AiUsageCard({ providers, period: raw }: { providers: AiProvider[]; period?: string }) {
  const period: Period = raw && raw in PERIODS ? (raw as Period) : "month";
  await Promise.all(providers.map(fillMissingCosts));
  const [sum, balances, spends, priced] = await Promise.all([
    usageSummary(since(period)),
    Promise.all(providers.map(async (p) => [p.id, await providerBalance(p)] as const)),
    Promise.all(providers.map(async (p) => [p.id, await monthSpend(p.id).catch(() => 0)] as const)),
    Promise.all(providers.map(async (p) => [p.id, await effectivePrices(p).catch(() => null)] as const)),
  ]);
  const price = Object.fromEntries(priced);
  const bal = Object.fromEntries(balances), spent = Object.fromEntries(spends);
  const total = sum.byProvider.reduce((a, r) => ({ requests: a.requests + r.requests, tokens: a.tokens + r.promptTokens + r.completionTokens, cost: a.cost + r.costUsd }), { requests: 0, tokens: 0, cost: 0 });
  const rows = providers.map((p) => ({ p, u: sum.byProvider.find((r) => r.providerId === p.id) }));
  const removed = sum.byProvider.filter((r) => !providers.some((p) => p.id === r.providerId));
  const maxDay = Math.max(1, ...sum.daily.map((d) => d.promptTokens + d.completionTokens));
  const estimatedAny = sum.byProvider.some((r) => r.estimated > 0);
  return (
    <Card id="ai-usage" title="Usage & billing" className="mt-6" actions={<div className="flex flex-wrap gap-1">{(Object.keys(PERIODS) as Period[]).map((k) => <Link key={k} href={`/settings?tab=ai&usage=${k}#ai-usage`} className={`rounded-md px-2 py-1 text-xs ${k === period ? "bg-blue-600 text-white" : "text-gray-600 hover:bg-gray-100"}`}>{PERIODS[k]}</Link>)}</div>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-gray-500">AI requests</p><p className="mt-1 text-2xl font-semibold tabular-nums">{total.requests.toLocaleString("en-IN")}</p></div>
        <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-gray-500">Tokens used</p><p className="mt-1 text-2xl font-semibold tabular-nums">{tokens(total.tokens)}</p></div>
        <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-gray-500">Estimated cost (paid providers)</p><p className="mt-1 text-2xl font-semibold tabular-nums">{usd(total.cost)}</p></div>
      </div>

      <div className="mt-5 overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-[11px] uppercase tracking-wide text-gray-500"><th className="py-2 pr-3">Provider</th><th className="py-2 pr-3 text-right">Requests</th><th className="py-2 pr-3 text-right">Input</th><th className="py-2 pr-3 text-right">Output</th><th className="py-2 pr-3 text-right">Est. cost</th><th className="py-2 pr-3">This month &amp; balance</th></tr></thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map(({ p, u }) => {
              const billed = isBilled(p), pr = price[p.id], priced = pr?.priceIn != null && pr?.priceOut != null, cap = billed && p.monthlyCapUsd ? p.monthlyCapUsd : 0, used = spent[p.id] ?? 0, pct = cap ? Math.min(100, (used / cap) * 100) : 0, b = bal[p.id];
              return (
                <tr key={p.id} className="align-top">
                  <td className="py-2.5 pr-3"><div className="font-medium">{p.label}</div><div className="text-xs text-gray-500">{p.model} · <Badge tone={billed ? "amber" : "green"}>{billed ? "Paid" : "Free"}</Badge></div>{billed && priced && <div className="text-xs text-gray-500">${pr!.priceIn} in · ${pr!.priceOut} out per 1M tokens{pr!.auto ? "" : " (your price)"}</div>}</td>
                  <td className="py-2.5 pr-3 text-right tabular-nums">{(u?.requests ?? 0).toLocaleString("en-IN")}</td>
                  <td className="py-2.5 pr-3 text-right tabular-nums">{tokens(u?.promptTokens ?? 0)}</td>
                  <td className="py-2.5 pr-3 text-right tabular-nums">{tokens(u?.completionTokens ?? 0)}</td>
                  <td className="py-2.5 pr-3 text-right tabular-nums">{billed ? (priced ? usd(u?.costUsd ?? 0) : <span className="text-xs text-amber-700">add prices</span>) : "free"}</td>
                  <td className="py-2.5 pr-3 text-xs">
                    {billed && !priced && <div className="mb-1 font-medium text-amber-700">Price unknown for this model, so its cost{cap ? " and cap are" : " is"} not counted. Type the prices above.</div>}
                    {billed && <div>{usd(used)} estimated this month{cap ? <> of {usd(cap)} cap</> : <span className="text-gray-400"> · no cap</span>}</div>}
                    {cap > 0 && <div className="mt-1 h-1.5 w-40 rounded-full bg-gray-100"><div className={`h-1.5 rounded-full ${pct >= 100 ? "bg-red-500" : pct >= 80 ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${pct}%` }} /></div>}
                    {cap > 0 && pct >= 100 && <div className="mt-1 font-medium text-red-700">Cap reached: paused until next month</div>}
                    {b && <div className={`mt-1 ${b.error ? "text-amber-700" : "text-gray-700"}`}>{b.label}{b.detail && <span className="text-gray-400"> · {b.detail}</span>}{b.error && <span> · {b.error}</span>}</div>}
                    {!b && p.preset === "openai" && <div className="mt-1 text-gray-400">Add an Admin key to see the real billed cost</div>}
                    {!b && p.preset === "anthropic" && <div className="mt-1 text-gray-400">Add a Claude Admin key above to see the real billed cost</div>}
                    {!b && (p.preset === "gemini" || p.preset === "groq") && <div className="mt-1 text-gray-400">This provider has no balance to read; free-tier limits apply</div>}
                  </td>
                </tr>
              );
            })}
            {removed.map((r) => <tr key={r.providerId} className="text-gray-400"><td className="py-2 pr-3">{r.label} (removed)</td><td className="py-2 pr-3 text-right">{r.requests}</td><td className="py-2 pr-3 text-right">{tokens(r.promptTokens)}</td><td className="py-2 pr-3 text-right">{tokens(r.completionTokens)}</td><td className="py-2 pr-3 text-right">{usd(r.costUsd)}</td><td /></tr>)}
          </tbody>
        </table>
      </div>

      {sum.daily.length > 1 && (
        <div className="mt-5"><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Tokens per day</p>
          <div className="flex h-20 items-end gap-1">{sum.daily.map((d) => { const t = d.promptTokens + d.completionTokens; return <div key={d.day} title={`${d.day}: ${tokens(t)} tokens · ${d.requests} requests · ${usd(d.costUsd)}`} className="flex-1 rounded-t bg-blue-500/80" style={{ height: `${Math.max(4, (t / maxDay) * 100)}%` }} />; })}</div>
          <div className="mt-1 flex justify-between text-[10px] text-gray-400"><span>{sum.daily[0].day}</span><span>{sum.daily[sum.daily.length - 1].day}</span></div>
        </div>
      )}

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <Breakdown title="By feature" rows={sum.byFeature.map((r) => ({ name: r.feature, ...r }))} />
        <Breakdown title="By client" rows={sum.byClient.map((r) => ({ name: r.client, ...r }))} />
      </div>
      <p className="mt-4 text-xs text-gray-500">Tokens come from each provider&rsquo;s reply{estimatedAny ? "; a few providers don't report them, so those are estimated from the text length" : ""}. Estimated costs use each model&rsquo;s list price, or the prices you typed (US dollars per 1 million tokens); &ldquo;billed&rdquo; amounts come from the provider. Free providers cost nothing but have rate limits. Times are India time.</p>
    </Card>
  );
}

function Breakdown({ title, rows }: { title: string; rows: { name: string; requests: number; promptTokens: number; completionTokens: number; costUsd: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.promptTokens + r.completionTokens));
  return (
    <div><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">{title}</p>
      {rows.length ? <ul className="space-y-1.5 text-sm">{rows.map((r) => { const t = r.promptTokens + r.completionTokens; return (
        <li key={r.name}><div className="flex justify-between gap-2"><span className="truncate">{r.name}</span><span className="shrink-0 tabular-nums text-gray-600">{tokens(t)}{r.costUsd > 0 ? ` · ${usd(r.costUsd)}` : ""} · {r.requests}×</span></div><div className="mt-0.5 h-1 rounded-full bg-gray-100"><div className="h-1 rounded-full bg-indigo-400" style={{ width: `${(t / max) * 100}%` }} /></div></li>); })}</ul> : <p className="text-sm text-gray-400">No AI requests in this period.</p>}
    </div>
  );
}
