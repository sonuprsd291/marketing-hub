"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { inviteMember, updateMember, revokeInvitation } from "@/lib/team";
import { z } from "zod";
export type InviteState={error?:string;path?:string;expiresAt?:string};
export async function createInvite(_state:InviteState,fd:FormData):Promise<InviteState>{
  const user=await requirePermission("manage_team");
  try{const result=await inviteMember(user.userId,{name:String(fd.get("name")??""),email:String(fd.get("email")??""),role:z.enum(["admin","editor","viewer"]).parse(fd.get("role"))});revalidatePath("/settings/team");return result;}catch(error){return {error:error instanceof Error?error.message:"Could not create invitation."};}
}
export async function changeMember(fd:FormData){
  const user=await requirePermission("manage_team");let error:string|undefined;
  try{await updateMember(user.userId,String(fd.get("id")),z.enum(["admin","editor","viewer"]).parse(fd.get("role")),fd.get("active")==="on");}catch(e){error=e instanceof Error?e.message:"Could not update member.";}
  revalidatePath("/settings/team");redirect(`/settings/team?${new URLSearchParams(error?{error}:{ok:"Member access updated. Previous sessions were revoked if access changed."})}`);
}
export async function revokeInvite(fd:FormData){
  const user=await requirePermission("manage_team");let error:string|undefined;
  try{await revokeInvitation(user.userId,String(fd.get("id")));}catch(e){error=e instanceof Error?e.message:"Could not revoke invitation.";}
  revalidatePath("/settings/team");redirect(`/settings/team?${new URLSearchParams(error?{error}:{ok:"Invitation revoked."})}`);
}
