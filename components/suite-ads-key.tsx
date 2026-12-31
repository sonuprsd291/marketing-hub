"use client";
import { useActionState } from "react";
import { makeSuiteAdsKey, stopSuiteAdsKey, type SuiteAdsKeyState } from "@/app/(app)/clients/link-actions/actions";
import { SubmitButton } from "./client-widgets";
import { CopyText } from "./channel-tools";

/** Client settings → Leads & listings: the key a Business Suite uses to show (and approve) this client's ads. */
export function SuiteAdsKey({ clientId, saved }: { clientId: string; saved: { approve: boolean; made: string } | null }) {
  const [state, action] = useActionState<SuiteAdsKeyState, FormData>(makeSuiteAdsKey, {});
  return <>
    {state.key && <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3">
      <p className="mb-2 text-sm font-semibold">Copy this key now. It isn&apos;t shown again.</p>
      <input aria-label="Ads key" readOnly className="input mb-2 font-mono text-xs" value={state.key} />
      <CopyText text={state.key} label="Copy key" />
      <p className="mt-2 text-xs text-gray-600">In the Business Suite: Ads → Ads settings.</p>
    </div>}
    {state.error && <p role="alert" className="mb-4 rounded bg-red-50 px-2 py-1 text-xs text-red-700">{state.error}</p>}
    <p className="text-sm text-gray-600">{saved ? <>Key made {saved.made}. It {saved.approve ? "can approve ad changes" : "can only look"}.</> : "Shows this client's Google and Meta spend, cost per lead and waiting ad changes in a Business Suite. The key opens this client only."}</p>
    <form action={action} className="mt-3 flex flex-wrap items-center gap-3">
      <input type="hidden" name="clientId" value={clientId} />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="approve" defaultChecked={saved?.approve ?? false} className="size-4 rounded border-gray-300" />Admins there can approve ad changes, within this client&apos;s Paid limits</label>
      <SubmitButton permission="manage_clients" className="btn-primary" pendingText="Making…" confirm={saved ? "Make a new key? The current one stops working." : undefined}>{saved ? "Make a new key" : "Make ads key"}</SubmitButton>
      {saved && <SubmitButton permission="manage_clients" formAction={stopSuiteAdsKey} className="btn" confirm="Remove the ads key? The Business Suite stops showing these ads.">Remove</SubmitButton>}
    </form>
  </>;
}
