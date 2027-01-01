import { lastWriteCheck } from "@/lib/ads-write-check";
import { prettyDate } from "@/lib/dates";
import { Badge } from "./ui";
import { ConnPanel } from "./conn-panel";
import { SubmitButton } from "./client-widgets";
import { runAdsWriteCheck } from "@/app/(app)/ads/write-actions/actions";

/** Settings > Connections: can the app change each client's ads? (Paid autopilot is recommend-only until it can.) */
export async function AdsWriteCard() {
  const r = await lastWriteCheck();
  return <ConnPanel id="ads-write" service="ads-write" title="Ads write access">
    <p className="mb-3 text-sm text-slate-600">Paid ads automation only recommends changes today. To let it pause tired ads, add negative keywords or move budget after your approval, the connected logins need edit rights. This check is read-only: Meta permissions are read, and Google gets a validate-only request that creates nothing.</p>
    <form action={runAdsWriteCheck} className="mb-4"><SubmitButton className="btn btn-sm" pendingText="Checking…">{r ? "Check again" : "Check write access"}</SubmitButton>{r && <span className="ml-3 text-xs text-slate-500">Last checked {prettyDate(r.at)}</span>}</form>
    {r && (r.clients.length ? <ul className="divide-y divide-slate-100 text-sm">{r.clients.flatMap((c) => c.checks.map((x) => <li key={`${c.id}${x.platform}`} className="flex flex-wrap items-center gap-2 py-2">
      <span className="w-44 font-medium text-slate-900">{c.name}</span><Badge tone="gray">{x.platform === "meta" ? "Meta Ads" : "Google Ads"}</Badge>
      <Badge tone={x.canWrite ? "green" : "amber"}>{x.canWrite ? "Can make changes" : "Read-only"}</Badge><span className="min-w-0 flex-1 text-xs text-slate-500">{x.account} · {x.detail}</span>
    </li>))}</ul> : <p className="text-sm text-slate-500">No client has an ad account connected.</p>)}
  </ConnPanel>;
}
