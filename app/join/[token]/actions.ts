"use server";
import {redirect} from "next/navigation";
import {getSession,createSession} from "@/lib/auth";
import {acceptInvitation} from "@/lib/team";
export type JoinState={error?:string};
export async function joinTeam(_state:JoinState,fd:FormData):Promise<JoinState>{
 if(await getSession())return {error:"Sign out of the current account before accepting this invitation."};
 let user;
 try{const password=String(fd.get("password")??"");if(password!==fd.get("confirm"))throw new Error("Passwords do not match.");user=await acceptInvitation(String(fd.get("token")??""),String(fd.get("name")??""),password);}catch(e){return {error:e instanceof Error?e.message:"Could not accept this invitation."};}
 await createSession(user);redirect("/dashboard");
}
