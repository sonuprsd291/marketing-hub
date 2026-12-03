import Link from "@/components/client-link";
import { ArrowUpRight } from "lucide-react";
import { findClient, selectedClientId, one, type SP } from "@/lib/queries";
import { servicesOf } from "@/lib/client-services";
import { INBOX_SECTIONS, inboxCounts, sectionOffered, type InboxTab } from "@/lib/inbox";
import { PageHeader, Card, Empty, Flash } from "@/components/ui";
import { ApprovalsView } from "@/components/approvals-view";
import { AdChangesView } from "@/components/ad-changes";
import { count } from "@/lib/format";

export const maxDuration = 300;

/** One place for everything waiting on a person: website changes, reports, AI ideas and social drafts. */
export default async function InboxPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const client = await findClient(await selectedClientId(sp));
  const services = client ? servicesOf(client) : null;
  const sections = INBOX_SECTIONS.filter((s) => sectionOffered(s, services));
  const { counts } = await inboxCounts(client ? [client.id] : null);
  const asked = one(sp.tab) as InboxTab | undefined;
  const tab: InboxTab = sections.some((s) => s.tab === asked) ? asked! : sections.find((s) => counts[s.tab] > 0)?.tab ?? sections[0].tab;
  const all = sections.reduce((n, s) => n + counts[s.tab], 0);
  const q = (t: InboxTab) => `/inbox?${new URLSearchParams({ ...(client ? { client: client.id } : {}), tab: t })}`;
  const current = sections.find((s) => s.tab === tab)!;
  return <>
    <PageHeader title="Approvals" description={`${client ? `${client.name} · ` : "All clients · "}${all ? `${count(all, "item")} waiting for a yes or no. Nothing goes live until you approve it.` : "Nothing is waiting for approval."}`} actions={<Link href={`/settings/automation${client ? `?client=${client.id}` : ""}#how-it-works`} className="btn">How the week works</Link>} />
    <Flash sp={sp} />
    <nav aria-label="Inbox sections" className="inbox-tabs">
      {sections.map((s) => <Link key={s.tab} href={q(s.tab)} aria-current={s.tab === tab ? "page" : undefined} className={s.tab === tab ? "is-active" : ""}>
        <span>{s.label}</span>{counts[s.tab] > 0 && <span className="inbox-count">{counts[s.tab]}</span>}
      </Link>)}
    </nav>
    {tab === "website"
      ? <ApprovalsView searchParams={searchParams} base="/inbox" embedded />
      : tab === "paid-changes" ? <AdChangesView clientId={client?.id ?? null} back={q("paid-changes")} embedded />
      : <Card>
          {counts[tab] > 0
            ? <div className="flex flex-wrap items-center justify-between gap-4"><div><p className="text-sm font-semibold text-slate-900">{count(counts[tab], tab === "reports" ? "report" : tab === "social" ? "post or idea" : "idea", tab === "social" ? "posts and ideas" : undefined)} waiting</p><p className="mt-1 text-sm text-slate-500">{current.text}</p></div><Link href={current.href} className="btn-primary">{current.action} <ArrowUpRight size={14} /></Link></div>
            : <Empty title="All caught up">{current.text} <Link href={current.href} className="link">Open the page</Link></Empty>}
        </Card>}
  </>;
}
