"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createSession, verifyLogin } from "@/lib/auth";
import { checkReviewLogin, startReview } from "@/lib/meta-review";
import { clientIp } from "@/lib/client-ip";
import { clearAttempts, isThrottled, recordAttempt, throttleKeys } from "@/lib/auth-throttle";

const nextQ = (fd: FormData) => { const n = String(fd.get("next") ?? ""); return n.startsWith("/oauth/authorize?") ? `&next=${encodeURIComponent(n)}` : ""; };

export async function login(fd: FormData) {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const password = String(fd.get("password") ?? "");
  const h = await headers();
  const keys = throttleKeys(email, clientIp((n) => h.get(n)));
  if (await isThrottled("login", keys)) redirect(`/login?error=Too+many+attempts.+Try+again+in+15+minutes${nextQ(fd)}`);
  // Meta's app reviewers get their own page and never a team session.
  const review = await checkReviewLogin(email, password);
  if (review) { await clearAttempts("login", keys.filter((k) => k.key.startsWith("email:"))); await startReview(review); redirect("/review"); }
  const user = await verifyLogin(email, password);
  if (!user) {
    await recordAttempt("login", keys);
    redirect(`/login?error=Invalid+email+or+password${nextQ(fd)}`);
  }
  await clearAttempts("login", keys.filter((k) => k.key.startsWith("email:")));
  await createSession(user);
  // Only the Claude connector consent page may be returned to after sign-in.
  const next = String(fd.get("next") ?? "");
  redirect(next.startsWith("/oauth/authorize?") && !next.includes("//") ? next : "/dashboard");
}
