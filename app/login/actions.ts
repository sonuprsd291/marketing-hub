"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createSession, verifyLogin } from "@/lib/auth";
import { clearFailures, isLocked, recordFailure } from "@/lib/login-throttle";

export async function login(fd: FormData) {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const password = String(fd.get("password") ?? "");
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const keys = [`ip:${ip}`, `email:${email}`];
  if (keys.some((k) => isLocked(k))) redirect("/login?error=Too+many+attempts.+Try+again+in+15+minutes");
  const user = await verifyLogin(email, password);
  if (!user) {
    keys.forEach((k) => recordFailure(k));
    redirect("/login?error=Invalid+email+or+password");
  }
  keys.forEach(clearFailures);
  await createSession(user);
  redirect("/dashboard");
}
