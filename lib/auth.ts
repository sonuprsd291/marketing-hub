import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { createHash, timingSafeEqual } from "node:crypto";
import { eq, count, sql } from "drizzle-orm";
import { db, users } from "./db";
import { hasPermission, isRole, type Permission } from "./permissions";
export const SESSION_COOKIE="mh_session";
/** Constant-time string comparison (hashes first so lengths never leak). */
export function sameSecret(a:string,b:string){return timingSafeEqual(createHash("sha256").update(a).digest(),createHash("sha256").update(b).digest());}
const MAX_AGE=60*60*24*30;
/** A real bcrypt hash (cost 12) of a throwaway value; only used to equalise timing. */
const DUMMY_HASH="$2a$12$C6UzMDM.H6dfI/f/IKcEeO5G0vvD6fPW9ZKuQ6LJzVt4RBpP8gS4W";
function secret(){const s=process.env.AUTH_SECRET;if(!s||s.length<16)throw new Error("AUTH_SECRET must be set (min 16 chars)");return new TextEncoder().encode(s);}
export async function createSession(user:{id:string;email:string;sessionVersion?:number}) {
  const token=await new SignJWT({sv:user.sessionVersion??0}).setProtectedHeader({alg:"HS256"}).setSubject(user.id).setIssuedAt().setExpirationTime(`${MAX_AGE}s`).sign(secret());
  (await cookies()).set(SESSION_COOKIE,token,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/",maxAge:MAX_AGE});
}
export async function destroySession(){(await cookies()).delete(SESSION_COOKIE);}
/** Authorization always uses the current DB account, never a role supplied in a JWT. */
export const getSession=cache(async()=>{
  const token=(await cookies()).get(SESSION_COOKIE)?.value;if(!token)return null;
  try {
    const {payload}=await jwtVerify(token,secret(),{algorithms:["HS256"]});
    if(typeof payload.sub!=="string"||! /^[0-9a-f-]{36}$/i.test(payload.sub))return null;
    const version=payload.sv??0;if(typeof version!=="number"||!Number.isInteger(version))return null;
    const user=await db.query.users.findFirst({where:eq(users.id,payload.sub)});
    if(!user||!user.active||!isRole(user.role)||user.sessionVersion!==version)return null;
    return {userId:user.id,email:user.email,name:user.name??user.email.split("@")[0],role:user.role,sessionVersion:user.sessionVersion};
  }catch{return null;}
});
export async function requireUser(){const session=await getSession();if(!session)redirect("/login");return session;}
export async function requirePermission(permission:Permission){const user=await requireUser();if(!hasPermission(user.role,permission))redirect("/forbidden");return user;}
export async function verifyLogin(email:string,password:string){
  const normalized=email.trim().toLowerCase();
  const user=await db.query.users.findFirst({where:sql`lower(${users.email}) = ${normalized}`});
  if(user){if(!user.active||!await bcrypt.compare(password,user.passwordHash))return null;await db.update(users).set({lastLoginAt:new Date()}).where(eq(users.id,user.id));return user;}
  // Unknown address: do the same bcrypt work so response time does not reveal which emails have accounts.
  await bcrypt.compare(password,DUMMY_HASH);
  const adminEmail=process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword=process.env.ADMIN_PASSWORD??"";
  // First-owner bootstrap only: needs the configured email, a matching strong password (never the example value).
  if(!adminEmail||normalized!==adminEmail||!sameSecret(password,adminPassword)||adminPassword==="change-me"||adminPassword.length<12)return null;
  return db.transaction(async tx=>{
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('marketing-hub-first-owner'))`);
    const [{value:total}]=await tx.select({value:count()}).from(users);if(total!==0)return null;
    const [created]=await tx.insert(users).values({email:normalized,name:"Admin",role:"owner",passwordHash:await bcrypt.hash(password,12),lastLoginAt:new Date()}).returning();return created;
  });
}
