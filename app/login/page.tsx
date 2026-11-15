import { login } from "./actions";
import { SubmitButton } from "@/components/client-widgets";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-950 px-4">
      <form action={login} className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-xl">
        <div className="text-xs font-semibold uppercase tracking-widest text-indigo-600">Marketing Hub</div>
        <h1 className="mt-1 text-xl font-semibold">Sign in</h1>
        {error && <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <label className="mt-5 block">
          <span className="label">Email</span>
          <input name="email" type="email" required autoComplete="email" className="input" />
        </label>
        <label className="mt-3 block">
          <span className="label">Password</span>
          <input name="password" type="password" required autoComplete="current-password" className="input" />
        </label>
        <SubmitButton className="btn-primary mt-6 w-full" pendingText="Signing in…">
          Sign in
        </SubmitButton>
      </form>
    </div>
  );
}
