"use client";

import Link from "@/components/client-link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { useFormStatus } from "react-dom";
import { clientSwitchHref } from "@/lib/client-scope";
import { setActiveClient } from "@/app/(app)/actions";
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
  ChevronsUpDown,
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
    <nav aria-label="Main navigation" className="space-y-1">
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = pathname === href || pathname.startsWith(href + "/");
        const count = counts[href];
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "nav-item flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition",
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

export function ClientSwitcher({ clients, selected }: { clients: { id: string; name: string }[]; selected: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, startTransition] = useTransition();
  const onClientPage = /^\/clients\/([0-9a-f-]{36})/i.exec(pathname)?.[1] ?? null;
  const fromUrl = onClientPage ?? sp.get("client");
  const known = (id: string | null) => Boolean(id && clients.some((c) => c.id === id));
  const current = fromUrl === "" ? "" : known(fromUrl) ? fromUrl! : known(selected) ? selected! : "";

  function choose(id: string) {
    const fields = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("main form input:not([type=hidden]), main form textarea, main form select");
    const dirty = [...fields].some(field => {
      if (field instanceof HTMLInputElement && ["checkbox", "radio"].includes(field.type)) return field.checked !== field.defaultChecked;
      if (field instanceof HTMLSelectElement) return [...field.options].some(option => option.selected !== option.defaultSelected && (option.defaultSelected || field.value !== field.options[0]?.value));
      return field.value !== (field as HTMLInputElement | HTMLTextAreaElement).defaultValue;
    });
    if (dirty && !window.confirm("Switch clients and discard unsaved form changes?")) return;
    startTransition(async () => {
      await setActiveClient(id || null);
      router.push(clientSwitchHref(pathname, sp.toString(), id || null));
    });
  }

  return (
    <div className="mb-7 px-1">
      <label className="mb-1 block px-2 text-[11px] font-medium uppercase tracking-wide text-gray-500">Client</label>
      <div className="relative">
        <select
          aria-label="Select client workspace"
          value={current}
          disabled={pending}
          onChange={(e) => choose(e.target.value)}
          className="w-full appearance-none rounded-lg border border-white/10 bg-white/5 py-2 pl-3 pr-8 text-sm font-medium text-white outline-none hover:bg-white/10 focus:border-indigo-400 disabled:opacity-60"
        >
          <option value="" className="text-gray-900">All clients</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id} className="text-gray-900">
              {c.name}
            </option>
          ))}
        </select>
        {pending ? (
          <Loader2 className="pointer-events-none absolute right-2.5 top-2.5 size-4 animate-spin text-gray-400" />
        ) : (
          <ChevronsUpDown className="pointer-events-none absolute right-2.5 top-2.5 size-4 text-gray-400" />
        )}
      </div>
    </div>
  );
}
