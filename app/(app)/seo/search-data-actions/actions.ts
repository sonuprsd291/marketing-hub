"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { saveVolumes, lookupVolumes } from "@/lib/keyword-data";
import { decodeFile, parseVolumeFile, VOLUME_IMPORT } from "@/lib/keyword-volume-import";
import { keywordList } from "@/lib/gsc-store-math";

const field = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const text = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.").slice(0, 700);
async function client(fd: FormData) {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(field(fd, "clientId"))) });
  if (!c) throw new Error("Client not found.");
  return c;
}
/** Back to the Search data screen the form came from (only that screen), with a message. */
function back(fd: FormData, clientId: string, msg: { ok?: string; error?: string }, fallback: Record<string, string>): never {
  const from = field(fd, "back");
  const q = new URLSearchParams(from.startsWith("/seo/search-data?") ? from.slice("/seo/search-data?".length) : { client: clientId, ...fallback });
  q.delete("ok"); q.delete("error");
  if (msg.ok) q.set("ok", msg.ok);
  if (msg.error) q.set("error", msg.error);
  revalidatePath("/seo/search-data");
  redirect(`/seo/search-data?${q}`);
}

/** A Keyword Planner (or Semrush / Ahrefs / CSV) keyword file → stored monthly searches. Changes nothing on the website. */
export async function uploadVolumes(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  let msg: { ok?: string; error?: string };
  try {
    const file = fd.get("file");
    if (!(file instanceof File) || !file.size) throw new Error("Choose a keyword file first.");
    if (file.size > VOLUME_IMPORT.maxBytes) throw new Error(`That file is over ${VOLUME_IMPORT.maxBytes / 1024 / 1024} MB. Split it, or download fewer keyword ideas.`);
    const r = parseVolumeFile(decodeFile(new Uint8Array(await file.arrayBuffer())));
    if (r.error) throw new Error(r.error);
    if (!r.rows.length) throw new Error("No keywords with a monthly search number were found in that file.");
    const saved = await saveVolumes(c.id, r.rows, "upload");
    msg = { ok: `${saved.toLocaleString("en-IN")} keyword volume${saved === 1 ? "" : "s"} saved from ${r.format}.${r.ranged ? ` ${r.ranged.toLocaleString("en-IN")} came as ranges (e.g. 1K–10K); the middle of each range is used.` : ""}${r.skipped ? ` ${r.skipped.toLocaleString("en-IN")} row${r.skipped === 1 ? "" : "s"} skipped (no keyword or no number).` : ""}` };
  } catch (e) { msg = { error: text(e) }; }
  back(fd, c.id, msg, { view: "volumes" });
}

/** Monthly searches for a pasted keyword list, tracked or not (Keyword Planner free; DataForSEO within the monthly limit). */
export async function lookupKeywordVolumes(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  let msg: { ok?: string; error?: string };
  try {
    const keywords = keywordList(field(fd, "keywords"));
    if (!keywords.length) throw new Error("Paste at least one keyword.");
    const r = await lookupVolumes(c, keywords);
    const found = r.keywords.filter((k) => (r.volumes.get(k)?.searches ?? null) !== null).length;
    msg = r.error ? { error: `Couldn't get monthly searches. ${r.error}` }
      : found ? { ok: `Monthly searches for ${found} of ${r.keywords.length} keyword${r.keywords.length === 1 ? "" : "s"}${found < r.keywords.length ? " (Google has no number for the rest: too few searches)" : ""}.` }
      : { error: "Google has no monthly search number for these keywords (too few searches)." };
  } catch (e) { msg = { error: text(e) }; }
  back(fd, c.id, msg, { view: "searches" });
}
