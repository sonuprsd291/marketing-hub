"use client";
import { useState } from "react";
import { Search } from "lucide-react";
import { filterAccounts, type AccountList } from "@/lib/account-lists";

/** Every account the connected logins can open: one list at a time, with one search box over all of them. */
export function AccountsBrowser({ lists }: { lists: AccountList[] }) {
  const [tab, setTab] = useState(lists[0]?.key ?? ""), [query, setQuery] = useState("");
  const found = lists.map((l) => ({ ...l, rows: filterAccounts(l.rows, query) }));
  const list = found.find((l) => l.key === tab) ?? found[0];
  if (!list) return null;
  const elsewhere = query.trim() && !list.rows.length ? found.filter((l) => l.rows.length) : [];
  return <div className="hub-card accounts">
    <div className="accounts-bar">
      <div className="accounts-tabs" role="group" aria-label="Kind of account">
        {found.map((l) => <button key={l.key} type="button" aria-pressed={l.key === list.key} onClick={() => setTab(l.key)}>{l.label}<span className={l.error ? "is-bad" : undefined}>{l.error ? "!" : l.rows.length}</span></button>)}
      </div>
      <label className="accounts-search"><Search size={15} aria-hidden="true" /><input type="search" className="input" placeholder="Search by name or ID" aria-label="Search accounts" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
    </div>
    {list.error ? <p className="accounts-note is-bad">{list.error}</p>
      : list.rows.length ? <ul className="accounts-list" aria-label={list.label}>{list.rows.map((r, i) => <li key={`${r.id}${r.name}${i}`}><span><b>{r.name}</b><small>{r.id}</small></span><em className={r.warn ? "is-warn" : undefined}>{r.detail}</em></li>)}</ul>
      : <p className="accounts-note">{query.trim() ? <>Nothing here matches “{query.trim()}”.{elsewhere.map((l) => <button key={l.key} type="button" className="link" onClick={() => setTab(l.key)}>{l.rows.length} in {l.label}</button>)}</> : list.empty}</p>}
  </div>;
}
