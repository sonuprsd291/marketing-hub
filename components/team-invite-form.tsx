"use client";
import {Select} from "@/components/select";

import { useActionState } from "react";
import { createInvite, type InviteState } from "@/app/(app)/settings/team/actions";
import { ROLE_DESCRIPTION, ROLE_LABEL, type UserRole } from "@/lib/permissions";
import { SubmitButton } from "./client-widgets";
import { CopyText } from "./channel-tools";
export function TeamInviteForm({role}:{role:UserRole}){
  const [state,action]=useActionState<InviteState,FormData>(createInvite,{});
  const roles=role==="owner"?["admin","editor","viewer"] as const:["editor","viewer"] as const;
  const url=state.path&&typeof window!=="undefined"?new URL(state.path,window.location.origin).href:state.path;
  return <><form action={action} className="grid gap-4 md:grid-cols-2"><label><span className="label">Full name</span><input name="name" className="input" maxLength={120} autoComplete="off" placeholder="Team member name"/><small className="field-note">Optional. They can change it when they join.</small></label><label><span className="label">Work email</span><input name="email" type="email" required className="input" autoComplete="off" placeholder="name@youragency.com"/><small className="field-note">One address. They sign in with it.</small></label><label><span className="label">Agency-wide role</span><Select aria-label="Agency-wide role" name="role" className="input" defaultValue="editor">{roles.map(r=><option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select><small className="field-note">What they may do, for every client.</small></label><div className="md:pt-[26px]"><SubmitButton permission="manage_team" className="btn-primary" pendingText="Creating invite…">Create invitation link</SubmitButton></div><p className="text-xs leading-6 text-slate-500 md:col-span-2">Roles apply to every client workspace. Invite links expire in 7 days and work once. You share the link yourself; this does not send an email. Creating another invitation for the same email revokes the previous link.</p></form>{state.error&&<p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-xs text-red-700">{state.error}</p>}{url&&<div className="invite-result" role="status"><p className="mb-2 text-sm font-semibold">Invitation ready</p><p className="mb-3 text-xs text-slate-500">Share this private link with the intended teammate. They will set their own password. It is only shown here after creation.</p><input aria-label="Private invitation link" readOnly className="input mb-3" value={url}/><CopyText text={url} label="Copy link"/></div>}<details className="mt-5 text-xs text-slate-500"><summary>What can each role do?</summary><ul className="mt-3 space-y-2">{roles.map(r=><li key={r}><strong>{ROLE_LABEL[r]}:</strong> {ROLE_DESCRIPTION[r]}</li>)}</ul></details></>;
}
