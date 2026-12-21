import { eq } from "drizzle-orm";
import { DataCoverage } from "@/components/data-coverage";
import { selectedRange } from "@/lib/date-range";
import { db, clients } from "@/lib/db";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import Link from "@/components/client-link";
import { PageHeader, Flash, Card, Empty } from "@/components/ui";
import { servicesOf, channelOffered } from "@/lib/client-services";
import { SeoHome } from "@/components/seo-home";
import { SopOverview } from "@/components/seo-sop";

/** SEO overview: what to do next, then Check → Fix → Create → Approve → Results. */
export default async function SeoPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const client = await findClient(await selectedClientId(sp));
  const { current, previous } = selectedRange(sp);
  // A client the agency doesn't do SEO for gets no SEO to-do list (the page says why, above).
  if (client && !channelOffered(servicesOf(client), "seo")) return <><PageHeader title="SEO" description={client.name} /><Card><Empty title="SEO is off for this client">Add SEO to their services in <Link href={`/clients/${client.id}/edit#business`} className="link">Client setup</Link> to see the SEO steps.</Empty></Card></>;
  const list = client ? [client] : (await db.select().from(clients).where(eq(clients.active, true))).filter((c) => channelOffered(servicesOf(c), "seo"));
  return (
    <>
      <PageHeader title="SEO" description={`${client ? `${client.name} · ` : "All clients · "}Check, work through the to-do list, approve, see the results. Nothing changes on a website until you approve it.`} />
      <Flash sp={sp} />
      {client && <SopOverview c={client} />}
      <SeoHome clients={list} range={current} previous={previous} />
      <DataCoverage clientIds={list.map((c) => c.id)} range={current} sources={["gsc"]} />
    </>
  );
}
