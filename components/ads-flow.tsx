"use client";
import { useContext, useEffect, useRef } from "react";
import Link, { ClientScope } from "./client-link";
import { useNavLocation } from "./nav-progress";
import { useProgress } from "./seo-flow";
import type { ServiceId } from "@/lib/client-services";
import { AD_PHASES, adPhaseRow, adPlace, type AdPhaseKey, type AdStepKey } from "@/lib/ad-workflow-steps";
import { ideaTabOf } from "@/lib/workspace-nav";

type AdsProgress = { client: string; phases: Record<AdPhaseKey, { done: number; total: number; problems: number }>; done: AdStepKey[] };

/** The only navigation on Ads pages, built like the SEO bar: four phases with their progress, and the steps of the phase you are in. */
export function AdsFlowBar({ services, waiting }: { services: ServiceId[] | null; /** Ad changes waiting for approval. */ waiting: number }) {
  const { pathname, search } = useNavLocation(), client = useContext(ClientScope), here = adPlace(pathname), ref = useRef<HTMLDivElement>(null);
  const shown = (pathname === "/ads" || !!here) && !ideaTabOf(pathname); // Ad ideas sit in the Ideas area, which has its own tabs.
  const progress = useProgress<AdsProgress>("/api/ads/progress", shown && services ? client : null, `${pathname}?${search}`, search.has("ok"));
  useEffect(() => { ref.current?.querySelectorAll<HTMLElement>("[aria-current]").forEach((el) => el.scrollIntoView({ inline: "center", block: "nearest" })); }, [pathname]);
  if (!shown) return null;
  const offer = { meta: !services || services.includes("meta_ads"), google: !services || services.includes("google_ads") }, row = here && adPhaseRow(here.phase, offer);
  return <div ref={ref} className="seo-flow is-seo no-print">
    <div className="seo-flow-top"><nav aria-label="Ads phases" className="seo-flow-steps"><ol className="is-groups">
      <li><Link href="/ads" aria-current={here ? undefined : "step"} className="seo-flow-step is-group">Overview</Link></li>
      {AD_PHASES.map((p) => { const x = progress?.phases[p.key], first = adPhaseRow(p, offer).steps[0]; return first && <li key={p.key}>
        <Link href={first.href} aria-current={p === here?.phase ? "step" : undefined} className="seo-flow-step is-group is-phase" title={p.what}>
          {p.n} {p.title}{p.key === "improve" && waiting > 0 && <span className="seo-flow-badge" title="Ad changes waiting for approval">{waiting}</span>}
          {services && <><span className="seo-flow-count">{x ? (x.total ? `${x.done}/${x.total}` : "–") : ""}</span><span className="seo-flow-bar" aria-hidden="true"><span style={{ width: `${x?.total ? Math.round((x.done / x.total) * 100) : 0}%` }} /></span></>}
        </Link>
      </li>; })}
    </ol></nav></div>
    {row && <div className="seo-flow-sub"><nav aria-label={`${here.phase.title} steps`} className="seo-flow-tools">
      {row.steps.map((s) => <Link key={s.key} href={s.href} aria-current={s.key === here.step ? "page" : undefined}>{progress?.done.includes(s.key) && <span className="seo-flow-done" title="Step done">✓</span>}{s.n}. {s.title}</Link>)}
      {row.more.map((m) => <Link key={m.slug} href={`/ads/${m.slug}`} aria-current={m.slug === here.slug ? "page" : undefined}>{m.label}</Link>)}
    </nav></div>}
  </div>;
}
