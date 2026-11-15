"use server";

import { redirect } from "next/navigation";
import { createSession, verifyLogin } from "@/lib/auth";

export async function login(fd: FormData) {
  const email = String(fd.get("email") ?? "");
  const password = String(fd.get("password") ?? "");
  const user = await verifyLogin(email, password);
  if (!user) redirect("/login?error=Invalid+email+or+password");
  await createSession(user);
  redirect("/dashboard");
}
