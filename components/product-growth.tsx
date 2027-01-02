import Link from "@/components/client-link";
import type { Client } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { loadGrowth, openRows, type OpenRow } from "@/lib/product-growth";
import { FILTERS, filterCounts, isUrgent, titleChanges, TITLE_MAX, type Filter, type TitleChange } from "@/lib/product-growth-math";
import { prettyDate } from "@/lib/dates";
import { num } from "@/lib/format";
import { Card, Empty } from "./ui";
import { SubmitButton } from "./client-widgets";
import { acceptPageText, acceptTitle, checkShoppingProducts, dropPageText, dropTitle, writePageText } from "@/app/(app)/ads/shopping-actions/actions";

const PAGE = 10;
const PART: Record<string, string> = { title: "Title", meta: "Description", alt: "Image text" };

export function CheckProducts({ clientId, again }: { clientId: string; again: boolean }) {
  return <form action={checkShoppingProducts}><input type="hidden" name="clientId" value={clientId} /><SubmitButton className={again ? "btn" : "btn-primary"} pendingText="Checking… up to 2 minutes">{again ? "Check again" : "Check products"}</SubmitButton></form>;
}

/** One job on a card: what it is on the left, the content in the middle, its button on the right. */
function Job({ label, children, action }: { label: string; children: React.ReactNode; action?: React.ReactNode }) {
  return <div className="grid gap-x-5 gap-y-2 border-t border-slate-100 px-5 py-4 md:grid-cols-[120px_minmax(0,1fr)_auto] md:items-start">
    <p className="text-sm font-medium text-slate-500 md:pt-0.5">{label}</p><div className="min-w-0 text-sm">{children}</div>{action && <div className="flex flex-wrap items-center gap-2 md:justify-end">{action}</div>}
  </div>;
}
const Old = ({ children }: { children: React.ReactNode }) => <p className="text-slate-400 line-through">{children}</p>;
const New = ({ children }: { children: React.ReactNode }) => <p className="font-medium text-slate-900">{children}</p>;

function Picture({ row }: { row: OpenRow }) {
  const src = row.offers.find((o) => o.image)?.image;
  // eslint-disable-next-line @next/next/no-img-element -- pictures come from any store's own address
  return src ? <img src={src} alt="" width={56} height={56} loading="lazy" referrerPolicy="no-referrer" className="size-14 shrink-0 rounded-xl border border-slate-200 bg-white object-contain" />
    : <span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-xl bg-slate-100 text-lg font-semibold text-slate-400">{row.name.slice(0, 1).toUpperCase()}</span>;
}

function ProductCard({ row: r, clientId, at, show, publish }: { row: OpenRow; clientId: string; at: string; show: Filter; publish: boolean }) {
  const has = (area: string) => r.findings.some((f) => f.area === area && f.fix === "hub"), hidden = <><input type="hidden" name="clientId" value={clientId} /><input type="hidden" name="show" value={show} /></>;
  const waiting = r.titleDraft?.target.items as TitleChange[] | undefined, titles = waiting ?? (has("shopping") ? titleChanges(r.offers) : []), form = `title-${r.offers[0].offerId}`.replace(/[^\w-]/g, "_");
  const editable = !waiting && r.offers.length === 1, urgent = r.findings.filter(isUrgent), tips = r.findings.filter((f) => f.fix === "person" && !isUrgent(f));
  return <li className="hub-card overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
    <div className="flex items-center gap-4 px-5 py-4"><Picture row={r} />
      <div className="min-w-0"><h3 className="truncate text-base font-semibold text-slate-900"><a href={r.url} target="_blank" rel="noreferrer" className="hover:underline">{r.name}</a></h3>
        {urgent.map((f) => <p key={f.text} className="mt-0.5 text-sm font-medium text-red-700">{f.text}. <a href={f.area === "ads" ? "https://ads.google.com/aw/products" : "https://merchants.google.com/mc/products/diagnostics"} target="_blank" rel="noreferrer" className="underline">{f.area === "ads" ? "Open Google Ads" : "Open Merchant Center"}</a></p>)}</div>
    </div>
    {titles.length > 0 && <form id={form}>{hidden}<input type="hidden" name="url" value={r.url} /><input type="hidden" name="at" value={at} />{r.titleDraft && <input type="hidden" name="id" value={r.titleDraft.id} />}
      <Job label="Shopping title" action={<>
        {(publish || !waiting) && <SubmitButton formAction={acceptTitle} className="btn-primary" pendingText="Sending…">{publish ? "Use new title" : "Send for approval"}</SubmitButton>}
        {waiting && <SubmitButton formAction={dropTitle} className="btn" pendingText="…">Drop</SubmitButton>}</>}>
        <Old>{titles[0].before}</Old>
        {editable ? <><textarea name="title" rows={1} defaultValue={titles[0].after} maxLength={TITLE_MAX} required className="input mt-1.5 w-full resize-none font-medium [field-sizing:content]" aria-label={`New Shopping title for ${r.name}`} /><small className="field-note">Up to {TITLE_MAX} characters, the most important words first.</small>{r.missingWords.length > 0 && <p className="mt-1.5 text-xs text-slate-500">People also search: {r.missingWords.join(", ")}</p>}</>
          : titles.slice(0, 3).map((t) => <New key={t.offerId + t.feedLabel + t.language}>{t.after}</New>)}
        {!editable && titles.length > 3 && <details className="mt-1"><summary>{titles.length - 3} more</summary>{titles.slice(3).map((t) => <New key={t.offerId + t.feedLabel + t.language}>{t.after}</New>)}</details>}
        {r.titleDraft?.error && <p className="mt-1 text-red-700">{r.titleDraft.error}</p>}
      </Job></form>}
    {r.pageDrafts.length > 0 ? <form>{hidden}{r.pageDrafts.map((d) => <input key={d.id} type="hidden" name="change" value={d.id} />)}
      <Job label="Google text" action={<>{publish && <SubmitButton formAction={acceptPageText} className="btn-primary" pendingText="Sending…">Use new text</SubmitButton>}<SubmitButton formAction={dropPageText} className="btn" pendingText="…">Drop</SubmitButton></>}>
        <ul className="space-y-3">{r.pageDrafts.map((d) => <li key={d.id}><p className="text-xs text-slate-500">{PART[d.field] ?? d.field}</p>{d.before && <Old>{d.before}</Old>}<New>{d.after}</New>{d.error && <p className="mt-1 text-red-700">{d.error}</p>}</li>)}</ul>
      </Job></form>
      : has("seo") && <form>{hidden}<input type="hidden" name="product" value={r.url} /><Job label="Google text" action={<SubmitButton formAction={writePageText} className="btn" pendingText="Writing…">Write with AI</SubmitButton>}>
        <p className="text-slate-700">{r.findings.filter((f) => f.area === "seo" && f.fix === "hub").map((f) => f.text).join(" · ")}</p></Job></form>}
    {tips.length > 0 && <details className="border-t border-slate-100 px-5 py-3 text-sm"><summary>{tips.length} more {tips.length === 1 ? "tip" : "tips"}</summary><ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700">{tips.map((f) => <li key={f.text}>{f.text}</li>)}</ul></details>}
  </li>;
}

/** Ads → Shopping → Improve: one card per product. See the old and new text, then use it, without leaving the page. */
export async function ProductGrowth({ client: c, show, limit }: { client: Client; show: Filter; limit: number }) {
  const [g, user] = await Promise.all([loadGrowth(c.id), requireUser()]);
  if (!g) return <Card><Empty title="Find products that can sell more"><p className="mb-4">The Hub reads your Shopping products, ad spend and product pages, then suggests better titles and text. Nothing changes until you say so.</p><div className="flex justify-center"><CheckProducts clientId={c.id} again={false} /></div></Empty></Card>;
  const rows = await openRows(c.id, g), counts = filterCounts(rows), list = rows.filter(FILTERS.find((f) => f.key === show)!.test);
  const href = (f: Filter, n?: number) => `/ads/shopping?${new URLSearchParams({ client: c.id, ...(f === "all" ? {} : { show: f }), ...(n ? { limit: String(n) } : {}) })}`;
  const unwritten = list.slice(0, limit).filter((r) => !r.pageDrafts.length && r.findings.some((f) => f.area === "seo" && f.fix === "hub")).slice(0, 15);
  return <div id="improve-products">
    <nav aria-label="Show products" className="task-chips">{FILTERS.filter((f) => f.key === "all" || f.key === show || counts[f.key]).map((f) => <Link key={f.key} href={href(f.key)} aria-current={f.key === show ? "page" : undefined} className={`task-chip${f.key === show ? " is-active" : ""}${f.key === "blocked" || f.key === "spend" ? " is-bad" : ""}`}>{f.label} <span>{counts[f.key] === null ? "–" : num(counts[f.key]!)}</span></Link>)}</nav>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-slate-500">Most urgent first · checked {prettyDate(g.at)}</p>
      {show === "pages" && unwritten.length > 1 && <form><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="show" value={show} />{unwritten.map((r) => <input key={r.url} type="hidden" name="product" value={r.url} />)}<SubmitButton formAction={writePageText} className="btn btn-sm" pendingText="Writing… up to 2 minutes">Write all {unwritten.length} with AI</SubmitButton></form>}</div>
    {g.notes.map((n) => <p key={n} className="mt-1 text-xs text-amber-800">{n}</p>)}
    {list.length ? <ul className="mt-4 grid gap-4">{list.slice(0, limit).map((r) => <ProductCard key={r.url} row={r} clientId={c.id} at={g.at} show={show} publish={hasPermission(user.role, "publish_content")} />)}</ul>
      : <Card className="mt-4"><Empty title={counts[show] === null ? "Not read yet" : "Nothing left to do here"}>{show === "all" ? "All products read well. Check again next week." : <Link href={href("all")} className="link">See all products</Link>}</Empty></Card>}
    {list.length > limit && <div className="mt-5 text-center"><Link href={href(show, limit + PAGE)} scroll={false} className="btn">Show {Math.min(PAGE, list.length - limit)} more of {num(list.length - limit)}</Link></div>}
  </div>;
}
