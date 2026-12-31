export const ROLES = ["owner","admin","editor","viewer"] as const;
export type UserRole = typeof ROLES[number];
export const ROLE_LABEL:Record<UserRole,string>={owner:"Owner",admin:"Admin",editor:"Editor",viewer:"Viewer"};
export const ROLE_DESCRIPTION:Record<UserRole,string>={owner:"Full agency access, team administration and protected ownership.",admin:"Agency settings, client management, publishing, automation and Editor/Viewer access.",editor:"All client data, AI tools, drafts, tasks, data sync and report preparation. No live publishing or sending.",viewer:"Read-only access to every client dashboard, saved work and reports."};
export const PERMISSIONS=["manage_team","manage_settings","manage_clients","edit_content","publish_content","send_reports","run_automation","delete_content","sync_data","generate_reports","edit_profile"] as const;
export type Permission=typeof PERMISSIONS[number];
const editorPermissions:Permission[]=["edit_content","sync_data","generate_reports"];
export function isRole(role:unknown):role is UserRole{return typeof role==="string"&&(ROLES as readonly string[]).includes(role);}
export function hasPermission(role:unknown,permission:Permission) {return (isRole(role)&&permission==="edit_profile")||role==="owner"||role==="admin"||(role==="editor"&&editorPermissions.includes(permission));}
export function canAssignRole(actor:UserRole,role:UserRole) {return role!=="owner"&&(actor==="owner"||(actor==="admin"&&["editor","viewer"].includes(role)));}
export function canManageMember(actor:{id:string;role:UserRole},target:{id:string;role:UserRole}) {return actor.id!==target.id&&target.role!=="owner"&&(actor.role==="owner"||(actor.role==="admin"&&["editor","viewer"].includes(target.role)));}
export function validatePassword(password:string) {if(password.length<12||new TextEncoder().encode(password).length>72)throw new Error("Use a password of 12 to 72 characters. Letters outside English count as 2 to 4 each.");}
