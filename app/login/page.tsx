import Link from "next/link";
import { PasswordInput } from "@/components/password-input";
import { login } from "./actions";
import { SubmitButton } from "@/components/client-widgets";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string; next?: string }> }) {
  const { error, ok, next } = await searchParams;
  const forClaude = typeof next === "string" && next.startsWith("/oauth/authorize?");
  return (
    <div className="login-bg flex min-h-screen flex-col items-center justify-center gap-6 px-4">
      <div className="flex items-center gap-3 text-white">
        <span className="brand-mark" aria-label="DBS">dbs<span aria-hidden="true" className="brand-spark">✦</span></span>
        <div><div className="text-base font-bold leading-tight tracking-tight">Marketing Hub</div><div className="text-[11px] leading-tight text-[#9eacd0]">Marketing With DBS</div></div>
      </div>
      <form action={login} className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-xl">
        <div className="page-eyebrow">Welcome back</div>
        <h1 className="mt-1 text-xl font-semibold">Sign in</h1>
        {forClaude && <><input type="hidden" name="next" value={next} /><p className="mt-2 text-sm text-slate-600">Sign in to connect Claude to the Marketing Hub.</p></>}
        {ok && <p className="mt-4 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{ok}</p>}
        {error && <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <label className="mt-5 block">
          <span className="label">Email</span>
          <input name="email" type="email" required autoComplete="email" className="input" />
        </label>
        <div className="mt-3">
          <label htmlFor="login-password" className="label">Password</label>
          <PasswordInput id="login-password" name="password" required autoComplete="current-password" className="input" />
        </div>
        <SubmitButton className="btn-primary mt-6 w-full" pendingText="Signing in…">
          Sign in
        </SubmitButton>
        <Link href="/forgot-password" className="link mt-4 block text-center text-sm">Forgot password?</Link>
      </form>
    </div>
  );
}
