import { eq } from "drizzle-orm";
import { DataCoverage } from "@/components/data-coverage";
import { selectedRange } from "@/lib/date-range";
import { db, clients } from "@/lib/db";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { PageHeader, Flash } from "@/components/ui";
import { SeoHome } from "@/components/seo-home";

/** SEO overview: what to do next, then Check → Fix → Create → Approve → Results. */
export default async function SeoPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const client = await findClient(await selectedClientId(sp));
  const { current, previous } = selectedRange(sp);
  const list = client ? [client] : await db.select().from(clients).where(eq(clients.active, true));
  return (
    <>
      <PageHeader title="SEO" description={`${client ? `${client.name} · ` : "All clients · "}Work through the steps in order: check, fix, create, approve, then see the results. Nothing changes on a website until you approve it.`} />
      <Flash sp={sp} />
      <SeoHome clients={list} range={current} previous={previous} />
      <DataCoverage clientIds={list.map((c) => c.id)} range={current} sources={["gsc"]} />
    </>
  );
}
