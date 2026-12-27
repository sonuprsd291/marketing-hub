import { BrandLockup } from "@/components/brand-mark";
import { OutArrow } from "@/components/move-arrow";
import {invitation} from "@/lib/team";
import {getSession} from "@/lib/auth";
import {ROLE_LABEL,ROLE_DESCRIPTION} from "@/lib/permissions";
import {JoinTeamForm} from "@/components/join-team-form";
import Link from "next/link";
export const dynamic="force-dynamic";
export const metadata={title:"Join your team",robots:{index:false,follow:false}};
export default async function JoinPage({params}:{params:Promise<{token:string}>}){const {token}=await params;const invite=await invitation(token),session=await getSession();return <main className="flex min-h-screen flex-col items-center justify-center gap-6 p-5 login-bg"><BrandLockup /><section className="w-full max-w-lg rounded-2xl bg-white p-8 shadow-xl"><p className="text-xs font-semibold uppercase tracking-widest text-indigo-500">Marketing Hub</p><h1 className="mt-3 text-2xl font-semibold tracking-tight">{invite?"Join your team":"Invitation unavailable"}</h1>{!invite?<><p className="mt-4 text-sm leading-7 text-slate-500">This invitation may have expired, been revoked or already been accepted. Ask your agency administrator for a fresh invitation.</p><Link href="/login" className="btn mt-6">Go to sign in</Link></>:<><p className="mt-4 text-sm text-slate-700">You are invited as <strong>{invite.email}</strong>.</p><p className="mt-2 text-xs leading-6 text-slate-500"><strong>{ROLE_LABEL[invite.role]}:</strong> {ROLE_DESCRIPTION[invite.role]} Access is agency-wide, across all client workspaces.</p>{session?<div className="mt-6 rounded-lg bg-amber-50 p-4 text-sm leading-7 text-amber-800">You are signed in as {session.email}. Sign out from the app, then reopen this private invitation to accept it as the invited account.<Link href="/settings" className="link mt-3 block">Back to your account <OutArrow /></Link></div>:<JoinTeamForm token={token} name={invite.name??""}/>}</>}</section></main>;}
