import { Select } from "@/components/select";
import { RuleProblems } from "./rule-problems";
import type { AdviceHit } from "@/lib/advice-rules";
import { Fragment } from "react";
import Link from "@/components/client-link";
import sanitizeHtml from "sanitize-html";
import type { SeoChange } from "@/lib/db";
import { FIELDS, ROUTE_LABEL } from "@/lib/onpage/fields";
import { parsePlan, textOf } from "@/lib/onpage/blocks";
import { BlocksDiff } from "@/components/refresh-blocks";
import { ChangePair } from "@/components/change-pair";
import { approveConfirm, approveLabel, changePairs } from "@/lib/onpage/change-view";
import { Badge } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { approveOnpage, rejectOnpage, approveAllOnpage, rollbackOnpage, verifyOnpage, reopenOnpage, resubmitOnpage } from "@/app/(app)/onpage/actions";

/** What to type when a waiting change is edited, where "the new text" would not say it. */
const EDIT_NOTE: Partial<Record<string, string>> = {
  redirect: "The page to send visitors to: one full address.", canonical: "One full page address.",
  schema: "Structured data. Change only the words between the quotes.", site_file: "The whole file, exactly as it should read.",
};

const path = (u: string) => u.replace(/^https?:\/\/[^/]+/, "") || "/";
export const STATUS: Record<SeoChange["status"], { label: string; tone: "gray" | "green" | "red" | "amber" | "blue" | "indigo" }> = {
  draft: { label: "Waiting for approval", tone: "amber" },
  approved: { label: "Approved", tone: "blue" },
  queued: { label: "In pull request", tone: "indigo" },
  live: { label: "Live · checking", tone: "blue" },
  verified: { label: "Verified live", tone: "green" },
  failed: { label: "Failed", tone: "red" },
  manual: { label: "Manual task", tone: "amber" },
  rejected: { label: "Rejected", tone: "gray" },
  rolled_back: { label: "Rolled back", tone: "gray" },
};
const ROUTE_NOTE = {
  wordpress: "Goes live through the DBS SEO Connector plugin.",
  shopify: "Goes live through the Shopify API.",
  github: "Goes into this week's pull request; live after it is merged.",
  manual: "No automatic route for this. Approving lists it as a task to make by hand.",
} as const;

function Value({ v, field }: { v: string; field: SeoChange["field"] }) {
  if (!v) return <span className="italic text-gray-400">empty</span>;
  if (field === "content") {
    const p = parsePlan(v);
    const t = p ? `${p.edits.length} text block${p.edits.length === 1 ? "" : "s"} changed${p.insert ? " + 1 new section" : ""}: “${textOf(p.edits[0]?.html ?? p.insert?.items[0]?.html ?? "").slice(0, 120)}…”` : v.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    return <span className="break-words">{t.length > 220 ? `${t.slice(0, 220)}…` : t}</span>;
  }
  if (field === "site_file") return <code className="block max-h-40 overflow-auto whitespace-pre-wrap break-all text-[11px]">{v}</code>;
  if (field === "schema") return <code className="block max-h-40 overflow-auto whitespace-pre-wrap break-all text-[11px]">{(() => { try { return JSON.stringify(JSON.parse(v), null, 1); } catch { return v; } })()}</code>;
  return <span className="break-words">{v}</span>;
}

/** The preview already shows where a link goes and its sentence, so the reason only says why. */
const reasonText = (r: SeoChange) => r.source !== "internal_links" ? r.reason : [...new Set(r.reason.split("\n").filter((l) => /^\s*Why:/.test(l)).map((l) => l.replace(/^\s*Why:\s*/, "")))].join("\n") || r.reason.split("\n")[0];

/** Draft changes waiting for approval, with an editable new value. */
export function OnpageApprovals({ rows, names, back, problems }: { rows: SeoChange[]; names: Map<string, string>; back: string; problems?: Map<string, AdviceHit[]> }) {
  const byClient = new Map<string, SeoChange[]>();
  for (const r of rows) byClient.set(r.clientId, [...(byClient.get(r.clientId) ?? []), r]);
  return (
    <div className="space-y-5">
      {[...byClient].map(([clientId, list]) => (
        <div key={clientId}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-gray-900">{names.get(clientId) ?? "Client"} <span className="font-normal text-gray-500">· {list.length} change{list.length === 1 ? "" : "s"}</span></h3>
            {list.length > 1 && <form action={approveAllOnpage}><input type="hidden" name="clientId" value={clientId} /><input type="hidden" name="back" value={back} /><SubmitButton className="btn btn-sm" pendingText="Approving…" confirm={`Approve all ${list.length} ${list.length === 1 ? "change" : "changes"} for ${names.get(clientId) ?? "this client"} as written and send them to the website?`}>Approve all ({list.length})</SubmitButton></form>}
          </div>
          <ul className="space-y-3">
            {[...list].sort((a, b) => a.url.localeCompare(b.url)).map((r, i, all) => (<Fragment key={r.id}>
              {/* Several changes on one page: one click approves them together. */}
              {(i === 0 || all[i - 1].url !== r.url) && all.filter((x) => x.url === r.url && x.status === "draft").length > 1 && <li className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm"><span className="min-w-0 break-all font-medium text-slate-800">{path(r.url)} <span className="font-normal text-slate-500">· {all.filter((x) => x.url === r.url).length} changes on this page</span></span><form action={approveAllOnpage}><input type="hidden" name="clientId" value={clientId} /><input type="hidden" name="url" value={r.url} /><input type="hidden" name="back" value={back} /><SubmitButton className="btn btn-sm btn-primary" permission="publish_content" pendingText="Approving…">Approve all {all.filter((x) => x.url === r.url && x.status === "draft").length} on this page</SubmitButton></form></li>}
              <li className="rounded-xl border border-gray-200 bg-white p-4">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge tone="blue">{FIELDS[r.field].label}</Badge>
                  <a href={r.field === "redirect" ? r.target.from ?? r.url : r.url} target="_blank" rel="noreferrer" className="break-all font-medium text-gray-900 hover:underline">{path(r.field === "redirect" ? r.target.from ?? r.url : r.url)}</a>
                  <Badge tone={r.route === "manual" ? "gray" : "indigo"}>{ROUTE_LABEL[r.route ?? "manual"]}</Badge>
                  {r.status === "failed" && <Badge tone="red">Failed last time</Badge>}
                </div>
                {r.reason && <p className="mt-1 whitespace-pre-wrap text-xs text-gray-500">{reasonText(r)}</p>}
                {r.error && <p className="mt-2 rounded bg-red-50 px-2 py-1 text-xs text-red-700">{r.error}</p>}
                {r.field === "alt" && r.target.src && <a href={r.target.src} target="_blank" rel="noreferrer" className="mt-2 flex items-center gap-3 text-xs text-gray-500 hover:text-blue-700">
                  {/* eslint-disable-next-line @next/next/no-img-element -- the client's own image, shown so the reviewer can check the description */}
                  <img src={r.target.src} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-16 w-16 shrink-0 rounded-md border border-gray-200 bg-gray-50 object-cover" /><span className="break-all">{r.target.src.split("/").pop()} · open full size</span></a>}
                {r.field === "content" && parsePlan(r.after) ? (
                  <form className="mt-3 space-y-3">
                    <input type="hidden" name="id" value={r.id} /><input type="hidden" name="back" value={back} />
                    <RuleProblems hits={problems?.get(r.id)} accept />
                    <BlocksDiff plan={parsePlan(r.after)!} />
                    <div className="flex flex-wrap items-center gap-2">
                      <SubmitButton formAction={approveOnpage} permission="publish_content" className="btn btn-sm btn-primary" pendingText="Updating…" confirm={approveConfirm(r)}>{approveLabel(r)}</SubmitButton>
                      <SubmitButton formAction={rejectOnpage} className="btn btn-sm" pendingText="…" confirm="Reject this change? Nothing will change on the website. You can reopen it later from History & results.">Reject</SubmitButton>
                      {r.source === "refresh" && <Link href={`/seo/content-refresh?client=${r.clientId}${r.sourceId ? `#refresh-${r.sourceId}` : ""}`} className="btn btn-sm">Edit text</Link>}
                      <span className="text-xs text-gray-500">{ROUTE_NOTE[r.route ?? "manual"]} If the page was edited since this draft, it is refused safely.</span>
                    </div>
                  </form>
                ) : r.field === "content" ? (
                  <form className="mt-3 grid gap-3 md:grid-cols-2">
                    <input type="hidden" name="id" value={r.id} /><input type="hidden" name="back" value={back} />
                    <RuleProblems hits={problems?.get(r.id)} accept />
                    {changePairs(r).length > 0 ? <div className="space-y-3 md:col-span-2">{changePairs(r).map((p, n) => <ChangePair key={n} label="Paragraph" before={p.before} after={p.after} />)}</div> : <>
                    <div className="rounded-lg bg-gray-50 p-3 text-sm"><div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500">Now on the site</div><div className="max-h-96 overflow-auto whitespace-pre-wrap text-xs text-gray-700">{r.before || "Could not read the live page."}</div></div>
                    <div className="rounded-lg border border-blue-100 bg-blue-50/40 p-3 text-sm"><div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-blue-700">Updated page</div><div className="page-preview max-h-96 overflow-auto" dangerouslySetInnerHTML={{ __html: sanitizeHtml(r.after, { allowedTags: ["p", "h2", "h3", "h4", "ul", "ol", "li", "strong", "em", "blockquote", "a", "br", "table", "thead", "tbody", "tr", "th", "td", "span"], allowedAttributes: { a: ["href"] }, allowedSchemes: ["https"] }) }} /></div>
                    </>}
                    <div className="flex flex-wrap items-center gap-2 md:col-span-2">
                      <SubmitButton formAction={approveOnpage} permission="publish_content" className="btn btn-sm btn-primary" pendingText="Updating…" confirm={approveConfirm(r)}>{approveLabel(r)}</SubmitButton>
                      <SubmitButton formAction={rejectOnpage} className="btn btn-sm" pendingText="…" confirm="Reject this change? Nothing will change on the website. You can reopen it later from History & results.">Reject</SubmitButton>
                      {r.source === "refresh" && <Link href={`/seo/content-refresh?client=${r.clientId}${r.sourceId ? `#refresh-${r.sourceId}` : ""}`} className="btn btn-sm">Edit text</Link>}
                      <span className="text-xs text-gray-500">{ROUTE_NOTE[r.route ?? "manual"]}{r.route === "manual" ? r.source === "internal_links" ? " Add the link in the page editor, so the design stays as it is." : " Copy the new text into the page by hand so its design stays as it is." : ""}</span>
                    </div>
                  </form>
                ) : (
                <form className="mt-3 grid gap-3 md:grid-cols-2">
                  <input type="hidden" name="id" value={r.id} /><input type="hidden" name="back" value={back} />
                    <RuleProblems hits={problems?.get(r.id)} accept />
                  <div className="rounded-lg bg-gray-50 p-3 text-sm"><div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500">Now on the site</div><Value v={r.before} field={r.field} /></div>
                  <div className="rounded-lg border border-blue-100 bg-blue-50/40 p-3 text-sm">
                    <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-blue-700" htmlFor={`after-${r.id}`}>Change to {r.field !== "schema" && r.field !== "redirect" && r.field !== "noindex" && <span className="font-normal normal-case text-gray-500">({r.after.length}/{FIELDS[r.field].max})</span>}</label>
                    {r.field === "noindex"
                      ? <Select id={`after-${r.id}`} name="after" defaultValue={r.after} className="input"><option value="index">index</option><option value="noindex">noindex</option></Select>
                      : <textarea id={`after-${r.id}`} name="after" defaultValue={r.field === "schema" ? (() => { try { return JSON.stringify(JSON.parse(r.after), null, 2); } catch { return r.after; } })() : r.after} rows={r.field === "schema" || r.field === "site_file" ? 12 : r.field === "meta" ? 3 : 2} maxLength={FIELDS[r.field].max * (r.field === "schema" ? 2 : 1)} className="input w-full font-normal" />}
                    {r.field !== "noindex" && <small className="field-note">{EDIT_NOTE[r.field] ?? "The full new text, not only the part that changes."}</small>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 md:col-span-2">
                    <SubmitButton formAction={approveOnpage} permission="publish_content" className="btn btn-sm btn-primary" pendingText="Sending…" confirm={approveConfirm(r)}>{approveLabel(r)}</SubmitButton>
                    <SubmitButton formAction={rejectOnpage} className="btn btn-sm" pendingText="…" confirm="Reject this change? Nothing will change on the website. You can reopen it later from History & results.">Reject</SubmitButton>
                    <span className="text-xs text-gray-500">{ROUTE_NOTE[r.route ?? "manual"]}</span>
                  </div>
                </form>
                )}
              </li>
            </Fragment>))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** History of changes with status, links and rollback. */
export function OnpageLog({ rows, back, showClient, names }: { rows: SeoChange[]; back: string; showClient?: boolean; names?: Map<string, string> }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="border-b text-left text-xs uppercase tracking-wide text-gray-500"><th className="py-2 pr-3">Change</th><th className="py-2 pr-3">Before → after</th><th className="py-2 pr-3">Status</th><th className="py-2 pr-3">When</th><th className="py-2" /></tr></thead>
        <tbody className="divide-y divide-gray-100">
          {rows.map((r) => {
            const pr = r.applied.prUrl as string | undefined, revert = r.applied.revertPrUrl as string | undefined;
            const when = r.verifiedAt ?? r.appliedAt ?? r.approvedAt ?? (r.applied.rejectedAt ? new Date(String(r.applied.rejectedAt)) : r.createdAt);
            return (
              <tr key={r.id} className="align-top">
                <td className="py-3 pr-3">
                  <div className="font-medium text-gray-900">{FIELDS[r.field].label}</div>
                  <a href={r.url} target="_blank" rel="noreferrer" className="break-all text-xs text-blue-700 hover:underline">{path(r.field === "redirect" ? r.target.from ?? r.url : r.url)}</a>
                  {showClient && <div className="text-xs text-gray-500">{names?.get(r.clientId)}</div>}
                  <div className="text-xs text-gray-500">{ROUTE_LABEL[r.route ?? "manual"]}{r.source !== "manual" ? ` · from ${r.source}` : ""}</div>
                </td>
                <td className="max-w-md py-3 pr-3 text-xs">
                  <div className="text-gray-500 line-through decoration-gray-300"><Value v={r.field === "schema" ? (r.before ? "previous schema" : "") : r.before} field={r.field === "schema" ? "title" : r.field} /></div>
                  <div className="mt-1 text-gray-900"><Value v={r.field === "schema" ? "new schema (JSON-LD)" : r.after} field={r.field === "schema" ? "title" : r.field} /></div>
                  {r.error && <div className="mt-1 text-red-700">{r.error}</div>}
                  {(() => { const x = r.applied.indexing as { bing?: string; google?: string } | undefined; return x ? <div className="mt-1 text-gray-500">{[x.bing, x.google].filter(Boolean).join(" · ")}</div> : null; })()}
                  {(() => { const o = r.applied.outcome28 as { before: { clicks: number }; after: { clicks: number }; verdict: string; expected?: number; basis?: string } | undefined; return o ? <div className={`mt-1 font-medium ${o.verdict === "improved" ? "trend-good" : o.verdict === "worse" ? "trend-bad" : "text-gray-600"}`}>28 days: {o.before.clicks} → {o.after.clicks} clicks{o.expected != null && o.basis === "clicks" ? (() => { const d = o.after.clicks - o.expected!; return <span className="block text-xs font-normal text-gray-500" title={`If this page had moved like the rest of the site, it would have had about ${o.expected} clicks.`}>{o.verdict === "improved" ? `About ${d} more clicks than the rest of the site’s trend` : o.verdict === "worse" ? `About ${-d} fewer clicks than the rest of the site’s trend` : "No clear difference from the rest of the site"}</span>; })() : ""}</div> : null; })()}
                  {pr && <a href={pr} target="_blank" rel="noreferrer" className="mt-1 inline-block text-blue-700 hover:underline">Pull request #{String(r.applied.pr)}</a>}
                  {revert && <a href={revert} target="_blank" rel="noreferrer" className="ml-2 mt-1 inline-block text-blue-700 hover:underline">Rollback PR #{String(r.applied.revertPr)}</a>}
                </td>
                <td className="py-3 pr-3"><Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge></td>
                <td className="whitespace-nowrap py-3 pr-3 text-xs text-gray-500">{when.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}{r.approvedBy && <div>by {r.approvedBy}</div>}{r.status === "rejected" && r.applied.rejectedBy ? <div>rejected by {String(r.applied.rejectedBy)}</div> : null}</td>
                <td className="py-3">
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {(r.status === "live" || r.status === "verified") && <form action={resubmitOnpage}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="back" value={back} /><SubmitButton permission="run_automation" className="btn btn-sm" pendingText="Sending…">Resubmit to Bing & Google</SubmitButton></form>}
                    {(r.status === "live" || r.status === "manual") && <form action={verifyOnpage}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="back" value={back} /><SubmitButton className="btn btn-sm" pendingText="Checking…">Check now</SubmitButton></form>}
                    {(r.status === "live" || r.status === "verified" || (r.status === "queued" && Boolean(r.applied.edit))) && r.route !== "manual" && <form action={rollbackOnpage}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="back" value={back} /><SubmitButton className="btn btn-sm" pendingText="Rolling back…" confirm={`Restore the previous ${FIELDS[r.field].label.toLowerCase()} on the website?`}>Roll back</SubmitButton></form>}
                    {r.status === "rejected" && <form action={reopenOnpage}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="back" value={back} /><SubmitButton className="btn btn-sm" pendingText="Reopening…">Reopen</SubmitButton></form>}
                    {(r.status === "draft" || r.status === "failed") && <Link href={`/inbox?tab=website&client=${r.clientId}`} className="btn btn-sm">Review</Link>}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
