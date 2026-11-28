import {requirePermission} from "@/lib/auth";
import { getClientOr404, type SP } from "@/lib/queries";
import { PageHeader, Flash, Card } from "@/components/ui";
import { ClientForm } from "@/components/client-form";
import { SubmitButton } from "@/components/client-widgets";
import { deleteClient } from "../../../actions";
import { SiteConnections } from "@/components/site-connections";
import { getConnections } from "@/lib/site-connections";
import { OnpageRoutes } from "@/components/onpage-routes";
import { getRepo } from "@/lib/onpage/repos";

export default async function EditClientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  await requirePermission("manage_clients");
  const c = await getClientOr404((await params).id);
  return (
    <div className="max-w-4xl">
      <PageHeader title={`Edit ${c.name}`} />
      <Flash sp={await searchParams} />
      <ClientForm client={c} />
      {await (async () => { const conns = await getConnections(c.id); return <><SiteConnections clientId={c.id} connections={conns} /><OnpageRoutes clientId={c.id} connections={conns} repo={await getRepo(c.id)} /></>; })()}
      <Card title="Danger zone" className="mt-8">
        <form action={deleteClient} className="flex items-center justify-between gap-4">
          <input type="hidden" name="id" value={c.id} />
          <p className="text-sm text-gray-600">Deletes the client and all of its data, reports, posts and alerts.</p>
          <SubmitButton className="btn-danger" confirm={`Delete ${c.name} and all its data?`}>Delete client</SubmitButton>
        </form>
      </Card>
    </div>
  );
}
