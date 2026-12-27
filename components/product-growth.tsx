import Link from "@/components/client-link";
import type { Client } from "@/lib/db";
import { getLink } from "@/lib/client-integrations";
import { growthTotals, loadGrowth, titleStates } from "@/lib/product-growth";
import { hubCanFix, sumAds, type Finding } from "@/lib/product-growth-math";
import { prettyDate } from "@/lib/dates";
import { count, money, num } from "@/lib/format";
import { Badge, Card, Empty, Stat, Table } from "./ui";
import { SubmitButton } from "./client-widgets";
import { checkShoppingProducts, draftShoppingFixes } from "@/app/(app)/ads/shopping-actions/actions";

const SHOWN = 50;
const AREA: Record<Finding["area"], string> = { shopping: "Shopping", ads: "Ads", seo: "SEO" };

/** Ads → Shopping: every product with its Shopping, ad and SEO problems in one row, and one button that drafts both kinds of fixes. */
export async function ProductGrowth({ client: c }: { client: Client }) {
  if (!(await getLink(c.id, "merchant"))?.config.accountId) return null;
  const [g, states] = await Promise.all([loadGrowth(c.id), titleStates(c.id)]);
  const id = <input type="hidden" name="clientId" value={c.id} />;
  const check = <form action={checkShoppingProducts}>{id}<SubmitButton className={g ? "btn btn-sm" : "btn btn-sm btn-primary"} pendingText="Checking… up to 2 minutes">{g ? "Check again" : "Check products"}</SubmitButton></form>;
  if (!g) return <Card title="Improve products: Shopping + SEO" className="mt-6" actions={check}><Empty title="No check yet">Press <strong>Check products</strong>. It reads Merchant Center, Shopping ad spend and the product pages, and changes nothing.</Empty></Card>;
  const t = growthTotals(g), all = g.rows.filter((r) => r.findings.length), rows = all.slice(0, SHOWN), cur = c.currency || "INR";
  return <Card id="improve-products" title="Improve products: Shopping + SEO" className="mt-6" actions={check}>
    <p className="text-sm text-slate-600">Checked {prettyDate(g.at)} · {num(g.products)} products. Most urgent first.</p>
    {g.notes.map((n) => <p key={n} className="mt-1 text-xs text-amber-800">{n}</p>)}
    <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
      <Stat label="Products to improve" value={num(t.toFix)} />
      <Stat label="Not showing in Shopping" value={num(t.blocked)} />
      <Stat label="Ad spend without sales" value={g.adsRead ? money(t.wastedSpend, cur) : "—"} hint={g.adsRead ? `${count(t.wastedProducts, "product")} · 30 days` : "Google Ads not read"} />
      <Stat label="With SEO problems" value={num(t.seo)} />
    </div>
    {!rows.length ? <div className="mt-4"><Empty title="Nothing to improve">Every product checked reads well in Shopping and on Google.</Empty></div> : <form className="mt-5">{id}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">Tick up to 15 products{all.length > SHOWN ? ` · showing ${SHOWN} of ${num(all.length)}` : ""}</p>
        <SubmitButton formAction={draftShoppingFixes} className="btn-primary" pendingText="Writing… up to 2 minutes">Draft fixes for ticked</SubmitButton>
      </div>
      <Table head={["", "Product", "What to improve", "Results", "Add words to title"]}>{rows.map((r) => {
        const ads = sumAds(r.offers), clicks = r.offers.reduce((s, o) => s + o.clicks, 0), views = r.offers.reduce((s, o) => s + o.impressions, 0), state = states.get(r.url);
        return <tr key={r.url} className="align-top">
          <td><input type="checkbox" name="product" value={r.url} defaultChecked={hubCanFix(r) && !r.sentAt && rows.filter((x) => hubCanFix(x) && !x.sentAt).indexOf(r) < 10} aria-label={`Improve ${r.name}`} /></td>
          <td className="min-w-[200px] max-w-[260px] whitespace-normal"><a href={r.url} target="_blank" rel="noreferrer" className="link font-medium">{r.name}</a>
            <p className="mt-1 text-xs text-slate-500">{[r.offers[0].title !== r.name && `Shopping title: ${r.offers[0].title}`, r.offers.length > 1 && `${r.offers.length} items`].filter(Boolean).join(" · ")}</p>
            {state && <div className="mt-1"><Badge tone={state === "waiting" ? "amber" : "green"}>{state === "waiting" ? "Title to approve" : "Title approved"}</Badge></div>}</td>
          <td className="min-w-[260px] whitespace-normal"><ul className="space-y-1">{r.findings.map((f) => <li key={f.area + f.text}><Badge tone={f.area === "ads" || f.text.startsWith("Not showing") ? "red" : f.fix === "hub" ? "blue" : "gray"}>{AREA[f.area]}</Badge> {f.text}</li>)}</ul></td>
          <td className="whitespace-nowrap text-slate-600"><span className="text-xs text-slate-500">Shopping · 30 days</span><br />{num(clicks)} clicks · {num(views)} views{ads && <><br />{money(ads.spend, cur)} spent · {num(ads.conversions, ads.conversions % 1 ? 1 : 0)} sales</>}
            <br /><span className="text-xs text-slate-500">Free Google · 28 days</span><br />{r.seo ? <>{num(r.seo.clicks)} clicks · {num(r.seo.impressions)} views<br />{r.seo.position === null ? "No position" : `Position ${r.seo.position}`}</> : "Not checked"}</td>
          <td className="min-w-[180px] whitespace-normal"><input name={`words:${r.url}`} maxLength={60} className="input" placeholder="Optional" aria-label={`Words to add to the Shopping title of ${r.name}`} />{r.missingWords.length > 0 && <p className="mt-1 text-xs text-slate-500">People search: {r.missingWords.join(", ")}</p>}</td>
        </tr>;
      })}</Table>
      <p className="mt-3 text-xs text-slate-500">Blue items are drafted by the Hub; the rest are for you to fix in the store, Merchant Center or Google Ads. Shopping titles wait in <Link href={`/ads/changes?client=${c.id}`} className="link">Ad changes</Link> and page fixes in <Link href={`/inbox?tab=website&client=${c.id}`} className="link">Approvals</Link>. Nothing goes live before you approve it. Only add words that are true for the product.</p>
    </form>}
  </Card>;
}
