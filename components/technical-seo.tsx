import { SEO_PAGE } from "@/lib/seo-pages";
import { and, desc, eq, ne } from "drizzle-orm";
import { ChooseClient } from "@/components/choose-client";
import Link from "@/components/client-link";
import { db, seoIssues, type SeoIssue } from "@/lib/db";
import { findClient, one, selectedClientId, type SP } from "@/lib/queries";
import { getConnections } from "@/lib/site-connections";
import { getBingKey } from "@/lib/service-config";
import { kindAdvice, KIND_LABEL, type IssueImage } from "@/lib/tech-rules";
import { batchWait, FIX_BATCH, nextBatch } from "@/lib/fix-batch-rules";
import { plannedRemovals } from "@/lib/planned-removals";
import { PLANNED_ADVICE, plannedCheck, plannedLabel, removedOnPurpose } from "@/lib/planned-removals-rules";
import { scanLog } from "@/lib/scan-log";
import { scanAgo, scanDays, SCAN_DAYS } from "@/lib/scan-rules";
import { platformOf } from "@/lib/website-type";
import { PageHeader, Card, Badge, Empty, Flash } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { articleToHtml } from "@/lib/article-html";
import { CopyText } from "@/components/channel-tools";
import { scanTechnical, planIssue, draftIssueContent, markIssue, resubmitBing, submitFixedToBing, submitSitemaps, queueFixBatch, planRemovals, unplanRemoval } from "@/app/(app)/seo/technical-actions/actions";
import { fixQueue } from "@/lib/tech-fix-queue";
import { sendIssueToApprovals, sendGroupToApprovals } from "@/app/(app)/onpage/actions";
import { PROPOSABLE, NOT_AUTO, canPropose } from "@/lib/onpage/proposals";
import { Steps, withCurrent } from "@/components/steps";
import { seoChanges } from "@/lib/db";

const SOURCE = { site: "Website", gsc: "Google", bing: "Bing" } as const;
const tone = { high: "red", medium: "amber", low: "gray" } as const;
const path = (u: string) => (u.replace(/^https?:\/\/[^/]+/, "") || "/");

/** The images an issue is about: a small preview, the full address to open, and where it was seen. */
function IssueImages({ detail, perPage }: { detail: unknown; perPage: boolean }) {
  const d = (detail ?? {}) as { files?: IssueImage[]; images?: string[] }, files = d.files ?? [], old = files.length ? [] : d.images ?? [];
  if (!files.length && !old.length) return null;
  return <details className="mt-1 text-xs" open={!perPage}>
    <summary className="cursor-pointer text-gray-600">{perPage ? "Show the images" : "The images"}</summary>
    <ul className="mt-2 space-y-2">
      {files.map((f) => <li key={f.src} className="flex items-start gap-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={f.src} alt="" width={40} height={40} loading="lazy" referrerPolicy="no-referrer" className="h-10 w-10 shrink-0 rounded border border-gray-200 bg-gray-50 object-contain" />
        <span className="min-w-0"><a href={f.src} target="_blank" rel="noreferrer" className="link break-all">{f.src}</a>{!perPage && <span className="block text-gray-500">On {f.pages} page{f.pages === 1 ? "" : "s"}, for example <a href={f.example} target="_blank" rel="noreferrer" className="link break-all">{path(f.example)}</a></span>}</span>
      </li>)}
      {old.map((k) => <li key={k} className="break-all text-gray-600">{k}</li>)}
    </ul>
    {old.length > 0 && <p className="mt-1 text-gray-500">Scan again to see full addresses and previews.</p>}
  </details>;
}

/** The time now (module level so render stays pure). */
const nowMs = () => Date.now();

export async function TechnicalSeo({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const client = await findClient(await selectedClientId(sp));
  if (!client) return <><PageHeader title={SEO_PAGE.technical} description="Google Search Console, Bing Webmaster and website health." /><ChooseClient path="/seo/technical" why="Site problems are checked one website at a time." /></>;
  const [issues, conns, bingKey, log] = await Promise.all([
    db.select().from(seoIssues).where(and(eq(seoIssues.clientId, client.id), ne(seoIssues.status, "ignored"))).orderBy(desc(seoIssues.lastSeen)),
    getConnections(client.id), getBingKey(), scanLog(client.id),
  ]);
  const open = issues.filter((i) => i.status === "open" || i.status === "awaiting_approval");
  const fixed = issues.filter((i) => i.status === "fixed");
  const shopify = conns.some((c) => c.provider === "shopify"), wordpress = conns.some((c) => c.provider === "wordpress");
  const by = new Map<string, SeoIssue[]>();
  for (const i of open) by.set(`${i.source}:${i.kind}`, [...(by.get(`${i.source}:${i.kind}`) ?? []), i]);
  const groups = [...by].sort((a, b) => Math.min(...a[1].map((i) => "high medium low".indexOf(i.severity))) - Math.min(...b[1].map((i) => "high medium low".indexOf(i.severity))) || b[1].length - a[1].length);
  const hid = <input type="hidden" name="clientId" value={client.id} />;
  const queued = new Set(await fixQueue(client.id));
  // Automatic fixes go in small batches of one type; the next one starts when the last is decided.
  const removals = await plannedRemovals(client.id), planned = plannedCheck(removals);
  // A page someone took down on purpose is listed, but no automatic fix starts with it.
  const fixable = (i: (typeof issues)[number]) => i.status === "open" && canPropose(i) && !removedOnPurpose(i, planned);
  const next = nextBatch(issues.filter((i) => fixable(i) && !NOT_AUTO.includes(i.kind)));
  const now = new Date(nowMs()), scanned = Boolean(log.site || log.gsc || log.bing), scanAge = log.site ? scanDays(log.site.at, now) : null;
  const platform = platformOf(client.websiteType, { wordpress, shopify });
  const changes = await db.select({ status: seoChanges.status }).from(seoChanges).where(and(eq(seoChanges.clientId, client.id), eq(seoChanges.source, "technical")));
  const toSend = open.filter(fixable).length;
  const waiting = changes.filter((c) => c.status === "draft" || c.status === "failed").length, wait = batchWait({ queued: queued.size, undecided: changes.filter((c) => c.status === "draft").length }), verifiedN = changes.filter((c) => c.status === "verified").length;
  const steps = withCurrent([
    { title: "Scan", text: "Website, Google and Bing", href: "#scan" },
    { title: "Review issues", text: "Grouped by type, worst first", href: "#issues", count: open.length },
    { title: "Send fixes", text: "AI writes each fix for approval", href: "#issues", count: toSend },
    { title: "Approve", text: "Check before → after in Approvals", href: `/inbox?tab=website&client=${client.id}`, count: waiting },
    { title: "Verified live", text: "Checked on the page, then rescan", href: `/seo/changes?client=${client.id}&status=done`, count: verifiedN || undefined },
  ], [scanned, scanned, scanned && toSend === 0, scanned && toSend === 0 && waiting === 0, scanned && open.length === 0]);
  return (
    <>
      <PageHeader title={SEO_PAGE.technical} description={`${client.name} · Website crawl, Google Search Console and Bing Webmaster in one place. Scans are read-only. Fixes happen only when you press a button, or from Approvals.`}
        actions={<div className="flex flex-wrap gap-2"><Link href={`/seo/missing-images?client=${client.id}`} className="btn">Missing images</Link><form action={scanTechnical}>{hid}<input type="hidden" name="scope" value="all" /><SubmitButton className="btn" pendingText="Scanning… this can take a few minutes">Scan everything</SubmitButton></form>{next.length > 0 && <form action={queueFixBatch}>{hid}<input type="hidden" name="kind" value={next[0].kind} /><SubmitButton className="btn btn-primary" pendingText="Starting…" blockedReason={wait ?? undefined}>Fix the next {next.length}: {KIND_LABEL[next[0].kind] ?? next[0].title}</SubmitButton></form>}</div>} />
      <Flash sp={sp} />
      {next.length > 0 && wait && <p className="mb-3 text-sm text-slate-600">{wait}</p>}
      {scanAge !== null && scanAge > SCAN_DAYS && <div role="note" className="setup-notice"><span><strong>This scan is {scanAge} days old.</strong> Issues you fixed since then still show as open.</span><form action={scanTechnical}>{hid}<input type="hidden" name="scope" value="all" /><SubmitButton className="btn btn-sm" pendingText="Scanning…">Scan now</SubmitButton></form></div>}
      {!log.site && <div role="note" className="setup-notice"><span><strong>{client.website ? "This website has not been scanned." : "No website address is set, so there is nothing to scan."}</strong> {log.failed ? `The last try failed: ${log.failed}` : client.website ? "Problems are unknown until the first scan has run. The Hub also scans every active client once a week." : ""}</span>{!client.website && <Link href={`/clients/${client.id}/edit`} className="btn btn-sm">Open client</Link>}</div>}
      <Steps steps={steps} />
      <div id="scan" className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Card title="Open issues">{scanned ? <><div className="text-2xl font-semibold">{open.length}</div><p className="text-xs text-gray-500">{open.filter((i) => i.severity === "high").length} high priority</p></> : <div className="text-lg font-semibold text-gray-700">Not scanned</div>}</Card>
        <Card title="Fixed (verified)">{scanned ? <><div className="text-2xl font-semibold text-emerald-700">{fixed.length}</div><p className="text-xs text-gray-500">Gone on the latest scan</p></> : <div className="text-lg font-semibold text-gray-700">Not scanned</div>}</Card>
        <Card title="Connections"><div className="flex flex-wrap gap-1.5 text-xs"><Badge tone={client.website ? "green" : "amber"}>Website</Badge><Badge tone={client.gscSiteUrl ? "green" : "amber"}>Search Console</Badge><Badge tone={bingKey ? "green" : "amber"}>Bing</Badge><Badge tone={shopify || wordpress ? "green" : "gray"}>{shopify ? "Shopify" : wordpress ? "WordPress" : "No site login"}</Badge></div></Card>
        <Card title="Last scan"><ul className="space-y-0.5 text-sm">{(["site", "gsc", "bing"] as const).map((k) => { const r = log[k], on = k === "site" ? client.website : k === "gsc" ? client.gscSiteUrl : bingKey; return <li key={k}><span className="text-gray-500">{SOURCE[k]}:</span> {r ? <>{scanAgo(r.at, now)}{r.pages > 0 && k !== "bing" ? ` · ${r.pages} page${r.pages === 1 ? "" : "s"}` : ""}</> : on ? "not scanned" : "not connected"}</li>; })}</ul></Card>
      </div>
      <Card title="Console actions" className="mt-6">
        <div className="flex flex-wrap gap-2">
          {(["site", "google", "bing"] as const).map((s) => <form key={s} action={scanTechnical}>{hid}<input type="hidden" name="scope" value={s} /><SubmitButton className="btn btn-sm" pendingText="Scanning…">Scan {s === "site" ? "website" : s === "google" ? "Google" : "Bing"} only</SubmitButton></form>)}
          <form action={submitSitemaps}>{hid}<SubmitButton className="btn btn-sm" pendingText="Submitting…">Resubmit sitemap to Google and Bing</SubmitButton></form>
          <form action={submitFixedToBing}>{hid}<SubmitButton className="btn btn-sm" pendingText="Submitting…">Send fixed URLs to Bing for re-crawl</SubmitButton></form>
        </div>
        <p className="mt-2 text-xs text-gray-500">Google sitemap submission needs Google reconnected once after this update (Settings &gt; Connections), because it needs permission to write to Search Console. Website fixes: “Send to approvals” has the AI write the fix (title, description, H1, image alt text, canonical or a redirect) and saves it in Approvals. Nothing changes on the website until you approve it there; it then goes live {platform === "wordpress" ? "through the DBS WordPress plugin" : platform === "shopify" ? "through Shopify" : platform === "other" ? "through a GitHub pull request" : "through the connected website"}, or is listed as a manual task.</p>
      </Card>
      <details id="removed" className="mt-6 rounded-xl border border-gray-200 bg-white p-4" open={one(sp.removed) === "1"}>
        <summary>Pages removed on purpose{removals.length ? ` (${removals.length})` : ""}</summary>
        <p className="mt-2 text-xs text-gray-600">Cleaning up old posts or pages? List them here, before or after you take them down. The Hub then raises no hack alert for them and never tells you to restore them.</p>
        <form action={planRemovals} className="mt-3 space-y-2">{hid}<textarea name="pages" rows={4} required className="input w-full" aria-label="Page addresses" placeholder={"/blog/old-post/\nhttps://example.com/old-page/"} /><small className="field-note is-row">One page address per line.</small><SubmitButton className="btn btn-sm" pendingText="Saving…">Mark as removed on purpose</SubmitButton></form>
        {removals.length > 0 && <><ul className="mt-3 divide-y divide-gray-100 text-xs">{removals.slice(-50).reverse().map((p) => <li key={p.page} className="flex flex-wrap items-center justify-between gap-2 py-1.5"><span className="min-w-0 break-all">{plannedLabel(p.page)} <span className="text-gray-500">· {p.by}</span></span><form action={unplanRemoval}>{hid}<input type="hidden" name="page" value={p.page} /><SubmitButton className="btn btn-sm" pendingText="…">Take off the list</SubmitButton></form></li>)}</ul>
          {removals.length > 50 && <p className="mt-2 text-xs text-gray-500">The last 50 of {removals.length}.</p>}
          <form action={unplanRemoval} className="mt-2">{hid}<input type="hidden" name="page" value="all" /><SubmitButton className="btn btn-sm" confirm={`Take all ${removals.length} pages off the list? Missing ones raise alerts again.`}>Clear the list</SubmitButton></form></>}
      </details>
      <div id="issues" className="mt-6 space-y-3">
        {!groups.length ? <Card><Empty title={scanned ? "No open issues" : "Not scanned"}>{!scanned ? "Press Scan everything to check the website, Google and Bing." : log.site ? issues.length ? "Everything found earlier is fixed." : "The last scan found nothing to fix." : "Google and Bing report nothing. The website itself has not been scanned yet."}</Empty></Card> : groups.map(([key, rows]) => {
          const [source, kind] = key.split(":"), top = rows[0];
          return (
            <details key={key} className="rounded-xl border border-gray-200 bg-white p-4" open={rows.some((r) => r.severity === "high") && groups.length < 6}>
              <summary><Badge tone={tone[top.severity as keyof typeof tone] ?? "gray"}>{top.severity}</Badge><Badge tone="blue">{SOURCE[source as keyof typeof SOURCE]}</Badge><span className="font-medium text-gray-900">{KIND_LABEL[kind] ?? top.title}</span><span className="text-gray-500">· {rows.length} page{rows.length === 1 ? "" : "s"}</span></summary>
              {kindAdvice(kind, platform) && <p className="mt-2 text-xs text-gray-600">{kindAdvice(kind, platform)}</p>}
              {kind === "broken_images" && wordpress && <Link href={`/seo/missing-images?client=${client.id}`} className="btn btn-sm btn-primary mt-2 inline-flex">Replace missing images</Link>}
              {PROPOSABLE.includes(kind) && rows.some(fixable) && <div className="mt-2 flex flex-wrap items-center gap-2"><form action={sendGroupToApprovals} className="">{hid}<input type="hidden" name="source" value={source} /><input type="hidden" name="kind" value={kind} /><input type="hidden" name="back" value={`/seo/technical?client=${client.id}`} /><SubmitButton className="btn btn-sm" pendingText="Writing fixes… (up to a few minutes)">Send {Math.min(10, rows.filter(fixable).length)} to approvals</SubmitButton></form>{!NOT_AUTO.includes(kind) && <form action={queueFixBatch}>{hid}<input type="hidden" name="source" value={source} /><input type="hidden" name="kind" value={kind} /><SubmitButton className="btn btn-sm btn-primary" pendingText="Starting…" blockedReason={wait ?? undefined}>Fix the next {Math.min(FIX_BATCH, rows.filter(fixable).length)} automatically</SubmitButton></form>}{rows.some((r) => queued.has(r.id)) && <span className="text-xs text-amber-700">{rows.filter((r) => queued.has(r.id)).length} queued · prepared every 15 min</span>}</div>}
              <ul className="mt-3 divide-y divide-gray-100">
                {rows.slice(0, 40).map((i) => {
                  const fix = i.fix as { steps?: string[]; title?: string; description?: string; redirectTo?: string; applied?: { at: string }; draft?: PageDraft; rejectedAt?: string };
                  return (
                    <li key={i.id} className="py-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0"><span className="break-all font-medium">{i.url ? path(i.url) : "Whole site"}</span> {i.status === "open" && fix.rejectedAt && <Badge tone="gray">last fix rejected</Badge>} {i.status === "awaiting_approval" && <Badge tone="amber">{(i.fix as { proposed?: unknown }).proposed ? "in Approvals" : "applied · rescan to verify"}</Badge>}<p className="text-xs text-gray-500">{i.title}</p>{["http_error", "redirect_to_home"].includes(kind) && planned(i.url) && <p className="text-xs text-gray-700">{PLANNED_ADVICE}</p>}{kind === "broken_images" && <ul className="mt-1 space-y-0.5 text-xs text-red-700">{((i.detail as { images?: string[] })?.images ?? []).slice(0, 6).map((u) => <li key={u} className="break-all">{u.replace(/^https?:\/\/[^/]+/, "")}</li>)}</ul>}{["images_no_alt", "theme_images_no_alt", "alt_not_shown"].includes(kind) && <IssueImages detail={i.detail} perPage={kind === "images_no_alt"} />}{kind === "mixed_content" && <ul className="mt-1 space-y-0.5 text-xs text-amber-800">{((i.detail as { files?: string[] })?.files ?? []).slice(0, 6).map((u) => <li key={u} className="break-all">{u}</li>)}</ul>}</div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {canPropose(i) && i.status === "open" && <form action={sendIssueToApprovals}><input type="hidden" name="id" value={i.id} /><input type="hidden" name="back" value={`/seo/technical?client=${client.id}`} /><SubmitButton className="btn btn-sm btn-primary" pendingText="Writing fix…">Send to approvals</SubmitButton></form>}
                          {/* A fix plan only where the automation cannot do the fix itself. */}
                          {kind === "thin_content" && i.status === "open" && i.url.startsWith("http") && <form action={draftIssueContent}><input type="hidden" name="id" value={i.id} /><SubmitButton className="btn btn-sm btn-primary" pendingText="Writing page… (up to 3 min)">{fix.draft ? "Redraft page content" : "Draft full page content"}</SubmitButton></form>}
                          {!canPropose(i) && <form action={planIssue}><input type="hidden" name="id" value={i.id} /><SubmitButton className="btn btn-sm" pendingText="Thinking…">{fix.steps ? "Redo fix plan" : "How to fix"}</SubmitButton></form>}
                          <details className="row-menu">
                            <summary className="btn btn-sm" aria-label="More actions">More</summary>
                            <div className="row-menu-panel">
                              {i.url.startsWith("https://") && bingKey && <form action={resubmitBing}><input type="hidden" name="id" value={i.id} /><SubmitButton className="" pendingText="Sending…">Resubmit to Bing</SubmitButton></form>}
                              <form action={markIssue}><input type="hidden" name="id" value={i.id} /><input type="hidden" name="status" value="fixed" /><SubmitButton className="" pendingText="…">Mark fixed</SubmitButton></form>
                              <form action={markIssue}><input type="hidden" name="id" value={i.id} /><input type="hidden" name="status" value="ignored" /><SubmitButton className="" pendingText="…">Ignore</SubmitButton></form>
                            </div>
                          </details>
                        </div>
                      </div>
                      {fix.steps && !canPropose(i) && <div className="mt-2 rounded-lg bg-gray-50 p-3 text-xs text-gray-700"><ol className="list-decimal space-y-1 pl-4">{fix.steps.map((s) => <li key={s}>{s}</li>)}</ol>{fix.title && <p className="mt-2"><strong>Suggested title:</strong> {fix.title}</p>}{fix.description && <p className="mt-1"><strong>Suggested description:</strong> {fix.description}</p>}{fix.redirectTo && <p className="mt-1"><strong>Redirect to:</strong> {fix.redirectTo}</p>}</div>}
                      {fix.draft && <PageDraftBox d={fix.draft} wordpress={platform === "wordpress"} />}
                    </li>
                  );
                })}
              </ul>
              {rows.length > 40 && <p className="mt-2 text-xs text-gray-500">Showing 40 of {rows.length}.</p>}
            </details>
          );
        })}
      </div>
    </>
  );
}

type PageDraft = { title: string; description: string; h1: string; markdown: string; kept: string[]; added: string[]; steps: string[]; words: number; before: number; toFill: string[]; searches: number; at: string };
/** Merged page copy for a thin page. Shown for manual updating only; nothing is sent to the website. */
function PageDraftBox({ d, wordpress }: { d: PageDraft; wordpress: boolean }) {
  const html = articleToHtml(d.markdown);
  return (
    <details className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50/40 p-3 text-xs text-gray-700" open>
      <summary>Page draft · {d.words} words (now {d.before}){d.searches ? ` · uses ${d.searches} real Google searches` : ""}{d.toFill.length ? ` · ${d.toFill.length} facts to fill in` : ""}</summary>
      <div className="mt-3 space-y-3">
        <div className="space-y-1.5">
          <p><strong>SEO title:</strong> {d.title} <CopyText text={d.title} /></p>
          <p><strong>Meta description:</strong> {d.description} <CopyText text={d.description} /></p>
          <p><strong>H1:</strong> {d.h1} <CopyText text={d.h1} /></p>
        </div>
        {d.toFill.length > 0 && <div className="rounded-md bg-amber-50 p-2 text-amber-900"><strong>Fill in before publishing</strong> (marked [ADD: …] in the draft):<ul className="mt-1 list-disc pl-4">{d.toFill.map((x) => <li key={x}>{x}</li>)}</ul></div>}
        <div>
          <div className="mb-1 flex flex-wrap items-center gap-2"><strong>Page body</strong><CopyText text={html} label="Copy HTML" /><CopyText text={d.markdown} label="Copy text" /></div>
          <div className="article-prose max-h-[32rem] overflow-auto rounded-md border border-gray-200 bg-white p-3" dangerouslySetInnerHTML={{ __html: html }} />
        </div>
        <div><strong>What to update manually</strong><ol className="mt-1 list-decimal space-y-1 pl-4">{d.steps.map((s) => <li key={s}>{s}</li>)}</ol></div>
        {(d.kept.length > 0 || d.added.length > 0) && <div className="grid gap-3 sm:grid-cols-2">
          {d.kept.length > 0 && <div><strong>Kept from your page</strong><ul className="mt-1 list-disc pl-4">{d.kept.map((x) => <li key={x}>{x}</li>)}</ul></div>}
          {d.added.length > 0 && <div><strong>Added</strong><ul className="mt-1 list-disc pl-4">{d.added.map((x) => <li key={x}>{x}</li>)}</ul></div>}
        </div>}
        <p className="text-gray-500">Paste into the page editor{wordpress ? " (use a Custom HTML block for “Copy HTML”, or paste the text into the editor)" : " (“Copy HTML” goes into the HTML view, “Copy text” into the normal view)"}. After updating, press Mark fixed; the next scan checks the word count.</p>
      </div>
    </details>
  );
}
