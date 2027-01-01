import { SEO_PAGE } from "@/lib/seo-pages";
import { ChooseClient } from "@/components/choose-client";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { loadProductAudit } from "@/lib/product-seo";
import { prettyDate } from "@/lib/dates";
import { enoughData } from "@/lib/seo-number-rules";
import { PageHeader, Card, Empty, Flash, Badge } from "./ui";
import Link from "@/components/client-link";
import { getLink } from "@/lib/client-integrations";
import { SubmitButton } from "./client-widgets";
import { Steps, withCurrent } from "./steps";
import { checkProducts, fixProducts } from "@/app/(app)/seo/product-actions/actions";

const path = (u: string) => { try { return decodeURIComponent(new URL(u).pathname); } catch { return u; } };

/** SEO > Product SEO: fix product titles, descriptions and image alt text in approved batches. */
export async function ProductSeo({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const c = await findClient(await selectedClientId(sp));
  if (!c) return <><PageHeader title={SEO_PAGE.products} description="Better search listings for every product, in batches you approve." /><ChooseClient path="/seo/products" why="Product pages are improved on one store at a time." /></>;
  const [audit, merchant] = await Promise.all([loadProductAudit(c.id), getLink(c.id, "merchant")]);
  const todo = audit?.rows.filter((r) => r.issues.length && !r.sentAt) ?? [];
  const sent = audit?.rows.filter((r) => r.sentAt).length ?? 0;
  const id = <input type="hidden" name="clientId" value={c.id} />;
  const steps = withCurrent([
    { title: "Check products", text: "Reads each product page" },
    { title: "Pick a batch", text: "Up to 15 at a time", count: todo.length },
    { title: "Approve", text: "Before → after in Approvals", href: `/inbox?tab=website&client=${c.id}` },
    { title: "Live & results", text: "Checked on the page, clicks later", href: `/seo/changes?client=${c.id}` },
  ], [Boolean(audit), Boolean(audit) && todo.length === 0, false, false]);
  return <>
    <PageHeader title={SEO_PAGE.products} description={`${c.name} · New SEO titles, meta descriptions and image alt text for product pages, busiest in Google first. Written by AI from the page and your client profile, then approved by you.`}
      actions={<form action={checkProducts}>{id}<SubmitButton className={audit ? "btn" : "btn-primary"} pendingText="Reading product pages…">{audit ? "Check again" : "Check products"}</SubmitButton></form>} />
    <Flash sp={sp} />
    <Steps steps={steps} />
    {merchant?.config.accountId && <p className="mb-4 text-sm text-slate-600">This store is also in Merchant Center. <Link href={`/ads/shopping?client=${c.id}#improve-products`} className="link">Improve Shopping and SEO together</Link></p>}
    {!audit ? <Card><Empty title="No check yet">Press <strong>Check products</strong>. It finds product pages in the sitemap, reads up to 80 of them and changes nothing.</Empty></Card>
      : <form>{id}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-slate-500">Checked {prettyDate(audit.at)} · {audit.checked} of {audit.total} products · {todo.length} to fix · {sent} sent</p>
            <SubmitButton formAction={fixProducts} className="btn-primary" pendingText="Writing… up to 2 minutes" blockedReason={todo.length ? undefined : "Nothing to fix"}>Write fixes for ticked</SubmitButton>
          </div>
          {!todo.length ? <Card><Empty title="All checked products look good">Every product page read has a fitting title, description and image alt text, or was already sent for approval.</Empty></Card>
            : <Card padded={false}><div className="overflow-x-auto"><table className="rank-table">
              <thead><tr><th /><th>Product</th><th>What&apos;s wrong</th><th>Current title</th><th>Google · 28 days</th></tr></thead>
              <tbody>{todo.map((r, i) => <tr key={r.url}>
                <td><input type="checkbox" name="product" value={r.url} defaultChecked={i < 10} aria-label={`Fix ${r.h1 || path(r.url)}`} /></td>
                <td className="max-w-[240px] whitespace-normal"><a href={r.url} target="_blank" rel="noreferrer" className="link font-medium">{r.h1 || path(r.url)}</a></td>
                <td className="whitespace-normal"><div className="flex max-w-[320px] flex-wrap gap-1">{r.issues.map((x) => <Badge key={x} tone="amber">{x}</Badge>)}</div></td>
                <td className="max-w-[280px] truncate text-slate-600" title={r.title}>{r.title || <em className="text-slate-400">none</em>}</td>
                <td className="text-slate-600">{r.impressions ? `${r.impressions} impr. · ${enoughData(r.impressions) ? `pos ${r.position}` : "too little data"}` : "—"}</td>
              </tr>)}</tbody></table></div></Card>}
          <p className="mt-3 text-xs text-slate-500">Ticked products (up to 15 per batch) get a new title, meta description and alt text for images without one. Nothing changes on the store until you approve it in Approvals; Shopify and WooCommerce (DBS SEO Connector) changes go live automatically after approval.</p>
        </form>}
  </>;
}
