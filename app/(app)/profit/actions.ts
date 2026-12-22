"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { getProfitCosts, saveProfitCosts, syncOrderFacts } from "@/lib/store-orders";
import { parseCosts } from "@/lib/store-profit-math";
import { recordSourceSync } from "@/lib/data-history";

const f = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
async function client(fd: FormData) {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(f(fd, "clientId"))) });
  if (!c) throw new Error("Client not found.");
  return c;
}
/** Back to the page with the same dates. */
function done(fd: FormData, id: string, msg: { ok?: string; error?: string }): never {
  const q = new URLSearchParams(f(fd, "query"));
  q.set("client", id); q.delete("ok"); q.delete("error");
  if (msg.ok) q.set("ok", msg.ok);
  if (msg.error) q.set("error", msg.error);
  revalidatePath("/profit");
  redirect(`/profit?${q}`);
}

export async function saveCostsAction(fd: FormData) {
  await requirePermission("manage_clients");
  const c = await client(fd), old = await getProfitCosts(c.id);
  // Products not on screen (nothing sold in these dates) keep their cost; an emptied box removes it.
  const products: Record<string, unknown> = { ...old.products };
  for (const [k, v] of fd.entries()) if (k.startsWith("cost:")) products[k.slice(5)] = String(v).trim();
  const num = (k: string) => f(fd, k);
  await saveProfitCosts(c.id, parseCosts(JSON.stringify({ saved: true, products, productPct: num("productPct"), shipping: num("shipping"), returnShipping: num("returnShipping"), packaging: num("packaging"), codFee: num("codFee"), gatewayPct: num("gatewayPct"), gstPct: num("gstPct") })));
  done(fd, c.id, { ok: "Costs saved. Profit is worked out again with them." });
}

export async function loadOrdersAction(fd: FormData) {
  await requirePermission("sync_data");
  const c = await client(fd);
  let msg: { ok?: string; error?: string };
  try {
    const r = await syncOrderFacts(c);
    if (r !== null) await recordSourceSync(c.id, "store_orders", true).catch(() => {});
    msg = r === null ? { error: "No store with order sync is connected." } : { ok: `Orders loaded: ${r}.` };
  } catch (e) { msg = { error: `Orders not loaded. ${e instanceof Error ? e.message.slice(0, 240) : "Try again."}` }; }
  done(fd, c.id, msg);
}
