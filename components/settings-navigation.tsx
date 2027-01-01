"use client";
import Link from "./client-link";
import { useNavLocation } from "./nav-progress";
import { useEffect, useRef, useState } from "react";
import { Bell, Building2, CircleUser, Mail, Plug, Puzzle, RefreshCw, Search, SlidersHorizontal, Sparkles, Users, Zap, type LucideIcon } from "lucide-react";
import { settingsGroups, settingsTab, settingsHref, settingsRouteTab, menuTab, type SettingsTab } from "@/lib/settings-navigation";
import { searchSettings } from "@/lib/settings-search";

const ICONS: Record<SettingsTab, LucideIcon> = { general: Building2, team: Users, tools: SlidersHorizontal, rules: Zap, automation: Zap, connections: Plug, email: Mail, ai: Sparkles, addons: Puzzle, updates: RefreshCw, notifications: Bell, account: CircleUser };

export function SettingsNavigation({ manager }: { manager: boolean }) {
  const { pathname: path, search: params } = useNavLocation();
  const nav = useRef<HTMLElement>(null);
  const [query, setQuery] = useState("");
  const active = menuTab(settingsRouteTab(path) ?? settingsTab(params.get("tab"), manager));
  const hits = searchSettings(query, manager), searching = query.trim() !== "";
  useEffect(() => { nav.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "center" }); }, [active, searching]);
  // A found setting on the page that is already open: show the menu again once it is there.
  useEffect(() => { const clear = () => setQuery(""); addEventListener("hashchange", clear); return () => removeEventListener("hashchange", clear); }, []);
  return <div className="settings-navigation">
    <p className="settings-title">Settings</p>
    <form role="search" className="settings-search" onSubmit={(e) => { e.preventDefault(); nav.current?.querySelector<HTMLAnchorElement>("a")?.click(); }}>
      <Search size={15} aria-hidden="true" />
      <input type="search" value={query} placeholder="Find a setting" aria-label="Find a setting" autoComplete="off" onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setQuery(""); }} />
    </form>
    {searching ? <nav ref={nav} aria-label="Matching settings" className="settings-hits">
      <p className="sr-only" role="status">{hits.length} found</p>
      {/* Plain links: a #section on the page that is already open only reacts to a real hash change. */}
      {hits.map((h) => <a key={h.href + h.label} href={h.href}><b>{h.label}</b><span>{h.where}</span></a>)}
      {!hits.length && <p className="settings-none">Nothing matches “{query.trim()}”. Try a shorter word.</p>}
    </nav> : <nav ref={nav} aria-label="Settings sections" className="settings-menu">
      {settingsGroups(manager).map((g) => <div key={g.label} className="settings-group" role="group" aria-label={g.label}>
        <span className="settings-group-label">{g.label}</span>
        {g.tabs.map((t) => { const Icon = ICONS[t.id]; return <Link key={t.id} href={settingsHref(t.id)} aria-current={active === t.id ? "page" : undefined}><Icon size={16} strokeWidth={1.9} aria-hidden="true" />{t.label}</Link>; })}
      </div>)}
    </nav>}
  </div>;
}
