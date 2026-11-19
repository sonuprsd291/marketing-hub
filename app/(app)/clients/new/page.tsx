import {requirePermission} from "@/lib/auth";
import type { SP } from "@/lib/queries";
import { PageHeader, Flash } from "@/components/ui";
import { ClientForm } from "@/components/client-form";

export default async function NewClientPage({ searchParams }: { searchParams: SP }) {
  await requirePermission("manage_clients");
  return (
    <div className="max-w-4xl">
      <PageHeader title="Create a client workspace" description="Choose the business model, shape the reporting and connect the channels that matter." />
      <Flash sp={await searchParams} />
      <ClientForm />
    </div>
  );
}
