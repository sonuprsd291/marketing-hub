import { analysisEdits, type PageAnalysis } from "@/lib/page-analysis";
import { coverageWord } from "@/lib/page-analysis-rules";
import { pagePath } from "@/lib/page-workbench-rules";
import { prettyDate } from "@/lib/dates";
import { positionText } from "@/lib/seo-number-rules";
import { Badge, Table } from "./ui";

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** "3 things missing · 2 points to fix · read on 12 Dec 2026". */
export const analysisLine = (a: PageAnalysis) => [a.ai?.gaps.length ? `${many(a.ai.gaps.length, "thing")} missing` : "", a.findings.length ? `${many(a.findings.length, "point")} to fix` : "", `read on ${prettyDate(a.at)}`].filter(Boolean).join(" · ");

/** Edits with a tick each. They belong to the "Create draft" form `form`; only ticked ones go into the draft. */
export function EditTicks({ form, edits }: { form: string; edits: string[] }) {
  return <ul className="space-y-2">{edits.map((x) => <li key={x}><label className="flex items-start gap-3"><input type="checkbox" name="edit" value={x} form={form} defaultChecked className="mt-1" /><span>{x}</span></label></li>)}</ul>;
}

const List = ({ title, items }: { title: string; items: string[] }) => (items.length ? <div><h4 className="font-semibold">{title}</h4><ul className="mt-1 list-disc space-y-1 pl-5">{items.map((x) => <li key={x}>{x}</li>)}</ul></div> : null);

/**
 * What one reading of the page found: the edits to choose first, with the button (children) under them, and the reasons behind a click.
 * `behind` = say that Google may not know this version, unless the page around it already does. `searches` = list the searches, unless the page around it does.
 */
export function PageAnalysisBody({ a, form, suggestions = [], behind = true, searches = true, children }: { a: PageAnalysis; form?: string; suggestions?: string[]; behind?: boolean; searches?: boolean; children?: React.ReactNode }) {
  const f = a.facts, edits = analysisEdits(a, suggestions), rest = a.findings.filter((x) => !edits.includes(`${x.text} ${x.fix}`)).map((x) => `${x.text} ${x.fix}`);
  const why = (a.ai?.gaps.length ?? 0) + rest.length + (a.ai?.keep.length ?? 0) > 0 || !!a.ai?.intent;
  return <div className="space-y-4 text-sm">
    {a.ai?.summary && <p className="text-slate-700">{a.ai.summary}</p>}
    {behind && a.behind && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900"><strong>Google may not have read this version yet.</strong> The page changed on {prettyDate(a.behind.changed)}, and Google&apos;s last recorded visit was {prettyDate(a.behind.visit)}. Ask for indexing first, then judge the numbers.</p>}
    {a.aiError && <p className="text-amber-700">{a.aiError}</p>}
    {edits.length > 0 ? <div><h4 className="mb-2 font-semibold">{form ? "Edits for the draft. Untick what you don't want." : "What to change"}</h4>{form ? <EditTicks form={form} edits={edits} /> : <ol className="list-decimal space-y-1 pl-5">{edits.map((x) => <li key={x}>{x}</li>)}</ol>}</div> : <p className="text-slate-600">This reading found nothing to change in the text.</p>}
    {children}
    {why && <details><summary>Why, and what to keep</summary><div className="space-y-3">
      {a.ai?.intent && <p><strong>What people want from it:</strong> {a.ai.intent}</p>}
      <List title="Missing" items={a.ai?.gaps ?? []} /><List title="Also found" items={rest} /><List title="Keep as it is" items={a.ai?.keep ?? []} />
    </div></details>}
    {searches && a.coverage.length > 0 && <details><summary>Does it answer its searches? · {a.coverage.length}</summary><div className="num-stack"><Table stack head={["Search", "Position", "Times shown", "On the page"]} align={["left", "right", "right", "left"]}>{a.coverage.map((q) => <tr key={q.query}>
      <td>{q.query}{q.owner ? <span className="block text-xs text-slate-500">Belongs to {pagePath(q.owner)}</span> : q.excluded ? <span className="block text-xs text-slate-500">Left out in your keyword decisions</span> : null}</td>
      <td data-label="Position" className="text-right tabular-nums">{positionText(q.position, q.impressions)}</td><td data-label="Times shown" className="text-right tabular-nums">{q.impressions}</td>
      <td data-label="On the page">{q.owner ? <Badge tone={q.linked ? "green" : "amber"}>{q.linked ? "Linked" : "Link to it"}</Badge> : <Badge tone={coverageWord(q).tone}>{coverageWord(q).text}</Badge>}</td>
    </tr>)}</Table></div></details>}
    <details><summary>The page as it was read</summary><div className="space-y-3">
      <p>{many(f.words, "word")} · {many(f.internalLinks, "internal link")} · {f.images ? `${f.imagesNoAlt} of ${many(f.images, "image")} without a description` : "no images"} · schema: {f.schema.join(", ") || "none"}{f.faq ? " · has questions and answers" : ""}</p>
      {searches && <dl className="pw-facts"><dt>SEO title</dt><dd>{f.title || "None"}</dd><dt>Description</dt><dd>{f.description || "None"}</dd><dt>Main heading</dt><dd>{f.h1 || "None"}</dd></dl>}
      {a.outline.length > 0 && <ul className="space-y-0.5">{a.outline.map((h, n) => <li key={n} style={{ paddingLeft: (h.level - 1) * 12 }}><span className="text-slate-400">H{h.level}</span> {h.text}</li>)}</ul>}
    </div></details>
  </div>;
}

/** The same reading in a box of its own, on Pages to refresh. */
export function PageAnalysisPanel({ a, form, suggestions, children }: { a: PageAnalysis; form?: string; suggestions?: string[]; children?: React.ReactNode }) {
  return <details open className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 text-sm"><summary>Page analysis <span className="text-xs font-normal text-slate-500">{analysisLine(a)}</span></summary><PageAnalysisBody a={a} form={form} suggestions={suggestions}>{children}</PageAnalysisBody></details>;
}
