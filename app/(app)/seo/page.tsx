import { DateToolbar } from "@/components/date-toolbar";
import { DataCoverage } from "@/components/data-coverage";
import { selectedRange } from "@/lib/date-range";
import Link from "@/components/client-link";
import { db, clients } from "@/lib/db";
import { activeClients, findClient, selectedClientId, type SP } from "@/lib/queries";
import { prettyRange } from "@/lib/dates";
import { totalsFor, derived } from "@/lib/metrics";
import { PageHeader, Card, Stat, Flash } from "@/components/ui";
import { num, pct } from "@/lib/format";
import { SeoDigest } from "@/components/seo-digest";
import { SeoHome } from "@/components/seo-home";
import { eq } from "drizzle-orm";


export default async function SeoPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const client = await findClient(await selectedClientId(sp));
  const { current:cur, previous:prev } = selectedRange(sp);
  const coverageIds=client?[client.id]:(await activeClients()).map(c=>c.id);

  const header = (
    <>
    <PageHeader
      title="SEO overview"
      description={`Search Console & opportunities · ${prettyRange(cur)} (latest days may be incomplete)`}
    />
    <DateToolbar description="Search Console performance · final data, about 3 days behind"/>
    <SeoHome clients={client ? [client] : await db.select().from(clients).where(eq(clients.active, true))}/>
    <SeoDigest clientId={client?.id}/>
    <DataCoverage clientIds={coverageIds} range={cur} sources={["gsc"]}/>
    </>
  );

  // SEO Home stays light: everything here comes from the app's database. Live Search Console tables are on Search performance.
  const q = client ? `?client=${client.id}` : "";
  const [t, p] = client?.gscSiteUrl ? await Promise.all([totalsFor(client.id, "gsc", cur), totalsFor(client.id, "gsc", prev)]) : [null, null];
  return (
    <>
      {header}
      <Flash sp={sp} />
      {t && p && (
        <Card title={`Search performance · ${prettyRange(cur)}`} actions={<Link href={`/seo/performance${q}`} className="link text-xs">Search terms, pages &amp; trends →</Link>}>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Clicks" value={num(t.clicks)} cur={t.clicks} prev={p.clicks} />
            <Stat label="Impressions" value={num(t.impressions)} cur={t.impressions} prev={p.impressions} />
            <Stat label="CTR" value={pct(derived(t).ctr)} cur={derived(t).ctr} prev={derived(p).ctr} />
            <Stat label="Avg position" value={derived(t).position.toFixed(1)} cur={derived(t).position} prev={derived(p).position} invert />
          </div>
        </Card>
      )}
      {!client && <p className="text-sm text-gray-500"><Link href="/seo/performance" className="link">Compare Search Console results for all clients →</Link></p>}
    </>
  );
}
