import type { SP } from "@/lib/queries";
import { PageHeader, Flash } from "@/components/ui";
import { ClientForm } from "@/components/client-form";

export default async function NewClientPage({ searchParams }: { searchParams: SP }) {
  return (
    <div className="max-w-4xl">
      <PageHeader title="Add client" description="Fill what you have — channels can be connected later." />
      <Flash sp={await searchParams} />
      <ClientForm />
    </div>
  );
}
