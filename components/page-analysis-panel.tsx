import { analysisEdits, type PageAnalysis } from "@/lib/page-analysis";
import { prettyDate } from "@/lib/dates";
import { positionText } from "@/lib/seo-number-rules";
import { Badge } from "./ui";

const SEV = { high: "red", medium: "amber", low: "gray" } as const;
const COV = { strong: ["green", "Covered"], partial: ["amber", "Mentioned only"], missing: ["red", "Not on page"] } as const;
const yes = (v: boolean) => (v ? "✓" : "–");

const path = (u: string) => { try { return decodeURIComponent(new URL(u).pathname); } catch { return u; } };

/** Edits with a tick each. They belong to the "Create draft" form `form`; only ticked ones go into the draft. */
export function EditTicks({ form, edits }: { form: string; edits: string[] }) {
  return <ul className="space-y-2">{edits.map((x) => <li key={x}><label className="flex items-start gap-3"><input type="checkbox" name="edit" value={x} form={form} defaultChecked className="mt-1" /><span>{x}</span></label></li>)}</ul>;
}

/** In-depth page check shown on Content Refresh before a draft is written. `behind` = shown here, unless the page around it already says so. */
export function PageAnalysisPanel({ a, form, suggestions = [], behind = true }: { a: PageAnalysis; form?: string; suggestions?: string[]; behind?: boolean }) {
  const f = a.facts, gaps = a.ai?.gaps.length ?? 0, edits = analysisEdits(a, suggestions);
  return (
    <details open className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 text-sm">
      <summary>
        Page analysis{gaps > 0 && <>{" "}<Badge tone="amber">{gaps} content gap{gaps === 1 ? "" : "s"}</Badge></>}{" "}
        <span className="text-xs font-normal text-slate-500">technical checks {a.score}/100 · checked {prettyDate(a.at)}</span>
      </summary>
      <div className="mt-3 space-y-4">
        {a.ai?.summary && <p className="text-slate-700">{a.ai.summary}</p>}
        {behind && a.behind && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900"><strong>Google may not have read this version yet.</strong> The page changed on {prettyDate(a.behind.changed)}, and Google&apos;s last recorded visit was {prettyDate(a.behind.visit)}. Ask for indexing first, then judge the numbers.</p>}
        {a.aiError && <p className="text-xs text-amber-700">{a.aiError}</p>}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-slate-600 sm:grid-cols-4">
          <div><dt className="text-slate-500">Words</dt><dd className="font-medium">{f.words}</dd></div>
          <div><dt className="text-slate-500">Headings</dt><dd className="font-medium">{f.headings}</dd></div>
          <div><dt className="text-slate-500">Internal links</dt><dd className="font-medium">{f.internalLinks}</dd></div>
          <div><dt className="text-slate-500">Images without alt</dt><dd className="font-medium">{f.imagesNoAlt} of {f.images}</dd></div>
          <div className="col-span-2"><dt className="text-slate-500">SEO title ({f.title.length})</dt><dd className="font-medium">{f.title || "None"}</dd></div>
          <div className="col-span-2"><dt className="text-slate-500">H1</dt><dd className="font-medium">{f.h1 || "None"}</dd></div>
          <div className="col-span-2 sm:col-span-3"><dt className="text-slate-500">Meta description ({f.description.length})</dt><dd>{f.description || "None"}</dd></div>
          <div><dt className="text-slate-500">Schema · FAQ</dt><dd className="font-medium">{f.schema.join(", ") || "None"} · {f.faq ? "Yes" : "No"}</dd></div>
        </dl>
        {a.findings.length > 0 && <div><h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Issues found</h4><ul className="mt-1 space-y-1">{a.findings.map((x) => <li key={x.text} className="flex gap-2"><Badge tone={SEV[x.severity]}>{x.severity}</Badge><span>{x.text} <span className="text-slate-500">{x.fix}</span></span></li>)}</ul></div>}
        {a.coverage.length > 0 && <div className="overflow-x-auto"><h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Does the page answer its searches?</h4><table className="mt-1 w-full text-xs"><thead className="text-left text-slate-500"><tr><th className="py-1 pr-2 font-medium">Search</th><th className="pr-2 font-medium">Position</th><th className="pr-2 font-medium">Impr.</th><th className="pr-2 font-medium">Title</th><th className="pr-2 font-medium">H1</th><th className="pr-2 font-medium">Headings</th><th className="pr-2 font-medium">Text</th><th className="font-medium">Status</th></tr></thead><tbody>{a.coverage.map((q) => <tr key={q.query} className="border-t border-slate-200"><td className="py-1 pr-2">{q.query}{q.owner ? <span className="block text-slate-500">Belongs to {path(q.owner)}{q.linked ? ", linked" : ""}</span> : q.excluded ? <span className="block text-slate-500">Left out in your keyword decisions</span> : null}</td><td className="pr-2">{positionText(q.position, q.impressions)}</td><td className="pr-2">{q.impressions}</td><td className="pr-2">{yes(q.inTitle)}</td><td className="pr-2">{yes(q.inH1)}</td><td className="pr-2">{yes(q.inHeadings)}</td><td className="pr-2">{yes(q.inBody)}</td><td>{q.owner ? <Badge tone={q.linked ? "green" : "amber"}>{q.linked ? "Linked" : "Link to it"}</Badge> : <Badge tone={COV[q.status][0]}>{COV[q.status][1]}</Badge>}</td></tr>)}</tbody></table></div>}
        {a.ai && <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-3">
            {a.ai.intent && <div><h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Search intent</h4><p className="mt-1">{a.ai.intent}</p></div>}
            {a.ai.gaps.length > 0 && <div><h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Content gaps</h4><ul className="mt-1 list-disc space-y-1 pl-5">{a.ai.gaps.map((x) => <li key={x}>{x}</li>)}</ul></div>}
            {a.ai.keep.length > 0 && <div><h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Keep as is</h4><ul className="mt-1 list-disc space-y-1 pl-5">{a.ai.keep.map((x) => <li key={x}>{x}</li>)}</ul></div>}
          </div>
        </div>}
        {edits.length > 0 && <div><h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{form ? "Edits for the draft · untick what you don't want" : "Recommended edits"}</h4>{form ? <EditTicks form={form} edits={edits} /> : <ol className="list-decimal space-y-1 pl-5">{edits.map((x) => <li key={x}>{x}</li>)}</ol>}</div>}
        {a.outline.length > 0 && <details className="text-xs text-slate-600"><summary>Current page outline · {a.outline.length} headings</summary><ul className="mt-1 space-y-0.5">{a.outline.map((h, n) => <li key={n} style={{ paddingLeft: (h.level - 1) * 12 }}><span className="text-slate-400">H{h.level}</span> {h.text}</li>)}</ul></details>}
      </div>
    </details>
  );
}
