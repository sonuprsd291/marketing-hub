import { Fragment } from "react";
import { asc, eq } from "drizzle-orm";
import Link from "@/components/client-link";
import { db, clients, ctrAutomations, editorialAutomations, mapBranches, type Client } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { offers } from "@/lib/client-services";
import { reportDue } from "@/lib/client-reporting";
import { getSeoAutopilot } from "@/lib/onpage/autopilot-settings";
import { getPaidAutopilot } from "@/lib/paid-autopilot";
import { PLATFORMS, platformOn, type Platform } from "@/lib/paid-platforms";
import { getTrendSettings } from "@/lib/social-trends";
import { getKeywordDataConfig } from "@/lib/keyword-data-config";
import { spentThisMonth } from "@/lib/keyword-data";
import { dataforseoReady, usd } from "@/lib/keyword-data-math";
import { getEmailSwitches } from "@/lib/notify-settings";
import { getSetting, isConfigured, SETTING_KEYS } from "@/lib/settings";
import { getSchedules, indiaNow } from "@/lib/tool-schedules";
import { nextRun, rolling, TOOL_GROUPS, TOOLS, toolDef, type ToolId } from "@/lib/tool-schedule-rules";
import { SETTINGS_TABS } from "@/lib/settings-navigation";
import type { SP } from "@/lib/queries";
import { PageHeader, Flash } from "@/components/ui";
import { RankLimitFields, ToolCard, type ToolCardProps, type ToolClient } from "@/components/tool-settings";

const dayText = (iso: string, today: string) => (iso === today ? "today" : new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }));
const EMAILS = [["seo", "SEO"], ["paid", "Paid ads"], ["social", "Social media"]] as const;
const on = (n: number, all: number) => `on for ${n} of ${all}`;

export default async function ToolsPage({ searchParams }: { searchParams: SP }) {
  await requirePermission("manage_settings");
  const tab = SETTINGS_TABS.find((t) => t.id === "tools")!, { day, hour } = indiaNow();
  const [plans, list, kw, spent, emails, ctr, articles, branches, smtp, alertTo] = await Promise.all([
    getSchedules(), db.select().from(clients).where(eq(clients.active, true)).orderBy(asc(clients.name)),
    getKeywordDataConfig(), spentThisMonth().catch(() => null), getEmailSwitches(),
    db.select({ id: ctrAutomations.clientId }).from(ctrAutomations).where(eq(ctrAutomations.enabled, true)),
    db.select({ id: editorialAutomations.clientId }).from(editorialAutomations).where(eq(editorialAutomations.enabled, true)),
    db.select({ id: mapBranches.clientId, weekly: mapBranches.weekly }).from(mapBranches), isConfigured.smtp(), getSetting(SETTING_KEYS.alertEmail),
  ]);
  const seo = list.filter((c) => offers(c, "seo")), ads = list.filter((c) => PLATFORMS.some((p) => offers(c, p.tool))), social = list.filter((c) => offers(c, "social"));
  const [autopilots, paid, trends] = await Promise.all([Promise.all(seo.map((c) => getSeoAutopilot(c.id))), Promise.all(ads.map((c) => getPaidAutopilot(c.id))), Promise.all(social.map((c) => getTrendSettings(c.id)))]);
  const dfs = dataforseoReady(kw), needsDfs = dfs ? null : { text: "Needs DataForSEO, which is off or not connected. Nothing is checked or charged until then.", href: "/settings?tab=connections#settings-keyword-data", link: "Connect DataForSEO" };
  const perClient = (rows: Client[], ids: { id: string }[], href: (id: string) => string): ToolClient[] => rows.map((c) => ({ id: c.id, name: c.name, on: null, note: ids.some((x) => x.id === c.id) ? "On" : "Off", href: href(c.id), link: "Change" }));

  const adClients = (p: Platform): ToolClient[] => ads.flatMap((c, i) => (offers(c, PLATFORMS.find((x) => x.id === p)!.tool) ? [{ id: c.id, name: c.name, on: platformOn(paid[i], p), note: (p === "meta" ? c.metaAdAccountId : c.googleAdsCustomerId) ? undefined : "No ad account linked", href: `/clients/${c.id}/edit#paid-limits`, link: "Limits and approval" }] : []));

  const extra: Partial<Record<ToolId, Partial<ToolCardProps>>> = {
    rankings: {
      warn: needsDfs,
      clients: seo.map((c) => ({ id: c.id, name: c.name, on: c.serpTracking, note: c.website ? undefined : "Add a website first", href: `/seo/rankings?client=${c.id}`, link: "Keywords" })),
      children: <RankLimitFields v={{ ...kw, used: dfs && spent ? `${usd(spent.costUsd)} used this month. Checks stop at this amount. Shared with map ranking.` : null }} />,
    },
    volumes: { links: [{ href: "/settings?tab=connections#settings-keyword-data", label: "Source, country and language" }] },
    site_scan: { links: [{ href: "/seo/technical", label: "Scan results" }] },
    index_coverage: { links: [{ href: "/seo/technical", label: "Technical SEO" }] },
    seo_autopilot: {
      clientsLabel: on(autopilots.filter((a) => a.technical || a.refresh || a.links || a.products || a.ideas || a.gmb).length, seo.length),
      clients: seo.map((c, i) => { const a = autopilots[i], n = [a.technical, a.refresh, a.links, a.products, a.ideas, a.gmb].filter(Boolean).length; return { id: c.id, name: c.name, on: null, note: n ? `${n} of 6 jobs on` : "Off", href: `/clients/${c.id}/edit#autopilot`, link: "Jobs and approval" }; }),
    },
    seo_ideas: { links: [{ href: "/settings?tab=ai#settings-ai-features", label: "AI features" }] },
    map_ranking: {
      warn: needsDfs, clientsLabel: `${branches.filter((b) => b.weekly).length} branch${branches.filter((b) => b.weekly).length === 1 ? "" : "es"} on`,
      clients: list.filter((c) => branches.some((b) => b.id === c.id)).map((c) => ({ id: c.id, name: c.name, on: null, note: `${branches.filter((b) => b.id === c.id && b.weekly).length} of ${branches.filter((b) => b.id === c.id).length} on`, href: `/local?client=${c.id}`, link: "Searches and area" })),
      links: [{ href: "#rankings", label: "Spending limits" }],
    },
    meta_ads: { clients: adClients("meta") },
    google_ads: { clients: adClients("google_ads") },
    social_ideas: { clients: social.map((c, i) => ({ id: c.id, name: c.name, on: trends[i].weekly, note: `${trends[i].perWeek} ideas each time`, href: `/social/opportunities?client=${c.id}`, link: "Topics and number" })) },
    weekly_reports: { clientsLabel: on(list.filter((c) => reportDue(c, "weekly")).length, list.length), clients: list.map((c) => ({ id: c.id, name: c.name, on: null, note: reportDue(c, "weekly") ? "On" : "Off", href: `/clients/${c.id}/edit#reporting`, link: "Sections and recipients" })) },
    monthly_reports: { clientsLabel: on(list.filter((c) => reportDue(c, "monthly")).length, list.length), clients: list.map((c) => ({ id: c.id, name: c.name, on: null, note: reportDue(c, "monthly") ? "On" : "Off", href: `/clients/${c.id}/edit#reporting`, link: "Sections and recipients" })) },
    weekly_emails: {
      warn: !smtp ? { text: "Email delivery is not set up, so nothing is sent.", href: "/settings?tab=email", link: "Set it up" } : !(alertTo || process.env.ALERT_EMAIL) ? { text: "There is no alert address to send to.", href: "/settings?tab=general", link: "Add one" } : null,
      children: <fieldset><legend className="label">Which summaries</legend><div className="flex flex-wrap gap-x-5 gap-y-2">{EMAILS.map(([k, l]) => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" name="email" value={k} defaultChecked={emails[k] !== false} />{l}</label>)}</div></fieldset>,
    },
  };
  const own = [
    { title: "Title and description rewrites", text: "Rewrites for pages that are seen but not clicked. Each client has its own days, time and number of pages.", clients: perClient(seo, ctr, (id) => `/seo/ctr-rewriter?client=${id}`) },
    { title: "New articles", text: "One article each run. Each client has its own days, time and topic focus.", clients: perClient(seo, articles, (id) => `/seo/content?client=${id}&tab=articles`) },
  ];
  return <div className="settings-page">
    <PageHeader title={tab.label} description={tab.description} />
    <Flash sp={await searchParams} />
    <p className="mb-5 text-sm text-slate-600">A switch here applies to every client. Off means the tool no longer runs on its own; “Run now” and “Check now” buttons still work. Times are India time.</p>
    <nav aria-label="Tool groups" className="reports-nav no-print mb-5">{TOOL_GROUPS.map((g) => <a key={g.id} href={`#tools-${g.id}`}>{g.label}</a>)}</nav>
    {TOOL_GROUPS.map((g) => <section key={g.id} id={`tools-${g.id}`} className="mb-8 scroll-mt-20" aria-labelledby={`h-${g.id}`}>
      <h2 id={`h-${g.id}`} className="mb-3 text-base font-semibold text-slate-900">{g.label}</h2>
      <div className="tool-list">
        {TOOLS.filter((t) => t.group === g.id).map(({ id }) => {
          const t = toolDef(id), s = plans[id], n = nextRun(id, s, day, hour);
          const next = !t.every.length ? "On" : n ? `Next: ${dayText(n, day)}${t.hour ? ` from ${t.hour}:00` : ""}` : rolling(s) ? "Runs when each one is due" : null;
          // The key redraws the form with the saved values after a save.
          return <Fragment key={id}>{t.sub && <h3 className="tool-sub">{t.sub}</h3>}<ToolCard key={JSON.stringify([s, extra[id]?.clients?.map((c) => c.on), id === "rankings" && [kw.monthlyCapUsd, kw.clientCapUsd, kw.depth, kw.device, kw.otherEveryDays], id === "weekly_emails" && emails])} id={id} label={t.label} text={t.text} every={t.every} multi={t.multi} anyDay={t.anyDay} schedule={s} next={next} {...extra[id]} /></Fragment>;
        })}
        {g.id === "content" && own.map((o) => <div key={o.title} className="tool-card"><p className="font-semibold text-slate-900">{o.title}</p><p className="mb-3 text-sm text-slate-500">{o.text}</p>
          <details className="conn-more"><summary>Clients<span className="conn-more-hint">{on(o.clients.filter((c) => c.note === "On").length, o.clients.length)}</span></summary><ul className="tool-clients">{o.clients.map((c) => <li key={c.id}><span>{c.name}</span><span className="text-xs text-slate-500">{c.note}</span><Link href={c.href!} className="link ml-auto text-xs">{c.link}</Link></li>)}</ul></details></div>)}
      </div>
    </section>)}
    <section className="mb-8"><h2 className="mb-2 text-base font-semibold text-slate-900">Always on</h2>
      <p className="text-sm text-slate-600">The 7:00 data sync and alert check run every day, and approved social posts go out at their set time. See <Link href="/settings/automation" className="link">Schedules &amp; run history</Link>, <Link href="/settings?tab=rules" className="link">Automation rules</Link> and <Link href="/settings?tab=notifications" className="link">Notifications</Link>.</p></section>
  </div>;
}
