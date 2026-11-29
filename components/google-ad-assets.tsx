import { CopyText } from "./channel-tools";
import { googleSections, googleLimited, type GoogleAssets } from "@/lib/google-ad-assets";
import { metaSections, metaLimited, META_LIMIT, type MetaAssets } from "@/lib/meta-ad-assets";

type Section = { title: string; hint: string; lines: string[] };

function AssetGrid({ sections, limited, soft, expected }: { sections: Section[]; limited: { text: string; max: number }[]; soft?: { title: string; max: number }; expected: string[] }) {
  const limits = new Map(limited.map((x) => [x.text, x.max]));
  const missing = expected.filter((t) => !sections.some((s) => s.title === t));
  return <div className="mt-3 grid gap-3 md:grid-cols-2">
    {sections.map((s) => <section key={s.title} className={`rounded-lg border border-slate-200 bg-white p-3 ${s.title === soft?.title ? "md:col-span-2" : ""}`}>
      <div className="mb-2 flex items-start justify-between gap-2"><div><h4 className="text-sm font-semibold text-slate-900">{s.title}</h4><p className="text-xs text-slate-500">{s.hint}</p></div><CopyText text={s.lines.join(s.title === soft?.title ? "\n\n" : "\n")} label="Copy"/></div>
      <ul className={`text-sm text-slate-700 ${s.title === soft?.title ? "space-y-3" : "space-y-1"}`}>{s.lines.map((l, i) => {
        const max = limits.get(l), shown = s.title === soft?.title ? soft.max : max;
        const tone = max && l.length > max ? "font-semibold text-red-600" : shown && l.length > shown ? "text-amber-600" : "text-slate-400";
        return <li key={i} className="flex items-start justify-between gap-3"><span className="whitespace-pre-line break-words">{l}</span>{shown ? <span className={`shrink-0 text-xs tabular-nums ${tone}`}>{l.length}/{shown}</span> : null}</li>;
      })}</ul>
    </section>)}
    {missing.length > 0 && <p className="text-xs text-slate-500 md:col-span-2">Written before all asset types were added: {missing.join(", ")} missing. Write again to get the full set.</p>}
  </div>;
}

/** Google ad copy shown by asset type, each with its own Copy button and a character count. */
export const GoogleAdAssets = ({ data }: { data: GoogleAssets }) =>
  <AssetGrid sections={googleSections(data)} limited={googleLimited(data)} expected={["Long headlines", "Sitelinks", "Callouts", "Structured snippets"]}/>;

/** Meta ad copy by asset type. Primary text counts against the 125 characters shown before “See more” (amber), and the hard limit (red). */
export const MetaAdAssets = ({ data }: { data: MetaAssets }) =>
  <AssetGrid sections={metaSections(data)} limited={metaLimited(data)} soft={{ title: "Primary text", max: META_LIMIT.primaryVisible }} expected={["Descriptions", "Call-to-action button", "Video and Reel hooks", "Carousel cards"]}/>;
