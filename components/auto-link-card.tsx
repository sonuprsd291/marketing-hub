import type { Client } from "@/lib/db";
import { autoLinkProposals } from "@/lib/client-auto-link";
import { SLOT_LABEL, pickValue } from "@/lib/client-match-rules";
import { confirmAutoLinks } from "@/app/(app)/clients/link-actions/actions";
import { Card, Badge } from "./ui";
import { SubmitButton } from "./client-widgets";
import Link from "./client-link";

/**
 * Client settings → “Auto-link accounts”. Accounts are looked up only after “Find matches”, so the page stays fast.
 * Every match is shown with the reason; nothing is linked until the person ticks it and confirms.
 */
export async function AutoLinkCard({ client, run, refresh }: { client: Client; run: boolean; refresh: boolean }) {
  const href = `/clients/${client.id}/edit?automatch=1`;
  const intro = <p className="text-sm text-gray-600">Finds this client&apos;s Search Console, GA4, Google Ads, Meta, Business Profile, Merchant Center and LinkedIn accounts by website and business name. You review every match before anything is linked. Accounts already linked are left as they are.</p>;
  if (!run) return (
    <div id="auto-link" className="scroll-mt-24">
      <Card title="Auto-link accounts">
        <div className="space-y-4">{intro}<Link href={`${href}#auto-link`} className="btn-primary">Find matches</Link></div>
      </Card>
    </div>
  );

  const r = await autoLinkProposals(client, refresh);
  const ticked = r.proposals.filter((p) => p.strength === "strong").length;
  return (
    <div id="auto-link" className="scroll-mt-24">
      <Card title="Auto-link accounts" actions={<Badge tone={r.proposals.length ? "blue" : "gray"}>{r.proposals.length ? `${r.proposals.length} match${r.proposals.length === 1 ? "" : "es"} found` : r.open.length ? "No matches" : "All linked"}</Badge>}>
        <div className="space-y-4">
          {intro}
          {!r.open.length && <p className="text-sm text-slate-700">Every account this client needs is already linked.</p>}
          {r.open.length > 0 && !r.checked && <p className="text-sm text-slate-700">No agency login can see these accounts yet. Connect Google, Meta or LinkedIn in <Link href="/settings?tab=connections" className="underline">Settings → Connections</Link>, then come back.</p>}
          {r.open.length > 0 && r.checked > 0 && !r.proposals.length && <p className="text-sm text-slate-700">No accounts matched {client.website ? <>the website <b>{client.website.replace(/^https?:\/\//, "")}</b> or </> : null}the name <b>{client.name}</b>. Link them by hand below, or check that the agency logins can see this client&apos;s accounts.</p>}
          {r.proposals.length > 0 && (
            <form action={confirmAutoLinks} className="space-y-4">
              <input type="hidden" name="clientId" value={client.id} />
              <p className="text-xs text-slate-500">Strong matches are ticked. Untick anything that isn&apos;t this client&apos;s, then confirm.</p>
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {r.proposals.map((p) => (
                  <li key={pickValue(p)}>
                    <label className="flex cursor-pointer items-start gap-3 px-3 py-3 hover:bg-slate-50">
                      <input type="checkbox" name="pick" value={pickValue(p)} defaultChecked={p.strength === "strong"} className="mt-1" />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2"><b className="text-sm text-slate-900">{SLOT_LABEL[p.slot]}</b><Badge tone={p.strength === "strong" ? "green" : "amber"}>{p.strength === "strong" ? "Strong match" : "Possible match"}</Badge></span>
                        <span className="block break-words text-sm text-slate-700">{p.assetName}</span>
                        <span className="block text-xs text-slate-500">Why: {p.why}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                <SubmitButton permission="manage_clients" className="btn-primary" pendingText="Linking…">Link ticked accounts</SubmitButton>
                <Link href={`/clients/${client.id}/edit#auto-link`} className="btn">Cancel</Link>
              </div>
              {ticked < r.proposals.length && <p className="text-xs text-slate-500">Possible matches are not ticked. Tick one only if you&apos;re sure it belongs to {client.name}.</p>}
            </form>
          )}
          {(r.notes.length > 0 || r.errors.length > 0) && (
            <ul className="space-y-1 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              {r.notes.map((n, i) => <li key={`n${i}`}><b>{SLOT_LABEL[n.slot]}:</b> {n.text}</li>)}
              {r.errors.map((e, i) => <li key={`e${i}`} className="text-amber-800">Couldn&apos;t check {e}</li>)}
            </ul>
          )}
          {r.open.length > 0 && r.checked > 0 && <Link href={`${href}&refresh=1#auto-link`} className="btn btn-sm">Search again</Link>}
        </div>
      </Card>
    </div>
  );
}
