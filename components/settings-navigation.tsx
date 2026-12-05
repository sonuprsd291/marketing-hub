"use client";
import Link from "./client-link";
import {useEffect,useRef} from "react";
import {usePathname,useSearchParams} from "next/navigation";
import {settingsGroups,settingsTab,settingsHref,settingsRouteTab,menuTab} from "@/lib/settings-navigation";
export function SettingsNavigation({manager}:{manager:boolean}){
  const path=usePathname(),params=useSearchParams();
  const nav=useRef<HTMLElement>(null);
  const active=menuTab(settingsRouteTab(path)??settingsTab(params.get("tab"),manager));
  useEffect(()=>{nav.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({block:"nearest",inline:"center"});},[active]);
  return <div className="settings-navigation">
    <div className="settings-context"><span>Settings</span><p>Agency configuration & preferences</p></div>
    <nav ref={nav} aria-label="Settings sections">
      {settingsGroups(manager).map(g=><div key={g.label} className="settings-group" role="group" aria-label={g.label}>
        <span className="settings-group-label">{g.label}</span>
        {g.tabs.map(t=><Link key={t.id} href={settingsHref(t.id)} aria-current={active===t.id?"page":undefined} className={active===t.id?"active":""}>{t.label}</Link>)}
      </div>)}
    </nav>
  </div>;
}
