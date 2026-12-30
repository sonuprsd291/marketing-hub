import { OutArrow } from "./move-arrow";
import { articleProblems, changeProblems, ideaProblems } from "@/lib/advice";
import { RuleProblems } from "./rule-problems";
import Link from "@/components/client-link";
import { eq, inArray } from "drizzle-orm";
import { db, clients, contentIdeas, editorialEntries } from "@/lib/db";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { prettyDate } from "@/lib/dates";
import { PageHeader, Card, Badge, Empty, Flash } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { CopyText } from "@/components/channel-tools";
import { pendingApprovals } from "@/lib/seo-autopilot";
import { APPROVAL_LABEL, type ApprovalKind } from "@/lib/seo-autopilot-policy";
import { listChanges, refreshRoutes } from "@/lib/onpage/changes";
import { OnpageApprovals } from "@/components/onpage";
import { Steps, withCurrent } from "@/components/steps";
import { approveDraft, rejectDraft, approveArticle, rejectArticle } from "@/app/(app)/approvals/actions";
import { releaseOnpage, rejectOnpage } from "@/app/(app)/onpage/actions";
import { FIELDS, ROUTE_LABEL } from "@/lib/onpage/fields";
import { JustApproved } from "@/components/just-approved";

const TOOL: Record<ApprovalKind, string> = { article: "/seo/article-drafting", refresh: "/seo/content-refresh", ctr: "/seo/ctr-rewriter", gmb: "/local", technical: "/seo/technical", page: "/local" };
const excerpt = (s: string, n = 600) => { const t = s.replace(/^#+\s*/gm, "").replace(/[*_`>]/g, "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };

/** SEO > To approve: one inbox for everything the tools and the autopilot prepared. `only`: just the website part, or just the posts written for the Google profile. */
export async function ApprovalsView({ searchParams, base = "/seo/approvals", embedded = false, only }: { searchParams: SP; base?: string; embedded?: boolean; only?: "website" | "google" }) {
  const sp = await searchParams;
  const client = await findClient(await selectedClientId(sp));
  const google = only === "google";
  const [pending, list, changes, approvedRows] = await Promise.all([pendingApprovals(client?.id), db.select().from(clients).where(eq(clients.active, true)), google ? [] : listChanges(client?.id ?? null, ["draft", "failed"], 300).then(refreshRoutes), google ? [] : listChanges(client?.id ?? null, ["approved"], 300)]);
  const items = only ? pending.filter((i) => (i.kind === "gmb") === google) : pending;
  const held = approvedRows.filter((r) => r.applied.held);
  const names = new Map(list.map((c) => [c.id, c.name]));
  const back = `${base}${client ? `?client=${client.id}` : ""}${embedded ? `${client ? "&" : "?"}tab=${google ? "profile" : "website"}` : ""}`;
  const ideaIds = items.filter((i) => i.source === "idea").map((i) => i.id), articleIds = items.filter((i) => i.source === "article").map((i) => i.id);
  const [ideas, articles] = await Promise.all([
    ideaIds.length ? db.select().from(contentIdeas).where(inArray(contentIdeas.id, ideaIds)) : [],
    articleIds.length ? db.select().from(editorialEntries).where(inArray(editorialEntries.id, articleIds)) : [],
  ]);
  // Checked now, not when the draft was written: rules may have changed since.
  const [changeBad, ideaBad, articleBad] = await Promise.all([changeProblems([...changes, ...held].filter((c) => !c.applied.rulesAccepted)), ideaProblems(ideas), articleProblems(articles)]);
  const idea = new Map(ideas.map((i) => [i.id, i])), article = new Map(articles.map((a) => [a.id, a]));
  const scoped = client ? list.filter((c) => c.id === client.id) : list;
  const total = changes.length + items.length + held.length;
  if (google && !total) return null;
  const recent = await listChanges(client?.id ?? null, ["approved", "queued", "live", "manual", "verified"], 300);
  const moving = recent.filter((r) => r.status !== "verified").length, verifiedN = recent.filter((r) => r.status === "verified").length;
  const q = client ? `?client=${client.id}` : "";
  const steps = withCurrent([
    { title: "Check", text: "Now on the site vs the new version", href: "#website-changes", count: total },
    { title: "Edit if needed", text: "Change the wording before approving" },
    { title: "Approve", text: "One click, or Approve all per client" },
    { title: "Goes live", text: "Sent to the site and checked on the page", href: `/seo/changes${q}`, count: moving },
    { title: "Results", text: "Clicks 28 days later", href: `/seo/changes${q}${q ? "&" : "?"}status=done`, count: verifiedN || undefined },
  ], [total === 0, total === 0, total === 0, total === 0 && moving === 0, false]);
  const hid = (id: string) => <><input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} /></>;
  return (
    <>
{!embedded && <>      <PageHeader title="Website changes to approve" description={`${client ? `${client.name} · ` : ""}Everything the SEO tools and the weekly autopilot prepared. Check it, edit if needed, approve. Approved items go live, are checked on the live page, and can be rolled back from History & results.`}
        actions={<div className="flex gap-2"><Link href={`/settings/automation${client ? `?client=${client.id}` : ""}#how-it-works`} className="btn">How the week works</Link><Link href={`/seo/changes${client ? `?client=${client.id}` : ""}`} className="btn">History &amp; results</Link></div>} />
      <Flash sp={sp} />
      <Steps steps={steps} /></>}
      {!google && <JustApproved rows={recent} names={names} back={back} showClient={!client} />}
      {!total && <Card className="mb-6"><Empty title="You're all caught up">Nothing is waiting. The autopilot fills this list on its scheduled day; you can also draft fixes from the SEO to-do list.</Empty></Card>}

      {held.length > 0 && (
        <Card id="ready-to-go-live" title={`Approved by autopilot · ready to go live (${held.length})`} className="mb-6">
          <p className="mb-4 text-sm text-gray-600">These were approved automatically (Auto-approve is on). Nothing has changed on the website yet. Press Go live to publish, or Reject.</p>
          {[...new Set(held.map((h) => h.clientId))].map((cid) => { const rows = held.filter((h) => h.clientId === cid); return <div key={cid} className="mb-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-semibold text-slate-900">{names.get(cid) ?? "Client"} · {rows.length} change{rows.length === 1 ? "" : "s"}</span>
              <form action={releaseOnpage}><input type="hidden" name="clientId" value={cid} /><input type="hidden" name="back" value={back} /><SubmitButton className="btn-primary btn-sm" permission="publish_content" pendingText="Sending…" confirm={`Publish all ${rows.length} approved changes on the website?`}>Go live all ({rows.length})</SubmitButton></form></div>
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">{rows.map((h) => <li key={h.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
              <Badge tone="blue">{FIELDS[h.field].label}</Badge><a href={h.url} target="_blank" rel="noreferrer" className="link max-w-[260px] truncate">{h.url.replace(/^https?:\/\/[^/]+/, "") || "/"}</a>
              <span className="min-w-0 flex-1 truncate text-slate-600" title={h.field === "content" ? "" : h.after}>{h.field === "content" ? h.reason.split("\n")[0] : <>→ {h.after}</>}</span>
              <span className="text-xs text-slate-400">{ROUTE_LABEL[h.route ?? "manual"]}</span>{changeBad.has(h.id) && <div className="w-full"><RuleProblems hits={changeBad.get(h.id)} /></div>}
              <form action={releaseOnpage}><input type="hidden" name="id" value={h.id} /><input type="hidden" name="back" value={back} /><SubmitButton className="btn btn-sm" permission="publish_content" pendingText="…">Go live</SubmitButton></form>
              <form action={rejectOnpage}><input type="hidden" name="id" value={h.id} /><input type="hidden" name="back" value={back} /><SubmitButton className="btn btn-sm" pendingText="…">Reject</SubmitButton></form>
            </li>)}</ul></div>; })}
        </Card>
      )}

      {changes.length > 0 && (
        <Card id="website-changes" title={`Website changes (${changes.length})`} className="mb-6">
          <p className="mb-4 text-sm text-gray-600">What is on the site now, and what replaces it.{changes.some((c) => c.field !== "content") && " Where there is a box, you can change the new value before you approve."}</p>
          <OnpageApprovals rows={changes} names={names} back={back} problems={changeBad} />
        </Card>
      )}

      {items.length > 0 && (
        <Card title={`${google ? "Posts written for Google" : only ? "Articles and content" : "Content and posts"} (${items.length})`} className="mb-6">
          <ul className="space-y-3">
            {items.map((i) => {
              const row = i.source === "idea" ? idea.get(i.id) : null, art = i.source === "article" ? article.get(i.id) : null;
              const text = art?.article ?? String(row?.data.article ?? row?.brief ?? "");
              const bad = i.source === "article" ? articleBad.get(i.id) : ideaBad.get(i.id);
              const variants = (row?.data.variants ?? []) as { title: string; description: string; angle?: string }[];
              return (
                <li key={`${i.source}:${i.id}`} className="rounded-xl border border-gray-200 bg-white p-4">
                  <div className="flex flex-wrap items-center gap-2 text-sm"><Badge tone="blue">{APPROVAL_LABEL[i.kind]}</Badge><span className="font-medium text-gray-900">{i.title}</span><span className="text-xs text-gray-500">{i.clientName} · {prettyDate(i.createdAt)}{i.automated ? " · autopilot" : ""}</span></div>
                  {art?.error && <p className="mt-2 rounded bg-red-50 px-2 py-1 text-xs text-red-700">{art.error}</p>}
                  {i.kind === "ctr" && variants.length > 0 ? (
                    <div className="mt-3 grid gap-2 md:grid-cols-3">
                      {variants.map((v, n) => (
                        <form key={n} action={approveDraft} className="rounded-lg border border-gray-200 p-3 text-sm">
                          {hid(i.id)}<input type="hidden" name="variant" value={n} />
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Option {n + 1}{n === 0 ? " · recommended" : ""}{v.angle ? ` · ${v.angle}` : ""}</div>
                          <div className="mt-1 font-medium text-blue-800">{v.title}</div><div className="mt-1 text-xs text-gray-600">{v.description}</div>
                          <SubmitButton className={`btn btn-sm mt-2 ${n === 0 ? "btn-primary" : ""}`} pendingText="Saving…">Use this one</SubmitButton>
                        </form>
                      ))}
                    </div>
                  ) : text ? (
                    <details className="mt-2"><summary>Preview</summary><p className="mt-2 whitespace-pre-wrap rounded-lg bg-gray-50 p-3 text-sm text-gray-700">{excerpt(text, 1500)}</p></details>
                  ) : null}
                  {i.kind !== "article" && i.kind !== "gmb" && i.kind !== "page" && <RuleProblems hits={bad} />}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {i.kind === "article" && art && <>
                      <form action={approveArticle}>{hid(i.id)}<input type="hidden" name="publish" value="1" /><RuleProblems hits={bad} accept /><SubmitButton className="btn btn-sm btn-primary" permission="publish_content" pendingText="Publishing…" confirm="Publish this article on the website now?">Approve &amp; publish</SubmitButton></form>
                      <form action={approveArticle}>{hid(i.id)}<input type="hidden" name="publish" value="0" />{bad && <label className="mb-1 flex items-center gap-2 text-xs"><input type="checkbox" name="acceptRules" value="1" /> Send anyway</label>}<SubmitButton className="btn btn-sm" permission="publish_content" pendingText="Sending…">Send as website draft</SubmitButton></form>
                      <form action={rejectArticle}>{hid(i.id)}<SubmitButton className="btn btn-sm" pendingText="…">Reject</SubmitButton></form>
                    </>}
                    {i.kind === "refresh" && <form action={approveDraft}>{hid(i.id)}<SubmitButton className="btn btn-sm btn-primary" pendingText="Preparing…">Review as page update</SubmitButton></form>}
                    {i.kind === "gmb" && <><form action={approveDraft}>{hid(i.id)}<RuleProblems hits={bad} accept /><SubmitButton className="btn btn-sm btn-primary" pendingText="Approving…">Approve</SubmitButton></form><CopyText text={text} label="Copy posts" /><a href="https://business.google.com/" target="_blank" rel="noreferrer" className="btn btn-sm">Open Google Business <OutArrow /></a></>}
                    {i.kind === "technical" && <form action={approveDraft}>{hid(i.id)}<SubmitButton className="btn btn-sm btn-primary" pendingText="Approving…">Approve</SubmitButton></form>}
                    {i.kind === "page" && <form action={approveDraft}>{hid(i.id)}<RuleProblems hits={bad} accept /><SubmitButton className="btn btn-sm btn-primary" permission="publish_content" pendingText="Sending…">Send as website draft</SubmitButton></form>}
                    {i.source === "idea" && <form action={rejectDraft}>{hid(i.id)}<SubmitButton className="btn btn-sm" pendingText="…">Reject</SubmitButton></form>}
                    <Link href={`${TOOL[i.kind]}?client=${i.clientId}${i.kind === "page" ? "&part=pages" : ""}`} className="btn btn-sm">Edit in tool</Link>
                    <span className="text-xs text-gray-500">{i.kind === "page" ? "Adds an unpublished page to the website." : i.kind === "article" ? "Publishes a new post on the website." : i.kind === "refresh" ? "Moves it to Website changes above, with before and after." : i.kind === "gmb" ? "Copy the posts into Google Business Profile." : i.kind === "ctr" ? "Your choice goes to Website changes for the final approval." : "Resubmits the sitemap to Google and fixed URLs to Bing."}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {!google && <p className="text-sm text-slate-500">What the weekly autopilot prepares, and whether it may approve or publish on its own, is set per client in {scoped.length === 1 ? <Link href={`/clients/${scoped[0].id}/edit#autopilot`} className="link">Client setup → SEO autopilot</Link> : <>Client setup → SEO autopilot</>}.</p>}
    </>
  );
}
