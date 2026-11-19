"use client";
import { createContext,useContext } from "react";
import { hasPermission,type Permission,type UserRole } from "@/lib/permissions";
export const RoleContext=createContext<UserRole|null>(null);
export function Can({permission,children}:{permission:Permission;children:React.ReactNode}){const role=useContext(RoleContext);return !role||hasPermission(role,permission)?children:null;}
export function useAllowed(permission:Permission){const role=useContext(RoleContext);return !role||hasPermission(role,permission);}
