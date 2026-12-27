import Link from "@/components/client-link";
import { ChooseClient } from "@/components/choose-client";
import { DateToolbar } from "@/components/date-toolbar";
import { ProductGrowth } from "@/components/product-growth";
import { LeadResults, type ResultPart } from "@/components/lead-results";
import { PageHeader, Card, Empty, Flash } from "@/components/ui";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { selectedRange } from "@/lib/date-range";

const PAGES = {
  merchant: { title: "Shopping (Merchant Center)", path: "/ads/shopping", description: "Shopping clicks from ads and free listings, product approval status, and which products to improve for Shopping and SEO.", setup: "Connect Google Merchant Center" },
  linkedin: { title: "LinkedIn", path: "/social/linkedin", description: "The company page's impressions, clicks, reactions, reposts and engagement.", setup: "Connect the LinkedIn company page" },
} as const;

/** One connected source on its own page: Merchant Center under Ads, LinkedIn under Social. */
export async function ChannelResultsPage({ part, searchParams }: { part: Extract<ResultPart, "merchant" | "linkedin">; searchParams: SP }) {
  const sp = await searchParams;
  const p = PAGES[part];
  const c = await findClient(await selectedClientId(sp));
  if (!c) return <><PageHeader title={p.title} description={p.description} /><ChooseClient path={p.path} why={`${p.title} is shown for one client at a time.`} /></>;
  const { current, previous } = selectedRange(sp);
  return <>
    <PageHeader title={p.title} description={`${c.name} · ${p.description}`} />
    <DateToolbar />
    <Flash sp={sp} />
    <LeadResults client={c} range={current} prev={previous} parts={[part]} empty={<Card><Empty title="Not connected">{p.setup} in <Link href={`/clients/${c.id}/edit#lead-sources`} className="link">Client setup → Leads &amp; listings</Link>.</Empty></Card>} />
    {part === "merchant" && <ProductGrowth client={c} />}
  </>;
}
