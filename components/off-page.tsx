import Link from "@/components/client-link";
import { ChooseClient } from "@/components/choose-client";
import { PageHeader, Card, Table, Empty, Badge, Flash, Fold, Field } from "@/components/ui";
import { Select } from "@/components/select";
import { SubmitButton } from "@/components/client-widgets";
import { Can } from "@/components/permissions";
import { CopyText } from "@/components/channel-tools";
import { CopyDraft } from "@/components/copy-draft";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { requireUser } from "@/lib/auth";
import { prettyDate } from "@/lib/dates";
import { SEO_PAGE } from "@/lib/seo-pages";
import { offpageCounts, offpageList } from "@/lib/offpage";
import { LINK_STATE, SITE_TYPE_HELP, SITE_TYPE_LABEL, SKIP_REASONS, draftHtml, isLost, splitToday, type SkipReason } from "@/lib/offpage-rules";
import type { Client, OffpageLink } from "@/lib/db";
import * as A from "@/app/(app)/seo/offpage-actions/actions";

const path = (u: string | null) => { if (!u) return ""; try { const x = new URL(u); return x.pathname === "/" ? "Home page" : decodeURIComponent(x.pathname); } catch { return u; } };
const out = { target: "_blank", rel: "noreferrer", className: "link" } as const;
const Ids = ({ c, r }: { c: Client; r?: OffpageLink }) => <><input type="hidden" name="clientId" value={c.id} />{r && <input type="hidden" name="id" value={r.id} />}</>;

function Draft({ r }: { r: OffpageLink }) {
  const d = r.draft!, verify = /\[VERIFY/i.test(`${d.title} ${d.short ?? ""} ${d.body} ${d.message ?? ""}`);
  return <Fold title="Text to post" hint={d.title}>
    <div className="space-y-4 text-sm">
      {verify && <p role="note" className="text-amber-700">Some facts are missing. Replace each [VERIFY] before you post.</p>}
      {d.message && <div><div className="mb-1 flex items-center justify-between gap-2"><strong>Message to the site</strong><CopyText text={d.message} /></div><p className="whitespace-pre-line text-slate-700">{d.message}</p></div>}
      <div><div className="mb-1 flex items-center justify-between gap-2"><strong>{r.type === "directory" ? "Business name and line" : "Title"}</strong><CopyText text={d.title} /></div><p className="text-slate-700">{d.title}</p></div>
      {d.short && <div><div className="mb-1 flex items-center justify-between gap-2"><strong>Short description</strong><CopyText text={d.short} /></div><p className="text-slate-700">{d.short}</p></div>}
      <div><div className="mb-1 flex items-center justify-between gap-2"><strong>{r.type === "directory" ? "Full description" : "Article"}</strong>{r.type === "directory" ? <CopyText text={d.body} /> : <CopyDraft html={draftHtml(d.body)} text={d.body} />}</div><p className="whitespace-pre-line text-slate-700">{d.body}</p></div>
    </div>
  </Fold>;
}

function Job({ c, r }: { c: Client; r: OffpageLink }) {
  return <Card>
    <div className="space-y-4">
      <div><div className="flex flex-wrap items-center gap-2"><a href={r.foundUrl ?? `https://${r.domain}`} {...out} className="link text-base font-semibold">{r.domain}</a><Badge tone="blue">{SITE_TYPE_LABEL[r.type]}</Badge></div>
        <p className="mt-1 text-sm text-slate-600">{r.why} {SITE_TYPE_HELP[r.type]}</p></div>
      {r.targetUrl && <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div><dt className="label">Link to this page</dt><dd className="flex flex-wrap items-center gap-2"><a href={r.targetUrl} {...out}>{path(r.targetUrl)}</a><CopyText text={r.targetUrl} /></dd></div>
        {r.anchor && <div><dt className="label">{r.type === "directory" ? "Business name" : "Words to link"}</dt><dd className="flex flex-wrap items-center gap-2"><span>{r.anchor}</span><CopyText text={r.anchor} /></dd></div>}
      </dl>}
      {r.draft && <Draft r={r} />}
      <Can permission="edit_content">
        <form action={A.saveLink} className="flex flex-wrap items-end gap-2"><Ids c={c} r={r} />
          <div className="min-w-60 flex-1"><Field label="Link to the live page" hint="The page on the other site, once your post is live."><input name="liveUrl" type="url" required maxLength={1000} placeholder={`https://${r.domain}/…`} className="input" /></Field></div>
          <SubmitButton className="btn-primary" pendingText="Checking the link…">Save link</SubmitButton></form>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <form action={A.writeOne}><Ids c={c} r={r} /><SubmitButton className="btn btn-sm" pendingText="Writing…">{r.draft ? "Write again" : "Write the text"}</SubmitButton></form>
          <form action={A.skipOne} className="flex flex-wrap items-center gap-2"><Ids c={c} r={r} />
            <Select name="reason" aria-label={`Why skip ${r.domain}`} required defaultValue="" className="inline-select"><option value="" disabled>Skip because…</option>{Object.entries(SKIP_REASONS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>
            <SubmitButton className="btn btn-sm">Skip</SubmitButton></form>
        </div>
      </Can>
    </div>
  </Card>;
}

function Built({ c, rows }: { c: Client; rows: OffpageLink[] }) {
  return <Table head={["Site", "Linked page", "Built", "Status", ""]} stack>{rows.map((r) => {
    const s = r.state ? LINK_STATE[r.state] : null;
    return <tr key={r.id}>
      <td><a href={r.liveUrl ?? `https://${r.domain}`} {...out}>{r.domain}</a></td>
      <td>{r.targetUrl ? path(r.targetUrl) : "Any page"}{r.anchor && <span className="block text-xs text-slate-500">“{r.anchor}”</span>}</td>
      <td className="whitespace-nowrap">{r.builtOn ? prettyDate(r.builtOn) : "Date not known"}</td>
      <td>{s ? <Badge tone={s.tone}>{s.label}</Badge> : <Badge>Not checked yet</Badge>}<span className="block text-xs text-slate-500">{[s && r.state !== "live" && s.help, r.nofollow && "Nofollow: counts for little in Google.", r.noindex && "Google is told not to index this page."].filter(Boolean).join(" ")}</span></td>
      <td><Can permission="edit_content"><div className="flex flex-wrap justify-end gap-2"><form action={A.checkOne}><Ids c={c} r={r} /><SubmitButton className="btn btn-sm" pendingText="Checking…">Check now</SubmitButton></form>
        <form action={A.putOneBack}><Ids c={c} r={r} /><SubmitButton className="btn btn-sm" confirm={r.source === "logged" ? "Take this link off the list? The team's log keeps it." : "Remove this link? The site goes back on the list, and the link leaves the task's log."}>Remove</SubmitButton></form></div></Can></td>
    </tr>;
  })}</Table>;
}

/** Search > Off-page links: today's sites with the text ready, and every link built so far with its last check. */
export async function OffPage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser(), sp = await searchParams, title = SEO_PAGE["off-page"];
  const c = await findClient(await selectedClientId(sp));
  if (!c) {
    const rows = await offpageCounts();
    return <><PageHeader title={title} description="Sites to get a link from, with the text ready to post." /><ChooseClient path="/seo/off-page" why="Each client has its own list." />
      {rows.length > 0 && <Card title="All clients" className="mt-5" padded={false}><Table head={["Client", "Sites ready", "Built this month", "Links not found"]}>{rows.map((r) => <tr key={r.id}><td><Link href={`/seo/off-page?client=${r.id}`} className="link">{r.name}</Link></td><td>{r.ready}</td><td>{r.built}</td><td>{r.lost ? <Badge tone="red">{r.lost}</Badge> : 0}</td></tr>)}</Table></Card>}</>;
  }
  const d = await offpageList(c, user.userId), { today, next, done } = splitToday(d.jobs, d.target, d.builtToday);
  const blank = today.filter((r) => !r.draft), lost = d.built.filter((r) => isLost(r.state)), ok = d.built.filter((r) => !isLost(r.state)), SHOWN = 200;
  return <>
    <PageHeader title={title} description={`${c.name} · Post each text yourself, then paste the live link. The Hub checks it every week.`}
      actions={<Can permission="edit_content"><form action={A.findMoreSites}><Ids c={c} /><SubmitButton className="btn" pendingText="Looking…">Find more sites</SubmitButton></form></Can>} />
    <Flash sp={sp} />
    {!c.website && <div role="note" className="setup-notice"><span><strong>No website saved</strong> for {c.name}. The list needs it.</span><Link href={`/clients/${c.id}/edit`}>Add it</Link></div>}
    <section aria-labelledby="offpage-today">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div><h2 id="offpage-today" className="text-base font-semibold">Today: {d.builtToday} of {d.target} built</h2>
          <p className="text-sm text-slate-500">{d.task ? <>Target from the task <Link href={`/tasks/${d.task.id}`} className="link">{d.task.title}</Link>. Saved links are logged there.</> : <>No repeating off-page task yet, so the target is {d.target} a day. Saved links go in the client report.</>}</p></div>
        {blank.length > 0 && <Can permission="edit_content"><form action={A.writeToday}><Ids c={c} />{blank.map((r) => <input key={r.id} type="hidden" name="ids" value={r.id} />)}<SubmitButton className="btn-primary" pendingText="Writing… up to two minutes">{blank.length === 1 ? "Write today's text" : `Write all ${blank.length} texts`}</SubmitButton></form></Can>}
      </div>
      {today.length ? <div className="space-y-4">{today.map((r) => <Job key={r.id} c={c} r={r} />)}</div>
        : <Card><Empty title={done ? "Today's links are done" : "No sites on the list yet"}>{done ? "More sites are under “Next” if you have time." : <>Press <strong>Find more sites</strong>. It reads the client&apos;s Google results and links that worked for other clients.</>}</Empty></Card>}
    </section>
    <div className="mt-5 space-y-5">
      {lost.length > 0 && <Card title={`Links not found (${lost.length})`} padded={false}><Built c={c} rows={lost} /></Card>}
      {next.length > 0 && <Fold title={`Next (${next.length})`} hint={next.slice(0, 3).map((r) => r.domain).join(", ")}><div className="space-y-4">{next.map((r) => <Job key={r.id} c={c} r={r} />)}</div></Fold>}
      {ok.length > 0 && <Fold title={`Links built (${ok.length})`} hint={`${ok.filter((r) => r.state === "live").length} live`} padded={false}><Built c={c} rows={ok.slice(0, SHOWN)} />{ok.length > SHOWN && <p className="p-4 text-sm text-slate-500">The newest {SHOWN} are shown.</p>}</Fold>}
      <Can permission="edit_content"><Fold title="Add a site or a link" hint="A site you know, or a link you already built"><div className="grid gap-6 lg:grid-cols-2">
        <form action={A.addOneSite} className="space-y-3"><Ids c={c} /><h3 className="text-sm font-semibold">Add a site to the list</h3>
          <Field label="Site" hint="Its address, or the page where you post."><input name="site" required maxLength={500} placeholder="example.com" className="input" /></Field>
          <Field label="Kind of site"><Select name="type" aria-label="Kind of site" className="input" defaultValue="directory">{Object.entries(SITE_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <SubmitButton className="btn">Add site</SubmitButton></form>
        <form action={A.addBuiltLink} className="space-y-3"><Ids c={c} /><h3 className="text-sm font-semibold">Add a link you already built</h3>
          <Field label="Live page with the link" hint="The page on the other website."><input name="liveUrl" type="url" required maxLength={1000} placeholder="https://…" className="input" /></Field>
          <Field label="Client page it opens" hint="Leave empty for the home page."><input name="targetUrl" type="url" maxLength={1000} placeholder={c.website ?? "https://…"} className="input" /></Field>
          <Field label="Linked words" hint="Optional. As written on the page."><input name="anchor" maxLength={200} placeholder="e.g. paper cups for cafes" className="input" /></Field>
          <SubmitButton className="btn" pendingText="Checking the link…">Save link</SubmitButton></form>
      </div></Fold></Can>
      {d.skipped.length > 0 && <Fold title={`Skipped (${d.skipped.length})`} hint="Put one back if it was a mistake" padded={false}><Table head={["Site", "Why", ""]}>{d.skipped.map((r) => <tr key={r.id}><td>{r.domain}</td><td>{r.skipReason ? SKIP_REASONS[r.skipReason as SkipReason].label : ""}</td><td className="text-right"><form action={A.putOneBack}><Ids c={c} r={r} /><SubmitButton className="btn btn-sm">Put back</SubmitButton></form></td></tr>)}</Table></Fold>}
    </div>
  </>;
}
