import { BrandLockup } from "@/components/brand-mark";
import Link from "next/link";
import { forgotPassword } from "./actions";
import { SubmitButton } from "@/components/client-widgets";

export const dynamic = "force-dynamic";
export const metadata = { title: "Forgot password", robots: { index: false, follow: false } };

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ error?: string; sent?: string }> }) {
  const { error, sent } = await searchParams;
  return (
    <div className="login-bg flex min-h-screen flex-col items-center justify-center gap-6 px-4">
      <BrandLockup />
      <form action={forgotPassword} className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-xl">
        <div className="page-eyebrow">Account recovery</div>
        <h1 className="mt-1 text-xl font-semibold">Forgot your password?</h1>
        {sent ? (
          <p className="mt-4 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">If an account exists for that email, a reset link is on its way. It works once and expires in 1 hour.</p>
        ) : (
          <>
            <p className="mt-2 text-sm text-slate-500">Enter your email and we&apos;ll send you a link to choose a new password.</p>
            {error && <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <label className="mt-5 block">
              <span className="label">Email</span>
              <input name="email" type="email" required autoComplete="email" className="input" />
            <small className="field-note">The one you sign in to the Hub with.</small></label>
            <SubmitButton className="btn-primary mt-6 w-full" pendingText="Sending…">Send reset link</SubmitButton>
          </>
        )}
        <Link href="/login" className="link mt-5 block text-center text-sm">Back to sign in</Link>
      </form>
    </div>
  );
}
