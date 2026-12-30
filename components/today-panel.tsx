import Link from "@/components/client-link";
import { eq } from "drizzle-orm";
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Clock3, Lightbulb, PartyPopper, Plus } from "lucide-react";
import { db, users } from "@/lib/db";
import { todayFor } from "@/lib/today";
import { greeting, todaySummary, todayTiles, type TodayTile, type TodayTone } from "@/lib/today-rules";
import { isOverdue, serviceLabel } from "@/lib/task-rules";
import { prettyDate } from "@/lib/dates";
import { channelOffered, servicesOf } from "@/lib/client-services";
import type { Client } from "@/lib/db";

const ICON: Record<TodayTone, typeof AlertTriangle> = { urgent: AlertTriangle, work: Clock3, approve: CheckCircle2, review: Lightbulb };

const TILE: Record<TodayTile["key"], TodayTone> = { fix: "urgent", approve: "approve", late: "work", review: "review" };
export type TodayTab = "now" | "numbers" | "alerts";
export type TodayShow = "fix" | "review" | "all";
export const todayShow = (v: string | undefined): TodayShow | null => v === "fix" || v === "review" || v === "all" ? v : null;

/** Top of Home: the one thing to do first, four counts and your next tasks. The full lists open from the counts. */
export async function TodayPanel({ client, ids, userId, tab = "now", show = null }: { client: Client | null; ids: string[] | null; userId: string; tab?: TodayTab; show?: TodayShow | null }) {
  const q = client ? `?client=${client.id}` : "", link = (extra: string) => `/dashboard${q}${q ? "&" : "?"}${extra}`;
  const svc = client ? servicesOf(client) : null;
  const services = svc ? { seo: channelOffered(svc, "seo"), paid: channelOffered(svc, "paid"), social: channelOffered(svc, "social") } : null;
  const [{ items, myTasks, myTotal, today, openAlerts }, [me]] = await Promise.all([
    todayFor(ids, userId, services),
    db.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, userId)).limit(1),
  ]);
  const hour = Number(new Date().toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false }));
  const first = (me?.name || me?.email.split("@")[0] || "").split(/\s+/)[0];
  const back = `/dashboard${q}`, top = items[0], TopIcon = top ? ICON[top.tone] : PartyPopper;
  const listed = show === "fix" ? items.filter((x) => x.tone === "urgent") : show === "review" ? items.filter((x) => x.tone === "review") : items;
  return <section className="today" aria-labelledby="today-title">
    <header className="today-head">
      <p className="today-date">{new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long" })}{client ? ` · ${client.name}` : ""}</p>
      <h1 id="today-title">{greeting(hour)}{first ? `, ${first.charAt(0).toUpperCase()}${first.slice(1)}` : ""}</h1>
      <p className="today-summary">{todaySummary(items)}</p>
    </header>
    <nav className="today-tabs" aria-label="Today">
      <Link href={back} aria-current={tab === "now" ? "page" : undefined}>Today</Link>
      <Link href={link("tab=numbers")} aria-current={tab === "numbers" ? "page" : undefined}>Results</Link>
      <Link href={link("tab=alerts")} aria-current={tab === "alerts" ? "page" : undefined}>Alerts{openAlerts > 0 && <span>{openAlerts}</span>}</Link>
    </nav>
    {tab === "now" && show && <div className="today-card">
      <div className="today-card-head"><h2>{show === "fix" ? "To fix" : show === "review" ? "When you can" : "Everything that needs you"}</h2><Link href={back} className="today-link"><ArrowLeft size={14} aria-hidden="true" /> Back to Today</Link></div>
      {listed.length ? <ol className="today-list">{listed.map((it) => {
        const Icon = ICON[it.tone];
        return <li key={it.key}><Link href={it.href} className={`today-item tone-${it.tone}`}>
          <span className="today-icon"><Icon size={17} aria-hidden="true" /></span>
          <span className="today-text"><strong>{it.title}</strong><small>{it.client ?? it.detail}</small></span>
          <span className="today-action">{it.action}<ArrowRight size={14} aria-hidden="true" /></span>
        </Link></li>;
      })}</ol> : <div className="today-clear"><PartyPopper size={22} aria-hidden="true" /><p>Nothing here. All done.</p></div>}
    </div>}
    {tab === "now" && !show && <>
      <div className="today-grid">
        {top ? <article className={`today-first tone-${top.tone}`}>
          <p className="today-first-label"><TopIcon size={15} aria-hidden="true" /> Start here{top.client ? ` · ${top.client}` : ""}</p>
          <h2>{top.title}</h2>
          <p>{top.detail}</p>
          <div><Link href={top.href} className="today-first-btn">{top.action}<ArrowRight size={16} aria-hidden="true" /></Link>
            {items.length > 1 && <Link href={link("show=all")} className="today-first-more">See all {items.length}</Link>}</div>
        </article> : <article className="today-first is-clear">
          <p className="today-first-label"><PartyPopper size={15} aria-hidden="true" /> All clear</p>
          <h2>Nothing is waiting for you</h2>
          <p>New approvals, alerts and late tasks show up here as they happen.</p>
        </article>}
        <div className="today-card today-mine">
          <div className="today-card-head"><h2>My next tasks</h2><Link href={`/tasks${q}${q ? "&" : "?"}who=me&view=list`} className="today-link">{myTotal > myTasks.length ? `All ${myTotal}` : "All my tasks"}</Link></div>
          {myTasks.length ? <ul className="today-tasks">{myTasks.map(({ t, clientName }) => {
            const late = isOverdue(t, today);
            return <li key={t.id}><Link href={`/tasks/${t.id}`}>
              <span className="today-task-title">{t.title}</span>
              <span className="today-task-meta">{client ? serviceLabel(t.service) : clientName ?? "Internal"}</span>
              <span className={`today-task-due${late ? " is-late" : ""}`}>{late ? "Late" : t.dueDate === today ? "Today" : t.dueDate ? prettyDate(t.dueDate).replace(/ \d{4}$/, "") : ""}</span>
            </Link></li>;
          })}</ul> : <div className="today-clear is-small"><p>No tasks due in the next 3 days.</p><Link href={`/tasks${q}`} className="today-link"><Plus size={13} aria-hidden="true" /> Add a task</Link></div>}
        </div>
      </div>
      <nav className="today-tiles" aria-label="What is waiting">{todayTiles(items, client?.id ?? null).map((t) => {
        const Icon = ICON[TILE[t.key]];
        return <Link key={t.key} href={t.href} className={`today-tile tone-${TILE[t.key]}${t.n ? "" : " is-zero"}`}>
          <span className="today-icon"><Icon size={17} aria-hidden="true" /></span><strong>{t.n}</strong><span>{t.label}</span><small>{t.text}</small>
        </Link>;
      })}</nav>
    </>}
  </section>;
}
