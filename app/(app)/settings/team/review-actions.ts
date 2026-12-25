"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { CollabError } from "@/lib/creator-collabs";
import { createReviewLogin, endReviewLogin, extendReviewLogin } from "@/lib/meta-review";

export type ReviewState = { error?: string; email?: string; password?: string };
const owner = async () => { const u = await requirePermission("manage_team"); if (u.role !== "owner") redirect("/forbidden"); return u; };

export async function makeReviewLogin(_state: ReviewState, fd: FormData): Promise<ReviewState> {
  const u = await owner(), f = (k: string) => String(fd.get(k) ?? "");
  try {
    const r = await createReviewLogin({ email: f("email"), clientId: f("clientId"), creator: f("creator") }, u.name || u.email);
    revalidatePath("/settings/team");
    return { email: r.email, password: r.password };
  } catch (e) { return { error: e instanceof CollabError ? e.message : "Could not create the login." }; }
}
export async function keepReviewLogin() {
  await owner();
  let flash: Record<string, string> = { ok: "Review login extended to one year from today. The email and password stay the same." };
  try { await extendReviewLogin(); } catch (e) { flash = { error: e instanceof CollabError ? e.message : "Could not extend the login." }; }
  revalidatePath("/settings/team");
  redirect(`/settings/team?${new URLSearchParams(flash)}`);
}
export async function stopReviewLogin() {
  await owner();
  await endReviewLogin();
  revalidatePath("/settings/team");
  redirect(`/settings/team?${new URLSearchParams({ ok: "Review login ended. Anyone using it was signed out." })}`);
}
