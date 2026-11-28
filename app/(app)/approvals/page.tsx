import Link from "@/components/client-link";
import { eq } from "drizzle-orm";
import { db, clients } from "@/lib/db";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { prettyDate } from "@/lib/dates";
import { PageHeader, Card, Badge, Empty, Flash } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { pendingApprovals, getAutopilot } from "@/lib/seo-autopilot";
import { APPROVAL_LABEL, type ApprovalKind } from "@/lib/seo-autopilot-policy";
import { approveDraft, rejectDraft, saveAutopilotSettings } from "./actions";
import { listChanges } from "@/lib/onpage/changes";
import { OnpageApprovals } from "@/components/onpage";

const TOOL: Record<ApprovalKind, string> = { article: "/seo/article-drafting", refresh: "/seo/content-refresh", ctr: "/seo/ctr-rewriter", gmb: "/seo/gmb", technical: "/seo/technical" };
const WHAT: Record<ApprovalKind, string> = {
  article: "Review it, then schedule it. It is delivered to the website as a draft, never published live.",
  refresh: "Approving sends the rewritten page to the website as a draft for you to publish.",
  ctr: "Approving marks the new title and description as accepted. You apply them from the CTR Rewriter.",
  gmb: "Approving marks the posts as accepted. Copy them into Google Business Profile to publish.",
  technical: "Approving resubmits the sitemap to Google and fixed URLs to Bing. Fix the open issues in Technical.",
};

export default async function ApprovalsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const client = await findClient(await selectedClientId(sp));
  const [items, list, changes] = await Promise.all([pendingApprovals(client?.id), db.select().from(clients).where(eq(clients.active, true)), listChanges(client?.id ?? null, ["draft", "failed"], 200)]);
  const names = new Map(list.map((c) => [c.id, c.name]));
  const back = `/approvals${client ? `?client=${client.id}` : ""}`;
  const scoped = client ? list.filter((c) => c.id === client.id) : list;
  const cfgs = await Promise.all(scoped.map(async (c) => [c.id, await getAutopilot(c.id)] as const));
  const cfg = new Map(cfgs);
  return (
    <>
      <PageHeader title="Approvals" description="Drafts the automations have finished. Nothing goes to a website until you approve it, and approved items are created as website drafts, not published." />
      <Flash sp={sp} />
      {changes.length > 0 && (
        <Card title={`On-page changes (${changes.length})`} className="mb-6" actions={<Link href={`/seo/changes${client ? `?client=${client.id}` : ""}`} className="btn btn-sm">Change history</Link>}>
          <p className="mb-4 text-sm text-gray-600">Each change shows what is on the site now and what replaces it. Edit the new value if needed. Approving sends it live by the route shown, records the old value for rollback, and checks the live page afterwards.</p>
          <OnpageApprovals rows={changes} names={names} back={back} />
        </Card>
      )}
      <Card title={`Drafts waiting for your approval (${items.length})`}>
        {!items.length ? <Empty title="Nothing is waiting">New drafts appear here after the weekly automation runs.</Empty> : (
          <ul className="divide-y divide-gray-100">
            {items.map((i) => (
              <li key={`${i.source}:${i.id}`} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm"><Badge tone="blue">{APPROVAL_LABEL[i.kind]}</Badge><span className="font-medium text-gray-900">{i.title}</span></div>
                  <p className="mt-1 text-xs text-gray-500">{i.clientName} · {prettyDate(i.createdAt.toISOString().slice(0, 10))}{i.automated ? " · created automatically" : ""}</p>
                  <p className="mt-1 text-xs text-gray-600">{WHAT[i.kind]}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Link href={`${TOOL[i.kind]}?client=${i.clientId}`} className="btn btn-sm">Review</Link>
                  {i.source === "idea" && <>
                    <form action={approveDraft}><input type="hidden" name="id" value={i.id} /><SubmitButton className="btn btn-sm btn-primary" pendingText="Approving…" confirm={i.kind === "refresh" ? "Create this refreshed page as a draft on the website? It will not be published." : undefined}>Approve</SubmitButton></form>
                    <form action={rejectDraft}><input type="hidden" name="id" value={i.id} /><SubmitButton className="btn btn-sm" pendingText="Dismissing…">Dismiss</SubmitButton></form>
                  </>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Weekly autopilot" className="mt-6">
        <p className="mb-3 text-sm text-gray-600">Every Monday after 9:00 India time the app prepares drafts and waits for your approval. Article drafting and CTR suggestions are configured in their own tools (Article Drafting, CTR Rewriter).</p>
        <ul className="divide-y divide-gray-100">
          {scoped.map((c) => {
            const v = cfg.get(c.id)!;
            return (
              <li key={c.id} className="py-3">
                <form action={saveAutopilotSettings} className="flex flex-wrap items-center gap-4 text-sm">
                  <input type="hidden" name="clientId" value={c.id} />
                  <span className="min-w-40 font-medium text-gray-900">{c.name}</span>
                  <label className="flex items-center gap-2"><input type="checkbox" name="refresh" defaultChecked={v.refresh} disabled={!c.gscSiteUrl} /> Content refresh (1 page a week){!c.gscSiteUrl && <span className="text-xs text-gray-500"> · needs Search Console</span>}</label>
                  <label className="flex items-center gap-2"><input type="checkbox" name="technical" defaultChecked={v.technical} /> Technical scan (weekly)</label>
                  <label className="flex items-center gap-2"><input type="checkbox" name="gmb" defaultChecked={v.gmb} /> Google Business posts (weekly)</label>
                  <SubmitButton className="btn btn-sm" pendingText="Saving…">Save</SubmitButton>
                </form>
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-xs text-gray-500">Google Business drafts need the profile saved on the GMB page. Refresh picks the page that most needs it from Search Console and skips pages refreshed in the last 60 days.</p>
      </Card>
    </>
  );
}
