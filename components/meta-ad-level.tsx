import { metaAdLevel } from "@/lib/ad-level";
import { getAdStandards } from "@/lib/ad-standards";
import { isEcommerce } from "@/lib/client-reporting";
import type { Client } from "@/lib/db";
import type { Range } from "@/lib/dates";
import { Card } from "./ui";
import { AdLevelView } from "./ad-level-view";

/** Campaigns, ad sets, ads and creatives for the selected dates (Meta Ads page). */
export async function MetaAdLevel({ client, range }: { client: Client; range: Range }) {
  const [d, standards] = await Promise.all([metaAdLevel(client, range), getAdStandards(client)]);
  if (d.error || !d.campaigns.length) return <Card title="Campaigns, ad sets and ads" className="mt-6"><p role="status" className={d.error ? "text-sm text-amber-700" : "text-sm text-gray-500"}>{d.error ?? "No Meta ads ran in this period."}</p></Card>;
  return <AdLevelView data={d} currency={client.currency} ecommerce={isEcommerce(client)} copyHref={`/ads/ad-copy?client=${client.id}`} standardsHref={`/ads/standards?client=${client.id}`} agency={standards.agency} own={standards.client} />;
}
