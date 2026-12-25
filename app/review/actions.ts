"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { CollabError } from "@/lib/creator-collabs";
import { leaveReview, requireReviewAccess, reviewDraft, reviewSend } from "@/lib/meta-review";

async function finish(work: () => Promise<{ ok?: string; error?: string }>): Promise<never> {
  let msg: { ok?: string; error?: string };
  try { msg = await work(); } catch (e) { msg = { error: e instanceof CollabError ? e.message : "That didn’t work. Try again." }; }
  revalidatePath("/review");
  redirect(`/review?${new URLSearchParams(msg.error ? { error: msg.error.slice(0, 300) } : { ok: msg.ok ?? "Done." })}`);
}

export async function writeTestMessage(fd: FormData) {
  const { r } = await requireReviewAccess();
  await finish(async () => { await reviewDraft(r, String(fd.get("text") ?? "")); return { ok: "Message saved. It waits for approval." }; });
}
export async function sendTestMessage(fd: FormData) {
  const { r } = await requireReviewAccess();
  await finish(async () => { const s = await reviewSend(r, String(fd.get("id") ?? "")); return s.status === "sent" ? { ok: "Message sent." } : { error: s.error ?? "Not sent." }; });
}
export async function signOutReview() {
  await requireReviewAccess();
  await leaveReview();
  redirect("/login");
}
