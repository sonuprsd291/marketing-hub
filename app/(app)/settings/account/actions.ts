"use server";
import {eq,sql} from "drizzle-orm";
import bcrypt from "bcryptjs";
import {revalidatePath} from "next/cache";
import {redirect} from "next/navigation";
import {z} from "zod";
import {requirePermission,createSession} from "@/lib/auth";
import {validatePassword} from "@/lib/permissions";
import {db,users} from "@/lib/db";
export async function saveOwnProfile(fd:FormData){const user=await requirePermission("edit_profile");const parsed=z.string().trim().min(1).max(120).safeParse(fd.get("name"));if(!parsed.success)redirect("/settings?tab=account&error=Enter+a+name+between+1+and+120+characters");await db.update(users).set({name:parsed.data}).where(eq(users.id,user.userId));revalidatePath("/settings");redirect("/settings?tab=account&ok=Profile+saved#settings-account");}
export async function changeOwnPassword(fd:FormData){
 const user=await requirePermission("edit_profile");let error:string|undefined;
 try{const password=String(fd.get("password")??"");validatePassword(password);if(password!==fd.get("confirm"))throw new Error("New passwords do not match.");const current=await db.query.users.findFirst({where:eq(users.id,user.userId)});if(!current||!await bcrypt.compare(String(fd.get("current")??""),current.passwordHash))throw new Error("Current password is incorrect.");const [updated]=await db.update(users).set({passwordHash:await bcrypt.hash(password,12),sessionVersion:sql`${users.sessionVersion}+1`}).where(eq(users.id,user.userId)).returning();await createSession(updated);}catch(e){error=e instanceof Error?e.message:"Could not change password.";}
 redirect(`/settings?tab=account&${new URLSearchParams(error?{error}:{ok:"Password changed. Other sessions have been revoked."})}#settings-account`);
}

export async function signOutEverywhere(){
 const user=await requirePermission("edit_profile");
 const [updated]=await db.update(users).set({sessionVersion:sql`${users.sessionVersion}+1`}).where(eq(users.id,user.userId)).returning();
 await createSession(updated);
 redirect("/settings?tab=account&ok=Signed+out+of+all+other+devices#settings-sessions");
}
