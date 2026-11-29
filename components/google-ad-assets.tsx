import { CopyText } from "./channel-tools";
import { googleSections, googleLimited, type GoogleAssets } from "@/lib/google-ad-assets";

/** Google ad copy shown by asset type, each with its own Copy button and a character count. */
export function GoogleAdAssets({ data }: { data: GoogleAssets }) {
  const limits = new Map(googleLimited(data).map((x) => [x.text, x.max]));
  const sections = googleSections(data);
  const missing = ["Long headlines", "Sitelinks", "Callouts", "Structured snippets"].filter((t) => !sections.some((s) => s.title === t));
  return <div className="mt-3 grid gap-3 md:grid-cols-2">
    {sections.map((s) => <section key={s.title} className="rounded-lg border border-slate-200 bg-white p-3">
      <div className="mb-2 flex items-start justify-between gap-2"><div><h4 className="text-sm font-semibold text-slate-900">{s.title}</h4><p className="text-xs text-slate-500">{s.hint}</p></div><CopyText text={s.lines.join("\n")} label="Copy"/></div>
      <ul className="space-y-1 text-sm text-slate-700">{s.lines.map((l, i) => { const max = limits.get(l); return <li key={i} className="flex items-start justify-between gap-3"><span className="break-words">{l}</span>{max ? <span className={`shrink-0 text-xs tabular-nums ${l.length > max ? "font-semibold text-red-600" : "text-slate-400"}`}>{l.length}/{max}</span> : null}</li>; })}</ul>
    </section>)}
    {missing.length > 0 && <p className="text-xs text-slate-500 md:col-span-2">Written before all asset types were added: {missing.join(", ")} missing. Write again to get the full set.</p>}
  </div>;
}
