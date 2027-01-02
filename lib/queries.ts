import { cache } from "react";
import { asc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import { db, clients } from "./db";

export const clientOptions = cache(() =>
  db.select({ id: clients.id, name: clients.name, clientGroup: clients.clientGroup, website: clients.website, services: clients.services, websiteType: clients.websiteType }).from(clients).orderBy(asc(clients.name)));

export const activeClients = () => db.select().from(clients).where(eq(clients.active, true)).orderBy(asc(clients.name));

export async function getClientOr404(id: string | undefined | null) {
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const c = await db.query.clients.findFirst({ where: eq(clients.id, id) });
  if (!c) notFound();
  return c;
}

export const findClient = cache(async (id: string | undefined | null) => {
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  return (await db.query.clients.findFirst({ where: eq(clients.id, id) })) ?? null;
});

export type SP = Promise<Record<string, string | string[] | undefined>>;
export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Cookie holding the globally selected client (sidebar switcher). */
export const CLIENT_COOKIE = "mh_client";

/** Selected client: an explicit ?client= link wins, otherwise the sidebar selection. */
export async function selectedClientId(sp?: Record<string, string | string[] | undefined>) {
  const id = one(sp?.client) ?? (await cookies()).get(CLIENT_COOKIE)?.value ?? null;
  if (!id) return null;
  // Never turn a broken/deleted client link into an agency-wide data view.
  if (!(await findClient(id))) {
    // A stale remembered selection must not break the shared layout on every route.
    // Explicit invalid/deleted links still fail closed instead of displaying all clients.
    if (sp?.client !== undefined) notFound();
    return null;
  }
  return id;
}
