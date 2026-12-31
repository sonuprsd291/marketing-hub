"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { db, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import * as map from "@/lib/seo-map";
import { whatIsWrong } from "@/lib/form-text";
import { EDIT_BOXES, editSchema } from "@/lib/seo-map-schema";
import type { Edit, MapState, Patch } from "@/lib/seo-map-edit";

/* The Keyword Review screen calls these directly and keeps working on its own copy, so nothing here redirects. */
type Tags = { rev: number; undo: string | null; redo: string | null };
export type EditReply = (Tags & { label: string; patch?: Patch; /** Sent when the screen was behind. */ state?: MapState }) | { error: string; state?: MapState };
const text = (e: unknown, sent?: unknown) => (e instanceof z.ZodError ? whatIsWrong(e, sent, EDIT_BOXES) ?? "That edit wasn't understood. Reload the page and try again." : e instanceof Error ? e.message : "Something went wrong.").slice(0, 400);
async function start(clientId: string) {
  const user = await requirePermission("edit_content"), c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(clientId)) });
  if (!c) throw new Error("Client not found.");
  return { c, by: user.name };
}
export async function editMap(clientId: string, edit: Edit | "undo" | "redo", rev: number): Promise<EditReply> {
  const { c, by } = await start(clientId);
  try {
    const r = await map.editMap(c, edit === "undo" || edit === "redo" ? edit : editSchema.parse(edit), by), tags = { rev: r.rev, undo: r.undo, redo: r.redo, label: r.label };
    if (typeof edit === "string") return { ...tags, patch: r.patch, ...(r.rev !== rev + 1 ? { state: r.state } : {}) };
    return r.rev === rev + 1 || !r.patch.length && r.rev === rev ? tags : { ...tags, state: r.state };
  } catch (e) { return { error: text(e, edit), state: (await map.loadMap(c)).state }; }
}
export async function suggestPages(clientId: string): Promise<{ view: map.MapView; counts: { existing: number; new: number; unassigned: number; live: number; check: number; outside: number }; total: string; tooMany: boolean; changed: boolean } | { error: string }> {
  const { c, by } = await start(clientId);
  try { const r = await map.suggestMap(c, by); return { view: await map.loadMap(c), counts: r.counts, total: r.total, tooMany: r.tooMany, changed: r.changed }; } catch (e) { return { error: text(e) }; }
}
export async function previewSave(clientId: string): Promise<map.SavePreview | { error: string }> {
  const { c } = await start(clientId);
  try { return await map.previewSave(c); } catch (e) { return { error: text(e) }; }
}
export async function saveMap(clientId: string, rev: number, acceptRisk: boolean): Promise<{ view: map.MapView } | { error: string }> {
  const { c, by } = await start(clientId);
  try { await map.saveMap(c, by, { rev, acceptRisk }); revalidatePath("/seo", "layout"); return { view: await map.loadMap(c) }; } catch (e) { return { error: text(e) }; }
}
export async function restoreMap(clientId: string, version: string | null): Promise<{ view: map.MapView; when: string } | { error: string }> {
  const { c, by } = await start(clientId);
  try { const r = await map.restoreVersion(c, version ? z.uuid().parse(version) : null, by); revalidatePath("/seo", "layout"); return { view: await map.loadMap(c), when: r.when }; } catch (e) { return { error: text(e) }; }
}
