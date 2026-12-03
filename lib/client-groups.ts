/**
 * One client can own several businesses (each a workspace in the Hub).
 * Pure helpers: no server imports, so scripts/test-client-groups.mjs can load this file directly.
 */
export type Grouped<T> = { name: string; businesses: T[] };

/** The client a business belongs to: its group when set, otherwise the business itself. */
export function clientOf(b: { name: string; clientGroup?: string | null }): string {
  const group = b.clientGroup?.trim();
  return group && group.toLowerCase() !== b.name.trim().toLowerCase() ? group : b.name.trim();
}

/** Businesses grouped by client, clients A–Z, businesses A–Z inside each. Group names match case-insensitively. */
export function groupByClient<T extends { name: string; clientGroup?: string | null }>(list: T[]): Grouped<T>[] {
  const groups = new Map<string, Grouped<T>>();
  for (const b of list) {
    const name = clientOf(b), key = name.toLowerCase();
    const g = groups.get(key) ?? { name, businesses: [] };
    // Prefer the spelling of the business that carries the client's own name.
    if (name.toLowerCase() === b.name.trim().toLowerCase()) g.name = b.name.trim();
    g.businesses.push(b);
    groups.set(key, g);
  }
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  return [...groups.values()].map((g) => ({ ...g, businesses: [...g.businesses].sort(byName) })).sort(byName);
}

/** Distinct client names, for the "belongs to" picker when adding a business. */
export function clientNames(list: { name: string; clientGroup?: string | null }[]): string[] {
  return groupByClient(list).map((g) => g.name);
}

/** The business that stands for the whole client: the one named after the client, else the first A–Z. Reports for a multi-business client are stored on it. */
export function leadOf<T extends { name: string; clientGroup?: string | null }>(businesses: T[]): T {
  const [first] = [...businesses].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  return businesses.find((b) => clientOf(b).toLowerCase() === b.name.trim().toLowerCase()) ?? first;
}

/** Every business of the same client as `b` (including `b`), A–Z. */
export function siblingsOf<T extends { name: string; clientGroup?: string | null }>(list: T[], b: T): T[] {
  const key = clientOf(b).toLowerCase();
  return groupByClient(list).find((g) => g.name.toLowerCase() === key)?.businesses ?? [b];
}
