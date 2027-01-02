import { OutArrow } from "./move-arrow";
import Link from "./client-link";
import type { Client } from "@/lib/db";
import type { PageFacts } from "@/lib/page-workbench";
import { checksLine, pagePath, type PageCheck, type CheckTone } from "@/lib/page-workbench-rules";
import { crawlVerdict, CRAWL } from "@/lib/crawl-math";
import { REASONS, stateWord, type Reason } from "@/lib/index-coverage-math";
import { FIELDS } from "@/lib/onpage/fields";
import { canPropose } from "@/lib/onpage/proposals";
import { NOT_SHOWING, TOO_LITTLE } from "@/lib/seo-number-rules";
import { inspectUrl } from "@/lib/seo-sop";
import { prettyDate } from "@/lib/dates";
import { proposeManualChange, sendIssueToApprovals } from "@/app/(app)/onpage/actions";
import { checkOneUrl } from "@/app/(app)/seo/index-actions/actions";
import { sendLinksToApprovals } from "@/app/(app)/seo/link-actions/actions";
import { AddLink } from "./add-link";
import { STATUS } from "./onpage";
import { Badge, Delta, Fold, Table } from "./ui";
import { Select } from "./select";
import { SubmitButton } from "./client-widgets";
import { Can } from "./permissions";

const TONE: Record<CheckTone, "red" | "amber" | "gray" | "green"> = { bad: "red", warn: "amber", info: "gray", ok: "green" };
const WORD: Record<CheckTone, string> = { bad: "Fix", warn: "Check", info: "Note", ok: "OK" };
const DRAFT = { title: "Write a new title", meta: "Write a new description", h1: "Write a new heading", canonical: "Change it" } as const;
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
type Part = { c: Client; page: string; here: string; w: PageFacts };

/** Title, description, heading and main address, each with a form for the new text. */
export function ChecksFold({ c, page, here, w, checks, pages }: Part & { checks: PageCheck[]; pages: string[] }) {
  const f = w.page, now: Record<string, string> = { title: f?.title ?? "", meta: f?.description ?? "", h1: f?.h1 ?? "", canonical: f?.canonical ?? "" };
  const hidden = <><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="url" value={page} /><input type="hidden" name="back" value={here} /><input type="hidden" name="reason" value="Page workbench" /></>;
  const form = (k: PageCheck) => {
    const field = k.fix!;
    if (field === "noindex") return <form action={proposeManualChange} className="mt-2">{hidden}<input type="hidden" name="field" value="noindex" /><input type="hidden" name="current" value="noindex" /><input type="hidden" name="after" value="index" /><SubmitButton className="btn btn-sm">Draft: let Google show it</SubmitButton></form>;
    if (field === "redirect") return <form action={proposeManualChange} className="mt-3 flex flex-wrap items-end gap-2">{hidden}<input type="hidden" name="field" value="redirect" /><input type="hidden" name="from" value={page} />
      <div className="min-w-[16rem] flex-1"><label htmlFor="send-to" className="mb-1 block text-xs font-medium text-slate-600">Send its visitors to</label><Select id="send-to" name="after" required searchable allowCustom searchPlaceholder="Search pages or paste an address" menuLabel="Page" defaultValue="" className="input w-full"><option value="">Choose a page</option>{pages.filter((p) => p !== page).map((p) => <option key={p} value={p}>{pagePath(p)}</option>)}</Select></div>
      <SubmitButton className="btn">Save as draft</SubmitButton></form>;
    return <details className="pw-draft"><summary>{DRAFT[field]}</summary>
      <form action={proposeManualChange} className="mt-2 space-y-2">
        {hidden}<input type="hidden" name="field" value={field} />{now[field] && <input type="hidden" name="current" value={now[field]} />}
        {field === "meta" ? <textarea name="after" aria-label="New description" defaultValue={now.meta} maxLength={FIELDS.meta.max} rows={3} className="input w-full text-sm" required />
          : <input name="after" aria-label={field === "title" ? "New title" : field === "h1" ? "New heading" : "Main address"} defaultValue={field === "canonical" ? (k.tone === "bad" ? page : now.canonical || page) : now[field]} maxLength={FIELDS[field].max} className="input w-full text-sm" required />}
        <small className="field-note is-row">{field === "canonical" ? "One full page address. Usually the address of this page itself." : `The full new text, up to ${FIELDS[field].max} characters. It waits in Approvals first.`}</small>
        <div className="flex flex-wrap items-center gap-3"><SubmitButton className="btn btn-sm">Save as draft</SubmitButton>
          {(field === "title" || field === "meta") && <Link href={`/seo/ctr-rewriter?${new URLSearchParams({ client: c.id, page })}`} className="link text-xs">Or choose from three written by AI <OutArrow /></Link>}</div>
      </form></details>;
  };
  const since = (k: PageCheck) => w.changedSince[k.key as keyof typeof w.changedSince];
  return <Fold id="page-checks" title="Title, description and heading" hint={checksLine(checks)}>
    {!checks.length ? <p className="text-sm text-slate-600">The Hub hasn&apos;t opened this page yet. <a href="#in-google" className="link">Check it now</a>; nothing on the website changes.</p> : <>
      <ul className="pw-checks">{checks.map((k) => <li key={k.key} className="pw-check">
        <div className="flex flex-wrap items-baseline gap-2"><Badge tone={TONE[k.tone]}>{WORD[k.tone]}</Badge><strong className="text-sm">{k.label}</strong><span className="text-sm text-slate-600">{k.text}{since(k) && ` Changed by the Hub on ${prettyDate(since(k)!)}.`}</span></div>
        {k.key !== "canonical" && now[k.key] && <p className="pw-value">{now[k.key]}</p>}
        {k.fix && <Can permission="edit_content">{form(k)}</Can>}
      </li>)}</ul>
      {w.index?.crawledAt && <p className="mt-3 text-xs text-slate-500">Page read on {prettyDate(w.index.crawledAt)}.</p>}
    </>}
  </Fold>;
}

/** Is it in Google, since when, and what stands in the way. */
export function GoogleFold({ c, page, here, w }: Part) {
  const x = w.index, v = x ? crawlVerdict(x.url, x.crawl) : null, why = x?.reason && x.state !== "indexed" ? REASONS[x.reason as Reason] : null, inspect = inspectUrl(c, page);
  return <Fold id="in-google" title="In Google" hint={x ? [stateWord("google", x.state), x.lastCrawl && `last visit ${prettyDate(x.lastCrawl)}`].filter(Boolean).join(" · ") : "Not checked yet"}>
    {x && <dl className="pw-facts">
      <dt>Google</dt><dd><Badge tone={x.state === "indexed" ? "green" : x.state === "not_indexed" ? "red" : "gray"}>{stateWord("google", x.state)}</Badge>{(why || (x.reason && x.state !== "indexed")) && <p className="mt-1 text-sm"><strong>{why?.label ?? x.reason}</strong>{why && <>. {why.advice}</>}</p>}</dd>
      {x.googleCanonical && x.googleCanonical !== page && <><dt>Google shows instead</dt><dd className="break-all text-sm">{x.googleCanonical}</dd></>}
      <dt>Google&apos;s last visit</dt><dd className="text-sm">{x.lastCrawl ? prettyDate(x.lastCrawl) : "Not known"}</dd>
      <dt>Bing</dt><dd className="text-sm">{stateWord("bing", x.bingState)}</dd>
      <dt>In the sitemap</dt><dd className="text-sm">{x.inSitemap ? "Yes" : "No. Google finds pages in the sitemap sooner."}</dd>
      <dt>The Hub&apos;s own visit</dt><dd className="text-sm">{v ? CRAWL[v].label : "Not yet"}{x.crawledAt && ` · ${prettyDate(x.crawledAt)}`}</dd>
    </dl>}
    <div className={x ? "mt-4 flex flex-wrap items-center gap-3" : "flex flex-wrap items-center gap-3"}>
      <Can permission="edit_content"><form action={checkOneUrl}><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="url" value={page} /><input type="hidden" name="back" value={here} /><SubmitButton className="btn btn-sm" pendingText="Checking…">{x ? "Check again" : "Check now"}</SubmitButton></form></Can>
      {inspect && <a href={inspect} target="_blank" rel="noreferrer" className="link text-sm">Ask Google to read it <OutArrow /></a>}
      <span className="text-xs text-slate-500">{x?.checkedAt ? `Google and Bing asked on ${prettyDate(x.checkedAt)}.` : "Asks Google and Bing and opens the page. Nothing on the website changes."}</span>
    </div>
  </Fold>;
}

/** Links the scan found words for, and a link by hand. */
export function LinksFold({ c, page, here, w, pages, link }: Part & { pages: string[]; link?: { words?: string; target?: string } }) {
  const all = [...w.linksIn.map((l) => ({ l, to: false })), ...w.linksOut.map((l) => ({ l, to: true }))], shown = all.slice(0, 12), scan = `/seo/internal-links?client=${c.id}`;
  return <Fold id="page-links" title="Links" open={Boolean(link?.words)} hint={all.length ? many(all.length, "link to add", "links to add") : w.linkScanAt ? `Nothing to add in the scan of ${prettyDate(w.linkScanAt)}` : "Site not scanned yet"}>
    {!w.linkScanAt ? <p className="text-sm text-slate-600"><Link href={scan} className="link">Scan the site</Link> to find pages that should link here.</p>
      : !all.length ? <p className="text-sm text-slate-600">The last scan found no words on other pages that could link here, and none here that could link to another page.</p>
      : <form action={sendLinksToApprovals} className="space-y-3">
        <input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="back" value={here} />
        {shown.map(({ l, to }) => <label key={l.id} className="flex items-start gap-3 text-sm">
          <input type="checkbox" name="link" value={l.id} className="mt-1" />
          <span>{to ? <>Link “{l.anchor}” on this page to <strong>{pagePath(l.target)}</strong></> : <>Link “{l.anchor}” on <strong>{pagePath(l.source)}</strong> to this page</>}<span className="block text-xs text-slate-500">{l.why}</span></span>
        </label>)}
        <div className="flex flex-wrap items-center gap-3"><Can permission="edit_content"><SubmitButton className="btn btn-sm">Send ticked links to Approvals</SubmitButton></Can>{all.length > shown.length && <Link href={scan} className="link text-sm">See all {all.length}</Link>}</div>
      </form>}
    <div className="mt-4"><AddLink key={`${link?.words ?? ""}|${link?.target ?? ""}`} clientId={c.id} pages={pages} source={page} words={link?.words} target={link?.target} open={Boolean(link?.words)} back={here} /></div>
  </Fold>;
}

/** What the site scan found here. The Hub drafts the fix where it can; the rest says where to read how. */
export function ProblemsFold({ c, here, w }: Part) {
  return !w.issues.length ? null : <Fold id="page-problems" title="Problems found" hint={String(w.issues.length)}>
    <ul className="divide-y divide-slate-100">{w.issues.map((i) => <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"><span className="text-sm"><Badge tone={i.severity === "high" ? "red" : i.severity === "medium" ? "amber" : "gray"}>{i.severity}</Badge> {i.title}</span>
      {canPropose(i) ? <Can permission="edit_content"><form action={sendIssueToApprovals}><input type="hidden" name="id" value={i.id} /><input type="hidden" name="back" value={here} /><SubmitButton className="btn btn-sm" pendingText="Drafting…">{i.kind === "images_no_alt" ? "Draft the descriptions" : "Draft the fix"}</SubmitButton></form></Can> : <Link href={`/seo/technical?client=${c.id}#issues`} className="link text-sm">How to fix it</Link>}</li>)}</ul>
  </Fold>;
}

/** The keywords someone chose to follow, with the change over the last days, so a fix can be judged. */
export function TrackedFold({ c, w }: Part) {
  const list = w.keywords, first = list[0];
  return !list.length ? null : <Fold title="Keywords you follow" hint={`${list.length} · first: “${first.keyword}”${first.current !== null ? ` at position ${first.current.toFixed(1)}` : ""}`}>
    <div className="num-stack"><Table stack head={["Keyword", "Position", "Change", "Clicks"]} align={["left", "right", "right", "right"]}>{list.map((k) => <tr key={k.id}>
      <td>{k.main && "★ "}{k.keyword}</td>
      <td data-label="Position" className="text-right tabular-nums">{k.current !== null ? k.current.toFixed(1) : k.state === "few" ? TOO_LITTLE : NOT_SHOWING}</td>
      <td data-label="Change" className="text-right tabular-nums">{k.current !== null && k.change !== null ? <Delta cur={k.current} prev={k.current + k.change} places /> : "–"}</td>
      <td data-label="Clicks" className="text-right tabular-nums">{k.clicks}</td>
    </tr>)}</Table></div>
    <p className="mt-3 text-xs text-slate-500">Last 7 days, against the 7 days before. <Link href={`/seo/rankings?client=${c.id}`} className="link">All rankings</Link></p>
  </Fold>;
}

/** What was changed, drafted or refused on this page, newest first. */
export function ChangesFold({ c, w }: Part) {
  const rows = [
    ...w.changes.map((x) => ({ id: x.id, at: (x.status === "rolled_back" ? x.rolledBackAt : x.appliedAt) ?? x.createdAt, what: FIELDS[x.field]?.label ?? x.field, text: ["content", "schema", "site_file"].includes(x.field) ? "" : x.after, ...STATUS[x.status], href: ["draft", "failed"].includes(x.status) ? `/inbox?tab=website&client=${c.id}` : null })),
    ...w.drafts.map((d) => ({ id: d.id, at: d.createdAt, what: "Refreshed text", text: "", label: d.waits ? "Written, not sent yet" : d.status === "dismissed" ? "Dismissed" : "Sent to Approvals", tone: d.waits ? "amber" as const : "gray" as const, href: d.waits ? `/seo/content-refresh?client=${c.id}#refresh-drafts` : null })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
  const waits = rows.filter((r) => r.href).length;
  return !rows.length ? null : <Fold title="Drafts and changes" hint={[waits && `${many(waits, "waits", "wait")} for you`, `last: ${rows[0].what}, ${prettyDate(rows[0].at)}`].filter(Boolean).join(" · ")}>
    <ul className="divide-y divide-slate-100">{rows.slice(0, 10).map((r) => <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2.5 text-sm first:pt-0"><Badge tone={r.tone}>{r.label}</Badge><strong>{r.what}</strong><span className="min-w-0 flex-1 basis-48 truncate text-slate-600">{r.text}</span><span className="text-xs text-slate-500">{prettyDate(r.at)}</span>{r.href && <Link href={r.href} className="link text-xs">Review</Link>}</li>)}</ul>
    <p className="mt-3 text-sm"><Link href={`/seo/changes?client=${c.id}`} className="link">All changes for {c.name}</Link></p>
  </Fold>;
}
