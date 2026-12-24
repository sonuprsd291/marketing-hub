"use server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients, mediaUploads, socialPosts, studioPieces } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { deleteMedia, MAX_IMAGE_BYTES, mediaUrl, sniffImage } from "@/lib/media";
import { getLink } from "@/lib/client-integrations";
import { offers } from "@/lib/client-services";
import { assertOwnMedia, saveStudioBrand, writeStudioCopy, type StudioCopy } from "@/lib/studio";
import { canBePost, cleanBrand, cleanDesign, isStudioKind, MAX_SCENES, STUDIO_LIMITS } from "@/lib/studio-rules";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (e: unknown): { ok: false; error: string } => ({ ok: false, error: e instanceof z.ZodError ? "Something in the form is not valid. Reload the page and try again." : e instanceof Error ? e.message.slice(0, 300) : "Failed" });
const theClient = async (id: unknown) => { const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(id)) }); if (!c) throw new Error("Client not found."); return c; };
const thePiece = async (id: unknown) => { const p = await db.query.studioPieces.findFirst({ where: eq(studioPieces.id, z.uuid().parse(id)) }); if (!p) throw new Error("This piece was deleted."); return p; };
const text = (max: number) => z.string().transform((s) => s.trim().slice(0, max));

export async function writeCopy(input: { clientId: string; kind: string; brief: string; scenes: number }): Promise<Result<{ copy: StudioCopy }>> {
  await requirePermission("edit_content");
  try {
    if (!isStudioKind(input.kind)) throw new Error("Choose graphic or video.");
    const brief = text(STUDIO_LIMITS.brief).parse(input.brief);
    if (brief.length < 5) throw new Error("Say what it is about first.");
    const count = Math.min(MAX_SCENES, Math.max(2, Math.round(Number(input.scenes)) || 4));
    return { ok: true, copy: await writeStudioCopy(await theClient(input.clientId), input.kind, brief, count) };
  } catch (e) { return fail(e); }
}

export async function savePiece(input: { id: string | null; clientId: string; kind: string; title: string; brief: string; caption: string; design: unknown }): Promise<Result<{ id: string }>> {
  await requirePermission("edit_content");
  try {
    const existing = input.id ? await thePiece(input.id) : null;
    const c = await theClient(existing?.clientId ?? input.clientId), kind = existing?.kind ?? input.kind;
    if (!isStudioKind(kind)) throw new Error("Choose graphic or video.");
    const design = cleanDesign(input.design, kind);
    await assertOwnMedia(c.id, design);
    const values = {
      title: text(STUDIO_LIMITS.title).parse(input.title) || design.scenes[0].headline.replace(/\s+/g, " ").trim() || (kind === "video" ? "Untitled video" : "Untitled graphic"),
      brief: text(STUDIO_LIMITS.brief).parse(input.brief), caption: text(STUDIO_LIMITS.caption).parse(input.caption), design, updatedAt: new Date(),
    };
    const [row] = existing
      ? await db.update(studioPieces).set(values).where(eq(studioPieces.id, existing.id)).returning({ id: studioPieces.id })
      : await db.insert(studioPieces).values({ ...values, clientId: c.id, kind }).returning({ id: studioPieces.id });
    revalidatePath("/content");
    return { ok: true, id: row.id };
  } catch (e) { return fail(e); }
}

async function storeImage(clientId: string, file: unknown) {
  if (!(file instanceof File) || !file.size) throw new Error("Choose an image file first.");
  if (file.size > MAX_IMAGE_BYTES) throw new Error("Image is larger than 8 MB. Use a smaller file.");
  const data = Buffer.from(await file.arrayBuffer()), type = sniffImage(data);
  if (!type) throw new Error("Only JPEG or PNG images are supported.");
  const [row] = await db.insert(mediaUploads).values({ clientId, filename: file.name.slice(0, 120), contentType: type, size: file.size, data }).returning({ id: mediaUploads.id });
  return row.id;
}

export async function uploadStudioImage(fd: FormData): Promise<Result<{ id: string }>> {
  await requirePermission("edit_content");
  try { return { ok: true, id: await storeImage((await theClient(fd.get("clientId"))).id, fd.get("file")) }; } catch (e) { return fail(e); }
}

/** Colours, logo and name that every new piece for this client starts with. */
export async function saveBrand(clientId: string, raw: unknown): Promise<Result> {
  await requirePermission("edit_content");
  try {
    const c = await theClient(clientId), b = cleanBrand(raw, c.name);
    await assertOwnMedia(c.id, { logoId: b.logoId });
    await saveStudioBrand(c.id, b);
    return { ok: true };
  } catch (e) { return fail(e); }
}

/** Adds the finished graphic to Social as a draft. It is published only after someone approves it there. */
export async function sendToSocial(fd: FormData): Promise<Result<{ clientId: string }>> {
  await requirePermission("edit_content");
  try {
    const piece = await thePiece(fd.get("id")), c = await theClient(piece.clientId);
    if (!canBePost(piece.kind, piece.design.size)) throw new Error("Only feed-size graphics can go to the Social calendar. Download this one instead.");
    if (!offers(c, "social")) throw new Error(`Social media isn't one of the services you provide to ${c.name}.`);
    if (!piece.caption.trim()) throw new Error("Add a caption first: it becomes the post text.");
    const platforms = [c.facebookPageId && "facebook", c.instagramAccountId && "instagram", (await getLink(c.id, "linkedin"))?.config.orgId && "linkedin"].filter(Boolean) as string[];
    if (!platforms.length) throw new Error("Connect a Facebook Page, Instagram account or LinkedIn page in client Setup first.");
    const mediaId = await storeImage(c.id, fd.get("file"));
    try { await db.insert(socialPosts).values({ clientId: c.id, platforms, content: piece.caption, imageUrl: mediaUrl(mediaId), results: { mediaId, studioPieceId: piece.id }, source: "manual", status: "draft" }); }
    catch (e) { await deleteMedia(mediaId); throw e; }
    await db.update(studioPieces).set({ sentAt: new Date() }).where(eq(studioPieces.id, piece.id));
    revalidatePath("/content"); revalidatePath("/social");
    return { ok: true, clientId: c.id };
  } catch (e) { return fail(e); }
}

export async function deletePiece(fd: FormData) {
  await requirePermission("delete_content");
  const id = z.uuid().parse(fd.get("id")), clientId = z.uuid().parse(fd.get("clientId"));
  await db.delete(studioPieces).where(and(eq(studioPieces.id, id), eq(studioPieces.clientId, clientId)));
  revalidatePath("/content");
  redirect(`/content?${new URLSearchParams({ client: clientId, ok: "Deleted." })}`);
}
