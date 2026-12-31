import { OutArrow } from "./move-arrow";
import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { db, contentIdeas } from "@/lib/db";
import { ctrText } from "@/lib/seo-number-rules";
import { Card } from "./ui";
import Link from "./client-link";

const LABEL: Record<string, string> = { improved: "Improved", worse: "Got worse", no_change: "No clear change", not_enough_data: "Too little data" };
const TONE: Record<string, string> = { improved: "trend-good", worse: "trend-bad", no_change: "text-slate-600", not_enough_data: "text-slate-500" };

type Period = { clicks: number; ctr: number; impressions?: number };
type Outcome = { verdict: string; before: Period; after: Period };
/** A page Google didn't show is saved with a CTR of 0 to calculate with. To a reader it has none. */
const ctr = (p: Period) => ctrText(p.ctr, p.impressions ?? 0, 2);

/** What changed and what it did: shipped work, measured results and what is waiting for approval. */
export async function SeoDigest({ clientId }: { clientId?: string }) {
  const week = new Date(new Date().getTime() - 7 * 86400000);
  const scope = clientId ? eq(contentIdeas.clientId, clientId) : undefined;
  const rows = await db.select().from(contentIdeas).where(and(scope, inArray(contentIdeas.type, ["ctr_fix", "refresh", "blog"]))).orderBy(desc(contentIdeas.createdAt)).limit(400);
  const waiting = rows.filter((r) => r.status === "new").length;
  const todo = rows.filter((r) => r.status === "approved").length;
  const doneWeek = rows.filter((r) => r.status === "done" && typeof r.data.doneAt === "string" && new Date(String(r.data.doneAt)) >= week);
  const measured = rows.filter((r) => (r.data as { outcome?: Outcome }).outcome).slice(0, 6);
  const auto = rows.filter((r) => r.data.auto === true && r.status !== "dismissed").length;
  const base = `/seo/opportunities${clientId ? `?client=${clientId}` : ""}`;
  return (
    <Card title="Results of content work" actions={<Link href={base} className="link text-xs">Search ideas <OutArrow /></Link>}>
      <div className="grid gap-4 text-sm sm:grid-cols-4">
        <div><div className="text-2xl font-semibold">{waiting}</div><div className="text-xs text-slate-500">waiting for your approval</div></div>
        <div><div className="text-2xl font-semibold">{todo}</div><div className="text-xs text-slate-500">approved, to do{auto ? ` (${auto} auto-approved)` : ""}</div></div>
        <div><div className="text-2xl font-semibold">{doneWeek.length}</div><div className="text-xs text-slate-500">completed in the last 7 days</div></div>
        <div><div className="text-2xl font-semibold">{measured.length}</div><div className="text-xs text-slate-500">with a measured result</div></div>
      </div>
      {measured.length > 0 && (
        <ul className="mt-4 divide-y divide-slate-100 text-sm">
          {measured.map((r) => { const d = r.data as { outcome: Outcome; outcome28?: Outcome }; const o = d.outcome28 ?? d.outcome; const days = d.outcome28 ? 28 : 14; return (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="truncate">{r.title}</span>
              <span className={TONE[o.verdict] ?? ""}>{LABEL[o.verdict] ?? o.verdict} ({days}d) · clicks {o.before.clicks} → {o.after.clicks} · CTR {ctr(o.before)} → {ctr(o.after)}</span>
            </li>); })}
        </ul>
      )}
      <p className="mt-3 text-xs text-slate-500">Results compare the same page for 14 days before and 14 days after you mark work complete. They appear about 17 days later, once Search Console data is final.</p>
    </Card>
  );
}
