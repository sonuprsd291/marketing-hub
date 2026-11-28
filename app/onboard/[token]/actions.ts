"use server";
import { redirect } from "next/navigation";
import { clientForToken, parseIntake, saveIntake } from "@/lib/client-intake";

/** Public: a client submits their onboarding form. Saved for the agency to review; nothing changes in the client record yet. */
export async function submitIntake(fd: FormData) {
  const token = String(fd.get("token") ?? "");
  const c = await clientForToken(token);
  if (!c) redirect(`/onboard/${encodeURIComponent(token)}`);
  let error = "";
  try { await saveIntake(c.id, parseIntake(fd)); } catch (e) { error = e instanceof Error ? e.message : "Something went wrong. Please try again."; }
  redirect(`/onboard/${token}?${error ? `error=${encodeURIComponent(error.slice(0, 200))}` : "done=1"}`);
}
