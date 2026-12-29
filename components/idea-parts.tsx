import { Badge } from "./ui";
import Link from "./client-link";
import { SubmitButton } from "./client-widgets";
import { ARCHIVE_DAYS, IDLE_DAYS, IMPACT_LABEL, STALE_TEXT, TOP_IDEAS, type Impact, type StaleWhy } from "@/lib/idea-queue-rules";
import { restoreIdea } from "@/app/(app)/ideas/actions";

const TONE = { high: "green", medium: "blue", low: "gray", unknown: "gray" } as const;

/** Why an idea sits where it does, and the duplicates folded into it. */
export function IdeaImpact({ impact, data }: { impact?: Impact; data: Record<string, unknown> }) {
  const also = Array.isArray(data.alsoCovers) ? data.alsoCovers.map(String) : [];
  return <>
    {impact && <p className="mb-2 flex flex-wrap items-center gap-2 text-xs text-slate-600"><Badge tone={TONE[impact.level]}>{IMPACT_LABEL[impact.level]}</Badge>{impact.why}</p>}
    {also.length > 0 && <details className="mb-2 text-xs text-slate-600"><summary className="cursor-pointer">Joined with {also.length} similar {also.length === 1 ? "idea" : "ideas"}</summary><ul className="mt-1 list-disc pl-4">{also.map((t) => <li key={t}>{t}</li>)}</ul></details>}
  </>;
}

/** "Top 5 of 12" with the link to the rest. Nothing when everything is already shown. */
export function TopNote({ shown, total, all, href, perClient }: { shown: number; total: number; all: boolean; href: string; perClient?: boolean }) {
  if (!all && shown >= total) return null;
  if (all && total <= TOP_IDEAS) return null;
  return <p className="mb-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">{all ? `All ${total} ideas, likely best first.` : `The top ${TOP_IDEAS}${perClient ? " for each client" : ""} by likely impact, out of ${total}.`} <Link href={href} className="link">{all ? `Show the top ${TOP_IDEAS}` : `Show all ${total}`}</Link></p>;
}
export const ArchiveNote = () => <p className="mb-3 text-xs text-slate-500">Ideas over {ARCHIVE_DAYS} days old, ideas for a page that is gone or forwards elsewhere, approved ideas nobody started in {IDLE_DAYS} days, and duplicates joined with another idea. Nothing here is deleted.</p>;

export function PutAway({ id, status, data, back }: { id: string; status: string; data: Record<string, unknown>; back: string }) {
  return <form action={restoreIdea} className="mt-3 flex flex-wrap items-center gap-3"><input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} />
    <SubmitButton permission="edit_content" className="btn btn-sm" pendingText="Restoring…">Restore</SubmitButton>
    <span className="text-xs text-slate-500">{status === "merged" ? `Duplicate, joined with “${String(data.mergedTitle ?? "another idea")}”` : STALE_TEXT[data.putAwayWhy as StaleWhy] ?? STALE_TEXT.old}</span></form>;
}
