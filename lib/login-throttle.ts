// In-memory login throttle: 5 failures per key within 15 minutes → locked until window ends.
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 5;
const fails = new Map<string, number[]>();

function recent(key: string, now: number) {
  const list = (fails.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (list.length) fails.set(key, list);
  else fails.delete(key);
  return list;
}

export function isLocked(key: string, now = Date.now()) {
  return recent(key, now).length >= MAX_FAILS;
}

export function recordFailure(key: string, now = Date.now()) {
  const list = recent(key, now);
  list.push(now);
  fails.set(key, list);
  if (fails.size > 5000) for (const k of fails.keys()) recent(k, now);
}

export function clearFailures(key: string) {
  fails.delete(key);
}
