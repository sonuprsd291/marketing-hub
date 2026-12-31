import "server-only";
import { randomBytes, createHash } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { readBox } from "@/lib/form-text";
import { db, users, teamInvites } from "./db";
import { canAssignRole, canManageMember, hasPermission, validatePassword, type UserRole } from "./permissions";
export const inviteHash=(token:string)=>createHash("sha256").update(token).digest("hex");
const tokenValid=(token:string)=>/^[a-f0-9]{64}$/.test(token);
const emailSchema=z.email().transform(v=>v.trim().toLowerCase());
type Transaction=Parameters<Parameters<typeof db.transaction>[0]>[0];
async function actor(tx:Transaction,id:string){const [user]=await tx.select().from(users).where(eq(users.id,id)).for("update");if(!user?.active||!hasPermission(user.role,"manage_team"))throw new Error("You do not have permission to manage the team.");return user;}
export async function inviteMember(actorId:string,input:{email:string;name:string;role:UserRole}) {
  const email=readBox("Work email",emailSchema,input.email.trim()),name=readBox("Full name",z.string().trim().max(120),input.name);
  const token=randomBytes(32).toString("hex"),expiresAt=new Date(Date.now()+7*86400000);
  await db.transaction(async tx=>{
    const manager=await actor(tx,actorId);if(!canAssignRole(manager.role,input.role))throw new Error("You cannot invite someone with this role.");
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`team-invite:${email}`}))`);
    const [existing]=await tx.select({id:users.id}).from(users).where(sql`lower(${users.email}) = ${email}`);if(existing)throw new Error("This email already has an account. Manage that member below.");
    await tx.update(teamInvites).set({revokedAt:new Date()}).where(and(eq(teamInvites.email,email),isNull(teamInvites.usedAt),isNull(teamInvites.revokedAt)));
    await tx.insert(teamInvites).values({email,name,role:input.role as Exclude<UserRole,"owner">,tokenHash:inviteHash(token),invitedBy:manager.id,expiresAt});
  });
  return {path:`/join/${token}`,expiresAt:expiresAt.toISOString()};
}
export async function updateMember(actorId:string,targetId:string,role:UserRole,active:boolean){
  await db.transaction(async tx=>{
    const manager=await actor(tx,actorId);
    const [target]=await tx.select().from(users).where(eq(users.id,z.uuid().parse(targetId))).for("update");
    if(!target||!canManageMember(manager,target)||!canAssignRole(manager.role,role))throw new Error("You cannot change this member. Your own access and the Owner account are protected.");
    if(target.role===role&&target.active===active)return;
    await tx.update(users).set({role,active,sessionVersion:sql`${users.sessionVersion}+1`}).where(eq(users.id,target.id));
    await tx.update(teamInvites).set({revokedAt:new Date()}).where(and(eq(teamInvites.invitedBy,target.id),isNull(teamInvites.usedAt),isNull(teamInvites.revokedAt)));
  });
}
export async function revokeInvitation(actorId:string,id:string){
  await db.transaction(async tx=>{const manager=await actor(tx,actorId);const [invite]=await tx.select().from(teamInvites).where(eq(teamInvites.id,z.uuid().parse(id))).for("update");if(!invite||!canAssignRole(manager.role,invite.role))throw new Error("You cannot revoke this invitation.");await tx.update(teamInvites).set({revokedAt:new Date()}).where(eq(teamInvites.id,id));});
}
export async function invitation(token:string){
  if(!tokenValid(token))return null;
  const row=await db.query.teamInvites.findFirst({where:eq(teamInvites.tokenHash,inviteHash(token))});
  if(!row||row.usedAt||row.revokedAt||row.expiresAt.getTime()<=Date.now())return null;
  const inviter=await db.query.users.findFirst({where:eq(users.id,row.invitedBy)});
  if(!inviter?.active||!canAssignRole(inviter.role,row.role))return null;
  return {id:row.id,name:row.name,email:row.email,role:row.role,expiresAt:row.expiresAt};
}
export async function acceptInvitation(token:string,name:string,password:string){
  if(!await invitation(token))throw new Error("This invitation has expired or is no longer available.");
  validatePassword(password);name=z.string().trim().min(1).max(120).parse(name);
  const passwordHash=await bcrypt.hash(password,12);
  return db.transaction(async tx=>{
    const [reference]=await tx.select().from(teamInvites).where(eq(teamInvites.tokenHash,inviteHash(token)));
    if(!reference)throw new Error("This invitation is no longer available.");
    const [inviter]=await tx.select().from(users).where(eq(users.id,reference.invitedBy)).for("update");
    const [invite]=await tx.select().from(teamInvites).where(eq(teamInvites.tokenHash,inviteHash(token))).for("update");
    if(!invite||invite.usedAt||invite.revokedAt||invite.expiresAt.getTime()<=Date.now())throw new Error("This invitation has expired or is no longer available.");
    if(!inviter?.active||!canAssignRole(inviter.role,invite.role))throw new Error("This invitation is no longer available.");
    const [existing]=await tx.select({id:users.id}).from(users).where(sql`lower(${users.email}) = ${invite.email}`);if(existing)throw new Error("This account already exists. Sign in instead.");
    const [created]=await tx.insert(users).values({email:invite.email,name,role:invite.role,passwordHash,lastLoginAt:new Date()}).returning();
    await tx.update(teamInvites).set({usedAt:new Date()}).where(eq(teamInvites.id,invite.id));return created;
  });
}
