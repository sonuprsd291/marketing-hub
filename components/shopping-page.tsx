import Link from "@/components/client-link";
import { ChooseClient } from "@/components/choose-client";
import { DateToolbar } from "@/components/date-toolbar";
import { LeadResults } from "@/components/lead-results";
import { CheckProducts, ProductGrowth } from "@/components/product-growth";
import { Card, Empty, Flash, PageHeader, Tabs } from "@/components/ui";
import { getLink } from "@/lib/client-integrations";
import { selectedRange } from "@/lib/date-range";
import { loadGrowth } from "@/lib/product-growth";
import { FILTERS } from "@/lib/product-growth-math";
import { findClient, selectedClientId, type SP } from "@/lib/queries";

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Ads → Shopping: products to improve first, results on their own tab. */
export async function ShoppingPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams, c = await findClient(await selectedClientId(sp));
  if (!c) return <><PageHeader title="Shopping" description="Better product titles and pages, so more people find and buy." /><ChooseClient path="/ads/shopping" why="Shopping is shown for one client at a time." /></>;
  const linked = Boolean((await getLink(c.id, "merchant"))?.config.accountId), results = one(sp.tab) === "results", checked = linked && !results && Boolean(await loadGrowth(c.id));
  const { current, previous } = selectedRange(sp), href = (tab?: string) => `/ads/shopping?${new URLSearchParams({ client: c.id, ...(tab ? { tab } : {}) })}`;
  return <>
    <PageHeader title="Shopping" description={`${c.name} · Better product titles and pages, so more people find and buy.`} actions={checked ? <CheckProducts clientId={c.id} again /> : undefined} />
    <Flash sp={sp} />
    {!linked ? <Card><Empty title="Not connected">Connect Google Merchant Center in <Link href={`/clients/${c.id}/edit#lead-sources`} className="link">Client setup → Leads &amp; listings</Link>.</Empty></Card> : <>
      <Tabs items={[{ key: "improve", label: "Improve products", href: href() }, { key: "results", label: "Results", href: href("results") }]} active={results ? "results" : "improve"} />
      {results ? <><DateToolbar /><LeadResults client={c} range={current} prev={previous} parts={["merchant"]} /></>
        : <ProductGrowth client={c} show={FILTERS.find((f) => f.key === one(sp.show))?.key ?? "all"} limit={Math.min(300, Math.max(10, Number(one(sp.limit)) || 10))} />}
    </>}
  </>;
}
