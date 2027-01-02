import { CircleCheck, Clock3 } from "lucide-react";
import Link from "@/components/client-link";
import type { SeoChange } from "@/lib/db";
import { doneLine } from "@/lib/onpage/change-view";
import { isReplaced, laterChanges } from "@/lib/onpage/live-rules";
import { rollbackOnpage } from "@/app/(app)/onpage/actions";
import { Card } from "./ui";
import { SubmitButton } from "./client-widgets";
import { OutArrow } from "./move-arrow";

const DAY = 864e5, SHOWN = 3;
const when = (d: Date) => d.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });
const path = (u: string) => u.replace(/^https?:\/\/[^/]+/, "") || "/";
/** What a person approved in the last 24 hours. The autopilot's own approvals are in History & results. */
const approvedToday = (rows: SeoChange[]) => { const now = new Date().getTime(); return rows.filter((r) => r.approvedAt && r.approvedBy?.includes("@") && !r.applied.held && now - r.approvedAt.getTime() < DAY).sort((a, b) => b.approvedAt!.getTime() - a.approvedAt!.getTime()); };

/** Stays on Approvals after a click, so the result can be checked or undone. */
export function JustApproved({ rows, names, back, showClient }: { rows: SeoChange[]; names: Map<string, string>; back: string; showClient: boolean }) {
  const list = approvedToday(rows), later = laterChanges(rows.filter((r) => r.status === "live" || r.status === "verified"));
  if (!list.length) return null;
  return <Card title="Just approved" padded={false} className="mb-6" actions={list.length > SHOWN ? <Link href="/seo/changes" className="link text-sm">All {list.length}</Link> : undefined}>
    {list.slice(0, SHOWN).map((r) => { const done = r.status === "verified", Icon = done ? CircleCheck : Clock3, url = r.field === "redirect" ? r.target.from ?? r.url : r.url; return <div key={r.id} className={`done-line${done ? "" : " is-waiting"}`} role="status">
      <Icon size={20} aria-hidden="true" />
      <div className="min-w-0 grow basis-[16rem]"><p className="text-sm font-semibold">{doneLine(r)}</p><p className="break-all text-xs text-slate-500">{showClient && names.get(r.clientId) ? `${names.get(r.clientId)} · ` : ""}{path(url)} · {when(r.approvedAt!)}</p></div>
      <a href={url} target="_blank" rel="noreferrer" className="btn btn-sm">View page <OutArrow /></a>
      {(r.status === "live" || r.status === "verified") && r.route !== "manual" && !isReplaced(r, later.get(r.id)) && <form action={rollbackOnpage}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="back" value={back} /><SubmitButton className="btn btn-sm" permission="publish_content" pendingText="Undoing…" confirm="Put the page back as it was before this change?">Undo</SubmitButton></form>}
    </div>; })}
  </Card>;
}
