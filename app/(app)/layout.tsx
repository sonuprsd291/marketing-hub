import { count, eq, and } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { db, alerts, reports, socialPosts, contentIdeas } from "@/lib/db";
import { agencyName } from "@/lib/settings";
import { SidebarNav, ClientSwitcher } from "@/components/client-widgets";
import { clientOptions, selectedClientId } from "@/lib/queries";
import { logout } from "./actions";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [options, cookieClient, name] = await Promise.all([clientOptions(), selectedClientId(), agencyName()]);
  const selected = options.some((o) => o.id === cookieClient) ? cookieClient : null;

  // Badge counts follow the selected client, matching what each page shows.
  const [[a], [r], [p], [i]] = await Promise.all([
    db.select({ n: count() }).from(alerts).where(and(eq(alerts.resolved, false), selected ? eq(alerts.clientId, selected) : undefined)),
    db.select({ n: count() }).from(reports).where(and(eq(reports.status, "draft"), selected ? eq(reports.clientId, selected) : undefined)),
    db.select({ n: count() }).from(socialPosts).where(and(eq(socialPosts.status, "draft"), selected ? eq(socialPosts.clientId, selected) : undefined)),
    db.select({ n: count() }).from(contentIdeas).where(and(eq(contentIdeas.status, "new"), selected ? eq(contentIdeas.clientId, selected) : undefined)),
  ]);

  return (
    <div className="flex min-h-screen">
      <aside className="no-print sticky top-0 flex h-screen w-60 shrink-0 flex-col bg-gray-950 px-3 py-5">
        <div className="mb-5 px-3">
          <div className="text-[11px] font-semibold uppercase tracking-widest text-indigo-400">Marketing Hub</div>
          <div className="mt-0.5 truncate text-sm font-semibold text-white">{name}</div>
        </div>
        <ClientSwitcher clients={options} selected={selected} />
        <SidebarNav counts={{ "/alerts": a.n, "/reports": r.n, "/social": p.n, "/content": i.n }} />
        <div className="mt-auto border-t border-white/10 px-3 pt-4">
          <div className="truncate text-xs text-gray-400">{user.email}</div>
          <form action={logout}>
            <button className="mt-1 text-xs font-medium text-gray-300 hover:text-white">Sign out</button>
          </form>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-8 py-7">{children}</main>
    </div>
  );
}
