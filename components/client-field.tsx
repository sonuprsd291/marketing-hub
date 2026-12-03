import {Select} from "@/components/select";
import { Field } from "./ui";
import { ClientOptions, type ClientOption } from "./client-options";

/** A scoped workspace cannot accidentally create content for another client. */
export function ClientField({ options, clientId, value = "" }: { options: ClientOption[]; clientId?: string | null; value?: string }) {
  const client = options.find(c => c.id === clientId);
  if (client) return <div className="client-field"><span className="workspace-avatar">{client.name.slice(0, 2).toUpperCase()}</span><div><span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">Creating for</span><span className="text-sm font-semibold">{client.name}</span></div><input type="hidden" name="clientId" value={client.id}/></div>;
  return <Field label="Client"><Select aria-label="Client" searchable name="clientId" defaultValue={value} required className="input"><option value="">Select client…</option><ClientOptions options={options} /></Select></Field>;
}
