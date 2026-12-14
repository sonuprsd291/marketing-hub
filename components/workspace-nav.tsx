"use client";
import Link from "./client-link";
import { useNavLocation } from "./nav-progress";
import { channelOffered, type ServiceId } from "@/lib/client-services";
import { REPORT_TABS, reportTabOf, IDEA_TABS, ideaTabOf, TASK_TABS, taskTabOf } from "@/lib/workspace-nav";


/** One Reports area: client reports, channel reports and the team's work report side by side. */
export function ReportsNav({ services }: { services: ServiceId[] | null }) {
  const { pathname } = useNavLocation();
  const active = reportTabOf(pathname);
  if (!active || /^\/reports\/[^/]+/.test(pathname)) return null;
  const tabs = REPORT_TABS.filter((t) => !("service" in t) || !services || channelOffered(services, t.service));
  return <nav aria-label="Reports" className="reports-nav no-print">
    {tabs.map((t) => <Link key={t.key} href={t.href} aria-current={active === t.key ? "page" : undefined}>{t.label}</Link>)}
  </nav>;
}

/** One Ideas area: SEO, ad and social suggestions side by side. Nothing here goes live; accepting one makes a task or a draft. */
export function IdeasNav({ services, counts }: { services: ServiceId[] | null; counts: Record<string, number> }) {
  const { pathname } = useNavLocation();
  const active = ideaTabOf(pathname);
  if (!active) return null;
  const tabs = IDEA_TABS.filter((t) => !services || channelOffered(services, t.service));
  return <nav aria-label="Ideas" className="reports-nav no-print">
    {tabs.map((t) => <Link key={t.key} href={t.href} aria-current={active === t.key ? "page" : undefined}>{t.label}{(counts[t.key] ?? 0) > 0 ? ` · ${counts[t.key]}` : ""}</Link>)}
  </nav>;
}

/** One Tasks area: the board and what the team did (work log). */
export function TasksNav() {
  const { pathname } = useNavLocation();
  const active = taskTabOf(pathname);
  if (!active || /^\/tasks\/[^/]+$/.test(pathname)) return null;
  return <nav aria-label="Tasks" className="reports-nav no-print">
    {TASK_TABS.map((t) => <Link key={t.key} href={t.href} aria-current={active === t.key ? "page" : undefined}>{t.label}</Link>)}
  </nav>;
}
