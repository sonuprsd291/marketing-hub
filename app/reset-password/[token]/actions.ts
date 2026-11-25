"use server";

import { redirect } from "next/navigation";
import { completePasswordReset } from "@/lib/password-reset";

export async function resetPassword(fd: FormData) {
  const token = String(fd.get("token") ?? "");
  const password = String(fd.get("password") ?? "");
  let error: string | undefined;
  try {
    if (password !== fd.get("confirm")) throw new Error("Passwords do not match.");
    await completePasswordReset(token, password);
  } catch (e) {
    error = e instanceof Error ? e.message : "Could not reset the password.";
  }
  if (error) redirect(`/reset-password/${encodeURIComponent(token)}?${new URLSearchParams({ error })}`);
  redirect("/login?ok=Password+updated.+Sign+in+with+your+new+password.");
}
