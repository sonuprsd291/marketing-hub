import Link from "@/components/client-link";
import { Can } from "@/components/permissions";
import { servicesOf } from "@/lib/client-services";

type NoticeClient = { id: string; ga4PropertyId: string | null; gscSiteUrl: string | null; metaAdAccountId: string | null; googleAdsCustomerId: string | null; services?: unknown };

/** One line at the top of a client page naming the data sources that are missing, so empty numbers are explained. */
export function SetupNotice({ client: c }: { client: NoticeClient }) {
  const s = servicesOf(c);
  const missing = [
    !c.ga4PropertyId && "Google Analytics (GA4) — website sessions and sales stay empty",
    s.includes("seo") && !c.gscSiteUrl && "Search Console — no search clicks or SEO ideas",
    s.includes("meta_ads") && !c.metaAdAccountId && "Meta Ads account",
    s.includes("google_ads") && !c.googleAdsCustomerId && "Google Ads account",
  ].filter(Boolean) as string[];
  if (!missing.length) return null;
  return <div role="note" className="setup-notice">
    <span><strong>Not connected:</strong> {missing.join(" · ")}.</span>
    <Can permission="manage_clients"><Link href={`/clients/${c.id}/edit#channels`}>Connect now</Link></Can>
  </div>;
}
