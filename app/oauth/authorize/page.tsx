import { BrandMark } from "@/components/brand-mark";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getClient, getWriteMode, redirectMatches } from "@/lib/oauth";
import { hasPermission } from "@/lib/permissions";
import { decide } from "./actions";
import { ShieldCheck, Lock, Eye } from "lucide-react";

export const dynamic = "force-dynamic";
export const metadata = { title: "Connect Claude · Marketing Hub", robots: { index: false } };

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

function Problem({ text }: { text: string }) {
  return <main className="grid min-h-screen place-items-center bg-slate-50 p-6"><div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-xl"><h1 className="text-xl font-semibold text-slate-900">Can’t connect</h1><p className="mt-2 text-sm text-slate-600">{text}</p><p className="mt-4 text-sm text-slate-500">Start again from Claude: Settings → Connectors → Marketing Hub → Connect.</p></div></main>;
}

export default async function Authorize({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  if (one(sp.invalid)) return <Problem text="The request from Claude was not valid." />;
  const q = { response_type: one(sp.response_type), client_id: one(sp.client_id), redirect_uri: one(sp.redirect_uri), code_challenge: one(sp.code_challenge), code_challenge_method: one(sp.code_challenge_method), state: one(sp.state), resource: one(sp.resource) };
  const session = await getSession();
  if (!session) {
    const next = `/oauth/authorize?${new URLSearchParams(Object.entries(q).filter(([, v]) => v)).toString()}`;
    redirect(`/login?next=${encodeURIComponent(next)}`);
  }
  if (q.response_type !== "code") return <Problem text="Only the authorization code flow is supported." />;
  if (q.code_challenge_method !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(q.code_challenge)) return <Problem text="PKCE (S256) is required." />;
  const client = await getClient(q.client_id);
  if (!client) return <Problem text="This app is not registered. Only Claude can connect to the Marketing Hub." />;
  if (!redirectMatches(client.redirectUris, q.redirect_uri)) return <Problem text="The return address is not one of Claude’s. Connection refused." />;
  const host = new URL(q.redirect_uri).hostname;
  const mode = await getWriteMode(), canWrite = mode !== "off" && hasPermission(session.role, "edit_content");
  const canApprove = mode === "approve" && hasPermission(session.role, "publish_content");
  const where = host === "localhost" || host === "127.0.0.1" ? "Claude Code on this computer (localhost)" : host;

  return <main className="grid min-h-screen place-items-center bg-slate-50 p-6">
    <form action={decide} className="w-full max-w-md rounded-2xl bg-white p-8 shadow-xl">
      {Object.entries(q).filter(([k]) => !["response_type", "code_challenge_method"].includes(k)).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <div className="mb-5 flex items-center gap-3"><BrandMark /><div><h1 className="text-xl font-semibold text-slate-900">Connect {client.name} to Marketing Hub</h1><p className="text-sm text-slate-500">Signed in as {session.email}</p></div></div>
      <ul className="space-y-3 text-sm text-slate-700">
        <li className="flex gap-3"><Eye className="mt-0.5 size-4 shrink-0 text-blue-600" /><span><b>Read only.</b> Claude can look up clients, results, SEO, paid and social data, ideas, approvals waiting and alerts.</span></li>
        <li className="flex gap-3"><Lock className="mt-0.5 size-4 shrink-0 text-blue-600" /><span><b>No settings, passwords or connection keys</b>, ever.{!canWrite && " Read only: Claude can’t change anything."}</span></li>
        <li className="flex gap-3"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-blue-600" /><span>You can disconnect any time in Settings → Connections → Claude.</span></li>
      </ul>
      {canWrite && <label className="mt-5 flex cursor-pointer gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><input type="checkbox" name="write" className="mt-1" /><span><b>Also let Claude make changes</b> (optional). {canApprove ? "Create drafts (posts, ad copy, ideas), and approve or reject waiting website, ad-account and social changes. Approvals still follow each client’s limits." : "Create drafts only (posts, ad copy, ideas). Drafts still wait for approval in the Hub."} Claude asks you before each change.</span></label>}
      <p className="mt-5 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">After you allow, you’ll return to: <b className="text-slate-900">{where}</b></p>
      <div className="mt-6 flex gap-3"><button name="decision" value="deny" className="btn flex-1">Cancel</button><button name="decision" value="allow" className="btn-primary flex-1 justify-center">Allow read access</button></div>
    </form>
  </main>;
}
