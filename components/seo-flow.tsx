"use client";
import { useEffect, useRef } from "react";
import { ArrowRight } from "lucide-react";
import Link from "./client-link";
import { useNavLocation } from "./nav-progress";
import { SEO_STAGES, seoLocation, stageTools, toolHref } from "@/lib/seo-workflow";
import { ideaTabOf } from "@/lib/workspace-nav";

/** On every SEO page: the four steps in order, the pages of the current step, and the way to the next step. */
export function SeoFlowBar({ websiteType, clientChosen, approvals = 0 }: { websiteType?: string | null; clientChosen: boolean; approvals?: number }) {
  const { pathname, search } = useNavLocation();
  const tab = search.get("tab");
  const here = seoLocation(pathname, tab);
  const ref = useRef<HTMLDivElement>(null);
  // Phones: keep the current step and page in view in their scrolling rows.
  useEffect(() => { ref.current?.querySelectorAll<HTMLElement>("[aria-current]").forEach((el) => el.scrollIntoView({ inline: "center", block: "nearest" })); }, [here?.stage, here?.tool]);
  // SEO ideas sit in the Ideas area, which has its own tabs.
  if (!here || ideaTabOf(pathname)) return null;
  const i = SEO_STAGES.findIndex((s) => s.key === here.stage);
  const stage = SEO_STAGES[i], next = SEO_STAGES[i + 1];
  const tools = stageTools(stage, websiteType, clientChosen);
  return <div ref={ref} className="seo-flow no-print">
    <nav aria-label="SEO steps" className="seo-flow-steps">
      <Link href="/seo" className="seo-flow-home">SEO overview</Link>
      <ol>
        {SEO_STAGES.map((s, n) => <li key={s.key}>
          <Link href={toolHref(stageTools(s, websiteType, clientChosen)[0])} aria-current={s.key === here.stage ? "step" : undefined} className={`seo-flow-step${n < i ? " is-before" : ""}`}>
            <span className="seo-flow-num" aria-hidden="true">{n + 1}</span>{s.label}
            {s.key === "approve" && approvals > 0 && <span className="seo-flow-badge" aria-label={`${approvals} waiting`}>{approvals}</span>}
          </Link>
        </li>)}
      </ol>
    </nav>
    <div className="seo-flow-sub">
      <p className="seo-flow-text"><strong>Step {i + 1}: {stage.label}.</strong> {stage.text}</p>
      {tools.length > 1 && <nav aria-label={`${stage.label} pages`} className="seo-flow-tools">
        {tools.filter((t) => !t.tool).map((t) => <Link key={t.slug} href={toolHref(t)} aria-current={t.slug === here.tool ? "page" : undefined}>{t.label}</Link>)}
        {tools.some((t) => t.tool) && <span className="seo-flow-tools-label">Tools</span>}
        {tools.filter((t) => t.tool).map((t) => <Link key={t.slug} href={toolHref(t)} aria-current={t.slug === here.tool ? "page" : undefined} className="is-tool">{t.label}</Link>)}
      </nav>}
      {next && <Link href={toolHref(stageTools(next, websiteType, clientChosen)[0])} className="seo-flow-next">Next: {next.label} <ArrowRight size={14} aria-hidden="true" /></Link>}
    </div>
  </div>;
}
