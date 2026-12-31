import { BrandLockup } from "@/components/brand-mark";
import Link from "next/link";
import { resetLinkOwner } from "@/lib/password-reset";
import { resetPassword } from "./actions";
import { PasswordInput } from "@/components/password-input";
import { SubmitButton } from "@/components/client-widgets";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reset password", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function ResetPasswordPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string }> }) {
  const { token } = await params;
  const { error } = await searchParams;
  const owner = await resetLinkOwner(token);
  return (
    <div className="login-bg flex min-h-screen flex-col items-center justify-center gap-6 px-4">
      <BrandLockup />
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-xl">
        <div className="page-eyebrow">Account recovery</div>
        {!owner ? (
          <>
            <h1 className="mt-1 text-xl font-semibold">Link unavailable</h1>
            <p className="mt-3 text-sm text-slate-500">This reset link is invalid, already used or expired. Request a new one.</p>
            <Link href="/forgot-password" className="btn mt-6 w-full">Request a new link</Link>
          </>
        ) : (
          <form action={resetPassword}>
            <h1 className="mt-1 text-xl font-semibold">Choose a new password</h1>
            <p className="mt-2 text-sm text-slate-500">For {owner.email}. You&apos;ll be signed out everywhere else.</p>
            {error && <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <input type="hidden" name="token" value={token} />
            <div className="mt-5">
              <label htmlFor="new-password" className="label">New password</label>
              <PasswordInput id="new-password" name="password" required minLength={12} autoComplete="new-password" className="input" /><small className="field-note">12 to 72 characters.</small>
            </div>
            <div className="mt-3">
              <label htmlFor="confirm-password" className="label">Confirm new password</label>
              <PasswordInput id="confirm-password" name="confirm" required minLength={12} autoComplete="new-password" className="input" /><small className="field-note">Type the same password again.</small>
            </div>
            <SubmitButton className="btn-primary mt-6 w-full" pendingText="Saving…">Update password</SubmitButton>
          </form>
        )}
      </div>
    </div>
  );
}
