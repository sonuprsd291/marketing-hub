import { count, eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { db, alerts, reports, socialPosts, contentIdeas, seoChanges } from "@/lib/db";
import { agencyName } from "@/lib/settings";
import { AppShell } from "@/components/app-shell";
import { clientOptions, selectedClientId } from "@/lib/queries";

import { pendingApprovals } from "@/lib/seo-autopilot";
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [user, options, selected, name, a, r, p, i, ap, oc] = await Promise.all([
    requireUser(), clientOptions(), selectedClientId(), agencyName(),
    db.select({ clientId: alerts.clientId, n: count() }).from(alerts).where(eq(alerts.resolved, false)).groupBy(alerts.clientId),
    db.select({ clientId: reports.clientId, n: count() }).from(reports).where(eq(reports.status, "draft")).groupBy(reports.clientId),
    db.select({ clientId: socialPosts.clientId, n: count() }).from(socialPosts).where(eq(socialPosts.status, "draft")).groupBy(socialPosts.clientId),
    db.select({ clientId: contentIdeas.clientId, n: count() }).from(contentIdeas).where(eq(contentIdeas.status, "new")).groupBy(contentIdeas.clientId),
    pendingApprovals().then((rows) => { const m = new Map<string, number>(); for (const x of rows) m.set(x.clientId, (m.get(x.clientId) ?? 0) + 1); return [...m].map(([clientId, n]) => ({ clientId, n })); }).catch(() => []),
    db.select({ clientId: seoChanges.clientId, n: count() }).from(seoChanges).where(eq(seoChanges.status, "draft")).groupBy(seoChanges.clientId).catch(() => []),
  ]);
  const apAll = [...[...ap, ...oc].reduce((m, x) => m.set(x.clientId, (m.get(x.clientId) ?? 0) + Number(x.n)), new Map<string, number>())].map(([clientId, n]) => ({ clientId, n }));
  return <AppShell options={options} selected={selected} name={name} email={user.email} role={user.role} counts={{ "/alerts": a, "/reports": r, "/social": p, "/content": i, "/seo/approvals": apAll }}>{children}</AppShell>;
}
