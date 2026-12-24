import "server-only";
import { randomBytes } from "node:crypto";
import type { Client } from "./db";
import { getSetting, setSetting } from "./settings";
import { crawlUrl } from "./url-crawl";
import { probeResult, type Probe } from "./missing-page-rules";

const key = (clientId: string) => `missing_page:${clientId}`;
const RECHECK_MS = 7 * 864e5;
const originOf = (c: Pick<Client, "website">) => { try { return c.website ? new URL(c.website).origin : null; } catch { return null; } };

/** The last test with a made-up address, or null when none ran for this website. */
export async function savedProbe(c: Pick<Client, "id" | "website">): Promise<Probe | null> {
  const raw = await getSetting(key(c.id)).catch(() => null), origin = originOf(c);
  try { const p = raw ? JSON.parse(raw) as Probe : null; return p && origin && new URL(p.url).origin === origin ? p : null; } catch { return null; }
}
/** Opens one made-up address, at most once a week unless `force`. Read-only. */
export async function probeMissingPage(c: Pick<Client, "id" | "website">, force = false): Promise<Probe | null> {
  const origin = originOf(c), old = await savedProbe(c);
  if (!origin) return null;
  if (!force && old && old.result !== "unknown" && Date.now() - Date.parse(old.at) < RECHECK_MS) return old;
  const url = `${origin}/page-check-${randomBytes(8).toString("hex")}`, r = await crawlUrl(url, 12_000);
  const p: Probe = { at: new Date().toISOString(), url, status: r.status, finalUrl: r.finalUrl, result: probeResult(url, r) };
  await setSetting(key(c.id), JSON.stringify(p));
  return p;
}
