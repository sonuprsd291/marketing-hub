"use client";
import Link from "next/link";
import { createContext, useContext } from "react";
import { scopedHref } from "@/lib/client-scope";
export const ClientScope = createContext<string | null>(null);
export default function ClientLink(props: React.ComponentProps<typeof Link>) {
  const clientId = useContext(ClientScope);
  return <Link {...props} href={typeof props.href === "string" ? scopedHref(props.href, clientId) : props.href} />;
}
