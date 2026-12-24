"use client";
import { useContext, useEffect, useRef, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import Link, { ClientScope } from "./client-link";
import { useNavLocation } from "./nav-progress";
import { SEARCH_GROUPS, searchGroupOf, groupRows, groupTools, stepNumber, toolHref, type SearchGroupKey } from "@/lib/seo-workflow";
import { stepOf, type StepKey } from "@/lib/seo-sop-steps";
import { SEO_PAGE } from "@/lib/seo-pages";
import { ideaTabOf } from "@/lib/workspace-nav";

type SeoProgress = { client: string; phases: Record<SearchGroupKey, { done: number; total: number; unchecked?: boolean }>; done: StepKey[] };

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

/** The only navigation on SEO pages: one bar with the four phases and their progress, and one row with the steps of the phase you are in. */
export function SeoFlowBar({ websiteType, clientChosen }: { websiteType?: string | null; clientChosen: boolean }) {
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
  const { steps, more } = group ? groupRows(group, websiteType, clientChosen) : { steps: [], more: [] };
  const open = step ? null : more.find((t) => t.slug === here?.tool);
  const inline = more.length <= 2;
  return <div ref={ref} className="seo-flow is-seo no-print">
    <div className="seo-flow-top">
      <nav aria-label="SEO phases" className="seo-flow-steps">
        <ol className="is-groups">
          <li><Link href="/seo" aria-current={home ? "step" : undefined} className="seo-flow-step is-group">Overview</Link></li>
          {SEARCH_GROUPS.map((g) => { const p = progress?.phases[g.key]; return <li key={g.key}>
            <Link href={toolHref(groupTools(g, websiteType, clientChosen)[0])} aria-current={g.key === here?.group ? "step" : undefined} className="seo-flow-step is-group is-phase" title={g.text}>
              {g.label}{clientChosen && <><span className="seo-flow-count">{p ? p.unchecked ? "Not checked" : `${p.done}/${p.total}` : ""}</span><span className="seo-flow-bar" aria-hidden="true"><span style={{ width: `${p?.total ? Math.round((p.done / p.total) * 100) : 0}%` }} /></span></>}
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
      <nav aria-label={`${group.label} steps`} className="seo-flow-tools">
        {steps.map((s) => <Link key={s.key} href={s.href} aria-current={s.key === (step === "filter" ? "research" : step) ? "page" : undefined}>{progress?.done.includes(s.key) && (s.key !== "research" || progress.done.includes("filter")) && <span className="seo-flow-done" title="Step done">✓</span>}{stepNumber(s)}. {s.title}</Link>)}
        {inline ? more.map((t) => <Link key={t.slug} href={toolHref(t)} aria-current={t.slug === open?.slug ? "page" : undefined}>{t.label}</Link>)
          : open && <Link href={toolHref(open)} aria-current="page">{open.label}</Link>}
      </nav>
      {!inline && <MoreMenu key={pathname}>{more.map((t) => <Link key={t.slug} href={toolHref(t)} aria-current={t.slug === open?.slug ? "page" : undefined}>{t.label}</Link>)}</MoreMenu>}
    </div>}
  </div>;
}

/** Closes when you click elsewhere or press Escape. */
export function MoreMenu({ children, label = "More", className = "seo-flow-more" }: { children: React.ReactNode; label?: string; className?: string }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const shut = (e: Event) => { const d = ref.current; if (d?.open && (e instanceof KeyboardEvent ? e.key === "Escape" : !d.contains(e.target as Node))) { d.open = false; if (e instanceof KeyboardEvent) d.querySelector("summary")?.focus(); } };
    document.addEventListener("pointerdown", shut); document.addEventListener("keydown", shut);
    return () => { document.removeEventListener("pointerdown", shut); document.removeEventListener("keydown", shut); };
  }, []);
  return <details ref={ref} className={`row-menu ${className}`}><summary className="btn btn-sm">{label} <ChevronDown size={13} aria-hidden="true" /></summary><div className="row-menu-panel">{children}</div></details>;
}
