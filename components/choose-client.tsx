import { Select } from "./select";
import { Card, Empty } from "./ui";
import { clientOptionNodes } from "./client-options";
import { activeClients } from "@/lib/queries";

/** The one "pick a client" screen for pages that work on a single client: same words, same dropdown, everywhere. */
export async function ChooseClient({ path, why, bare = false }: { path: string; why: string; bare?: boolean }) {
  const options = (await activeClients()).map((c) => ({ id: c.id, name: c.name, clientGroup: c.clientGroup }));
  const body = <Empty title="Pick a client">
    {why}
    <form action={path} className="mx-auto mt-4 flex max-w-md flex-wrap items-center justify-center gap-2 text-left">
      <div className="min-w-56 flex-1"><Select aria-label="Client" name="client" required searchable className="input" defaultValue=""><option value="" disabled>Select a client…</option>{clientOptionNodes(options)}</Select></div>
      <button className="btn-primary">Open</button>
    </form>
  </Empty>;
  return bare ? body : <Card>{body}</Card>;
}
