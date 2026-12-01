import Link from "@/components/client-link";
import { eq } from "drizzle-orm";
import { AlertTriangle, ArrowRight, CheckCircle2, Clock3, Lightbulb, PartyPopper, Plus } from "lucide-react";
import { db, users } from "@/lib/db";
import { todayFor } from "@/lib/today";
import { greeting, todaySummary, type TodayTone } from "@/lib/today-rules";
import { isOverdue, serviceLabel, taskLinks } from "@/lib/task-rules";
import { prettyDate } from "@/lib/dates";
import { channelOffered, servicesOf } from "@/lib/client-services";
import { NextStepButton } from "@/components/task-widgets";
import { setTaskStatus } from "@/app/(app)/tasks/actions";
import type { Client } from "@/lib/db";

const ICON: Record<TodayTone, typeof AlertTriangle> = { urgent: AlertTriangle, work: Clock3, approve: CheckCircle2, review: Lightbulb };
const LABEL: Record<TodayTone, string> = { urgent: "Urgent", work: "Late", approve: "Approve", review: "Review" };

/** Top of Home: one ranked list of what needs you, and your own tasks for the next few days. */
export async function TodayPanel({ client, ids, userId }: { client: Client | null; ids: string[] | null; userId: string }) {
  const q = client ? `?client=${client.id}` : "";
  const svc = client ? servicesOf(client) : null;
  const services = svc ? { seo: channelOffered(svc, "seo"), paid: channelOffered(svc, "paid"), social: channelOffered(svc, "social") } : null;
  const [{ items, myTasks, myTotal, today }, [me]] = await Promise.all([
    todayFor(ids, userId, q, services),
    db.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, userId)).limit(1),
  ]);
  const hour = Number(new Date().toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false }));
  const first = (me?.name || me?.email.split("@")[0] || "").split(/\s+/)[0];
  const back = `/dashboard${q}`;
  return <section className="today" aria-labelledby="today-title">
    <header className="today-head">
      <p className="today-date">{new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long" })}{client ? ` · ${client.name}` : ""}</p>
      <h1 id="today-title">{greeting(hour)}{first ? `, ${first.charAt(0).toUpperCase()}${first.slice(1)}` : ""}</h1>
      <p className="today-summary">{todaySummary(items)}</p>
    </header>
    <div className="today-grid">
      <div className="today-card">
        <div className="today-card-head"><h2>Needs you</h2>{items.length > 0 && <span className="today-count">{items.length}</span>}</div>
        {items.length ? <ol className="today-list">{items.map((it) => {
          const Icon = ICON[it.tone];
          return <li key={it.key}><Link href={it.href} className={`today-item tone-${it.tone}`}>
            <span className="today-icon"><Icon size={17} aria-hidden="true" /></span>
            <span className="today-text"><span className="today-tag">{LABEL[it.tone]}</span><strong>{it.title}</strong><small>{it.detail}</small></span>
            <span className="today-action">{it.action}<ArrowRight size={14} aria-hidden="true" /></span>
          </Link></li>;
        })}</ol> : <div className="today-clear"><PartyPopper size={22} aria-hidden="true" /><p>Nothing is waiting for you.</p><small>New approvals, alerts and late tasks show up here as they happen.</small></div>}
      </div>
      <div className="today-card">
        <div className="today-card-head"><h2>My tasks</h2><Link href={`/tasks${q}${q ? "&" : "?"}who=me&view=list`} className="today-link">All my tasks</Link></div>
        {myTasks.length ? <ul className="today-tasks">{myTasks.map(({ t, clientName }) => {
          const late = isOverdue(t, today);
          return <li key={t.id}>
            <div className="min-w-0 flex-1">
              <Link href={`/tasks/${t.id}`} className="today-task-title">{t.title}</Link>
              <p className="today-task-meta">{client ? serviceLabel(t.service) : clientName ?? "Internal"} · <span className={late ? "is-late" : ""}>{t.dueDate ? `${late ? "Overdue · " : t.dueDate === today ? "Today · " : ""}${prettyDate(t.dueDate)}` : "No due date"}</span></p>
            </div>
            <div className="today-task-step"><NextStepButton id={t.id} status={t.status} back={back} action={setTaskStatus} deliverableUrl={taskLinks(t)[0]?.url} /></div>
          </li>;
        })}</ul> : <div className="today-clear is-small"><p>No tasks due in the next 3 days.</p></div>}
        <div className="today-card-foot">
          {myTotal > myTasks.length && <span>{myTotal - myTasks.length} more due soon</span>}
          <Link href={`/tasks${q}`} className="today-link"><Plus size={13} aria-hidden="true" /> Add a task</Link>
        </div>
      </div>
    </div>
  </section>;
}
