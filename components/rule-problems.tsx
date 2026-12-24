import type { AdviceHit } from "@/lib/advice-rules";

/** What a draft breaks in the client's own rules, checked as the page opens. With `accept`, a person can still approve it on purpose. */
export function RuleProblems({ hits, accept }: { hits?: AdviceHit[]; accept?: boolean }) {
  if (!hits?.length) return null;
  return (
    <div role="note" className="my-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 md:col-span-2">
      <p className="font-semibold">This breaks the client&apos;s own rules</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">{hits.slice(0, 4).map((h) => <li key={`${h.kind}${h.what}`}>{h.text}</li>)}</ul>
      {accept && <label className="mt-2 flex items-center gap-2 font-medium"><input type="checkbox" name="acceptRules" value="1" /> I have checked this. Approve anyway</label>}
    </div>
  );
}
