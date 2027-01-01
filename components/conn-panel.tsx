import { ArrowLeft, ChevronRight } from "lucide-react";
import { ServiceLogo, type Service } from "./service-logo";

/** on = working, warn = needs a fix, off = a main account that isn't connected, idle = optional and unused. */
export type ConnState = "on" | "warn" | "off" | "idle";
export type Conn = { href: string; service: Service; name: string; text: string; state: ConnState; label: string; facts?: string[] };

export const CONN_HOME = "connections";

export function ConnStatus({ state, label }: { state: ConnState; label: string }) {
  return <span className={`conn-state is-${state}`}>{label}</span>;
}

/** One connection in the overview. The whole row opens its page. */
export function ConnRow({ conn: c, big = false }: { conn: Conn; big?: boolean }) {
  return <a href={c.href} className={big ? "conn-row is-big" : "conn-row"}>
    <ServiceLogo service={c.service} size={big ? 24 : 20} />
    <span className="conn-row-text"><b>{c.name}</b><span>{c.text}</span>
      {c.facts && c.facts.length > 0 && <span className="conn-facts">{c.facts.map((f) => <span key={f}>{f}</span>)}</span>}</span>
    <ConnStatus state={c.state} label={c.label} />
    <ChevronRight size={17} aria-hidden="true" className="conn-chev" />
  </a>;
}

/** One connection's own page. Hidden until its #id is opened (section-nav.tsx). */
export function ConnPanel({ id, service, title, state, label, children, bare = false }: { id: string; service: Service; title: string; state?: ConnState; label?: string; children: React.ReactNode; bare?: boolean }) {
  return <section id={id} data-section-hidden="" className="conn-panel" aria-labelledby={`${id}-title`}>
    <a href={`#${CONN_HOME}`} className="conn-back"><ArrowLeft size={15} aria-hidden="true" />All connections</a>
    <header className="conn-panel-head"><ServiceLogo service={service} size={26} /><h2 id={`${id}-title`} tabIndex={-1}>{title}</h2>{state && label && <ConnStatus state={state} label={label} />}</header>
    {bare ? children : <div className="hub-card conn-panel-body">{children}</div>}
  </section>;
}
