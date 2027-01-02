import { Select } from "@/components/select";
import { RuleProblems } from "./rule-problems";
import type { AdviceHit } from "@/lib/advice-rules";
import Link from "@/components/client-link";
import sanitizeHtml from "sanitize-html";
import type { ChangeRoute, SeoChange } from "@/lib/db";
import { FIELDS } from "@/lib/onpage/fields";
import { parsePlan, textOf } from "@/lib/onpage/blocks";
import { BlocksDiff } from "@/components/refresh-blocks";
import { ChangePair } from "@/components/change-pair";
import { approveConfirm, approveLabel, changePairs } from "@/lib/onpage/change-view";
import { byPage, HOW_ALL, HOW_ONE, mainRoute, pageFor, reasonParts, schemaKinds, waitingSince } from "@/lib/onpage/approval-rules";
import { siteAnswer } from "@/lib/onpage/live-rules";
import { pagePath } from "@/lib/page-workbench-rules";
import { Badge, Card } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { approveAllOnpage, approveOnpage, rejectOnpage, releaseOnpage } from "@/app/(app)/onpage/actions";

/** What to type when a waiting change is edited, where "the new text" would not say it. */
const EDIT_NOTE: Partial<Record<string, string>> = {
  redirect: "The page to send visitors to: one full address.", canonical: "One full page address.",
  schema: "Structured data. Change only the words between the quotes.", site_file: "The whole file, exactly as it should read.",
};
const SHOWN: Record<string, string> = { index: "Shown in Google", noindex: "Hidden from Google" };
const out = { target: "_blank", rel: "noreferrer" } as const;
const nameOf = (f: SeoChange["field"]) => FIELDS[f].label.replace(/ \(.*\)$/, "");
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
export function Value({ v, field }: { v: string; field: SeoChange["field"] }) {
  if (!v) return <span className="italic text-gray-400">empty</span>;
  if (field === "content") {
    const p = parsePlan(v);
    const t = p ? `${p.edits.length} text block${p.edits.length === 1 ? "" : "s"} changed${p.insert ? " + 1 new section" : ""}: “${textOf(p.edits[0]?.html ?? p.insert?.items[0]?.html ?? "").slice(0, 120)}…”` : v.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    return <span className="break-words">{t.length > 220 ? `${t.slice(0, 220)}…` : t}</span>;
  }
  if (field === "site_file") return <code className="block max-h-40 overflow-auto whitespace-pre-wrap break-all text-[11px]">{v}</code>;
  if (field === "schema") return <code className="block max-h-40 overflow-auto whitespace-pre-wrap break-all text-[11px]">{(() => { try { return JSON.stringify(JSON.parse(v), null, 1); } catch { return v; } })()}</code>;
  if (field === "noindex") return <span>{SHOWN[v] ?? v}</span>;
  return <span className="break-words">{v}</span>;
}

const Ids = ({ id, back }: { id: string; back: string }) => <><input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} /></>;
/** Why it was drafted, in one line. What the change costs on purpose is never hidden. */
function Reason({ r }: { r: SeoChange }) {
  const { first, more, loss } = reasonParts(r);
  return <>{first && <p className="text-sm text-slate-500">{first}</p>}{loss && <p className="text-sm text-amber-700">{loss}</p>}{more.length > 0 && <details className="why-more"><summary>More about this</summary><p className="whitespace-pre-wrap text-sm text-slate-500">{more.join("\n")}</p></details>}</>;
}

/** What is there now and the new text, which can be changed before it is approved. */
function EditBoxes({ r }: { r: SeoChange }) {
  const id = `after-${r.id}`, code = r.field === "schema" || r.field === "site_file", typed = typeof r.applied.typed === "string" ? r.applied.typed : null;
  const pretty = (v: string) => { try { return r.field === "schema" ? JSON.stringify(JSON.parse(v), null, 2) : v; } catch { return v; } };
  const box = r.field === "noindex" ? <Select id={id} name="after" defaultValue={r.after} className="input"><option value="index">Show in Google</option><option value="noindex">Hide from Google</option></Select>
    : <><textarea id={id} name="after" defaultValue={pretty(typed ?? r.after)} rows={code ? 12 : r.field === "meta" ? 3 : 2} maxLength={FIELDS[r.field].max * (r.field === "schema" ? 2 : 1)} className="input w-full" />
      <small className="field-note">{EDIT_NOTE[r.field] ?? `The whole ${nameOf(r.field).replace(/^(?!SEO|H1)./, (c) => c.toLowerCase())}, up to ${FIELDS[r.field].max} characters.`}</small></>;
  if (code) return <details><summary>{r.field === "schema" ? `Show the code${schemaKinds(r.after).length ? `: ${schemaKinds(r.after).join(", ")}` : ""}` : "Show the file"}</summary><div className="space-y-2">
    {r.before && <div className="change-box"><div className="change-side">Now on the {r.field === "schema" ? "page" : "site"}</div><Value v={r.before} field={r.field} /></div>}
    <div className="change-box is-new"><label className="change-side block" htmlFor={id}>New</label>{box}{r.field === "schema" && <p className="change-notes">What the theme and other plugins print stays on the page.</p>}</div></div></details>;
  return <div className="grid gap-2 md:grid-cols-2">
    <div className="change-box"><div className="change-side">{r.field === "redirect" ? "Old address" : "Now on the page"}</div>{r.field === "redirect" ? <span className="break-all">{pageFor(r)}</span> : <Value v={r.before} field={r.field} />}
      {!!r.applied.pageChangedAt && <p className="change-notes is-alert">Someone changed this after the draft was written. Approving replaces it.</p>}</div>
    <div className="change-box is-new"><label className="change-side block" htmlFor={id}>{r.field === "redirect" ? "Send visitors to" : "New"}</label>{box}
      {typed !== null && <p className="change-notes">This is what you typed last. The draft said: “{r.after}”</p>}</div>
  </div>;
}

/** Page text is read here and edited where it was written. */
function TextBoxes({ r }: { r: SeoChange }) {
  const plan = parsePlan(r.after), pairs = changePairs(r);
  if (plan) return <BlocksDiff plan={plan} />;
  if (pairs.length) return <div className="space-y-3">{pairs.map((p, n) => <ChangePair key={n} label="Paragraph" before={p.before} after={p.after} />)}</div>;
  const text = (html: string) => <div className="page-preview max-h-96 overflow-auto" dangerouslySetInnerHTML={{ __html: sanitizeHtml(html, { allowedTags: ["p", "h2", "h3", "h4", "ul", "ol", "li", "strong", "em", "blockquote", "a", "br", "table", "thead", "tbody", "tr", "th", "td", "span"], allowedAttributes: { a: ["href"] }, allowedSchemes: ["https"] }) }} />;
  return <div className="grid gap-2 md:grid-cols-2">
    <div className="change-box"><div className="change-side">Now on the page</div>{/<[a-z][^>]*>/i.test(r.before) ? text(r.before) : <div className="max-h-96 overflow-auto whitespace-pre-wrap">{r.before || "Could not read the live page."}</div>}</div>
    <div className="change-box is-new"><div className="change-side">New</div>{text(r.after)}</div>
  </div>;
}

/** One change: what it is and why, before and after, and the decision. */
function Waiting({ r, back, hits, main }: { r: SeoChange; back: string; hits?: AdviceHit[]; main: ChangeRoute }) {
  const route = r.route ?? "manual", text = r.field === "content";
  return <form id={`change-${r.id}`} className="space-y-3">
    <Ids id={r.id} back={back} />
    <div><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold">{nameOf(r.field)}</h3>{r.status === "failed" && <Badge tone="red">Didn&apos;t go live</Badge>}</div><Reason r={r} /></div>
    {r.error && <p className="text-sm text-red-700">{siteAnswer(r.error)}</p>}
    {r.field === "alt" && r.target.src && <a href={r.target.src} {...out} className="flex items-center gap-3 text-sm text-slate-500 hover:text-blue-700">
      {/* eslint-disable-next-line @next/next/no-img-element -- the client's own image, shown so the reviewer can check the description */}
      <img src={r.target.src} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-16 w-16 shrink-0 rounded-md border border-slate-200 bg-slate-50 object-cover" /><span className="break-all">{r.target.src.split("/").pop()}</span></a>}
    <RuleProblems hits={hits} accept />
    {text ? <TextBoxes r={r} /> : <EditBoxes r={r} />}
    <div className="flex flex-wrap items-center gap-2">
      <SubmitButton formAction={approveOnpage} permission="publish_content" className="btn-primary btn-sm" pendingText="Sending…" confirm={approveConfirm(r)}>{approveLabel(r)}</SubmitButton>
      <SubmitButton formAction={rejectOnpage} className="btn btn-sm" pendingText="…" confirm="Reject this change? Nothing changes on the website, and it can come back from History & results.">Reject</SubmitButton>
      {text && r.source === "refresh" && <Link href={`/seo/content-refresh?client=${r.clientId}${r.sourceId ? `#refresh-${r.sourceId}` : ""}`} className="btn btn-sm">Edit text</Link>}
      {route !== main && <span className="text-sm text-slate-500">{HOW_ONE[route]}</span>}
      {route === "manual" && text && <span className="text-sm text-slate-500">{r.source === "internal_links" ? "Add the link" : "Copy the text"} in the page editor, so the design stays as it is.</span>}
    </div>
  </form>;
}

/** How many pages are shown at first, and how many more with each press. */
export const PAGES = 20;
/** Website changes waiting for a decision, one card per page. `drafts`: how many wait per client, also those that are not loaded. */
export function OnpageApprovals({ rows, names, drafts, back, problems, limit = PAGES, more }: { rows: SeoChange[]; names: Map<string, string>; drafts: Map<string, number>; back: string; problems?: Map<string, AdviceHit[]>; limit?: number; /** The address that shows this many pages. */ more: (n: number) => string }) {
  const byClient = new Map<string, SeoChange[]>();
  for (const r of rows) byClient.set(r.clientId, [...(byClient.get(r.clientId) ?? []), r]);
  let room = limit, left = 0;
  const parts = [...byClient].map(([id, list]) => { const pages = byPage(list), shown = pages.slice(0, Math.max(0, room)); room -= shown.length; left += pages.length - shown.length; return { id, list, shown }; }).filter((p) => p.shown.length);
  return <section id="website-changes" className="section-anchor mb-6 space-y-6">
    {parts.map(({ id, list, shown }) => { const main = mainRoute(list), n = drafts.get(id) ?? 0, name = names.get(id) ?? "this client"; return <div key={id}>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div><h2 className="text-base font-semibold">{byClient.size > 1 ? name : "Website changes"}</h2><p className="text-sm text-slate-500">{HOW_ALL[main]}</p></div>
        {n > 1 && <form action={approveAllOnpage}><input type="hidden" name="clientId" value={id} /><input type="hidden" name="back" value={back} /><SubmitButton permission="publish_content" className="btn btn-sm" pendingText="Approving…" confirm={`Approve all ${n} changes for ${name} as they are written${shown.length < byPage(list).length || n > list.length ? ", also those not shown here" : ""}?`}>Approve all ({n})</SubmitButton></form>}
      </div>
      <div className="space-y-3">{shown.map((p) => <Card key={p.url} title={<><a href={p.url} {...out} className="break-all hover:underline">{pagePath(p.url)}</a> <span className="whitespace-nowrap text-xs font-normal text-slate-500">{waitingSince(p.since)}</span></>}
        actions={p.drafts > 1 && <form action={approveAllOnpage}><input type="hidden" name="clientId" value={id} /><input type="hidden" name="url" value={p.url} /><input type="hidden" name="back" value={back} /><SubmitButton permission="publish_content" className="btn btn-sm" pendingText="Approving…" confirm={`Approve the ${p.drafts} changes on this page as they are written?`}>Approve {p.drafts === 2 ? "both" : `all ${p.drafts}`}</SubmitButton></form>}>
        <div className="change-stack">{p.rows.map((r) => <Waiting key={r.id} r={r} back={back} hits={problems?.get(r.id)} main={main} />)}</div>
      </Card>)}</div>
    </div>; })}
    {left > 0 && <p className="text-center"><Link href={more(limit + PAGES)} scroll={false} className="btn">{left > PAGES ? `Show ${PAGES} more pages (${left} left)` : left === 1 ? "Show the last page" : `Show the other ${left} pages`}</Link></p>}
  </section>;
}

/** Held changes named at first; the rest waits behind a click. */
const FIRST = 6;
/** Approved by the autopilot for a client where it may approve, but never published by it. */
export function HeldChanges({ rows, names, back, problems }: { rows: SeoChange[]; names: Map<string, string>; back: string; problems?: Map<string, AdviceHit[]> }) {
  const byClient = new Map<string, SeoChange[]>();
  for (const r of rows) byClient.set(r.clientId, [...(byClient.get(r.clientId) ?? []), r]);
  const line = (h: SeoChange) => { const hand = (h.route ?? "manual") === "manual"; return <div key={h.id} className="done-line">
    <div className="min-w-0 grow basis-[16rem]"><p className="text-sm font-semibold">{nameOf(h.field)} · <a href={pageFor(h)} {...out} className="break-all font-medium hover:underline">{pagePath(pageFor(h))}</a></p>
      <p className="break-words text-sm text-slate-500">{h.field === "content" || h.field === "schema" || h.field === "site_file" ? reasonParts(h).first : h.field === "noindex" ? SHOWN[h.after] : h.after}</p>
      {!!h.applied.pageChangedAt && <p className="text-sm text-amber-700">The page changed since this was approved. It now says: “{h.before}”</p>}
      <RuleProblems hits={problems?.get(h.id)} /></div>
    <form action={releaseOnpage}><Ids id={h.id} back={back} /><SubmitButton className="btn btn-sm" permission="publish_content" pendingText="…">{hand ? "List as task" : "Go live"}</SubmitButton></form>
    <form action={rejectOnpage}><Ids id={h.id} back={back} /><SubmitButton className="btn btn-sm" pendingText="…">Reject</SubmitButton></form>
  </div>; };
  return <div id="ready-to-go-live" className="section-anchor mb-6 space-y-3">{[...byClient].map(([id, list]) => { const main = mainRoute(list), all = main === "manual" ? "List all as tasks" : "Go live all"; return <Card key={id} padded={false} title={`${byClient.size > 1 ? `${names.get(id) ?? "Client"}: ` : ""}${main === "manual" ? "Approved, to make by hand" : "Ready to go live"} (${list.length})`}
    actions={list.length > 1 && <form action={releaseOnpage}><input type="hidden" name="clientId" value={id} /><input type="hidden" name="back" value={back} /><SubmitButton className="btn-primary btn-sm" permission="publish_content" pendingText="Sending…" confirm={main === "manual" ? `Put all ${list.length} on the list to make by hand?` : `Put all ${list.length} approved changes on the website?`}>{all} ({list.length})</SubmitButton></form>}>
    <p className="px-4 pt-4 text-sm text-slate-500">{main === "manual" ? "Approved by the autopilot. The Hub can't send these by itself: as tasks they stand in History & results until someone has made them." : "Approved by the autopilot. Nothing is on the website until you press Go live."}</p>
    {list.slice(0, FIRST).map(line)}
    {list.length > FIRST && <details className="more-lines"><summary>{list.length - FIRST} more</summary>{list.slice(FIRST).map(line)}</details>}
  </Card>; })}</div>;
}
