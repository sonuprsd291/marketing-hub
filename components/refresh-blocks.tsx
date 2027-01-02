import { ChangePair } from "./change-pair";
import { changeView } from "@/lib/onpage/change-view";
import { SubmitButton } from "./client-widgets";
import { CopyText } from "./channel-tools";
import { saveRefreshBlocks, sendRefreshToApprovals } from "@/app/(app)/onpage/actions";
import { BLOCK_LABEL, parsePlan, textOf, type BlocksPlan, type PageBlock } from "@/lib/onpage/blocks";

type BlockDraft = { plan: unknown; structure: { builder: string; kept: number; blocks: PageBlock[] }; changeLog?: string[]; facts?: string[]; dropped?: string[] };

const tag = (e: { kind: string; level?: number }) => e.kind === "heading" ? (e.level === 1 ? "Main heading" : (e.level ?? 2) === 2 ? "Heading" : "Smaller heading") : BLOCK_LABEL[e.kind as keyof typeof BLOCK_LABEL] ?? e.kind;

/** How much changes, and what stays untouched. */
const Scope = ({ plan }: { plan: BlocksPlan }) => <p className="text-sm text-slate-600">{plan.edits.length} of {plan.total} texts on the page change{plan.insert ? ", and there is 1 new section" : ""}. Images, buttons and layout stay as they are.</p>;

/** A new text on Pages to refresh: edit each changed block; everything else on the page is left alone. */
export function RefreshBlocksDraft({ id, clientId, data, back, article, sent }: { id: string; clientId: string; data: BlockDraft; back: string; article: string; /** It was sent before. */ sent?: boolean }) {
  const plan = parsePlan(data.plan);
  if (!plan) return null;
  return (
    <form action={saveRefreshBlocks} className="space-y-3">
      <input type="hidden" name="id" value={id} /><input type="hidden" name="clientId" value={clientId} /><input type="hidden" name="back" value={back} /><input type="hidden" name="blocksForm" value="1" />
      <Scope plan={plan} />
      <small className="field-note">Edit the words only. Leave anything between &lt; and &gt; as it is: it holds the links and the layout.</small>
      <ol className="space-y-3">
        {plan.edits.map((e) => (
          <li key={e.id} className="rounded-lg border border-gray-200 p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{tag(e)}</span><label className="flex items-center gap-1 text-xs text-gray-600"><input type="checkbox" name={`skip:${e.id}`} /> Keep as is</label></div>
            <p className="mb-2 rounded bg-gray-50 px-2 py-1 text-xs text-gray-600"><span className="font-semibold">Now:</span> {textOf(e.before)}</p>
            <textarea name={`edit:${e.id}`} defaultValue={e.html} rows={e.kind === "heading" ? 2 : Math.min(8, Math.max(3, Math.ceil(e.html.length / 90)))} className="input text-sm" aria-label={`New text for ${tag(e)}`} />
            {e.why && <p className="mt-1 text-[11px] text-gray-500">Why: {e.why}</p>}
          </li>
        ))}
        {plan.insert && (
          <li className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><span className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">New section · after “{plan.insert.afterText.slice(0, 60)}”</span><label className="flex items-center gap-1 text-xs text-gray-600"><input type="checkbox" name="skip:insert" /> Leave it out</label></div>
            <div className="space-y-2">{plan.insert.items.map((i, n) => <textarea key={n} name={`ins:${n}`} defaultValue={i.html} rows={i.kind === "heading" ? 1 : 3} className={`input text-sm ${i.kind === "heading" ? "font-semibold" : ""}`} aria-label={i.kind === "heading" ? "New heading" : "New paragraph"} />)}</div>
          </li>
        )}
      </ol>
      {!!data.facts?.length && <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"><p className="font-semibold">Check these facts before sending</p><ul className="mt-1 list-disc space-y-1 pl-4">{data.facts.map((f, n) => <li key={n}>{f}</li>)}</ul></div>}
      {!!data.dropped?.length && <details className="text-xs text-gray-500"><summary>{data.dropped.length} AI suggestion{data.dropped.length === 1 ? " was" : "s were"} left out for safety</summary><ul className="mt-1 list-disc space-y-1 pl-4">{data.dropped.map((f, n) => <li key={n}>{f}</li>)}</ul></details>}
      <div className="flex flex-wrap gap-2">
        <SubmitButton className="btn-primary" formAction={sendRefreshToApprovals} pendingText="Saving…">{sent ? "Send again" : "Send to Approvals"}</SubmitButton>
        <SubmitButton className="btn" pendingText="Saving…">Save only</SubmitButton>
        <CopyText text={article} label="Copy text" />
      </div>
    </form>
  );
}

/** Approval card: block-by-block before and after. */
export function BlocksDiff({ plan }: { plan: BlocksPlan }) {
  const quiet = !plan.insert && plan.edits.every((e) => changeView(e.before, e.html).sameText);
  return (
    <div className="space-y-2">
      {quiet ? <p className="text-xs text-gray-500">The words, images and layout stay exactly as they are.</p> : <Scope plan={plan} />}
      <ol className="max-h-[32rem] space-y-3 overflow-auto">
        {plan.edits.map((e) => <li key={e.id}><ChangePair label={tag(e)} before={e.before} after={e.html} /></li>)}
        {plan.insert && (
          <li className="change-box is-new">
            <div className="change-side">New section after “{plan.insert.afterText.slice(0, 60)}”</div>
            {plan.insert.items.map((i, n) => <p key={n} className={i.kind === "heading" ? "font-semibold" : ""}>{textOf(i.html)}</p>)}
          </li>
        )}
      </ol>
    </div>
  );
}
