import { inArray } from "drizzle-orm";
import { db, clients } from "@/lib/db";
import Link from "./client-link";

/** Names which ad accounts are not connected, so empty Paid numbers are not mistaken for zero performance. */
export async function PaidDataGaps({ clientIds, platform }: { clientIds: string[]; platform?: "meta" | "google_ads" }) {
  if (!clientIds.length) return null;
  const list = await db.select({ id: clients.id, name: clients.name, meta: clients.metaAdAccountId, gads: clients.googleAdsCustomerId }).from(clients).where(inArray(clients.id, clientIds));
  const gaps = list.flatMap((c) => [
    ...(platform !== "google_ads" && !c.meta ? [{ id: c.id, text: `${c.name}: Meta Ads not connected` }] : []),
    ...(platform !== "meta" && !c.gads ? [{ id: c.id, text: `${c.name}: Google Ads not connected` }] : []),
  ]);
  if (!gaps.length) return null;
  return (
    <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
      <strong className="text-slate-800">Not connected (shown as no data, not zero results):</strong>{" "}
      {gaps.slice(0, 8).map((g, i) => (<span key={g.text}>{i ? " · " : ""}<Link href={`/clients/${g.id}/edit`} className="link">{g.text}</Link></span>))}
      {gaps.length > 8 ? ` · and ${gaps.length - 8} more` : ""}
    </div>
  );
}
