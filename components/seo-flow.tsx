"use client";
import { useEffect, useRef } from "react";
import Link from "./client-link";
import { useNavLocation } from "./nav-progress";
import { SEARCH_GROUPS, searchGroupOf, groupTools, toolHref } from "@/lib/seo-workflow";
import { ideaTabOf } from "@/lib/workspace-nav";

/** On every Search page: the groups (what you work on), and the pages of the current group as tabs. */
export function SeoFlowBar({ websiteType, clientChosen }: { websiteType?: string | null; clientChosen: boolean }) {
  const { pathname } = useNavLocation();
  const here = searchGroupOf(pathname);
  const ref = useRef<HTMLDivElement>(null);
  // Phones: keep the current group and page in view in their scrolling rows.
  useEffect(() => { ref.current?.querySelectorAll<HTMLElement>("[aria-current]").forEach((el) => el.scrollIntoView({ inline: "center", block: "nearest" })); }, [here?.group, here?.tool]);
  // Search ideas sit in the Ideas area, which has its own tabs.
  const home = pathname === "/seo" || pathname === "/seo/steps";
  if ((!here && !home) || ideaTabOf(pathname)) return null;
  const group = here ? SEARCH_GROUPS.find((g) => g.key === here.group)! : null;
  const tools = group ? groupTools(group, websiteType, clientChosen) : [];
  return <div ref={ref} className="seo-flow no-print">
    <nav aria-label="SEO sections" className="seo-flow-steps">
      <ol className="is-groups">
        <li><Link href="/seo" aria-current={home ? "step" : undefined} className="seo-flow-step is-group">Overview</Link></li>
        {SEARCH_GROUPS.map((g) => <li key={g.key}>
          <Link href={toolHref(groupTools(g, websiteType, clientChosen)[0])} aria-current={g.key === here?.group ? "step" : undefined} className="seo-flow-step is-group" title={g.text}>{g.label}</Link>
        </li>)}
      </ol>
    </nav>
    {group && tools.length > 1 && <div className="seo-flow-sub">
      <nav aria-label={`${group.label} pages`} className="seo-flow-tools">
        {tools.map((t) => <Link key={t.slug} href={toolHref(t)} aria-current={t.slug === here!.tool ? "page" : undefined}>{t.label}</Link>)}
      </nav>
    </div>}
  </div>;
}
