"use server";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { db, clients } from "@/lib/db";
import { collectMapResults, postMapChecks, saveMapSetup } from "@/lib/map-grid";
import { cleanMapKeywords, parseCoords } from "@/lib/map-grid-rules";
import { hasPermission } from "@/lib/permissions";

const f = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
type Msg = { ok?: string; error?: string };
const err = (e: unknown): Msg => ({ error: (e instanceof Error ? e.message : "Something went wrong.").slice(0, 300) });
function done(fd: FormData, msg: Msg): never {
  const q = new URLSearchParams({ client: f(fd, "clientId"), part: "map", loc: f(fd, "location"), ...(f(fd, "q") ? { q: f(fd, "q") } : {}), ...msg });
  revalidatePath("/local");
  redirect(`/local?${q}`);
}
async function client(fd: FormData) {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(f(fd, "clientId"))) });
  if (!c) throw new Error("Client not found.");
  return c;
}

/** Saves the searches and area. Weekly checks cost money, so only an owner or admin can switch them. */
export async function saveMapSearches(fd: FormData) {
  const user = await requirePermission("edit_content");
  let msg: Msg;
  try {
    const c = await client(fd), raw = f(fd, "center"), center = raw ? parseCoords(raw) : null;
    if (raw && !center) throw new Error("That link has no position in it. Open the branch on Google Maps, wait for the address bar to change, then copy the full link.");
    const keywords = cleanMapKeywords([f(fd, "keywords"), ...fd.getAll("keyword").map(String)].join("\n"));
    await saveMapSetup(c.id, f(fd, "location"), { keywords, reachKm: Number(f(fd, "reach")), center, ...(hasPermission(user.role, "manage_clients") ? { weekly: fd.get("weekly") === "on" } : {}) });
    msg = { ok: keywords.length ? "Saved. Press Check now to see where the branch ranks." : "Saved. No searches are tracked." };
  } catch (e) { msg = err(e); }
  done(fd, msg);
}

/** Paid, so owner/admin only, like live Google positions. */
export async function checkMapNow(fd: FormData) {
  await requirePermission("manage_clients");
  let msg: Msg;
  try { msg = { ok: `${await postMapChecks(await client(fd), f(fd, "location"))}. Results usually arrive within 45 minutes.` }; }
  catch (e) { msg = err(e); }
  done(fd, msg);
}

/** Reads what has arrived without waiting for the 15-minute job. Free. */
export async function readMapResults(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg;
  try { const r = await collectMapResults(); msg = r.errors.length ? { error: r.errors[0] } : { ok: r.saved ? "New results loaded." : "Nothing new yet. Results usually arrive within 45 minutes." }; }
  catch (e) { msg = err(e); }
  done(fd, msg);
}
