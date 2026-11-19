"use client";
import Link from "next/link";
import { createContext, useContext } from "react";
import { useSearchParams } from "next/navigation";
import { dateScopedHref } from "@/lib/date-range";
import { scopedHref } from "@/lib/client-scope";
export const ClientScope = createContext<string | null>(null);
export default function ClientLink(props: React.ComponentProps<typeof Link>) {
  const clientId = useContext(ClientScope);
  const search = useSearchParams();
  return <Link {...props} href={typeof props.href === "string" ? dateScopedHref(scopedHref(props.href, clientId), search.toString()) : props.href} />;
}
