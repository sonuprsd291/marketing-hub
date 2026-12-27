import { Database, CalendarClock, BadgeCheck, Rocket, ArrowRight, TriangleAlert } from "lucide-react";
import Link from "@/components/client-link";
import { weeklySwitches } from "@/lib/weekly-flow";
import { weeklyFlow, type FlowGroup, type FlowRow } from "@/lib/weekly-flow-policy";
import type { Client } from "@/lib/db";

const STEPS = [
  { icon: Database, when: "Daily · 07:00", title: "Data comes in", body: "Google, Meta, Bing, store, leads and listings sync for every client.", link: "Sync history", href: "/settings/automation?job=daily#runs" },
  { icon: CalendarClock, when: "Weekly · on its day", title: "Tasks are made", body: "Reports, ideas and fixes are built from that saved data.", link: "Weekly runs", href: "/settings/automation?job=weekly#runs" },
  { icon: BadgeCheck, when: "Any time", title: "You approve", body: "Nothing changes on a site or ad account without approval.", link: "Open Inbox", href: "/inbox" },
  { icon: Rocket, when: "Within 15 min", title: "Live, then measured", body: "Checked on the live page; results tracked for 28 days.", link: "History & results", href: "/seo/changes" },
] as const;

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

const GROUPS: { key: FlowGroup; title: string; when: string }[] = [
  { key: "monday", title: "Reports & ideas", when: "" },
  { key: "autopilot", title: "Autopilot tasks", when: "One per 15 min" },
  { key: "custom", title: "Scheduled automations", when: "Days you pick" },
  { key: "monthly", title: "Monthly", when: "" },
];

/** The weekly flow as four steps, then one client's week: what runs, when, and where its work lands. */
export async function HowHubWorks({ clients, selected }: { clients: Client[]; selected?: string }) {
  const list = await Promise.all(clients.map(async (c) => ({ c, rows: weeklyFlow(await weeklySwitches(c), c.id) })));
  const cur = list.find((x) => x.c.id === selected) ?? list[0];
  return (
    <section id="how-it-works" className="mb-8 scroll-mt-20 rounded-2xl border border-slate-200 bg-white">
      <div className="border-b border-slate-100 px-5 py-4">
        <h2 className="text-base font-semibold text-slate-900">How the Hub works</h2>
        <p className="mt-0.5 text-sm text-slate-500">The same four steps every week, for every client.</p>
      </div>

      <ol className="grid grid-cols-2 gap-px bg-slate-100 lg:grid-cols-4">
        {STEPS.map((s, i) => (
          <li key={s.title} className="relative bg-white p-4 sm:p-5">
            <div className="flex items-center gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-indigo-600"><s.icon className="size-4" aria-hidden /></span>
              <span className="text-xs font-medium text-slate-500"><span className="hidden sm:inline">Step {i + 1} · </span>{s.when}</span>
            </div>
            <p className="mt-3 font-semibold text-slate-900">{s.title}</p>
            <p className="mt-1 hidden text-sm leading-6 text-slate-600 sm:block">{s.body}</p>
            <Link href={s.href} className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-indigo-600 hover:text-indigo-700">{s.link}<ArrowRight className="size-3.5" aria-hidden /></Link>
            {i < STEPS.length - 1 && <ArrowRight className="absolute -right-2.5 top-7 z-10 hidden size-5 rounded-full bg-white p-0.5 text-slate-300 lg:block" aria-hidden />}
          </li>
        ))}
      </ol>

      {cur && <ClientWeek list={list} cur={cur} />}
    </section>
  );
}

function ClientWeek({ list, cur }: { list: { c: Client; rows: FlowRow[] }[]; cur: { c: Client; rows: FlowRow[] } }) {
  const on = cur.rows.filter((r) => r.on), off = cur.rows.filter((r) => !r.on);
  const warns = [...new Set(on.map((r) => r.warn).filter((w): w is string => !!w))];
  return (
    <div className="border-t border-slate-100 px-5 py-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Each week for {cur.c.name}</h3>
          <p className="mt-0.5 text-sm text-slate-500">{on.length ? `${on.length} thing${on.length === 1 ? "" : "s"} make work for this client.` : "Nothing is switched on for this client."} Click one to see its work.</p>
        </div>
        {list.length > 1 && (
          <nav aria-label="Client" className="-mx-1 flex max-w-full gap-1.5 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible">
            {list.map(({ c, rows }) => (
              <Link key={c.id} href={`/settings/automation?client=${c.id}#how-it-works`} aria-current={c.id === cur.c.id ? "true" : undefined}
                className={`shrink-0 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-medium transition ${c.id === cur.c.id ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"}`}>
                {c.name} <span className={c.id === cur.c.id ? "text-indigo-200" : "text-slate-400"}>{rows.filter((r) => r.on).length}</span>
              </Link>
            ))}
          </nav>
        )}
      </div>

      {warns.map((w) => (
        <p key={w} className="mt-4 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-inset ring-amber-200"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{w}</p>
      ))}

      <div className="mt-4 space-y-3">
        {GROUPS.map((g) => {
          const rows = on.filter((r) => r.group === g.key);
          if (!rows.length) return null;
          return (
            <div key={g.key} className="rounded-xl border border-slate-200">
              <div className="flex items-baseline justify-between gap-2 border-b border-slate-100 bg-slate-50/60 px-4 py-2.5">
                <p className="text-sm font-semibold text-slate-900">{g.title}</p>
                <p className="text-xs text-slate-500">{g.when}</p>
              </div>
              <ul className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <li key={r.maker}>
                    <Link href={r.href} className="group flex items-center gap-3 px-4 py-3 hover:bg-slate-50">
                      <span className="size-2 shrink-0 rounded-full bg-green-500" aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-slate-900">{cap(r.maker.replace(/^Autopilot: /, ""))}</span>
                        <span className="block text-xs text-slate-500">{r.when} · {r.makes}</span>
                      </span>
                      <span className="shrink-0 text-xs font-medium text-indigo-600 group-hover:text-indigo-700">{r.where} →</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      {off.length > 0 && (
        <details className="group mt-4 rounded-xl border border-dashed border-slate-200">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-2.5 text-sm text-slate-600 [&::-webkit-details-marker]:hidden">
            <span>Switched off <span className="text-slate-400">· {off.length}</span></span>
            <span className="text-xs text-slate-400 group-open:hidden">Show</span><span className="hidden text-xs text-slate-400 group-open:inline">Hide</span>
          </summary>
          <ul className="grid gap-x-6 border-t border-slate-100 px-4 py-2 sm:grid-cols-2">
            {off.map((r) => (
              <li key={r.maker} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                <span className="text-slate-500">{r.maker}</span>
                {r.maker === "SEO ideas from Search Console" && !r.changeHref.startsWith("/settings")
                  ? <span className="shrink-0 text-xs text-slate-400">{r.makes}</span>
                  : <Link href={r.changeHref} className="shrink-0 text-xs font-medium text-indigo-600 hover:text-indigo-700">Switch on →</Link>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
