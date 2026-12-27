import { Select } from "@/components/select";
import Link from "@/components/client-link";
import { db, clients, type AdChange, type Client, type AdAction } from "@/lib/db";
import { inArray } from "drizzle-orm";
import { listAdChanges, getPaidLimits } from "@/lib/ad-actions";
import { ALLOWED, ACTION_LABEL } from "@/lib/paid-limits";
import { Card, Badge, Empty } from "./ui";
import { SubmitButton } from "./client-widgets";
import { applyAdChangeAction, applyAllHeldAction, rejectAdChangeAction, reopenAdChangeAction, undoAdChangeAction, savePaidLimitsAction } from "@/app/(app)/ads/change-actions/actions";

const when = (d: Date | null) => (d ? d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
const PLATFORM: Record<string, string> = { meta: "Meta", google_ads: "Google Ads", merchant: "Merchant Center" };
const STATUS: Record<AdChange["status"], [string, "gray" | "amber" | "green" | "red" | "blue"]> = { draft: ["To approve", "amber"], approved: ["Approved · ready to apply", "blue"], live: ["Live", "green"], failed: ["Failed", "red"], rolled_back: ["Undone", "gray"], rejected: ["Rejected", "gray"] };

type Term = { text: string; campaignName?: string };
type Item = { name: string; current: number; proposed: number; level: string };
function Detail({ ch, cur }: { ch: AdChange; cur: string }) {
  const t = ch.target;
  if (ch.action === "add_negatives" || ch.action === "add_keywords") return <ul className="mt-1 text-xs text-slate-600">{((t.terms as Term[]) ?? []).map((x) => <li key={x.text}>“{x.text}”{x.campaignName ? ` · ${x.campaignName}` : ""}</li>)}</ul>;
  if (ch.action === "budget_change") {
    const items = ((ch.applied.items ?? t.items) as Item[]) ?? [], div = ch.platform === "meta" ? 100 : 1e6, sym = cur === "INR" ? "₹" : `${cur} `;
    return <ul className="mt-1 text-xs text-slate-600">{items.map((x) => <li key={x.name}>{x.name} ({x.level}): {sym}{Math.round(x.current / div).toLocaleString("en-IN")} → {sym}{Math.round(x.proposed / div).toLocaleString("en-IN")} / day</li>)}</ul>;
  }
  if (ch.action === "pause_ad" || ch.action === "turn_on") return <p className="mt-1 text-xs text-slate-600">{t.level === "campaign" ? "Campaign" : t.level === "adset" ? "Ad set" : "Ad"} “{String(t.name ?? t.adId)}”{t.campaign ? ` in “${String(t.campaign)}”` : ""}</p>;
  if (ch.action === "shopping_title") {
    const items = (t.items as { offerId: string; before: string; after: string }[]) ?? [], line = (x: (typeof items)[number]) => <li key={x.offerId} className="mt-1"><s className="text-slate-400">{x.before}</s><br /><span className="text-slate-800">{x.after}</span></li>;
    return <div className="mt-1 text-xs"><ul>{items.slice(0, 3).map(line)}</ul>{items.length > 3 && <details className="mt-1"><summary className="cursor-pointer text-slate-500">{items.length - 3} more</summary><ul>{items.slice(3).map(line)}</ul></details>}</div>;
  }
  return null;
}

/** Waiting ad-account changes plus history with undo. clientId null = all clients. */
export async function AdChangesView({ clientId, back, embedded = false }: { clientId: string | null; back: string; embedded?: boolean }) {
  const waiting = await listAdChanges(clientId, ["draft", "approved", "failed"]);
  const history = embedded ? [] : await listAdChanges(clientId, ["live", "rolled_back", "rejected"], 100);
  const ids = [...new Set([...waiting, ...history].map((r) => r.clientId))];
  const cs = ids.length ? await db.select({ id: clients.id, name: clients.name, currency: clients.currency }).from(clients).where(inArray(clients.id, ids)) : [];
  const cmap = new Map(cs.map((c) => [c.id, c]));
  const held = waiting.filter((r) => r.status === "approved" && r.applied.held).length;
  const row = (ch: AdChange) => {
    const [label, tone] = STATUS[ch.status], c = cmap.get(ch.clientId);
    return <li key={ch.id} className="rounded-xl border border-gray-200 bg-white p-4">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><Badge tone={tone}>{label}</Badge><span className="text-xs text-slate-500">{PLATFORM[ch.platform]} · {ACTION_LABEL[ch.action]}{!clientId && c ? ` · ${c.name}` : ""}{ch.applied.auto ? " · by autopilot" : ""}</span></div>
          <p className="mt-1 text-sm font-semibold text-slate-900">{ch.title}</p>
          <Detail ch={ch} cur={c?.currency || "INR"} />
          {ch.reason && <details className="mt-1 text-xs text-slate-500"><summary className="cursor-pointer">Why</summary><p className="mt-1 whitespace-pre-line">{ch.reason}</p></details>}
          {ch.error && <p className="mt-1 text-xs text-red-700">{ch.error}</p>}
          <p className="mt-1 text-xs text-slate-400">{ch.appliedAt ? `Applied ${when(ch.appliedAt)}${ch.approvedBy ? ` · ${ch.approvedBy}` : ""}` : `Drafted ${when(ch.createdAt)}`}</p>
        </div>
        <form className="flex flex-wrap gap-2"><input type="hidden" name="id" value={ch.id} /><input type="hidden" name="back" value={back} />
          {(ch.status === "draft" || ch.status === "approved" || ch.status === "failed") && <SubmitButton formAction={applyAdChangeAction} className="btn btn-sm btn-primary" pendingText="Applying…">{ch.status === "draft" ? "Approve & apply" : ch.status === "failed" ? "Try again" : "Apply now"}</SubmitButton>}
          {(ch.status === "draft" || ch.status === "approved" || ch.status === "failed") && <SubmitButton formAction={rejectAdChangeAction} className="btn btn-sm" pendingText="…">Reject</SubmitButton>}
          {ch.status === "rejected" && <SubmitButton formAction={reopenAdChangeAction} className="btn btn-sm" pendingText="…">Reopen</SubmitButton>}
          {ch.status === "live" && <SubmitButton formAction={undoAdChangeAction} className="btn btn-sm" pendingText="Undoing…">Undo</SubmitButton>}
        </form>
      </div>
    </li>;
  };
  return <div id="ad-changes">
    <Card title="Ad account changes to approve" className={embedded ? "" : "mt-6"}>
      <p className="mb-3 text-sm text-slate-600">Prepared by the weekly paid autopilot, your Ad rules and the Shopping product check. Each one is checked against the client’s Paid limits again, using live account data, right before it is applied. Everything applied can be undone.</p>
      {held > 0 && <form action={applyAllHeldAction} className="mb-3"><input type="hidden" name="clientId" value={clientId ?? ""} /><input type="hidden" name="back" value={back} /><SubmitButton className="btn btn-sm btn-primary" pendingText="Applying…">Apply all {held} approved</SubmitButton></form>}
      {waiting.length ? <ul className="grid gap-3">{waiting.map(row)}</ul> : <Empty title="Nothing waiting">New changes appear here after the Monday paid autopilot run or when an ad rule catches something.</Empty>}
    </Card>
    {!embedded && <Card title="History" className="mt-6">{history.length ? <ul className="grid gap-3">{history.map(row)}</ul> : <Empty title="No changes yet">Applied, undone and rejected changes are listed here.</Empty>}</Card>}
  </div>;
}

const NOTE: Record<AdAction, string> = {
  pause_ad: "Autopilot: Meta ads seen 3+ times per person whose click-through fell 25%+. These switches don’t apply to Ad rules, which always wait for you.",
  turn_on: "Asked for by Ad rules. Always waits for you.",
  add_negatives: "Google search terms with spend and no conversions, added to their campaign as negatives.",
  add_keywords: "Converting Google search terms, added as keywords to the ad group they came from.",
  budget_change: "Scales daily budgets so the month lands on the monthly budget. Auto-approve only: you still press Apply.",
  create_ad: "New ads are created paused, and only after you approve. No automatic switches.",
  shopping_title: "Titles for Shopping ads and free listings, from Ads → Shopping. Always waits for you.",
};

/** Per-client limits and switches for ad-account changes. */
export async function PaidLimitsPanel({ client: c, back }: { client: Client; back: string }) {
  const l = await getPaidLimits(c.id);
  const n = (name: keyof typeof l, label: string, hint: string, max: number) => <label className="text-sm"><span className="block font-medium text-slate-800">{label}</span><input type="number" name={name} min={0} max={max} defaultValue={Number(l[name])} className="input mt-1 w-28" /><span className="mt-1 block text-xs text-gray-500">{hint}</span></label>;
  return <Card id="paid-limits" title="Paid limits & switches" className="mt-6">
    <p className="mb-3 text-sm text-slate-600">What the paid autopilot may change in {c.name}’s ad accounts. With both switches off a change waits in <Link href={`/ads/changes?client=${c.id}`} className="link">Ad changes</Link> for you. <b>Auto-approve</b>: approved, one click to apply. <b>Auto go-live</b>: applied by itself (still within these limits, logged, and undoable).</p>
    <form action={savePaidLimitsAction} className="rounded-xl border border-gray-200 bg-white p-4">
      <input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="back" value={back} />
      <div className="grid gap-4 sm:grid-cols-3">
        {n("budgetMaxPct", "Max budget change (%)", "Per campaign per change, up or down.", 100)}
        {n("maxBudgetChangesPerWeek", "Budget changes / week", "Applied budget changes per platform.", 20)}
        {n("maxShoppingTitlesPerWeek", "Shopping titles / week", "Products, not sizes or colours.", 500)}
        {n("maxPausesPerWeek", "Ad pauses / week", "0 stops pausing.", 50)}
        {n("maxNegativesPerWeek", "Negative keywords / week", "Terms, not batches.", 500)}
        {n("maxKeywordsPerWeek", "New keywords / week", "Terms, not batches.", 500)}
        <div className="grid gap-2 text-sm">
          <label><span className="block font-medium text-slate-800">Negative match</span><Select name="negativeMatch" defaultValue={l.negativeMatch} className="input mt-1"><option value="EXACT">Exact</option><option value="PHRASE">Phrase</option></Select></label>
          <label><span className="block font-medium text-slate-800">New keyword match</span><Select name="keywordMatch" defaultValue={l.keywordMatch} className="input mt-1"><option value="PHRASE">Phrase</option><option value="EXACT">Exact</option><option value="BROAD">Broad</option></Select></label>
        </div>
      </div>
      <div className="mt-4 grid gap-2 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" name="keepBelowMonthly" defaultChecked={l.keepBelowMonthly} /> Never raise budgets past the monthly budget in Client setup</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="keepOneActiveAd" defaultChecked={l.keepOneActiveAd} /> Never pause the last running ad in an ad set</label>
      </div>
      <ul className="autopilot-jobs mt-4">{(Object.keys(ALLOWED) as AdAction[]).map((a) => <li key={a}>
        <span className="flex-1"><b>{ACTION_LABEL[a]}</b><br /><span className="text-xs text-gray-500">{NOTE[a]}</span></span>
        {ALLOWED[a].approve && <label className="flex items-center gap-1 text-sm"><input type="checkbox" name={`${a}_approve`} defaultChecked={l.modes[a].approve} /> Auto-approve</label>}
        {ALLOWED[a].live && <label className="flex items-center gap-1 text-sm"><input type="checkbox" name={`${a}_live`} defaultChecked={l.modes[a].live} /> Auto go-live</label>}
      </li>)}</ul>
      <div className="mt-3"><SubmitButton className="btn btn-sm btn-primary" pendingText="Saving…">Save paid limits</SubmitButton></div>
    </form>
  </Card>;
}
