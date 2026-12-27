import Link from "@/components/client-link";
import type { Client } from "@/lib/db";
import { getLink } from "@/lib/client-integrations";
import { growthTotals, loadGrowth, titleStates, type GrowthCheck } from "@/lib/product-growth";
import { hubWillFix, openFindings, sumAds } from "@/lib/product-growth-math";
import { prettyDate } from "@/lib/dates";
import { count, money, num } from "@/lib/format";
import { Card, Empty } from "./ui";
import { SubmitButton } from "./client-widgets";
import { checkShoppingProducts, draftShoppingFixes } from "@/app/(app)/ads/shopping-actions/actions";

const FIRST = 10, MOST = 50;
type Row = GrowthCheck["rows"][number];

/** Ads → Shopping: which products to improve. One line per product; numbers and extras are behind Details. */
export async function ProductGrowth({ client: c }: { client: Client }) {
  if (!(await getLink(c.id, "merchant"))?.config.accountId) return null;
  const [g, states] = await Promise.all([loadGrowth(c.id), titleStates(c.id)]);
  const id = <input type="hidden" name="clientId" value={c.id} />, cur = c.currency || "INR";
  const check = <form action={checkShoppingProducts}>{id}<SubmitButton className={g ? "btn btn-sm" : "btn btn-sm btn-primary"} pendingText="Checking… up to 2 minutes">{g ? "Check again" : "Check products"}</SubmitButton></form>;
  if (!g) return <Card title="Improve products" className="mt-6" actions={check}><Empty title="See which products to improve">Press <strong>Check products</strong>. Nothing is changed.</Empty></Card>;
  const t = growthTotals(g), rows = g.rows.map((r) => ({ ...r, findings: openFindings(r, states.has(r.url)) })), all = rows.filter((r) => r.findings.length);
  const ready = all.filter((r) => hubWillFix(r).length), yours = all.filter((r) => !hubWillFix(r).length), waiting = [...states.values()].filter((x) => x === "waiting").length, pages = rows.filter((r) => r.seo?.sent).length;

  const details = (r: Row, words: boolean) => {
    const ads = sumAds(r.offers), sum = (k: "clicks" | "impressions") => r.offers.reduce((s, o) => s + o[k], 0);
    return <details className="mt-1 text-sm"><summary className="cursor-pointer text-xs text-slate-500">Details</summary>
      <div className="mt-2 grid gap-3 rounded-lg bg-slate-50 p-3">
        <ul className="list-disc space-y-1 pl-4 text-slate-700">{r.findings.map((f) => <li key={f.area + f.text}>{f.text}</li>)}</ul>
        <p className="text-slate-600">Shopping, 30 days: {num(sum("clicks"))} clicks{ads && `, ${money(ads.spend, cur)} spent, ${num(ads.conversions, ads.conversions % 1 ? 1 : 0)} sales`}
          {r.seo && <><br />Free Google, 28 days: {num(r.seo.clicks)} clicks{r.seo.position !== null && `, position ${r.seo.position}`}</>}</p>
        {words && <label className="block max-w-sm"><span className="font-medium text-slate-800">Add words to the Shopping title (optional)</span>
          <input name={`words:${r.url}`} maxLength={60} className="input mt-1" />
          <span className="mt-1 block text-xs text-slate-500">{r.missingWords.length ? `People search: ${r.missingWords.join(", ")}. ` : ""}Only add what is true for this product.</span></label>}
        <a href={r.url} target="_blank" rel="noreferrer" className="link text-xs">Open product page</a>
      </div></details>;
  };
  const list = (rows: Row[], one: (r: Row, i: number) => React.ReactNode) => <>
    <ul className="divide-y divide-gray-100">{rows.slice(0, FIRST).map(one)}</ul>
    {rows.length > FIRST && <details className="border-t border-gray-100 pt-3"><summary className="cursor-pointer text-sm text-slate-600">Show {Math.min(rows.length, MOST) - FIRST} more</summary><ul className="divide-y divide-gray-100">{rows.slice(FIRST, MOST).map((r, i) => one(r, i + FIRST))}</ul></details>}
  </>;
  /** The most urgent thing only a person can do for a product the Hub also drafts a fix for. */
  const urgent = (r: Row) => r.findings.find((f) => f.area === "ads" || f.text.startsWith("Not showing"));

  return <Card id="improve-products" title="Improve products" className="mt-6" actions={check}>
    <p className="text-sm text-slate-600">{all.length ? <><strong className="text-slate-900">{num(all.length)} of {count(g.products, "product")}</strong> can do better{t.blocked ? ` · ${num(t.blocked)} not showing in Shopping` : ""}{t.wastedSpend ? ` · ${money(t.wastedSpend, cur)} ad spend without sales` : ""}</> : "Every product reads well in Shopping and on Google."}</p>
    <p className="mt-1 text-xs text-slate-500">Checked {prettyDate(g.at)}</p>
    {g.notes.map((n) => <p key={n} className="mt-1 text-xs text-amber-800">{n}</p>)}
    {waiting + pages > 0 && <p className="mt-3 text-sm text-slate-700">Already drafted: {[waiting > 0 && <Link key="t" href={`/ads/changes?client=${c.id}`} className="link">{count(waiting, "Shopping title")} to approve</Link>, pages > 0 && <Link key="p" href={`/inbox?tab=website&client=${c.id}`} className="link">page fixes for {count(pages, "product")}</Link>].filter(Boolean).flatMap((x, i) => (i ? [" · ", x] : [x]))}</p>}

    {ready.length > 0 && <form className="mt-6">{id}
      <h3 className="font-semibold text-slate-900">The Hub can fix these</h3>
      <p className="text-sm text-slate-500">Tick up to 15. You approve every change before it goes live.</p>
      <div className="mt-2">{list(ready, (r, i) => <li key={r.url} className="flex items-start gap-3 py-3">
        <input type="checkbox" name="product" value={r.url} defaultChecked={i < FIRST} aria-label={`Fix ${r.name}`} className="mt-1 shrink-0" />
        <div className="min-w-0 flex-1"><p className="font-medium text-slate-900">{r.name}</p>
          <p className="text-sm text-slate-600">Will improve: {hubWillFix(r).join(" and ")}</p>
          {urgent(r) && <p className="text-sm text-red-700">For you: {urgent(r)!.text}</p>}
          {details(r, true)}</div>
      </li>)}</div>
      <div className="mt-4"><SubmitButton formAction={draftShoppingFixes} className="btn-primary" pendingText="Writing… up to 2 minutes">Draft fixes</SubmitButton></div>
    </form>}

    {yours.length > 0 && <div className="mt-8">
      <h3 className="font-semibold text-slate-900">Fix these yourself</h3>
      <p className="text-sm text-slate-500">In the store, Merchant Center or Google Ads.</p>
      <div className="mt-2">{list(yours, (r) => <li key={r.url} className="py-3"><p className="font-medium text-slate-900">{r.name}</p><p className="text-sm text-slate-600">{r.findings[0].text}</p>{details(r, false)}</li>)}</div>
    </div>}
  </Card>;
}
