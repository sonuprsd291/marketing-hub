import type { PageAnalysis } from "@/lib/page-analysis";
import { prettyDate } from "@/lib/dates";
import { Badge } from "./ui";

const SEV = { high: "red", medium: "amber", low: "gray" } as const;
const COV = { strong: ["green", "Covered"], partial: ["amber", "Mentioned only"], missing: ["red", "Not on page"] } as const;
const yes = (v: boolean) => (v ? "✓" : "–");

/** In-depth page check shown on Content Refresh before a draft is written. */
export function PageAnalysisPanel({ a }: { a: PageAnalysis }) {
  const f = a.facts;
  return (
    <details open className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 text-sm">
      <summary className="cursor-pointer font-semibold">
        Page analysis · <Badge tone={a.score >= 75 ? "green" : a.score >= 50 ? "amber" : "red"}>{a.score}/100</Badge>{" "}
        <span className="text-xs font-normal text-slate-500">checked {prettyDate(a.at)} · {a.findings.length} finding{a.findings.length === 1 ? "" : "s"}</span>
      </summary>
      <div className="mt-3 space-y-4">
        {a.ai?.summary && <p className="text-slate-700">{a.ai.summary}</p>}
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
        {a.coverage.length > 0 && <div className="overflow-x-auto"><h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Does the page answer its searches?</h4><table className="mt-1 w-full text-xs"><thead className="text-left text-slate-500"><tr><th className="py-1 pr-2 font-medium">Search</th><th className="pr-2 font-medium">Position</th><th className="pr-2 font-medium">Impr.</th><th className="pr-2 font-medium">Title</th><th className="pr-2 font-medium">H1</th><th className="pr-2 font-medium">Headings</th><th className="pr-2 font-medium">Text</th><th className="font-medium">Status</th></tr></thead><tbody>{a.coverage.map((q) => <tr key={q.query} className="border-t border-slate-200"><td className="py-1 pr-2">{q.query}</td><td className="pr-2">{q.position.toFixed(1)}</td><td className="pr-2">{q.impressions}</td><td className="pr-2">{yes(q.inTitle)}</td><td className="pr-2">{yes(q.inH1)}</td><td className="pr-2">{yes(q.inHeadings)}</td><td className="pr-2">{yes(q.inBody)}</td><td><Badge tone={COV[q.status][0]}>{COV[q.status][1]}</Badge></td></tr>)}</tbody></table></div>}
        {a.ai && <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-3">
            {a.ai.intent && <div><h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Search intent</h4><p className="mt-1">{a.ai.intent}</p></div>}
            {a.ai.gaps.length > 0 && <div><h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Content gaps</h4><ul className="mt-1 list-disc space-y-1 pl-5">{a.ai.gaps.map((x) => <li key={x}>{x}</li>)}</ul></div>}
            {a.ai.keep.length > 0 && <div><h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Keep as is</h4><ul className="mt-1 list-disc space-y-1 pl-5">{a.ai.keep.map((x) => <li key={x}>{x}</li>)}</ul></div>}
          </div>
          {a.ai.actions.length > 0 && <div><h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Recommended edits (added to the draft)</h4><ol className="mt-1 list-decimal space-y-1 pl-5">{a.ai.actions.map((x) => <li key={x}>{x}</li>)}</ol></div>}
        </div>}
        {a.outline.length > 0 && <details className="text-xs text-slate-600"><summary className="cursor-pointer">Current page outline · {a.outline.length} headings</summary><ul className="mt-1 space-y-0.5">{a.outline.map((h, n) => <li key={n} style={{ paddingLeft: (h.level - 1) * 12 }}><span className="text-slate-400">H{h.level}</span> {h.text}</li>)}</ul></details>}
      </div>
    </details>
  );
}
