import { Badge } from "./ui";
import { SubmitButton } from "./client-widgets";
import { CopyText } from "./channel-tools";
import { saveRefreshBlocks, sendRefreshToApprovals } from "@/app/(app)/onpage/actions";
import { BLOCK_LABEL, BUILDER_LABEL, PAGE_TYPE_LABEL, parsePlan, textOf, type BlocksPlan, type PageBlock } from "@/lib/onpage/blocks";

type BlockDraft = { plan: unknown; structure: { builder: string; kept: number; blocks: PageBlock[] }; changeLog?: string[]; facts?: string[]; dropped?: string[] };

const tag = (e: { kind: string; level?: number }) => e.kind === "heading" ? `H${e.level ?? 2}` : BLOCK_LABEL[e.kind as keyof typeof BLOCK_LABEL] ?? e.kind;

/** What the page is and what stays untouched. */
export function PageKind({ plan }: { plan: BlocksPlan }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600">
      <Badge tone="indigo">{PAGE_TYPE_LABEL[plan.pageType]}</Badge>
      <Badge tone="gray">{BUILDER_LABEL[plan.builder] ?? plan.builder}</Badge>
      <span>{plan.edits.length} of {plan.total} text blocks changed{plan.insert ? " · 1 new section" : ""} · images, buttons and layout{plan.kept ? ` (${plan.kept} items)` : ""} stay exactly as they are.</span>
    </div>
  );
}

/** Content Refresh draft: edit each changed block; everything else on the page is left alone. */
export function RefreshBlocksDraft({ id, clientId, data, back, article }: { id: string; clientId: string; data: BlockDraft; back: string; article: string }) {
  const plan = parsePlan(data.plan);
  if (!plan) return null;
  return (
    <form action={saveRefreshBlocks} className="space-y-3">
      <input type="hidden" name="id" value={id} /><input type="hidden" name="clientId" value={clientId} /><input type="hidden" name="back" value={back} /><input type="hidden" name="blocksForm" value="1" />
      <PageKind plan={plan} />
      <ol className="space-y-3">
        {plan.edits.map((e) => (
          <li key={e.id} className="rounded-lg border border-gray-200 p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{tag(e)}</span><label className="flex items-center gap-1 text-xs text-gray-600"><input type="checkbox" name={`skip:${e.id}`} /> Keep as is</label></div>
            <p className="mb-2 rounded bg-gray-50 px-2 py-1 text-xs text-gray-500 line-through decoration-gray-300">{textOf(e.before)}</p>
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
      {!!data.dropped?.length && <details className="text-xs text-gray-500"><summary className="cursor-pointer">{data.dropped.length} AI suggestion{data.dropped.length === 1 ? " was" : "s were"} left out for safety</summary><ul className="mt-1 list-disc space-y-1 pl-4">{data.dropped.map((f, n) => <li key={n}>{f}</li>)}</ul></details>}
      <div className="flex flex-wrap gap-2">
        <SubmitButton className="btn" pendingText="Saving…">Save draft</SubmitButton>
        <SubmitButton className="btn-primary" formAction={sendRefreshToApprovals} pendingText="Saving…">Update this page (via Approvals)</SubmitButton>
        <CopyText text={article} label="Copy page text" />
      </div>
      <p className="text-[10px] text-gray-500">Edit the text only; keep any &lt;a href&gt; links. Nothing changes on the website until you approve it in To approve.</p>
    </form>
  );
}

/** Approval card: block-by-block before and after. */
export function BlocksDiff({ plan }: { plan: BlocksPlan }) {
  return (
    <div className="space-y-2">
      <PageKind plan={plan} />
      <ol className="max-h-[28rem] space-y-2 overflow-auto">
        {plan.edits.map((e) => (
          <li key={e.id} className="grid gap-2 rounded-lg border border-gray-200 p-2 text-xs md:grid-cols-[3.5rem_1fr_1fr]">
            <span className="font-semibold uppercase tracking-wide text-gray-500">{tag(e)}</span>
            <div className="rounded bg-gray-50 p-2 text-gray-600"><div className="mb-0.5 text-[10px] font-semibold uppercase text-gray-400">Now</div>{textOf(e.before)}</div>
            <div className="rounded bg-blue-50/60 p-2 text-gray-900"><div className="mb-0.5 text-[10px] font-semibold uppercase text-blue-600">New</div>{textOf(e.html)}</div>
          </li>
        ))}
        {plan.insert && (
          <li className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-2 text-xs">
            <div className="mb-1 text-[10px] font-semibold uppercase text-emerald-700">New section after “{plan.insert.afterText.slice(0, 60)}”</div>
            {plan.insert.items.map((i, n) => <p key={n} className={i.kind === "heading" ? "font-semibold" : ""}>{textOf(i.html)}</p>)}
          </li>
        )}
      </ol>
    </div>
  );
}
