import Link from "@/components/client-link";
import type { Client, ContentIdea } from "@/lib/db";
import { approveDraft, rejectDraft } from "@/app/(app)/approvals/actions";
import { saveLocalPage, trackProfileLink, writeLocalPage } from "@/app/(app)/local/profile-actions/actions";
import { localPagesReport, localPageText, type LocalPageData } from "@/lib/local-pages";
import { num } from "@/lib/format";
import { CopyText } from "./channel-tools";
import { SubmitButton } from "./client-widgets";
import { OutArrow } from "./move-arrow";
import { Can } from "./permissions";
import { Badge, Card, Field } from "./ui";

const more = "cursor-pointer text-sm font-medium text-blue-700";
const path = (u: string) => u.replace(/^https?:\/\/[^/]+/, "") || "/";

/** Local → Pages: which branch or city has its own page on the website, and a draft for the ones that don't. */
export async function LocalPages({ client: c }: { client: Client }) {
  const r = await localPagesReport(c), back = `/local?${new URLSearchParams({ client: c.id, part: "pages" })}`;
  if (!r.branches.length && !r.cities.length) return <Card className="mb-6"><p className="text-sm text-slate-600">Link {c.name}&apos;s Google Business Profile in <Link href={`/clients/${c.id}/edit#lead-sources`} className="link">Client setup → Leads & listings</Link> to see which branches have a page.</p></Card>;

  const write = (o: { location?: string; city?: string }, again = false) => <Can permission="edit_content"><details className="mt-3"><summary className={more}>{again ? "Write it again" : "Draft a page"}</summary><form action={writeLocalPage} className="mt-3 space-y-3">
    <input type="hidden" name="clientId" value={c.id} />{o.location && <input type="hidden" name="location" value={o.location} />}{o.city && <input type="hidden" name="city" value={o.city} />}
    <Field label={o.city ? "What do you really do in this city?" : "What is special about this branch?"}><textarea name="notes" rows={3} maxLength={3000} required={!!o.city} minLength={o.city ? 40 : undefined} className="input" placeholder={o.city ? "Jobs done there, areas covered, pickup or visits, how fast" : "Landmarks, parking, team, brands handled, common repairs"} /></Field>
    <p className="text-xs text-slate-500">{o.city ? "Needed: a page without real local facts is a copy, and Google treats copies as spam." : "Address, phone, hours and the map link come from the Google profile."}</p>
    <SubmitButton permission="edit_content" className="btn-primary btn-sm" pendingText="Writing, about a minute…">Write the page</SubmitButton></form></details></Can>;

  const draft = (i: ContentIdea) => {
    const d = i.data as unknown as LocalPageData & { sentTo?: { url: string } }, hid = <><input type="hidden" name="id" value={i.id} /><input type="hidden" name="back" value={back} /></>;
    if (i.status === "approved") return <p className="mt-2 text-sm text-slate-600">On the website as a draft. {d.sentTo && <a href={d.sentTo.url} target="_blank" rel="noreferrer" className="link">Open it, add photos and publish <OutArrow /></a>}</p>;
    return <div className="mt-3 rounded-xl border border-slate-200 p-4">
      <p className="text-sm font-semibold text-slate-900">{i.title}</p>
      {d.photos?.length > 0 && <p className="mt-1 text-sm text-slate-600">Photos to take: {d.photos.join("; ")}.</p>}
      <details className="mt-3"><summary className={more}>Read and edit</summary><form action={saveLocalPage} className="mt-3 space-y-3">
        <input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="id" value={i.id} />
        <Field label="Page title"><input name="title" required maxLength={180} defaultValue={i.title} className="input" /></Field>
        <Field label="Page text"><textarea name="article" required rows={16} defaultValue={d.article} className="input" /></Field>
        {d.details && <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700"><p className="mb-1 text-xs font-medium text-slate-500">Added below the text, from the Google profile</p><p className="whitespace-pre-line break-words">{d.details.replace(/[#*]+ ?/g, "").replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1")}</p></div>}
        <Field label="Title in Google"><input name="seoTitle" maxLength={90} defaultValue={d.seoTitle} className="input" /></Field>
        <Field label="Description in Google"><textarea name="metaDescription" rows={2} maxLength={200} defaultValue={d.metaDescription} className="input" /></Field>
        <SubmitButton permission="edit_content" className="btn btn-sm" pendingText="Saving…">Save changes</SubmitButton></form></details>
      <div className="mt-4 flex flex-wrap gap-2">
        <form action={approveDraft}>{hid}<SubmitButton permission="publish_content" className="btn-primary btn-sm" pendingText="Sending…">Send as website draft</SubmitButton></form>
        <CopyText text={localPageText(i)} label="Copy page" />
        <form action={rejectDraft}>{hid}<SubmitButton permission="edit_content" className="btn btn-sm" pendingText="…">Discard</SubmitButton></form>
      </div>
    </div>;
  };

  return <>
    {!r.pagesKnown && <div className="mb-6 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">The website&apos;s pages haven&apos;t been read yet, so a page may exist that isn&apos;t shown here. They are read from the sitemap with the daily update.</div>}
    {r.branches.length > 0 && <Card title="Branch pages" className="mb-6" padded={false}><ul className="divide-y divide-slate-100">{r.branches.map((b) => <li key={b.location} className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-2"><span className="min-w-0 text-sm font-semibold text-slate-900">{b.label}</span><Badge tone={b.state === "linked" ? "green" : b.state === "missing" ? "red" : "amber"}>{{ linked: "Has a page", exists: "Not linked on Google", shared: "Shares a page", missing: "No page" }[b.state]}</Badge></div>
      {b.page && <a href={b.page} target="_blank" rel="noreferrer" className="link mt-1 block break-all text-sm">{path(b.page)}</a>}
      {b.state === "exists" && <form action={trackProfileLink} className="mt-3"><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="location" value={b.location} /><input type="hidden" name="page" value={b.page!} /><p className="mb-2 text-sm text-slate-600">If this page is about this branch, link the Google profile to it.</p><SubmitButton permission="edit_content" className="btn btn-sm" pendingText="Saving…">Link the profile to it</SubmitButton></form>}
      {b.state === "shared" && <p className="mt-1 text-sm text-slate-600">Another branch links to the same page. Each branch does better with its own.</p>}
      {b.draft && b.state !== "linked" ? draft(b.draft) : null}
      {(b.state === "missing" || b.state === "shared") && b.draft?.status !== "approved" && write({ location: b.location }, !!b.draft)}
    </li>)}</ul></Card>}
    {r.cities.length > 0 && <Card title="Cities people search for" className="mb-6" padded={false}><ul className="divide-y divide-slate-100">{r.cities.map((x) => <li key={x.city} className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-2"><span className="min-w-0"><span className="block text-sm font-semibold text-slate-900">{x.city}</span><span className="text-sm text-slate-600">Shown {num(x.searches)} times in Google in 90 days</span></span><Badge tone={x.page ? "green" : "amber"}>{x.page ? "Has a page" : "No page"}</Badge></div>
      {x.page && <a href={x.page} target="_blank" rel="noreferrer" className="link mt-1 block break-all text-sm">{path(x.page)}</a>}
      {!x.page && x.draft && draft(x.draft)}
      {!x.page && x.draft?.status !== "approved" && write({ city: x.city }, !!x.draft)}
    </li>)}</ul></Card>}
  </>;
}
