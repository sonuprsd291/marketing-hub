import Link from "@/components/client-link";
import { ChooseClient } from "@/components/choose-client";
import { DateToolbar } from "@/components/date-toolbar";
import { SubmitButton } from "@/components/client-widgets";
import { PageHeader, Card, Stat, Empty, Flash, Table, Badge, Field } from "@/components/ui";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { rangeQuery, selectedRange } from "@/lib/date-range";
import { orderDays, profitFor, profitTotals, storeOf } from "@/lib/store-orders";
import type { ProfitTotals } from "@/lib/store-profit-math";
import { adsLinked } from "@/lib/client-services";
import { money, num } from "@/lib/format";
import { sentFor } from "@/lib/metrics";
import { adCells, countCell } from "@/lib/screen-number-rules";
import { prettyDate, prettyRange } from "@/lib/dates";
import { unreadDays } from "@/lib/read-days-rules";
import { loadOrdersAction, saveCostsAction } from "./actions";

const rate = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
const rateTone = (v: number | null) => (v === null ? "gray" : v >= 0.25 ? "red" : v >= 0.12 ? "amber" : "green");

/** What the store really earned: delivered orders minus returns, costs and ad spend. */
export default async function ProfitPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const c = await findClient(await selectedClientId(sp));
  const title = "Orders & profit", description = "What was delivered, what came back, and what is left after ads.";
  if (!c) return <><PageHeader title={title} description={description} /><ChooseClient path="/profit" why="Orders and profit are shown for one client at a time." /></>;
  const header = <><PageHeader title={title} description={`${c.name} · ${description}`} /></>;
  if (!(await storeOf(c.id))) return <>{header}<Flash sp={sp} /><Card><Empty title="No store connected">Connect Shopify or WooCommerce with order sync on in <Link href={`/clients/${c.id}/edit#site-connections`} className="link">Client setup</Link>.</Empty></Card></>;
  const { current, previous } = selectedRange(sp), query = rangeQuery(sp).toString(), loaded = await orderDays(c.id);
  const hidden = <><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="query" value={query} /></>;
  const reload = <form action={loadOrdersAction}>{hidden}<SubmitButton permission="sync_data" pendingText="Loading orders…">Load latest orders</SubmitButton></form>;
  if (!loaded) return <>{header}<Flash sp={sp} /><Card><Empty title="Orders not loaded yet"><p className="mb-4">They load by themselves every morning. Load the last 60 days now to see them straight away.</p><div className="flex justify-center">{reload}</div></Empty></Card></>;
  // Without any order loaded for these dates, their ad spend alone would read as a loss.
  const gap = unreadDays(current, loaded), before = unreadDays(previous, loaded);
  if (gap.none) return <>{header}<DateToolbar /><Flash sp={sp} /><Card><Empty title="No orders loaded for these dates">{current.end < loaded.from ? <>Orders are loaded from {prettyDate(loaded.from)}. Choose later dates.</> : <><p className="mb-4">Orders are loaded up to {prettyDate(loaded.to)}. Load the days since then to see these dates.</p><div className="flex justify-center">{reload}</div></>}</Empty></Card></>;
  const [x, p, ads] = await Promise.all([profitFor(c, current), profitTotals(c, previous), sentFor(c, ["meta", "google_ads"], current, previous)]), paid = adCells(ads.cur, ads.prev, true, c.currency, ads.each, adsLinked(c));
  const m = (v: number) => Math.abs(v) < 0.005 ? money(0, c.currency).replace(/\.0+$/, "") : `${v <= -0.005 ? "−" : ""}${money(Math.abs(v), c.currency)}`;
  const t = x.total, profit = t.contribution - x.spend, compare = !gap.early && !gap.late && !before.early && !before.late, left = x.adsKnown ? "Profit after ads" : "Profit before ad spend";
  const spendPerOrder = t.orders ? x.spend / t.orders : 0;
  const cell = (r: ProfitTotals) => <><td className="text-right">{num(r.orders)}</td><td className="text-right">{num(r.delivered)}</td><td className="text-right">{num(r.returned)} {r.returnRate !== null && <Badge tone={rateTone(r.returnRate)}>{rate(r.returnRate)}</Badge>}</td><td className="text-right">{num(r.cancelled)}</td><td className="text-right">{num(r.pending)}</td><td className="text-right">{m(r.sales)}</td></>;
  return <>
    {header}
    <DateToolbar />
    <Flash sp={sp} />
    {!x.ready && t.orders > 0 && <div className="mb-6 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <strong>{x.costs.saved ? `${num(t.missingUnits)} delivered ${t.missingUnits === 1 ? "unit has" : "units have"} no product cost.` : "Add your costs to see profit."}</strong> Until then this page shows sales, not profit. <a href="#costs" className="font-semibold underline">Add costs</a>
    </div>}
    {(gap.early || gap.late) && <p className="mb-4 text-xs text-slate-500">Orders are loaded {gap.early && gap.late ? `from ${prettyDate(loaded.from)} to ${prettyDate(loaded.to)}. Other` : gap.early ? `from ${prettyDate(loaded.from)}. Earlier` : `up to ${prettyDate(loaded.to)}. Later`} days in this range are missing{x.adsKnown ? ", but their ad spend is counted" : ""}.</p>}
    <Card title={`Result · ${prettyRange(current)}`} actions={reload}>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <Stat label={left} value={x.ready ? <span className={profit < 0 ? "trend-bad" : "trend-good"}>{m(profit)}</span> : "—"} hint={x.ready ? "Delivered orders only" : "Needs your costs"} />
        <Stat label="Delivered sales" value={m(t.sales)} {...(compare ? { cur: t.sales, prev: p.total.sales } : {})} hasData hint={x.spend ? `${(t.sales / x.spend).toFixed(1)}× ad spend` : undefined} />
        <Stat label="Ad spend" {...countCell(paid.has, x.spend, ads.prev.spend, m)} invert hasData hint={paid.spend.hint} />
        <Stat label="Orders placed" value={num(t.orders)} {...(compare ? { cur: t.orders, prev: p.total.orders } : {})} hasData hint={`${num(t.delivered)} delivered`} />
        <Stat label="Came back" value={rate(t.returnRate)} hint={`${num(t.returned)} of ${num(t.delivered + t.returned)} finished orders`} />
        <Stat label="Still on the way" value={num(t.pending)} hint={`${m(t.pendingValue)} not counted yet`} />
      </div>
      {x.ready && x.breakEven !== null && x.spend > 0 && <p className={`mt-5 rounded-lg px-4 py-3 text-sm ${spendPerOrder > x.breakEven ? "bg-rose-50 text-rose-900" : "bg-emerald-50 text-emerald-900"}`}>
        {x.breakEven <= 0 ? <>Orders lose money even before ads: each one leaves {m(x.breakEven)}. Raise the order value or cut costs and returns first.</> : <>Ads can cost up to <strong>{m(x.breakEven)}</strong> per order placed before money is lost. They now cost <strong>{m(spendPerOrder)}</strong>{spendPerOrder > x.breakEven ? ", which is too much." : "."}</>}
        {t.pending > 0 && <> If the {num(t.pending)} orders on the way do as well as the rest, profit ends up near <strong>{m(profit + t.pending * x.breakEven)}</strong>.</>}
      </p>}
    </Card>

    <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      {x.ready && <Card title="Where the money goes"><dl className="space-y-3 text-sm">
        {([["Delivered sales", t.sales], ["GST", -t.gst], ["Product cost", -t.product], ["Courier and packing, returns included", -t.courier], ["Payment and COD fees", -t.fees], ["Ad spend", -x.spend]] as [string, number][]).filter(([, v], i) => i === 0 || v !== 0).map(([l, v]) => <div key={l} className="flex justify-between gap-4"><dt className="text-slate-600">{l}</dt><dd className="whitespace-nowrap">{m(v)}</dd></div>)}
        <div className="flex justify-between gap-4 border-t border-slate-200 pt-3 font-semibold"><dt>{left}</dt><dd className="whitespace-nowrap">{m(profit)}</dd></div>
      </dl></Card>}
      <Card title="Cash on delivery vs prepaid" padded={false} className={x.ready ? "" : "xl:col-span-2"}><Table head={["Payment", "Orders", "Delivered", "Came back", "Cancelled", "On the way", "Sales"]} align={["left", "right", "right", "right", "right", "right", "right"]}>
        <tr><td className="whitespace-nowrap font-medium">COD</td>{cell(x.cod)}</tr>
        <tr><td className="font-medium">Prepaid</td>{cell(x.prepaid)}</tr>
      </Table></Card>
    </div>

    <Card title="Campaigns: what really got delivered" padded={false} className="mt-6">
      {x.errors.map((e) => <p key={e} className="px-5 pt-4 text-sm text-amber-800">{e}</p>)}
      {!x.campaigns.length ? <p className="p-5 text-sm text-slate-500">No orders{x.adsKnown && !x.spend ? " or ad spend" : ""} in these dates.</p> : <Table head={["Campaign", "Ad spend", "Platform says", "Orders", "Delivered", "Came back", "On the way", "Sales", "Profit"]} align={["left", ...Array<"right">(8).fill("right")]}>
        {x.campaigns.map((r) => { const ros = r.spend ? r.sales / r.spend : null; return <tr key={r.key}>
          <td className="max-w-[15rem] truncate font-medium" title={r.label}>{r.label}{r.platform && <span className="block text-xs font-normal text-slate-500">{r.platform === "meta" ? "Meta Ads" : "Google Ads"}</span>}</td>
          <td className="text-right">{r.spend === null ? "—" : m(r.spend)}</td><td className="text-right">{r.claimed === null ? "—" : num(r.claimed, 1)}</td><td className="text-right">{num(r.orders)}</td><td className="text-right">{num(r.delivered)}</td><td className="text-right">{num(r.returned)}</td><td className="text-right">{num(r.pending)}</td><td className="text-right">{m(r.sales)}{ros !== null && <span className="block text-xs text-slate-500">{ros.toFixed(1)}× spend</span>}</td>
          <td className={`text-right font-medium ${x.ready && r.profit < 0 ? "!trend-bad" : ""}`}>{x.ready ? m(r.profit) : "—"}</td>
        </tr>; })}
      </Table>}
      <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">“Platform says” is what Meta or Google claims. Orders are the store’s own, matched by the ad id or campaign name in each order’s tracking. Orders still on the way are not in sales or profit yet, so recent dates look worse than they will end up.</p>
    </Card>

    <form action={saveCostsAction} id="costs" className="mt-6 scroll-mt-24">
      {hidden}
      <Card title="Your costs" padded={false} actions={<SubmitButton permission="manage_clients" className="btn-primary" pendingText="Saving…">Save costs</SubmitButton>}>
        <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
          <Cost name="shipping" label="Courier per order" v={x.costs.shipping} hint="What the courier charges to deliver" />
          <Cost name="returnShipping" label="Extra courier when it comes back" v={x.costs.returnShipping} hint="Return charge, on top of delivery" />
          <Cost name="packaging" label="Packing per order" v={x.costs.packaging} hint="Box, tape, inserts" />
          <Cost name="codFee" label="COD fee per order" v={x.costs.codFee} hint="Charged when cash is collected" />
          <Cost name="gatewayPct" label="Payment gateway fee (%)" v={x.costs.gatewayPct} hint="On prepaid orders" />
          <Cost name="gstPct" label="GST in selling price (%)" v={x.costs.gstPct} hint="0 if prices don’t include GST" />
          <Cost name="productPct" label="Product cost if unknown (%)" v={x.costs.productPct} hint="Of selling price, for products with no cost below" />
        </div>
        {x.products.length > 0 && <Table head={["Product", "Units sold", "Came back", "Sales", "Cost per unit"]} align={["left", "right", "right", "right", "right"]}>
          {x.products.map((r) => <tr key={r.key}>
            <td className="max-w-[26rem] truncate font-medium" title={r.title}>{r.title}</td><td className="text-right">{num(r.units)}</td><td className="text-right">{num(r.returnedUnits)}</td><td className="text-right">{m(r.sales)}</td>
            <td className="text-right"><input type="number" step="0.01" min={0} name={`cost:${r.key}`} aria-label={`Cost per unit of ${r.title}`} defaultValue={x.costs.products[r.key] ?? ""} placeholder={r.cost && r.from !== "team" ? `${r.cost.toFixed(0)} (${r.from === "store" ? "from store" : "estimate"})` : "Add cost"} className="input ml-auto w-36 text-right" /></td>
          </tr>)}
        </Table>}
        <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">Costs apply to all dates. For packs, enter the cost of the whole pack. Free items in an offer still cost money, so give them a cost too. Returned products are treated as good to sell again.</p>
      </Card>
    </form>
  </>;
}

function Cost({ name, label, v, hint }: { name: string; label: string; v: number; hint: string }) {
  return <Field label={label} hint={hint}><input type="number" step="0.01" min={0} name={name} defaultValue={v || ""} placeholder="0" className="input" /></Field>;
}
