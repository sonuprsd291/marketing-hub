import { asc, eq } from "drizzle-orm";
import { db, clients, type Client } from "./db";
import { clientOf, leadOf, siblingsOf } from "./client-groups";

export type ClientGroup = { name: string; lead: Client; businesses: Client[] };

/** The client a business belongs to: its name, the lead business (reports live on it) and every active business, lead first. */
export async function clientGroupOf(c: Client): Promise<ClientGroup> {
  const all = await db.select().from(clients).where(eq(clients.active, true)).orderBy(asc(clients.name));
  const businesses = siblingsOf(all.some((x) => x.id === c.id) ? all : [...all, c], c);
  const lead = leadOf(businesses);
  return { name: clientOf(c), lead, businesses: [lead, ...businesses.filter((b) => b.id !== lead.id)] };
}
