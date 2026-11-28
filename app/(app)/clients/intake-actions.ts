"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { getClientOr404 } from "@/lib/queries";
import { applyIntake, createIntakeLink, disableIntakeLink, dismissIntake } from "@/lib/client-intake";

const done = (id: string, msg: { ok?: string; error?: string }): never => {
  revalidatePath(`/clients/${id}/edit`);
  const q = msg.ok ? `ok=${encodeURIComponent(msg.ok)}` : `error=${encodeURIComponent(msg.error ?? "")}`;
  redirect(`/clients/${id}/edit?${q}#onboarding`);
};
const clientOf = async (fd: FormData) => getClientOr404(z.uuid().parse(String(fd.get("clientId") ?? "")));

export async function createIntake(fd: FormData) {
  await requirePermission("manage_clients");
  const c = await clientOf(fd);
  const base = process.env.APP_URL;
  if (!base) done(c.id, { error: "Set APP_URL on the server so the link points to your app's address." });
  await createIntakeLink(c.id, base!);
  done(c.id, { ok: "Onboarding link ready. Copy it and send it to the client." });
}

export async function disableIntake(fd: FormData) {
  await requirePermission("manage_clients");
  const c = await clientOf(fd);
  await disableIntakeLink(c.id);
  done(c.id, { ok: "The onboarding link was turned off." });
}

export async function applyIntakeAnswers(fd: FormData) {
  await requirePermission("manage_clients");
  const c = await clientOf(fd);
  let msg: { ok?: string; error?: string };
  try { const n = await applyIntake(c, fd.getAll("use").map(String)); msg = { ok: `${n} answer${n === 1 ? "" : "s"} saved to ${c.name}.` }; }
  catch (e) { msg = { error: e instanceof Error ? e.message : "Could not apply the answers." }; }
  done(c.id, msg);
}

export async function dismissIntakeAnswers(fd: FormData) {
  await requirePermission("manage_clients");
  const c = await clientOf(fd);
  await dismissIntake(c.id);
  done(c.id, { ok: "Submitted answers dismissed." });
}
