import { groupByClient, leadOf } from "@/lib/client-groups";

export type ClientOption = { id: string; name: string; clientGroup?: string | null };

/**
 * <option>s for a client picker: businesses of a multi-business client sit under its name; single businesses stand alone.
 * The business named after the client comes first, so pickers can show it as the head of its group.
 * Call it as a function ({clientOptionNodes(options)}), not as a component: the Hub's Select reads its options from the
 * child elements it is given, and a component element has no children until it renders.
 */
export function clientOptionNodes(options: ClientOption[]) {
  return groupByClient(options).map((g) => g.businesses.length > 1
    ? <optgroup key={g.name} label={g.name}>{[leadOf(g.businesses), ...g.businesses.filter((c) => c !== leadOf(g.businesses))].map((c) => <option key={c.id} value={c.id} className="text-gray-900">{c.name}</option>)}</optgroup>
    : g.businesses.map((c) => <option key={c.id} value={c.id} className="text-gray-900">{c.name}</option>));
}

/** A business name with the client it belongs to underneath, when the two differ. */
export function BusinessName({ name, client }: { name: string; client: string | null | undefined }) {
  const owner = client && client.trim().toLowerCase() !== name.trim().toLowerCase() ? client : null;
  return <span className="inline-block leading-tight">{name}{owner && <span className="block text-[10px] font-normal text-slate-400">{owner}</span>}</span>;
}
