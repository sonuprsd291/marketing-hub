"use client";
import { useEffect, useRef } from "react";
import Link from "./client-link";
import { useNavLocation } from "./nav-progress";
import { LOCAL_GROUPS, localPart, localPlace, type LocalGroupKey } from "@/lib/local-parts";

/** The only navigation on Local pages, built like the SEO and Ads bars: three groups, and one row with the pages of the group you are in. */
export function LocalFlowBar({ liveResults, waiting }: { /** DataForSEO is on, so Map ranking has something to show. */ liveResults: boolean; /** Drafts waiting for approval per group. */ waiting: Partial<Record<LocalGroupKey, number>> }) {
  const { pathname, search } = useNavLocation(), ref = useRef<HTMLDivElement>(null), shown = pathname === "/local";
  const part = localPart(search.get("part"), search.has("step"), liveResults), here = localPlace(part), loc = search.get("loc");
  useEffect(() => { ref.current?.querySelectorAll<HTMLElement>("[aria-current]").forEach((el) => el.scrollIntoView({ inline: "center", block: "nearest" })); }, [part]);
  if (!shown) return null;
  // The chosen branch stays chosen on the next page.
  const href = (key: string) => `/local?part=${key}${loc ? `&loc=${encodeURIComponent(loc)}` : ""}`;
  return <div ref={ref} className="seo-flow is-seo no-print">
    <div className="seo-flow-top"><nav aria-label="Local pages" className="seo-flow-steps"><ol className="is-groups">
      <li><Link href="/local" aria-current={here ? undefined : "step"} className="seo-flow-step is-group">Overview</Link></li>
      {LOCAL_GROUPS.map((g) => <li key={g.key}><Link href={href(g.parts[0].key)} aria-current={g.key === here?.group.key ? "step" : undefined} className="seo-flow-step is-group">
        {g.label}{(waiting[g.key] ?? 0) > 0 && <span className="seo-flow-badge" title="Drafts waiting for approval">{waiting[g.key]}</span>}
      </Link></li>)}
    </ol></nav></div>
    {here && <div className="seo-flow-sub"><nav aria-label={`${here.group.label} pages`} className="seo-flow-tools">
      {here.group.parts.filter((p) => liveResults || p.key !== "map").map((p) => <Link key={p.key} href={href(p.key)} aria-current={p.key === part ? "page" : undefined}>{p.label}</Link>)}
    </nav></div>}
  </div>;
}
