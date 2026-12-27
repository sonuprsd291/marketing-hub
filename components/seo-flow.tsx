"use client";
import { useContext, useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import Link, { ClientScope } from "./client-link";
import { useNavLocation } from "./nav-progress";
import { SEARCH_GROUPS, searchGroupOf, groupRow, toolHref, toolSteps } from "@/lib/seo-workflow";
import { stepOf, type PhaseKey, type StepKey } from "@/lib/seo-sop-steps";
import { SEO_PAGE } from "@/lib/seo-pages";
import { ideaTabOf } from "@/lib/workspace-nav";

type SeoProgress = { client: string; phases: Record<PhaseKey, { done: number; total: number; unchecked?: boolean }>; done: StepKey[] };

/** The client's progress, read again when a page opens (at most every 20 seconds, or straight after something was saved). */
export function useProgress<T extends { client: string }>(api: string, client: string | null, page: string, saved: boolean) {
  const [data, setData] = useState<T | null>(null);
  const last = useRef({ client: "", at: 0 });
  useEffect(() => {
    if (!client || (last.current.client === client && Date.now() - last.current.at < 20_000 && !saved)) return;
    last.current = { client, at: Date.now() };
    let live = true;
    fetch(`${api}?client=${encodeURIComponent(client)}`).then((r) => (r.ok ? r.json() : null)).then((d) => { if (live && d) setData({ ...d, client }); }).catch(() => {});
    return () => { live = false; last.current.at = 0; };
  }, [api, client, page, saved]);
  return data?.client === client ? data : null;
}

/** The only navigation on SEO pages: one bar with To do and the four phases (a line shows their progress), and one row with every page of the group you are in. */
export function SeoFlowBar({ websiteType, clientChosen, liveResults }: { websiteType?: string | null; clientChosen: boolean; /** DataForSEO is on, so pages that need live Google results have something to show. */ liveResults: boolean }) {
  const { pathname, search } = useNavLocation();
  const client = useContext(ClientScope);
  const here = searchGroupOf(pathname);
  const ref = useRef<HTMLDivElement>(null);
  const home = pathname === "/seo" || pathname === "/seo/steps" || pathname === "/seo/find";
  const shown = (Boolean(here) || home) && !ideaTabOf(pathname); // Search ideas sit in the Ideas area, which has its own tabs.
  const progress = useProgress<SeoProgress>("/api/seo/progress", shown && clientChosen ? client : null, `${pathname}?${search}`, search.has("ok"));
  const step = stepOf(pathname, search.get("tab"));
  // Phones: keep the current phase and step in view in their scrolling rows.
  useEffect(() => { ref.current?.querySelectorAll<HTMLElement>("[aria-current]").forEach((el) => el.scrollIntoView({ inline: "center", block: "nearest" })); }, [here?.group, here?.tool, step]);
  if (!shown) return null;
  const group = here ? SEARCH_GROUPS.find((g) => g.key === here.group)! : null;
  return <div ref={ref} className="seo-flow is-seo no-print">
    <div className="seo-flow-top">
      <nav aria-label="SEO phases" className="seo-flow-steps">
        <ol className="is-groups">
          <li><Link href="/seo" aria-current={home ? "step" : undefined} className="seo-flow-step is-group">Overview</Link></li>
          {SEARCH_GROUPS.map((g) => { const p = g.key === "todo" ? undefined : progress?.phases[g.key]; return <li key={g.key}>
            <Link href={toolHref(g.tools[0])} aria-current={g.key === here?.group ? "step" : undefined} className={`seo-flow-step is-group${g.key === "todo" ? "" : " is-phase"}`} title={g.text}>
              {g.label}{clientChosen && g.key !== "todo" && <>{p && <span className="sr-only">, {p.unchecked ? "not checked" : `${p.done} of ${p.total} checks done`}</span>}<span className="seo-flow-bar" aria-hidden="true"><span style={{ width: `${p?.total ? Math.round((p.done / p.total) * 100) : 0}%` }} /></span></>}
            </Link>
          </li>; })}
        </ol>
      </nav>
      <form action="/seo/find" role="search" className="seo-flow-find">
        <input type="hidden" name="client" value={client ?? ""} /><Search size={14} aria-hidden="true" />
        <input name="q" type="search" aria-label={SEO_PAGE.find} placeholder="Find a keyword or page" autoComplete="off" />
      </form>
      <Link href="/seo/find" className="seo-flow-find-icon" aria-label={SEO_PAGE.find}><Search size={17} aria-hidden="true" /></Link>
    </div>
    {group && <div className="seo-flow-sub">
      <nav aria-label={`${group.label} pages`} className="seo-flow-tools">
        {groupRow(group, { websiteType, clientChosen, liveResults, open: here?.tool }).map((t) => { const own = toolSteps(t); return <Link key={t.slug} href={toolHref(t)} aria-current={t.slug === here?.tool ? "page" : undefined}>
          {own.length > 0 && own.every((k) => progress?.done.includes(k)) && <span className="seo-flow-done" title="Step done">✓</span>}{t.label}
        </Link>; })}
      </nav>
    </div>}
  </div>;
}
