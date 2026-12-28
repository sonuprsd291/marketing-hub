import { eq } from "drizzle-orm";
import { DateToolbar } from "@/components/date-toolbar";
import { DataCoverage } from "@/components/data-coverage";
import { selectedRange } from "@/lib/date-range";
import { db, clients } from "@/lib/db";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import Link from "@/components/client-link";
import { PageHeader, Flash, Card, Empty } from "@/components/ui";
import { servicesOf, channelOffered } from "@/lib/client-services";
import { SeoHome, TrafficAlerts } from "@/components/seo-home";
import { NextCard } from "@/components/seo-sop";
import { sopStates } from "@/lib/seo-sop";

/** SEO overview: what to do next, how Google search is going, where the work stands and what changes did. */
export default async function SeoPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const client = await findClient(await selectedClientId(sp));
  const { current, previous } = selectedRange(sp);
  // A client the agency doesn't do SEO for gets no SEO to-do list (the page says why, above).
  if (client && !channelOffered(servicesOf(client), "seo")) return <><PageHeader title="SEO" description={client.name} /><Card><Empty title="SEO is off for this client">Add SEO to their services in <Link href={`/clients/${client.id}/edit#business`} className="link">Client setup</Link> to see the SEO steps.</Empty></Card></>;
  const list = client ? [client] : (await db.select().from(clients).where(eq(clients.active, true))).filter((c) => channelOffered(servicesOf(c), "seo"));
  const states = client ? await sopStates(client) : null;
  return (
    <>
      <PageHeader title="SEO overview" description={`${client ? `${client.name} · ` : "All clients · "}How Google search is going, where the work stands and what to do next.`} />
      <Flash sp={sp} />
      <TrafficAlerts clients={list} />
      {client && states && <NextCard c={client} states={states} />}
      <SeoHome clients={list} states={states} range={{ current, previous }}
        dates={<><DateToolbar description="About 3 days behind" /><DataCoverage clientIds={list.map((c) => c.id)} range={current} sources={["gsc"]} /></>} />
    </>
  );
}
