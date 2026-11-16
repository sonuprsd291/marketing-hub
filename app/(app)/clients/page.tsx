import Link from "@/components/client-link";
import { asc, eq } from "drizzle-orm";
import { db, clients } from "@/lib/db";
import { prettyDate } from "@/lib/dates";
import { selectedClientId, type SP } from "@/lib/queries";
import { PageHeader, Card, Table, Badge, Empty, Flash } from "@/components/ui";

export default async function ClientsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const selected = await selectedClientId(sp);
  const list = await db.select().from(clients).where(selected ? eq(clients.id, selected) : undefined).orderBy(asc(clients.name));
  return (
    <>
      <PageHeader
        title="Clients"
        description="Each client's connected channels, automation settings and sync status."
        actions={<Link href="/clients/new" className="btn-primary">+ Add client</Link>}
      />
      <Flash sp={sp} />
      <Card padded={false}>
        {list.length ? (
          <Table head={["Client", "Channels", "Automation", "Status", "Last sync"]}>
            {list.map((c) => (
              <tr key={c.id} className="hover:bg-gray-50">
                <td>
                  <Link href={`/clients/${c.id}`} className="font-medium hover:text-indigo-600">{c.name}</Link>
                  {c.website && <div className="text-xs text-gray-400">{c.website.replace(/^https?:\/\//, "")}</div>}
                </td>
                <td>
                  <div className="flex flex-wrap gap-1">
                    {c.gscSiteUrl && <Badge tone="blue">GSC</Badge>}
                    {c.ga4PropertyId && <Badge tone="blue">GA4</Badge>}
                    {c.metaAdAccountId && <Badge tone="indigo">Meta Ads</Badge>}
                    {c.googleAdsCustomerId && <Badge tone="indigo">Google Ads</Badge>}
                    {c.facebookPageId && <Badge>FB</Badge>}
                    {c.instagramAccountId && <Badge>IG</Badge>}
                    {!c.gscSiteUrl && !c.ga4PropertyId && !c.metaAdAccountId && !c.googleAdsCustomerId && (
                      <span className="text-xs text-gray-400">None connected</span>
                    )}
                  </div>
                </td>
                <td className="text-xs text-gray-600">
                  {c.autoSendReports ? "Auto-send reports" : "Reports need approval"}
                  <br />
                  {c.autoPublishSocial ? "Auto-schedule posts" : "Posts need approval"}
                </td>
                <td>{c.active ? <Badge tone="green">Active</Badge> : <Badge>Paused</Badge>}</td>
                <td className="text-xs text-gray-500">{prettyDate(c.lastSyncedAt)}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <div className="p-6">
            <Empty title="No clients yet">
              <Link href="/clients/new" className="link">Add your first client</Link>
            </Empty>
          </div>
        )}
      </Card>
    </>
  );
}
