"use client";
import { useMemo, useState, type RefObject } from "react";
import { Sparkles, Check } from "lucide-react";
import { proposeMatches, pickValue, SLOT_LABEL, type MatchAssets, type MatchSlot, type MatchResult } from "@/lib/client-match-rules";
import type { ServiceId } from "@/lib/client-services";
import { Badge } from "./ui";

/** Form field for each slot on the Connections step. */
const FIELD: Partial<Record<MatchSlot, string>> = { gsc: "gscSiteUrl", ga4: "ga4PropertyId", google_ads: "googleAdsCustomerId", meta_ads: "metaAdAccountId", facebook: "facebookPageId", instagram: "instagramAccountId" };

/**
 * New-client wizard, Connections step: suggests accounts by the website and name typed in step 1.
 * "Fill ticked" only fills the fields below; nothing is saved until the person clicks Create workspace.
 */
export function WizardMatchPanel({ form, values, assets, taken, services }: { form: RefObject<HTMLFormElement | null>; values: Record<string, string>; assets: MatchAssets; taken: Partial<Record<MatchSlot, string[]>>; services: ServiceId[] }) {
  const name = values.name?.trim() ?? "", website = values.website?.trim() ?? "";
  const result: MatchResult = useMemo(() => {
    const has = (s: ServiceId) => services.includes(s), social = has("social") || has("meta_ads");
    const needed: [MatchSlot, boolean][] = [["gsc", has("seo")], ["ga4", true], ["google_ads", has("google_ads")], ["meta_ads", has("meta_ads")], ["facebook", social], ["instagram", social]];
    const open = needed.filter(([s, need]) => need && !values[FIELD[s]!]?.trim()).map(([s]) => s);
    return proposeMatches({ name, website: website || null }, assets, open, Object.fromEntries(Object.entries(taken).map(([k, v]) => [k, new Set(v)])));
  }, [values, name, website, assets, taken, services]);
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(result.proposals.filter((p) => p.strength === "strong").map(pickValue)));
  const [filled, setFilled] = useState(0);
  const who = { name, website };

  if (!result.proposals.length && !result.notes.length) return null;

  function fill() {
    const f = form.current;
    if (!f) return;
    let n = 0;
    for (const p of result.proposals) {
      if (!ticked.has(pickValue(p))) continue;
      const el = f.elements.namedItem(FIELD[p.slot]!) as HTMLInputElement | HTMLSelectElement | null;
      if (!el) continue;
      el.value = p.assetId;
      el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
      n++;
    }
    setFilled(n);
  }

  return (
    <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-4">
      <div className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-900"><Sparkles size={15} className="text-indigo-500" /> Suggested matches</div>
      <p className="mb-3 text-xs text-slate-600">Found by {who.website ? <>the website <b>{who.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}</b> and </> : null}the name <b>{who.name || "—"}</b>. Untick anything that isn&apos;t this client&apos;s. Filling only sets the fields below; nothing is saved until you create the workspace.</p>
      {result.proposals.length > 0 && <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
        {result.proposals.map((p) => {
          const v = pickValue(p);
          return (
            <li key={v}>
              <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-slate-50">
                <input type="checkbox" className="mt-1" checked={ticked.has(v)} onChange={(e) => { const next = new Set(ticked); if (e.target.checked) next.add(v); else next.delete(v); setTicked(next); setFilled(0); }} />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2"><b className="text-sm text-slate-900">{SLOT_LABEL[p.slot]}</b><Badge tone={p.strength === "strong" ? "green" : "amber"}>{p.strength === "strong" ? "Strong match" : "Possible match"}</Badge></span>
                  <span className="block break-words text-sm text-slate-700">{p.assetName}</span>
                  <span className="block text-xs text-slate-500">Why: {p.why}</span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>}
      {result.notes.length > 0 && <ul className="mt-2 space-y-1 text-xs text-slate-600">{result.notes.map((n, i) => <li key={i}><b>{SLOT_LABEL[n.slot]}:</b> {n.text}</li>)}</ul>}
      {result.proposals.length > 0 && <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" disabled={!ticked.size} onClick={fill}>Fill ticked ({ticked.size})</button>
        {filled > 0 && <span className="flex items-center gap-1 text-xs text-emerald-700"><Check size={14} /> {filled} field{filled === 1 ? "" : "s"} filled. Check them below, then continue.</span>}
      </div>}
    </div>
  );
}
