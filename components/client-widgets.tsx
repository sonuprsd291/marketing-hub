"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useFormStatus } from "react-dom";
import {
  LayoutDashboard,
  Users,
  Search,
  Megaphone,
  CalendarDays,
  Lightbulb,
  FileText,
  Bell,
  Zap,
  Settings,
  Loader2,
} from "lucide-react";
import { cn } from "@/lib/format";

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/clients", label: "Clients", icon: Users },
  { href: "/seo", label: "SEO", icon: Search },
  { href: "/ads", label: "Paid Ads", icon: Megaphone },
  { href: "/social", label: "Social Planner", icon: CalendarDays },
  { href: "/content", label: "Content & Copy", icon: Lightbulb },
  { href: "/reports", label: "Reports", icon: FileText },
  { href: "/alerts", label: "Alerts", icon: Bell },
  { href: "/automation", label: "Automation", icon: Zap },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function SidebarNav({ counts }: { counts: Record<string, number> }) {
  const pathname = usePathname();
  return (
    <nav className="space-y-0.5">
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = pathname === href || pathname.startsWith(href + "/");
        const count = counts[href];
        return (
          <Link
            key={href}
            href={href}
            className={cn(
              "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition",
              active ? "bg-white/10 text-white" : "text-gray-400 hover:bg-white/5 hover:text-gray-100",
            )}
          >
            <Icon className="size-4" />
            <span className="flex-1">{label}</span>
            {count ? (
              <span className="rounded-full bg-indigo-500 px-1.5 text-[11px] font-semibold text-white">{count}</span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}

export function SubmitButton({
  children,
  className = "btn",
  pendingText,
  name,
  value,
  confirm,
  formAction,
}: {
  formAction?: (fd: FormData) => void | Promise<void>;
  children: React.ReactNode;
  className?: string;
  pendingText?: string;
  name?: string;
  value?: string;
  confirm?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      name={name}
      value={value}
      disabled={pending}
      formAction={formAction}
      className={className}
      onClick={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {pending && <Loader2 className="size-3.5 animate-spin" />}
      {pending && pendingText ? pendingText : children}
    </button>
  );
}

export function ClientPicker({
  clients,
  param = "client",
  allLabel = "All clients",
}: {
  clients: { id: string; name: string }[];
  param?: string;
  allLabel?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  return (
    <select
      className="input w-56"
      value={sp.get(param) ?? ""}
      onChange={(e) => {
        const next = new URLSearchParams(sp.toString());
        if (e.target.value) next.set(param, e.target.value);
        else next.delete(param);
        next.delete("ok");
        next.delete("error");
        router.push(`${pathname}?${next}`);
      }}
    >
      <option value="">{allLabel}</option>
      {clients.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
}
