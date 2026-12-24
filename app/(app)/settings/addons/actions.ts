"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { db, addons } from "@/lib/db";
import { ADDON_KINDS, addonFileProblem, safeFilename, type AddonKind } from "@/lib/addon-rules";

const text = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();
const versionOf = (fd: FormData) => {
  const v = text(fd, "version").replace(/^v/i, "");
  if (!/^\d[\w.-]{0,19}$/.test(v)) throw new Error("Enter the version as a number, for example 1.2.0.");
  return v;
};
async function fileOf(fd: FormData) {
  const file = fd.get("file");
  if (!(file instanceof File)) throw new Error("Choose a file first.");
  const data = Buffer.from(await file.arrayBuffer()), problem = addonFileProblem(file.name, data);
  if (problem) throw new Error(problem);
  return { filename: safeFilename(file.name), size: data.length, data };
}
async function finish(work: () => Promise<string>): Promise<never> {
  let message: { ok: string } | { error: string };
  try { message = { ok: await work() }; }
  // Database errors can carry the whole uploaded file, so only our own short messages are shown.
  catch (e) { message = { error: e instanceof Error && e.constructor === Error && e.message.length < 200 ? e.message : "Could not save. Try again." }; }
  revalidatePath("/settings/addons");
  redirect(`/settings/addons?${new URLSearchParams(message)}`);
}

export async function addAddon(fd: FormData) {
  const user = await requirePermission("manage_settings");
  await finish(async () => {
    const name = text(fd, "name").slice(0, 80), kind = text(fd, "kind");
    if (!name) throw new Error("Enter a name.");
    if (!Object.hasOwn(ADDON_KINDS, kind)) throw new Error("Choose where it is used.");
    await db.insert(addons).values({ name, kind: kind as AddonKind, version: versionOf(fd), description: text(fd, "description").slice(0, 500), ...(await fileOf(fd)), uploadedBy: user.userId });
    return `${name} added.`;
  });
}

/** Replaces the file with a newer version. Sites that already have it installed are not touched. */
export async function replaceAddon(fd: FormData) {
  const user = await requirePermission("manage_settings");
  await finish(async () => {
    const id = z.uuid().safeParse(fd.get("id"));
    if (!id.success) throw new Error("Add-on not found.");
    const [row] = await db.update(addons).set({ version: versionOf(fd), ...(await fileOf(fd)), uploadedBy: user.userId, updatedAt: new Date() }).where(eq(addons.id, id.data)).returning({ name: addons.name, version: addons.version });
    if (!row) throw new Error("Add-on not found.");
    return `${row.name} is now version ${row.version}.`;
  });
}

export async function deleteAddon(fd: FormData) {
  await requirePermission("manage_settings");
  await finish(async () => {
    const id = z.uuid().safeParse(fd.get("id"));
    const [row] = id.success ? await db.delete(addons).where(eq(addons.id, id.data)).returning({ name: addons.name }) : [];
    if (!row) throw new Error("Add-on not found.");
    return `${row.name} deleted.`;
  });
}
