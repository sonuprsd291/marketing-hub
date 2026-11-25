"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { clientIp } from "@/lib/client-ip";
import { isThrottled, recordAttempt, throttleKeys } from "@/lib/auth-throttle";
import { requestPasswordReset } from "@/lib/password-reset";

export async function forgotPassword(fd: FormData) {
  const email = String(fd.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  const h = await headers();
  const keys = throttleKeys(email, clientIp((n) => h.get(n)));
  if (await isThrottled("reset", keys)) redirect("/forgot-password?error=Too+many+requests.+Try+again+in+15+minutes");
  await recordAttempt("reset", keys);
  // Same response whether or not the account exists.
  await requestPasswordReset(email).catch((e) => console.error("Password reset request failed:", e instanceof Error ? e.message : e));
  redirect("/forgot-password?sent=1");
}
