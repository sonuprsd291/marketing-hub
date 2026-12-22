import { metaAdLevel } from "@/lib/ad-level";
import { isEcommerce } from "@/lib/client-reporting";
import type { Client } from "@/lib/db";
import type { Range } from "@/lib/dates";
import { Card } from "./ui";
import { AdLevelView } from "./ad-level-view";

/** Ad sets, ads and creatives for the selected dates (Meta Ads page). */
export async function MetaAdLevel({ client, range }: { client: Client; range: Range }) {
  const d = await metaAdLevel(client, range);
  if (d.error || !d.ads.length) return <Card title="Ad sets and ads" className="mt-6"><p role="status" className={d.error ? "text-sm text-amber-700" : "text-sm text-gray-500"}>{d.error ?? "No Meta ads ran in this period."}</p></Card>;
  return <AdLevelView adsets={d.adsets} ads={d.ads} warning={d.warning} currency={client.currency} ecommerce={isEcommerce(client)} />;
}
