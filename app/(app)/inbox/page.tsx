import Link from "@/components/client-link";
import { ArrowUpRight, FileText, Globe, Megaphone, Share2, Store } from "lucide-react";
import { findClient, selectedClientId, one, type SP } from "@/lib/queries";
import { servicesOf } from "@/lib/client-services";
import { approvalGroups, inboxCounts, type InboxTab } from "@/lib/inbox";
import { PageHeader, Card, Empty, Flash } from "@/components/ui";
import { ApprovalsView } from "@/components/approvals-view";
import { AdChangesView } from "@/components/ad-changes";
import { SocialDraftsList, ReportDraftsList } from "@/components/inbox-lists";
import { count } from "@/lib/format";

export const maxDuration = 300;

const ICONS = { website: Globe, google: Store, social: Share2, ads: Megaphone, reports: FileText };

/** One place for everything waiting on a person, in five categories. A category with two kinds of work shows both under it. */
export default async function InboxPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const client = await findClient(await selectedClientId(sp));
  const services = client ? servicesOf(client) : null;
  const { counts, socialPosts, socialIdeas, byLocalPage } = await inboxCounts(client ? [client.id] : null);
  // Social ideas are optional, so only the posts count as waiting.
  const groups = approvalGroups(services, (t) => (t === "social" ? socialPosts : counts[t]));
  const asked = one(sp.tab), first = groups.find((g) => g.n > 0) ?? groups[0];
  const group = groups.find((g) => g.sections.some((s) => s.tab === asked)) ?? first;
  const current = group.sections.find((s) => s.tab === asked) ?? group.sections.find((s) => s.tab === group.open)!, tab = current.tab;
  // Replies, profile edits and creator messages are approved on their own page.
  const elsewhere = tab === "profile" ? Object.values(byLocalPage).flat().reduce((n, r) => n + r.n, 0) : counts[tab];
  const blocking = groups.reduce((n, g) => n + g.n, 0);
  const ideas = (!services || services.includes("seo") ? counts["seo-ideas"] : 0) + (!services || services.some((x) => x === "google_ads" || x === "meta_ads") ? counts["paid-ideas"] : 0) + (!services || services.includes("social") ? socialIdeas : 0);
  const ideasHref = !services || services.includes("seo") ? "/seo/opportunities" : !services.includes("social") ? "/ads/opportunities" : "/social/opportunities";
  const q = (t: InboxTab) => `/inbox?${new URLSearchParams({ ...(client ? { client: client.id } : {}), tab: t })}`;
  return <>
    <PageHeader title="Approvals" description={`${client ? `${client.name} · ` : "All clients · "}${blocking ? `${count(blocking, "item")} to approve. Nothing goes live until you do.` : "Nothing is waiting for approval."}`} actions={<Link href={`/settings/automation${client ? `?client=${client.id}` : ""}#how-it-works`} className="btn">How the week works</Link>} />
    {ideas > 0 && <p className="-mt-2 mb-4 text-sm text-slate-500">Ideas don&apos;t go live and nothing waits on them: {count(ideas, "idea")} to look at in <Link href={`${ideasHref}${client ? `?client=${client.id}` : ""}`} className="link">Ideas</Link>.</p>}
    <Flash sp={sp} />
    <nav aria-label="Approval categories" className="approval-groups">
      {groups.map((g) => { const Icon = ICONS[g.key]; return <Link key={g.key} href={q(g.open)} aria-current={g === group ? "page" : undefined} className={`approval-group${g === group ? " is-active" : ""}${g.n ? "" : " is-clear"}`}>
        <Icon size={18} aria-hidden="true" /><span className="approval-group-text"><strong>{g.label}</strong><small>{g.text}</small></span><span className="approval-group-n">{g.n}<span className="sr-only"> waiting</span></span>
      </Link>; })}
    </nav>
    {group.sections.length > 1 && <nav aria-label={group.label} className="inbox-tabs">
      {group.sections.map((s) => <Link key={s.tab} href={q(s.tab)} aria-current={s === current ? "page" : undefined} className={s === current ? "is-active" : ""}><span>{s.label}</span>{s.n > 0 && <span className="inbox-count">{s.n}</span>}</Link>)}
    </nav>}
    {tab === "profile" && <ApprovalsView searchParams={searchParams} base="/inbox" embedded only="google" />}
    {tab === "website"
      ? <ApprovalsView searchParams={searchParams} base="/inbox" embedded only="website" />
      : tab === "paid-changes" ? <AdChangesView clientId={client?.id ?? null} back={q("paid-changes")} embedded />
      : tab === "social" ? <SocialDraftsList clientIds={client ? [client.id] : null} back={q("social")} ideas={socialIdeas} ideasHref={`/social/opportunities${client ? `?client=${client.id}` : ""}`} />
      : tab === "reports" ? <ReportDraftsList clientIds={client ? [client.id] : null} />
      : tab === "profile" && !elsewhere && counts.profile > 0 ? null
      : <Card>
          {elsewhere > 0
            ? <div className="flex flex-wrap items-center justify-between gap-4"><div><p className="text-sm font-semibold text-slate-900">{tab === "reviews" ? count(elsewhere, "reply", "replies") : count(elsewhere, "item")} to approve</p><p className="mt-1 text-sm text-slate-500">{current.text}</p></div><Link href={current.href} className="btn-primary">{current.action} <ArrowUpRight size={14} /></Link></div>
            : <Empty title="All caught up">{current.text} <Link href={current.href} className="link">Open the page</Link></Empty>}
        </Card>}
  </>;
}
