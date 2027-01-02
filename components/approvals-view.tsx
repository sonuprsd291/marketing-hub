import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import Link from "@/components/client-link";
import { articleProblems, changeProblems, ideaProblems } from "@/lib/advice";
import { articleToHtml } from "@/lib/article-html";
import { openFactsText } from "@/lib/article-view-rules";
import { db, clients, contentIdeas, editorialEntries, seoChanges } from "@/lib/db";
import { listChanges, refreshRoutes } from "@/lib/onpage/changes";
import { waitingSince } from "@/lib/onpage/approval-rules";
import { findClient, one, selectedClientId, type SP } from "@/lib/queries";
import { pendingApprovals } from "@/lib/seo-autopilot";
import type { ApprovalKind } from "@/lib/seo-autopilot-policy";
import { SEO_PAGE } from "@/lib/seo-pages";
import { Card, Empty } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { CopyText } from "@/components/channel-tools";
import { HeldChanges, OnpageApprovals, PAGES } from "@/components/onpage";
import { JustApproved } from "@/components/just-approved";
import { approveDraft, rejectDraft, approveArticle, rejectArticle } from "@/app/(app)/approvals/actions";
import { OutArrow } from "./move-arrow";
import { RuleProblems } from "./rule-problems";

/** What it is, the page where it is edited, and what its button does where that is not clear from the button. */
const KIND: Record<ApprovalKind, { label: string; href: string; edit: string; then?: string }> = {
  article: { label: "New article", href: "/seo/article-drafting", edit: `Edit in ${SEO_PAGE.content}` },
  refresh: { label: "New text for a page", href: "/seo/content-refresh", edit: `Edit in ${SEO_PAGE["content-refresh"]}`, then: "It joins the website changes above, with before and after." },
  ctr: { label: "New title and description", href: "/seo/ctr-rewriter", edit: `Edit in ${SEO_PAGE["ctr-rewriter"]}`, then: "Your choice joins the website changes above for the final yes." },
  gmb: { label: "Google post", href: "/local?part=posts", edit: "Edit in Posts", then: "Then copy it into the Google profile." },
  technical: { label: "Weekly website check", href: "/seo/technical", edit: `Open ${SEO_PAGE.technical}`, then: "Sends the sitemap to Google and the fixed pages to Bing." },
  page: { label: "New local page", href: "/local?part=pages", edit: "Edit in Branch & city pages" },
};
const DAY = 864e5;
/** Where it is edited. An article opens itself there. */
const editHref = (href: string, i: { id: string; kind: ApprovalKind; source: "idea" | "article"; clientId: string }) => `${href}${href.includes("?") ? "&" : "?"}client=${i.clientId}${i.kind === "article" ? `&${i.source === "article" ? "article" : "brief"}=${i.id}#article-${i.id}` : ""}`;

/** Everything prepared for the website that waits for a yes. `only="google"`: the posts the autopilot wrote for the Google profile. */
export async function ApprovalsView({ searchParams, only }: { searchParams: SP; only: "website" | "google" }) {
  const sp = await searchParams, client = await findClient(await selectedClientId(sp)), google = only === "google", mine = client ? eq(seoChanges.clientId, client.id) : undefined;
  const [pending, list, changes, approved, recent, counts] = await Promise.all([
    pendingApprovals(client?.id), db.select().from(clients).where(eq(clients.active, true)),
    google ? [] : listChanges(client?.id ?? null, ["draft", "failed"], 300).then(refreshRoutes), google ? [] : listChanges(client?.id ?? null, ["approved"], 300),
    google ? [] : db.select().from(seoChanges).where(and(mine, inArray(seoChanges.status, ["approved", "queued", "live", "manual", "verified"]), gt(seoChanges.approvedAt, new Date(new Date().getTime() - DAY)))).orderBy(desc(seoChanges.approvedAt)).limit(200),
    google ? [] : db.select({ id: seoChanges.clientId, n: sql<number>`count(*)::int` }).from(seoChanges).where(and(mine, eq(seoChanges.status, "draft"))).groupBy(seoChanges.clientId),
  ]);
  const items = pending.filter((i) => (i.kind === "gmb") === google), held = approved.filter((r) => r.applied.held), names = new Map(list.map((c) => [c.id, c.name]));
  const shown = Math.min(300, Math.max(PAGES, Number(one(sp.n)) || 0)), href = (n?: number) => `/inbox?${new URLSearchParams({ ...(client ? { client: client.id } : {}), tab: google ? "profile" : "website", ...(n && n > PAGES ? { n: String(n) } : {}) })}`, back = href(shown);
  const ideaIds = items.filter((i) => i.source === "idea").map((i) => i.id), articleIds = items.filter((i) => i.source === "article").map((i) => i.id);
  const [ideas, articles] = await Promise.all([
    ideaIds.length ? db.select().from(contentIdeas).where(inArray(contentIdeas.id, ideaIds)) : [],
    articleIds.length ? db.select().from(editorialEntries).where(inArray(editorialEntries.id, articleIds)) : [],
  ]);
  // Checked now, not when the draft was written: rules may have changed since.
  const [changeBad, ideaBad, articleBad] = await Promise.all([changeProblems([...changes, ...held].filter((c) => !c.applied.rulesAccepted)), ideaProblems(ideas), articleProblems(articles)]);
  const idea = new Map(ideas.map((i) => [i.id, i])), article = new Map(articles.map((a) => [a.id, a])), total = changes.length + items.length + held.length;
  if (google && !total) return null;
  const hid = (id: string) => <><input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} /></>;
  return <>
    {!google && <JustApproved rows={recent} names={names} back={back} showClient={!client} />}
    {!total && <Card className="mb-6"><Empty title="You're all caught up">Nothing is waiting. The <Link href="/seo/queue" className="link">to-do list</Link> says what to prepare next.</Empty></Card>}
    {held.length > 0 && <HeldChanges rows={held} names={names} back={back} problems={changeBad} />}
    {changes.length > 0 && <OnpageApprovals rows={changes} names={names} drafts={new Map(counts.map((c) => [c.id, c.n]))} back={back} problems={changeBad} limit={shown} more={href} />}

    {items.length > 0 && <Card title={google ? "Posts for the Google profile" : "Articles and new pages"} className="mb-6"><div className="change-stack">
      {items.map((i) => {
        const row = i.source === "idea" ? idea.get(i.id) : null, art = i.source === "article" ? article.get(i.id) : null, k = KIND[i.kind], bad = i.source === "article" ? articleBad.get(i.id) : ideaBad.get(i.id);
        const text = art?.article ?? String(row?.data.article ?? row?.brief ?? ""), facts = art && openFactsText(art), variants = (row?.data.variants ?? []) as { title: string; description: string; angle?: string }[], meta = (art?.data ?? row?.data ?? {}) as { seoTitle?: string; metaDescription?: string };
        return <div key={`${i.source}:${i.id}`} id={`draft-${i.id}`} className="section-anchor space-y-3">
          <div><h3 className="text-sm font-semibold">{i.title}</h3><p className="text-xs text-slate-500">{client ? "" : `${i.clientName} · `}{k.label}{i.automated ? " by the autopilot" : ""}, {waitingSince(i.createdAt)}</p></div>
          {art?.error && art.error !== facts && <p className="text-sm text-red-700">{art.error}</p>}
          {facts && <p className="text-sm text-amber-700">{facts}</p>}
          {i.kind === "ctr" && variants.length > 0 ? <div className="grid gap-2 md:grid-cols-3">{variants.map((v, n) => <form key={n} action={approveDraft} className="change-box">
            {hid(i.id)}<input type="hidden" name="variant" value={n} />
            <div className="change-side">Option {n + 1}{n === 0 ? ", recommended" : ""}{v.angle ? ` · ${v.angle}` : ""}</div><p className="font-semibold">{v.title}</p><p>{v.description}</p>
            <SubmitButton className={`btn btn-sm mt-2 ${n === 0 ? "btn-primary" : ""}`} pendingText="Saving…">Use this one</SubmitButton>
          </form>)}</div>
            : text ? <details><summary>Read it</summary><div className="change-box">{i.kind === "article" && (meta.seoTitle || meta.metaDescription) && <p className="mb-3 border-b border-slate-200 pb-3 text-slate-500">On Google: <span className="font-semibold text-slate-800">{meta.seoTitle || i.title}</span>{meta.metaDescription && <><br />{meta.metaDescription}</>}</p>}<div className="page-preview max-h-[32rem] overflow-auto" dangerouslySetInnerHTML={{ __html: articleToHtml(text) }} /></div></details> : null}
          {i.kind === "ctr" || i.kind === "refresh" || i.kind === "technical" ? <RuleProblems hits={bad} /> : null}
          <div className="flex flex-wrap items-end gap-2">
            {i.kind === "article" && art && <>
              {facts ? <Link href={editHref(k.href, i)} className="btn-primary btn-sm">Fill them in</Link> : <form action={approveArticle} className={bad ? "w-full" : ""}>{hid(i.id)}<RuleProblems hits={bad} accept /><div className="flex flex-wrap gap-2">
                <SubmitButton name="publish" value="1" className="btn-primary btn-sm" permission="publish_content" pendingText="Publishing…" confirm="Publish this article on the website now?">Approve &amp; publish</SubmitButton>
                <SubmitButton name="publish" value="0" className="btn btn-sm" permission="publish_content" pendingText="Sending…">Send as website draft</SubmitButton></div></form>}
              <form action={rejectArticle}>{hid(i.id)}<SubmitButton className="btn btn-sm" pendingText="…">Reject</SubmitButton></form>
            </>}
            {i.kind === "refresh" && <form action={approveDraft}>{hid(i.id)}<SubmitButton className="btn-primary btn-sm" pendingText="Preparing…">Review as page update</SubmitButton></form>}
            {i.kind === "gmb" && <><form action={approveDraft} className={bad ? "w-full" : ""}>{hid(i.id)}<RuleProblems hits={bad} accept /><SubmitButton className="btn-primary btn-sm" pendingText="Approving…">Approve</SubmitButton></form><CopyText text={text} label="Copy posts" /><a href="https://business.google.com/" target="_blank" rel="noreferrer" className="btn btn-sm">Open Google Business <OutArrow /></a></>}
            {i.kind === "technical" && <form action={approveDraft}>{hid(i.id)}<SubmitButton className="btn-primary btn-sm" pendingText="Approving…">Approve</SubmitButton></form>}
            {i.kind === "page" && <form action={approveDraft} className={bad ? "w-full" : ""}>{hid(i.id)}<RuleProblems hits={bad} accept /><SubmitButton className="btn-primary btn-sm" permission="publish_content" pendingText="Sending…">Send as website draft</SubmitButton></form>}
            {i.source === "idea" && <form action={rejectDraft}>{hid(i.id)}<SubmitButton className="btn btn-sm" pendingText="…">Reject</SubmitButton></form>}
            {!facts && <Link href={editHref(k.href, i)} className="btn btn-sm">{k.edit}</Link>}
          </div>
          {k.then && <p className="text-sm text-slate-500">{k.then}</p>}
        </div>;
      })}
    </div></Card>}
    {!google && client && <p className="text-sm text-slate-500">What the autopilot may prepare and approve: <Link href={`/clients/${client.id}/edit#autopilot`} className="link">SEO autopilot settings</Link></p>}
  </>;
}
