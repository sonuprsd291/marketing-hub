const entries = new Map<string, { expires: number; promise: Promise<unknown> }>();
/** Coalesce parallel account discovery requests; don't retain failed requests. */
export function memoAssets<T>(key: string, load: () => Promise<T>, force = false): Promise<T> {
  const existing = entries.get(key);
  if (!force && existing && existing.expires > Date.now()) return existing.promise as Promise<T>;
  if (entries.size >= 20) entries.delete(entries.keys().next().value!);
  const entry = { expires: Date.now() + 5 * 60_000, promise: Promise.resolve().then(load) as Promise<unknown> };
  entries.set(key, entry);
  entry.promise = entry.promise.catch(error => { if (entries.get(key) === entry) entries.delete(key); throw error; });
  return entry.promise as Promise<T>;
}
