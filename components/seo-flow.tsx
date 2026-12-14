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
  if (!here || ideaTabOf(pathname)) return null;
  const group = SEARCH_GROUPS.find((g) => g.key === here.group)!;
  const tools = groupTools(group, websiteType, clientChosen);
  return <div ref={ref} className="seo-flow no-print">
    <nav aria-label="Search sections" className="seo-flow-steps">
      <Link href="/seo" className="seo-flow-home">Search overview</Link>
      <ol className="is-groups">
        {SEARCH_GROUPS.map((g) => <li key={g.key}>
          <Link href={toolHref(groupTools(g, websiteType, clientChosen)[0])} aria-current={g.key === here.group ? "step" : undefined} className="seo-flow-step is-group">{g.label}</Link>
        </li>)}
      </ol>
    </nav>
    <div className="seo-flow-sub">
      <p className="seo-flow-text"><strong>{group.label}.</strong> {group.text}</p>
      {tools.length > 1 && <nav aria-label={`${group.label} pages`} className="seo-flow-tools">
        {tools.map((t) => <Link key={t.slug} href={toolHref(t)} aria-current={t.slug === here.tool ? "page" : undefined}>{t.label}</Link>)}
      </nav>}
    </div>
  </div>;
}
