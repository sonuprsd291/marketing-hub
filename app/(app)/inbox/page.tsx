import Link from "@/components/client-link";
import { ArrowUpRight } from "lucide-react";
import { findClient, selectedClientId, one, type SP } from "@/lib/queries";
import { servicesOf } from "@/lib/client-services";
import { INBOX_SECTIONS, inboxCounts, sectionOffered, type InboxTab } from "@/lib/inbox";
import { PageHeader, Card, Empty, Flash } from "@/components/ui";
import { ApprovalsView } from "@/components/approvals-view";
import { AdChangesView } from "@/components/ad-changes";
import { SocialDraftsList, ReportDraftsList } from "@/components/inbox-lists";
import { count } from "@/lib/format";

export const maxDuration = 300;

/** One place for everything waiting on a person: website changes, reports, AI ideas and social drafts. */
export default async function InboxPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const client = await findClient(await selectedClientId(sp));
  const services = client ? servicesOf(client) : null;
  const sections = INBOX_SECTIONS.filter((s) => sectionOffered(s, services));
  const { counts, socialPosts, socialIdeas } = await inboxCounts(client ? [client.id] : null);
  const asked = one(sp.tab) as InboxTab | undefined;
  const tab: InboxTab = sections.some((s) => s.tab === asked) ? asked! : sections.find((s) => counts[s.tab] > 0)?.tab ?? sections[0].tab;
  // Approvals vs ideas: social posts are approvals, social ideas are ideas.
  const blocking = sections.reduce((n, s) => n + (s.tab === "social" ? socialPosts : s.kind === "approve" ? counts[s.tab] : 0), 0);
  const ideas = sections.reduce((n, s) => n + (s.tab === "social" ? socialIdeas : s.kind === "idea" ? counts[s.tab] : 0), 0);
  const q = (t: InboxTab) => `/inbox?${new URLSearchParams({ ...(client ? { client: client.id } : {}), tab: t })}`;
  const current = sections.find((s) => s.tab === tab)!;
  return <>
    <PageHeader title="Approvals" description={`${client ? `${client.name} · ` : "All clients · "}${blocking ? `${count(blocking, "item")} to approve. Nothing goes live until you do.` : "Nothing is waiting for approval."}${ideas ? ` Plus ${count(ideas, "idea")} to review when you have time.` : ""}`} actions={<Link href={`/settings/automation${client ? `?client=${client.id}` : ""}#how-it-works`} className="btn">How the week works</Link>} />
    <Flash sp={sp} />
    <nav aria-label="Inbox sections" className="inbox-tabs">
      {sections.map((s) => <Link key={s.tab} href={q(s.tab)} aria-current={s.tab === tab ? "page" : undefined} className={s.tab === tab ? "is-active" : ""}>
        <span>{s.label}</span>{counts[s.tab] > 0 && <span className={`inbox-count${s.kind === "idea" ? " is-idea" : ""}`} title={s.kind === "idea" ? "Optional ideas: nothing is blocked by these" : "Waiting for approval"}>{counts[s.tab]}</span>}
      </Link>)}
    </nav>
    {tab === "website"
      ? <ApprovalsView searchParams={searchParams} base="/inbox" embedded />
      : tab === "paid-changes" ? <AdChangesView clientId={client?.id ?? null} back={q("paid-changes")} embedded />
      : tab === "social" ? <SocialDraftsList clientIds={client ? [client.id] : null} back={q("social")} ideas={socialIdeas} ideasHref={`/social/opportunities${client ? `?client=${client.id}` : ""}`} />
      : tab === "reports" ? <ReportDraftsList clientIds={client ? [client.id] : null} />
      : <Card>
          {counts[tab] > 0
            ? <div className="flex flex-wrap items-center justify-between gap-4"><div><p className="text-sm font-semibold text-slate-900">{count(counts[tab], "idea")} to review</p><p className="mt-1 text-sm text-slate-500">{current.text}</p></div><Link href={current.href} className="btn-primary">{current.action} <ArrowUpRight size={14} /></Link></div>
            : <Empty title="All caught up">{current.text} <Link href={current.href} className="link">Open the page</Link></Empty>}
        </Card>}
  </>;
}
