"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createSession, verifyLogin } from "@/lib/auth";
import { clientIp } from "@/lib/client-ip";
import { clearAttempts, isThrottled, recordAttempt, throttleKeys } from "@/lib/auth-throttle";

export async function login(fd: FormData) {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const password = String(fd.get("password") ?? "");
  const h = await headers();
  const keys = throttleKeys(email, clientIp((n) => h.get(n)));
  if (await isThrottled("login", keys)) redirect("/login?error=Too+many+attempts.+Try+again+in+15+minutes");
  const user = await verifyLogin(email, password);
  if (!user) {
    await recordAttempt("login", keys);
    redirect("/login?error=Invalid+email+or+password");
  }
  await clearAttempts("login", keys.filter((k) => k.key.startsWith("email:")));
  await createSession(user);
  redirect("/dashboard");
}
