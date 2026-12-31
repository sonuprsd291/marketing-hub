import { OutArrow } from "./move-arrow";
import Link from "./client-link";
import type { Client } from "@/lib/db";
import { pageWorkbench } from "@/lib/page-workbench";
import { snippetChecks, ctrCheck, pagePath, type PageCheck, type CheckTone } from "@/lib/page-workbench-rules";
import { crawlVerdict, CRAWL } from "@/lib/crawl-math";
import { REASONS, stateWord, type Reason } from "@/lib/index-coverage-math";
import { FIELDS } from "@/lib/onpage/fields";
import { prettyDate } from "@/lib/dates";
import { proposeManualChange, sendIssueToApprovals } from "@/app/(app)/onpage/actions";
import { checkOneUrl } from "@/app/(app)/seo/index-actions/actions";
import { sendLinksToApprovals } from "@/app/(app)/seo/link-actions/actions";
import { AddLink } from "./add-link";
import { Card, Badge } from "./ui";
import { SubmitButton } from "./client-widgets";
import { Can } from "./permissions";

const TONE: Record<CheckTone, "red" | "amber" | "gray" | "green"> = { bad: "red", warn: "amber", info: "gray", ok: "green" };
const WORD: Record<CheckTone, string> = { bad: "Fix", warn: "Check", info: "Note", ok: "OK" };

/** The page workbench sections: snippet and page check, index status, links, open problems and tracked keywords. Every fix is a draft for approval. */
export async function PageWorkbench({ c, page, here, evidence, pages, link }: { c: Client; page: string; here: string; /** Live pages, for adding a link by hand. */ pages: string[]; link?: { words?: string; target?: string }; evidence: { clicks: number; impressions: number; position: number } | null }) {
  const w = await pageWorkbench(c, page);
  const crawl = w.index?.crawl ?? null;
  const checks = snippetChecks(page, crawl);
  const ctr = ctrCheck(evidence ?? (w.stats ? { clicks: w.stats.clicks, impressions: w.stats.impressions, position: w.stats.position } : null));
  const current: Record<string, string> = { title: crawl?.title ?? "", meta: crawl?.description ?? "", h1: crawl?.h1 ?? "", canonical: crawl?.canonical || page };
  const known: Record<string, string> = { ...current, canonical: crawl?.canonical ?? "" }; // what the last page check saw (no made-up canonical)
  const hidden = <><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="url" value={page} /><input type="hidden" name="back" value={here} /></>;
  const draft = (field: "title" | "meta" | "h1" | "canonical") => <Can permission="edit_content"><details className="pw-draft">
    <summary>Draft a new {FIELDS[field].label.replace(/^Canonical URL$/, "canonical address")}</summary>
    <form action={proposeManualChange} className="mt-2 space-y-2">
      {hidden}<input type="hidden" name="field" value={field} /><input type="hidden" name="reason" value="Page workbench" />{known[field] ? <input type="hidden" name="current" value={known[field]} /> : null}
      {field === "meta" ? <textarea name="after" defaultValue={current[field]} maxLength={FIELDS[field].max} rows={3} className="input w-full text-sm" required /> : <input name="after" defaultValue={current[field]} maxLength={FIELDS[field].max} className="input w-full text-sm" required />}
      <small className="field-note is-row">{field === "canonical" ? "One full page address." : `The full new text, up to ${FIELDS[field].max} characters.`}</small>
      <div className="flex flex-wrap items-center gap-2"><SubmitButton className="btn btn-sm">Save as draft</SubmitButton>
        {(field === "title" || field === "meta") && <Link href={`/seo/ctr-rewriter?${new URLSearchParams({ client: c.id, page })}`} className="text-xs text-blue-700">Or get 3 AI options from your searches <OutArrow /></Link>}
        <span className="text-xs text-slate-500">Goes to Approvals. Nothing changes on the site until someone approves it.</span></div>
    </form>
  </details></Can>;
  const row = (k: PageCheck) => <li key={k.key} className="pw-check">
    <div className="flex flex-wrap items-baseline gap-2"><Badge tone={TONE[k.tone]}>{WORD[k.tone]}</Badge><strong className="text-sm">{k.label}</strong><span className="text-sm text-slate-600">{k.text}</span></div>
    {k.key in current && k.key !== "canonical" && current[k.key] && <p className="pw-value">{current[k.key]}</p>}
    {k.key === "canonical" && crawl?.canonical && <p className="pw-value">{crawl.canonical}</p>}
    {k.fix && k.fix !== "index" && draft(k.fix)}
  </li>;
  const v = w.index ? crawlVerdict(w.index.url, w.index.crawl) : null;
  const alt = w.issues.find((i) => i.kind === "images_no_alt");
  const issues = w.issues.filter((i) => i.kind !== "images_no_alt");
  return <div className="pw-grid">
    <Card title="Search snippet & page check" className="pw-span" actions={crawl ? <span className="text-xs text-slate-500">Checked {prettyDate(w.index?.crawledAt ?? null)}</span> : undefined}>
      {checks.length || ctr ? <ul className="pw-checks">{ctr && row(ctr)}{checks.map(row)}</ul>
        : <p className="text-sm text-slate-600">The Hub hasn&apos;t opened this page yet. Use <strong>Check now</strong> under Index status; it reads the title, description, heading and canonical without changing anything.</p>}
    </Card>

    <Card title="Index status" actions={<Can permission="edit_content"><form action={checkOneUrl}><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="url" value={page} /><input type="hidden" name="back" value={here} /><SubmitButton className="btn btn-sm" pendingText="Checking…">Check now</SubmitButton></form></Can>}>
      {w.index ? <dl className="pw-facts">
        <dt>Google</dt><dd><Badge tone={w.index.state === "indexed" ? "green" : w.index.state === "not_indexed" ? "red" : "gray"}>{stateWord("google", w.index.state)}</Badge>{w.index.reason && w.index.state !== "indexed" && <span className="ml-2 text-sm">{REASONS[w.index.reason as Reason]?.label ?? w.index.reason}</span>}</dd>
        {w.index.googleCanonical && <><dt>Google&apos;s canonical</dt><dd className="break-all text-sm">{w.index.googleCanonical === page ? "This page" : w.index.googleCanonical}</dd></>}
        <dt>Google&apos;s last visit</dt><dd className="text-sm">{w.index.lastCrawl ? prettyDate(w.index.lastCrawl) : "Not known"}</dd>
        <dt>Bing</dt><dd className="text-sm">{stateWord("bing", w.index.bingState)}</dd>
        <dt>In sitemap</dt><dd className="text-sm">{w.index.inSitemap ? "Yes" : "No"}</dd>
        <dt>Page check</dt><dd className="text-sm">{v ? CRAWL[v].label : "Not run yet"}</dd>
        <dt>Checked</dt><dd className="text-sm">{w.index.checkedAt ? prettyDate(w.index.checkedAt) : "Never"}</dd>
      </dl> : <p className="text-sm text-slate-600">This page isn&apos;t in the index coverage list yet. <strong>Check now</strong> asks Google and Bing and adds it. Read-only: nothing on the website changes.</p>}
    </Card>

    <Card title="Internal links" actions={<Link href={`/seo/internal-links?client=${c.id}`} className="link text-xs">All link ideas</Link>}>
      {!w.linkScanAt ? <p className="text-sm text-slate-600">No link scan yet. <Link href={`/seo/internal-links?client=${c.id}`} className="link">Scan the site</Link> to find pages that should link here.</p>
        : w.linksIn.length + w.linksOut.length === 0 ? <p className="text-sm text-slate-600">No open link ideas for this page (scan of {prettyDate(w.linkScanAt)}).</p>
        : <form action={sendLinksToApprovals} className="space-y-2">
          <input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="back" value={here} />
          {[...w.linksIn.map((l) => ({ l, dir: "in" as const })), ...w.linksOut.map((l) => ({ l, dir: "out" as const }))].slice(0, 12).map(({ l, dir }) => <label key={l.id} className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="link" value={l.id} className="mt-1" />
            <span>{dir === "in" ? <>Link <strong>here</strong> from {pagePath(l.source)}</> : <>Link to {pagePath(l.target)}</>} with “{l.anchor}”<span className="block text-xs text-slate-500">{l.why}</span></span>
          </label>)}
          <Can permission="edit_content"><SubmitButton className="btn btn-sm">Send ticked links as drafts</SubmitButton></Can>
        </form>}
      <div className="mt-4"><AddLink key={`${link?.words ?? ""}|${link?.target ?? ""}`} clientId={c.id} pages={pages} source={page} words={link?.words} target={link?.target} open={Boolean(link?.words)} back={here} /></div>
    </Card>

    {(issues.length > 0 || alt) && <Card title="Problems found on this page" className="pw-span">
      <ul className="space-y-2">
        {alt && <li className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm"><Badge tone="amber">Image alt text</Badge> {alt.title}</span><Can permission="edit_content"><form action={sendIssueToApprovals}><input type="hidden" name="id" value={alt.id} /><input type="hidden" name="back" value={here} /><SubmitButton className="btn btn-sm" pendingText="Writing alt text…">Draft alt text</SubmitButton></form></Can></li>}
        {issues.map((i) => <li key={i.id} className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm"><Badge tone={i.severity === "high" ? "red" : i.severity === "medium" ? "amber" : "gray"}>{i.severity}</Badge> {i.title}</span><Can permission="edit_content"><form action={sendIssueToApprovals}><input type="hidden" name="id" value={i.id} /><input type="hidden" name="back" value={here} /><SubmitButton className="btn btn-sm" pendingText="Drafting…">Draft fix</SubmitButton></form></Can></li>)}
      </ul>
      <p className="mt-3 text-xs text-slate-500">Drafts go to Approvals. Problems that need a person become manual tasks.</p>
    </Card>}

    {w.keywords.length > 0 && <Card title={`Tracked keywords this page ranks for · ${w.keywords.length}`} className="pw-span" actions={<Link href={`/seo/rankings?client=${c.id}`} className="link text-xs">Rankings</Link>}>
      <ul className="space-y-1 text-sm">{w.keywords.map((k) => <li key={k.id}>{k.main && "★ "}<strong>{k.keyword}</strong> · position {k.current != null ? k.current.toFixed(1) : "–"}{k.change ? <span className={k.change > 0 ? "trend-good" : "trend-bad"}> ({k.change > 0 ? "up" : "down"} {Math.abs(k.change).toFixed(1)})</span> : null}{k.best != null && <> · best {k.best}</>} · {k.clicks} clicks</li>)}</ul>
    </Card>}
  </div>;
}
