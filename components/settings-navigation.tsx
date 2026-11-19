"use client";
import Link from "./client-link";
import {useEffect,useRef} from "react";
import {usePathname,useSearchParams} from "next/navigation";
import {SETTINGS_TABS,settingsTab,settingsHref} from "@/lib/settings-navigation";
export function SettingsNavigation({manager}:{manager:boolean}){const path=usePathname(),params=useSearchParams();const nav=useRef<HTMLElement>(null);const active=path==="/settings/team"?"team":settingsTab(params.get("tab"),manager);useEffect(()=>{nav.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({block:"nearest",inline:"center"});},[active]);return <div className="settings-navigation"><div className="settings-context"><span>Workspace settings</span><p>Agency configuration & preferences</p></div><nav ref={nav} aria-label="Settings tabs">{SETTINGS_TABS.filter(t=>manager||["account","rules"].includes(t.id)).map(t=><Link key={t.id} href={settingsHref(t.id)} aria-current={active===t.id?"page":undefined} className={active===t.id?"active":""}>{t.label}</Link>)}</nav></div>;}
