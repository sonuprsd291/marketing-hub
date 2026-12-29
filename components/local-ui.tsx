import type { ReactNode } from "react";
import { Check, ChevronDown, MapPin } from "lucide-react";
import Link from "@/components/client-link";
import type { Client } from "@/lib/db";
import type { LocalPartKey } from "@/lib/local-parts";
import { cn } from "@/lib/format";
import { Card, Empty } from "./ui";

/** The pieces every Local page is built from, so each page is read and used the same way. */

/** The day in India, without a clock time nobody needs here. */
export const dayOf = (d: Date | string) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

type Branch = { id: string; short: string };
/** Which branch the page is about. Always directly under the page title, or under what waits for approval in every branch. */
export function BranchBar({ c, places, id, part, badge = {}, href }: { c: Client; places: Branch[]; id: string; part: LocalPartKey; /** Something to do per branch id. */ badge?: Record<string, number>; href?: (id: string) => string }) {
  if (places.length < 2) return null;
  return <nav aria-label="Branch" className="branch-bar"><span className="branch-bar-label"><MapPin size={15} aria-hidden /> Branch</span><div className="branch-bar-list">{places.map((p) => <Link key={p.id} href={href?.(p.id) ?? `/local?${new URLSearchParams({ client: c.id, part, loc: p.id })}`} aria-current={p.id === id ? "page" : undefined}>{p.short}{badge[p.id] > 0 && <span className="seo-flow-badge">{badge[p.id]}</span>}</Link>)}</div></nav>;
}

/** A button that opens a form or more detail right below it. */
export const Reveal = ({ label, children, open, primary, className, id }: { label: ReactNode; children: ReactNode; open?: boolean; primary?: boolean; className?: string; id?: string }) => <details id={id} open={open} className={cn("reveal", className)}>
  <summary className={primary ? "btn-primary btn-sm" : "btn btn-sm"}><span className="reveal-label">{label}</span><span className="reveal-close">Close</span><ChevronDown size={14} aria-hidden /></summary>
  <div className="reveal-body">{children}</div>
</details>;

/** What waits for a yes. Looks the same on every page, and is always first. */
export const Approvals = ({ n, what, all, children }: { n: number; what: [string, string]; all?: ReactNode; children: ReactNode }) => <section id="waiting" className="approvals" aria-labelledby="waiting-title">
  <header><div className="min-w-0"><h2 id="waiting-title">{n} {n === 1 ? what[0] : what[1]} to approve</h2><p>Nothing reaches Google until you approve it.</p></div>{all}</header>
  {children}
</section>;

export const Meter = ({ done, of, tone = "blue" }: { done: number; of: number; tone?: "blue" | "green" | "amber" }) => <div className="meter" aria-hidden><div className={{ blue: "bg-blue-600", green: "bg-emerald-600", amber: "bg-amber-500" }[tone]} style={{ width: `${of ? Math.min(100, Math.round((done / of) * 100)) : 0}%` }} /></div>;

/** Done (a green tick), still to do (an amber dot) or nothing to judge. */
export const Mark = ({ state }: { state: "done" | "todo" | "none" }) => <span className={cn("tick", `is-${state}`)}>{state === "done" && <Check size={13} strokeWidth={3} aria-hidden />}<span className="sr-only">{{ done: "Done", todo: "To do", none: "" }[state]}</span></span>;

export const NotLinked = ({ c }: { c: Client }) => <Card className="mb-6"><Empty title="Connect the Google Business Profile"><p className="mb-4">This page needs {c.name}&apos;s Google Business Profile.</p><Link href={`/clients/${c.id}/edit#lead-sources`} className="btn-primary btn-sm">Connect it</Link></Empty></Card>;
