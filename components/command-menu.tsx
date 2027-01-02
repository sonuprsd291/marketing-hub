"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Search, Users, X, Plus, Command } from "lucide-react";
import Link from "./client-link";
import { useAllowed } from "./permissions";
import { NAV } from "./client-widgets";

const KEYWORDS: Record<string, string> = {
  "/inbox": "approve approval approvals pending review waiting to do todo",
  "/seo/approvals": "approve approval website changes pending",
  "/reports": "approve approval weekly monthly pdf send client report",
  "/seo/opportunities": "ideas suggestions ai inbox",
  "/ads/opportunities": "ideas suggestions ai inbox",
  "/social/opportunities": "ideas suggestions ai inbox",
  "/content": "content studio graphic image poster creative design video reel story create",
  "/seo/content": "article studio blog write draft content create",
  "/seo/services": "keyword ideas keyword planner seeds services",
  "/seo/performance": "seo report search console clicks impressions ctr bing export csv print pdf",
  "/seo/rankings": "rank tracker keyword position serp google ranking",
  "/seo/insights": "keyword insights semrush ahrefs organic keywords position distribution winners losers movers dropped lost new intent brand cannibalization competing pages top pages countries devices traffic value export csv",
  "/seo/competitors": "competitors share of voice visibility keyword gap serp rivals semrush ahrefs",
  "/seo/internal-links": "internal linking links anchor",
  "/seo/products": "product seo shopify woocommerce titles descriptions alt store",
  "/seo/ctr-rewriter": "ctr rewriter title meta description snippet",
  "/seo/content-refresh": "content refresh update page rewrite improve",
  "/seo/technical": "technical seo fix crawl audit errors sitemap bing scan",
  "/seo/indexing": "index coverage indexed not indexed sitemap pages google inspection excluded",
  "/local": "google business profile gbp local maps reviews calls photos posts products competitors listings near me city pages",
  "/seo/changes": "history rollback undo results live verified",
  "/ads/setup": "ads workflow steps checklist pixel conversions budget connect",
  "/ads/rules": "automation simulate pause budget rule",
  "/ads/ad-copy": "write ads headlines creative",
  "/settings": "agency branding ai provider connections updates",
  "/settings/automation": "automation schedule jobs cron autopilot runs history",
  "/dashboard": "today home overview needs attention urgent dashboard",
  "/dashboard?tab=alerts": "alerts warnings problems spend drop",
};

export function CommandMenu({ clients, liveResults }: { clients: { id: string; name: string }[]; /** DataForSEO is on, so Competitors has something to show. */ liveResults: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const open = () => { setQuery(""); dialog.current?.showModal(); input.current?.focus(); };
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (dialog.current?.open) dialog.current.close(); else open();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const q = query.trim().toLowerCase();
  const match = (name: string) => name.toLowerCase().includes(q);
  // Words people type that aren't in the page name ("approve" → Inbox and Reports, "ideas" → the AI inboxes).
  const words = (href: string, label: string) => `${label} ${KEYWORDS[href] ?? ""}`;
  const manageTeam=useAllowed("manage_team");
  const routes = NAV.filter(item => ((item.href!=="/settings/team"&&item.href!=="/settings/addons")||manageTeam)&&(liveResults||item.href!=="/seo/competitors")&&match(words(item.href,item.label)));
  const matches = clients.filter(client => match(client.name));
  return <>
    <button onClick={open} className="command-trigger" aria-label="Search pages and clients"><Search size={16}/><span>Jump to…</span><kbd>⌘ K</kbd></button>
    <dialog ref={dialog} onKeyDown={event => {
      if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
      const links = Array.from(event.currentTarget.querySelectorAll<HTMLAnchorElement>(".command-result"));
      if (!links.length) return;
      event.preventDefault();
      const current = links.indexOf(document.activeElement as HTMLAnchorElement);
      const next = event.key === "ArrowDown" ? (current + 1) % links.length : (current <= 0 ? links.length - 1 : current - 1);
      links[next].focus();
    }} className="command-dialog" aria-labelledby="command-title" onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="command-search"><Search size={20}/><label id="command-title" className="sr-only" htmlFor="workspace-search">Search pages and clients</label><input id="workspace-search" ref={input} value={query} onChange={e => setQuery(e.target.value)} placeholder="Where would you like to go?" autoComplete="off"/><button onClick={() => dialog.current?.close()} aria-label="Close search"><X size={18}/></button></div>
      <div className="command-results" onClick={event => { if ((event.target as HTMLElement).closest("a")) dialog.current?.close(); }}>
        {routes.length > 0 && <p className="command-label">Pages</p>}
        {routes.map(({href,label,icon:Icon}) => <Link key={href} href={href} className="command-result"><Icon size={17}/><span>{label}</span><ArrowUpRight size={14}/></Link>)}
        {matches.length > 0 && <p className="command-label">Client workspaces</p>}
        {matches.map(c => <Link key={c.id} href={`/dashboard?client=${c.id}`} className="command-result"><Users size={17}/><span>{c.name}</span><ArrowUpRight size={14}/></Link>)}
        {!routes.length && !matches.length && <p className="p-5 text-sm text-slate-500">No matches. Try a client name or page.</p>}
        {match("Add client") && <Link href="/clients/new" className="command-result"><Plus size={17}/><span>Add a new client</span><ArrowUpRight size={14}/></Link>}
      </div>
      <div className="command-footer"><Command size={13}/> Your workspace, one shortcut away <span>Esc to close</span></div>
    </dialog>
  </>;
}
