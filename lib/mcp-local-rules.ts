/** Pure helpers for the Local tools of the Claude connector, imported directly by scripts/test-mcp-local.mjs. */
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
type Place = { id: string; label: string; short: string; address: string };
/** The branch someone named by id, name or address. Two matches, or none named out of several, are never guessed between. */
export function pickPlace<T extends Place>(places: T[], ref: string | undefined, needed: boolean): T {
  if (!places.length) throw new Error("No Google Business Profile is linked (Client setup → Leads & listings).");
  const list = (p: T[]) => p.map((x) => `${x.label} (${x.id})`).join("; ");
  if (!ref?.trim()) {
    if (places.length > 1 && needed) throw new Error(`Say which location. Linked: ${list(places)}.`);
    return places[0];
  }
  const exact = places.find((p) => p.id === ref.trim());
  if (exact) return exact;
  const want = norm(ref), hits = want ? places.filter((p) => norm(`${p.label} ${p.short} ${p.address}`).includes(want)) : [];
  if (hits.length === 1) return hits[0];
  throw new Error(hits.length ? `More than one location matches “${ref}”: ${list(hits)}.` : `No linked location matches “${ref}”. Linked: ${list(places)}.`);
}
/** The reviewer's name leaves the Hub in no answer, also when a reply greets them by it. */
export function hideName(text: string, name: string | null): string {
  // Also the parts of a name written without spaces: "K.Ramesh" signs as Ramesh.
  const words = [/\s+/, /[^\p{L}\p{M}]+/u].flatMap((between) => (name ?? "").split(between)).filter((w) => w.length > 1).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return words.length ? text.replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.join("|")})(?![\\p{L}\\p{N}])`, "giu"), "[name]").replace(/\[name\](?:\s+\[name\])+/g, "[name]") : text;
}
/** Typed services on top of the ones already there: a name that exists gets the new description, nothing is dropped. */
export function addServices(now: string, typed: string): string {
  const rows = new Map<string, string>();
  for (const l of `${now}\n${typed}`.split("\n")) if (l.trim()) rows.set(norm(l.split("|")[0]), l.trim());
  return [...rows.values()].join("\n");
}
