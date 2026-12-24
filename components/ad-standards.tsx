import Link from "@/components/client-link";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { getAdStandards } from "@/lib/ad-standards";
import { Card, Empty, Flash, PageHeader, Tabs } from "./ui";
import { AdStepCheck } from "./ad-workflow";
import { AdStandardsForm } from "./ad-standards-form";

/** Set your own good and weak value per Meta metric, for one client or for every client in the same currency. */
export async function AdStandardsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams, c = await findClient(await selectedClientId(sp));
  const header = <><PageHeader title="Ad standards" description="What counts as good or weak for each Meta Ads number. Start from the published standards and change what you want." /><Flash sp={sp} /></>;
  if (!c) return <>{header}<Card><Empty title="Choose a client first">Standards are set per client, or for all clients in the same currency.</Empty></Card></>;
  const currency = c.currency || "INR", scope = sp.scope === "agency" ? "agency" : "client";
  const saved = await getAdStandards(c);
  const href = (s: string) => `/ads/standards?client=${c.id}&scope=${s}`;
  return <>
    {header}
    <AdStepCheck client={c} step="goals" />
    <Tabs active={scope} items={[{ key: "client", label: c.name, href: href("client") }, { key: "agency", label: `All ${currency} clients`, href: href("agency") }]} />
    <AdStandardsForm key={`${c.id}:${scope}:${JSON.stringify(saved)}`} clientId={c.id} scope={scope} who={scope === "agency" ? `all ${currency} clients` : c.name} currency={currency} agency={scope === "client" ? saved.agency : {}} saved={scope === "agency" ? saved.agency : saved.client} />
    <p className="mt-4 text-sm"><Link href={`/ads/meta?client=${c.id}`} className="link">Back to Meta Ads</Link></p>
  </>;
}
