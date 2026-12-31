import { and, count, eq, ne } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { db, alerts } from "@/lib/db";
import { agencyName } from "@/lib/settings";
import { AppShell } from "@/components/app-shell";
import { PushPrompt } from "@/components/push-prompt";
import { PushSync } from "@/components/push-sync";
import { clientOptions, selectedClientId } from "@/lib/queries";
import { inboxCounts } from "@/lib/inbox";
import { getKeywordDataConfig } from "@/lib/keyword-data-config";
import { dataforseoReady } from "@/lib/keyword-data-math";
import { storeClientIds } from "@/lib/store-orders";
import { overdueCounts } from "@/lib/tasks";
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [user, options, selected, name, a, inbox, overdue, stores, liveResults] = await Promise.all([
    requireUser(), clientOptions(), selectedClientId(), agencyName(),
    db.select({ clientId: alerts.clientId, n: count() }).from(alerts).where(and(eq(alerts.resolved, false), ne(alerts.severity, "info"))).groupBy(alerts.clientId),
    // One badge for everything waiting on a person (website changes, reports, AI ideas, social drafts).
    inboxCounts(null).catch(() => null),
    overdueCounts().catch(() => []),
    storeClientIds().catch(() => new Set<string>()),
    getKeywordDataConfig().then(dataforseoReady).catch(() => false),
  ]);
  return <><PushSync who={`${user.userId}:${user.sessionVersion}`} /><AppShell options={options.map((o) => ({ ...o, store: stores.has(o.id) }))} selected={selected} name={name} email={user.email} role={user.role} liveResults={liveResults} counts={{ "/inbox": inbox?.perClient ?? [], "/alerts": a, "/tasks": overdue, "/ideas": inbox?.ideasPerClient ?? [], "/local/profile": inbox?.byLocalPage.profile ?? [], "/local/photos": inbox?.byLocalPage.photos ?? [], "/local/posts": inbox?.byLocalPage.posts ?? [], "/local/reviews": inbox?.byTab.reviews ?? [], "/ideas/seo": inbox?.ideasByChannel.seo ?? [], "/ideas/paid": inbox?.ideasByChannel.paid ?? [], "/ideas/social": inbox?.ideasByChannel.social ?? [] }}>{children}</AppShell><PushPrompt /></>;
}
